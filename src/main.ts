import { isValidSolanaAddress } from './core/base58.ts';
import { generateSolanaKitCode, type GeneratedCode } from './core/codegen.ts';
import { decodeExtraAccountMetaList } from './core/extraAccountMetas.ts';
import { deriveExtraAccountMetaListPda } from './core/pda.ts';
import { MAINNET_PRESETS } from './core/presets.ts';
import { analyzeRisks, type ExtraAccountMetaInspection, type RiskReport } from './core/risks.ts';
import {
  fetchAccountInfo,
  fetchCurrentEpoch,
  type SolanaCluster,
} from './core/rpc.ts';
import { decodeMintAccount, getExtension, type DecodedMint } from './core/tlv.ts';
import { renderInspectionWorkspace } from './ui/render.ts';

interface AppState {
  cluster: SolanaCluster;
  customRpc: string;
  activeMintAddress: string;
  activeCodeTab: 'transfer' | 'inspect';
  lastResult: {
    mint: DecodedMint;
    hookInspection: ExtraAccountMetaInspection | null;
    risks: RiskReport;
    code: GeneratedCode;
  } | null;
}

const state: AppState = {
  cluster: 'mainnet',
  customRpc: '',
  activeMintAddress: MAINNET_PRESETS[0].address,
  activeCodeTab: 'transfer',
  lastResult: null,
};

const mintInput = document.getElementById('mint-input') as HTMLInputElement;
const inspectForm = document.getElementById('inspect-form') as HTMLFormElement;
const inspectBtn = document.getElementById('inspect-btn') as HTMLButtonElement;
const presetButtonsEl = document.getElementById('preset-buttons') as HTMLDivElement;
const statusBarEl = document.getElementById('status-bar') as HTMLDivElement;
const resultsRootEl = document.getElementById('results-root') as HTMLDivElement;
const themeToggleBtn = document.getElementById('theme-toggle') as HTMLButtonElement;
const rpcToggleBtn = document.getElementById('rpc-toggle') as HTMLButtonElement;
const rpcDrawerEl = document.getElementById('rpc-drawer') as HTMLDivElement;
const customRpcInput = document.getElementById('custom-rpc-input') as HTMLInputElement;
const applyRpcBtn = document.getElementById('apply-rpc-btn') as HTMLButtonElement;
const clearRpcBtn = document.getElementById('clear-rpc-btn') as HTMLButtonElement;

function setStatus(message: string, isError = false): void {
  statusBarEl.textContent = message;
  statusBarEl.classList.toggle('error', isError);
}

function updatePresetHighlight(): void {
  const buttons = presetButtonsEl.querySelectorAll<HTMLButtonElement>('.preset-btn');
  buttons.forEach((btn) => {
    const isActive =
      state.cluster === 'mainnet' && btn.dataset.address === state.activeMintAddress;
    btn.classList.toggle('active', isActive);
  });
}

function updateClusterButtons(): void {
  document.querySelectorAll<HTMLButtonElement>('[data-cluster]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.cluster === state.cluster);
  });
}

function syncUrlParams(mintAddress: string, cluster: SolanaCluster): void {
  try {
    const url = new URL(window.location.href);
    url.searchParams.set('mint', mintAddress);
    url.searchParams.set('cluster', cluster);
    window.history.replaceState({}, '', url.toString());
  } catch {
    // Ignore history restrictions in embedded previews
  }
}

function renderResults(): void {
  if (!state.lastResult) return;
  resultsRootEl.innerHTML = renderInspectionWorkspace({
    ...state.lastResult,
    activeCodeTab: state.activeCodeTab,
  });
}

async function inspectMint(address: string): Promise<void> {
  const trimmed = address.trim();
  if (!isValidSolanaAddress(trimmed)) {
    setStatus('Enter a valid 32-byte Base58 Solana mint address.', true);
    return;
  }

  state.activeMintAddress = trimmed;
  mintInput.value = trimmed;
  updatePresetHighlight();
  syncUrlParams(trimmed, state.cluster);

  inspectBtn.disabled = true;
  setStatus(`Fetching raw mint bytes from Solana ${state.cluster}...`);

  try {
    const rpcOpts = {
      cluster: state.cluster,
      customRpc: state.customRpc || undefined,
    };

    const [accountRes, currentEpoch] = await Promise.all([
      fetchAccountInfo(trimmed, rpcOpts),
      fetchCurrentEpoch(rpcOpts),
    ]);

    if (!accountRes.account) {
      throw new Error(
        `Account ${trimmed} does not exist on ${state.cluster} (checked via ${accountRes.rpcUrl}).`
      );
    }

    const mint = decodeMintAccount(
      trimmed,
      accountRes.account.owner,
      accountRes.account.data,
      currentEpoch
    );

    let hookInspection: ExtraAccountMetaInspection | null = null;
    const hookExt = getExtension(mint, 'transferHook');

    if (hookExt) {
      if (!hookExt.programId) {
        hookInspection = {
          pdaAddress: '',
          pdaBump: 0,
          hookProgramId: '',
          status: 'dormant',
          decoded: null,
        };
      } else {
        setStatus(
          `Deriving ExtraAccountMetaList PDA for Transfer Hook ${hookExt.programId}...`
        );
        const pda = await deriveExtraAccountMetaListPda(trimmed, hookExt.programId);
        const pdaAccountRes = await fetchAccountInfo(pda.address, rpcOpts);
        if (!pdaAccountRes.account) {
          hookInspection = {
            pdaAddress: pda.address,
            pdaBump: pda.bump,
            hookProgramId: hookExt.programId,
            status: 'missing-pda',
            decoded: null,
          };
        } else {
          try {
            const decodedMetas = await decodeExtraAccountMetaList(
              pdaAccountRes.account.data,
              trimmed,
              hookExt.programId,
              pda.address,
              pda.bump
            );
            hookInspection = {
              pdaAddress: pda.address,
              pdaBump: pda.bump,
              hookProgramId: hookExt.programId,
              status: 'resolved',
              decoded: decodedMetas,
            };
          } catch (decodeErr) {
            hookInspection = {
              pdaAddress: pda.address,
              pdaBump: pda.bump,
              hookProgramId: hookExt.programId,
              status: 'decode-error',
              errorMessage:
                decodeErr instanceof Error ? decodeErr.message : String(decodeErr),
              decoded: null,
            };
          }
        }
      }
    }

    const risks = analyzeRisks(mint, hookInspection);
    const code = generateSolanaKitCode(
      mint,
      hookInspection,
      state.cluster,
      accountRes.rpcUrl
    );

    state.lastResult = { mint, hookInspection, risks, code };
    renderResults();

    const host = new URL(accountRes.rpcUrl).host;
    const slotText = accountRes.slot ? ` | slot ${accountRes.slot.toLocaleString('en-US')}` : '';
    setStatus(
      `Decoded ${mint.byteLength} bytes via ${host} in ${accountRes.latencyMs}ms${slotText}`
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    setStatus(message, true);
  } finally {
    inspectBtn.disabled = false;
  }
}

function initPresets(): void {
  presetButtonsEl.innerHTML = MAINNET_PRESETS.map(
    (preset) =>
      `<button type="button" class="preset-btn" data-address="${preset.address}" title="${preset.note}">${preset.label}</button>`
  ).join('');

  presetButtonsEl.addEventListener('click', (event) => {
    const target = (event.target as HTMLElement).closest<HTMLButtonElement>('.preset-btn');
    if (!target || !target.dataset.address) return;
    state.cluster = 'mainnet';
    updateClusterButtons();
    void inspectMint(target.dataset.address);
  });
}

function initTheme(): void {
  const saved = window.localStorage.getItem('token22_xray_theme');
  const initial = saved === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = initial;
  themeToggleBtn.textContent = initial === 'dark' ? 'Light theme' : 'Dark theme';

  themeToggleBtn.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    window.localStorage.setItem('token22_xray_theme', next);
    themeToggleBtn.textContent = next === 'dark' ? 'Light theme' : 'Dark theme';
  });
}

function initInteractions(): void {
  inspectForm.addEventListener('submit', (event) => {
    event.preventDefault();
    void inspectMint(mintInput.value);
  });

  document.querySelectorAll<HTMLButtonElement>('[data-cluster]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.cluster === 'devnet' ? 'devnet' : 'mainnet';
      state.cluster = next;
      updateClusterButtons();
      updatePresetHighlight();
      if (isValidSolanaAddress(mintInput.value)) {
        void inspectMint(mintInput.value);
      }
    });
  });

  rpcToggleBtn.addEventListener('click', () => {
    const willOpen = rpcDrawerEl.hidden;
    rpcDrawerEl.hidden = !willOpen;
    rpcToggleBtn.setAttribute('aria-expanded', String(willOpen));
  });

  applyRpcBtn.addEventListener('click', () => {
    state.customRpc = customRpcInput.value.trim();
    if (isValidSolanaAddress(mintInput.value)) {
      void inspectMint(mintInput.value);
    }
  });

  clearRpcBtn.addEventListener('click', () => {
    customRpcInput.value = '';
    state.customRpc = '';
    if (isValidSolanaAddress(mintInput.value)) {
      void inspectMint(mintInput.value);
    }
  });

  resultsRootEl.addEventListener('click', async (event) => {
    const target = event.target as HTMLElement;

    const copyBtn = target.closest<HTMLButtonElement>('[data-copy]');
    if (copyBtn?.dataset.copy) {
      await navigator.clipboard.writeText(copyBtn.dataset.copy);
      const prev = copyBtn.textContent;
      copyBtn.textContent = 'Copied';
      setTimeout(() => {
        copyBtn.textContent = prev || 'Copy';
      }, 1200);
      return;
    }

    if (target.id === 'copy-code-btn' && state.lastResult) {
      const snippet =
        state.activeCodeTab === 'transfer'
          ? state.lastResult.code.transferCode
          : state.lastResult.code.inspectCode;
      await navigator.clipboard.writeText(snippet);
      target.textContent = 'Copied!';
      setTimeout(() => {
        target.textContent = 'Copy TypeScript';
      }, 1400);
      return;
    }

    const codeTabBtn = target.closest<HTMLButtonElement>('[data-code-tab]');
    if (codeTabBtn?.dataset.codeTab) {
      state.activeCodeTab =
        codeTabBtn.dataset.codeTab === 'inspect' ? 'inspect' : 'transfer';
      renderResults();
      return;
    }

    const segBtn = target.closest<HTMLButtonElement>('[data-scroll-ext]');
    if (segBtn?.dataset.scrollExt) {
      const detailsEl = document.getElementById(
        `ext-${segBtn.dataset.scrollExt}`
      ) as HTMLDetailsElement | null;
      if (detailsEl) {
        detailsEl.open = true;
        detailsEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }
  });
}

function bootstrap(): void {
  initTheme();
  initPresets();
  initInteractions();

  const params = new URLSearchParams(window.location.search);
  const urlCluster = params.get('cluster');
  if (urlCluster === 'devnet' || urlCluster === 'mainnet') {
    state.cluster = urlCluster;
    updateClusterButtons();
  }

  const urlMint = params.get('mint');
  const initialMint =
    urlMint && isValidSolanaAddress(urlMint) ? urlMint : MAINNET_PRESETS[0].address;

  void inspectMint(initialMint);
}

bootstrap();
