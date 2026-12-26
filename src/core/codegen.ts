import { getExtension, type DecodedMint } from './tlv.ts';
import type { ExtraAccountMetaInspection } from './risks.ts';
import type { SolanaCluster } from './rpc.ts';
import { LEGACY_TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID } from './rpc.ts';

export interface GeneratedCode {
  transferCode: string;
  inspectCode: string;
}

export function generateSolanaKitCode(
  mint: DecodedMint,
  hookInspection: ExtraAccountMetaInspection | null,
  cluster: SolanaCluster,
  rpcUrl: string
): GeneratedCode {
  const metadata = getExtension(mint, 'tokenMetadata');
  const transferFee = getExtension(mint, 'transferFeeConfig');
  const transferHook = getExtension(mint, 'transferHook');
  const nonTransferable = getExtension(mint, 'nonTransferable');
  const pausable = getExtension(mint, 'pausableConfig');

  const label = metadata?.symbol
    ? `${metadata.symbol} (${metadata.name})`
    : mint.address;
  const isToken2022 = mint.programKind === 'token-2022';
  const programPkg = isToken2022 ? '@solana-program/token-2022' : '@solana-program/token';
  const programConst = isToken2022 ? 'TOKEN_2022_PROGRAM_ADDRESS' : 'TOKEN_PROGRAM_ADDRESS';
  const defaultClusterUrl =
    rpcUrl ||
    (cluster === 'mainnet'
      ? 'https://solana-rpc.publicnode.com'
      : 'https://api.devnet.solana.com');

  const hasActiveFee = !!transferFee && transferFee.activeFee.transferFeeBasisPoints > 0;
  const hasActiveHook = !!transferHook?.programId;

  const extraAccountsBlock = (() => {
    if (!hasActiveHook || !transferHook?.programId) return '';
    const entries = hookInspection?.decoded?.entries ?? [];
    const lines = entries.map((entry) => {
      const role = entry.isWritable
        ? entry.isSigner
          ? 'AccountRole.WRITABLE_SIGNER'
          : 'AccountRole.WRITABLE'
        : entry.isSigner
          ? 'AccountRole.READONLY_SIGNER'
          : 'AccountRole.READONLY';

      if (entry.resolvedAddress) {
        return `    { address: address('${entry.resolvedAddress}'), role: ${role} }, // #${entry.txAccountIndex} ${entry.kindLabel}`;
      }
      return `    // #${entry.txAccountIndex} (${entry.kindLabel}): resolve ${entry.ruleSummary}\n    // { address: resolvedAccount${entry.index}, role: ${role} },`;
    });

    const hookWarning =
      hookInspection?.status === 'missing-pda' || hookInspection?.status === 'decode-error'
        ? `// WARNING: ExtraAccountMetaList PDA status is '${hookInspection.status}'. Verify required hook accounts with the issuer before sending.\n`
        : '';

    return `
// Active Transfer Hook detected: ${transferHook.programId}
// ExtraAccountMetaList PDA: ${hookInspection?.pdaAddress ?? 'derive ["extra-account-metas", mint]'}
${hookWarning}const HOOK_PROGRAM_ID = address('${transferHook.programId}');
const EXTRA_ACCOUNT_META_LIST_PDA = address('${hookInspection?.pdaAddress ?? '11111111111111111111111111111111'}');

// Pre-resolved accounts in canonical SPL transfer-hook order ([...extraAccounts, hookProgram, extraAccountMetaListPda]):
const hookExtraAccounts = [
  ...baseTransferIx.accounts,
${lines.join('\n')}
  { address: HOOK_PROGRAM_ID, role: AccountRole.READONLY },
  { address: EXTRA_ACCOUNT_META_LIST_PDA, role: AccountRole.READONLY },
];`;
  })();

  const warningComments: string[] = [];
  if (nonTransferable) {
    warningComments.push(
      '// WARNING: NonTransferable extension is active. Transfers will fail on-chain.'
    );
  }
  if (pausable?.paused) {
    warningComments.push(
      '// WARNING: Mint is currently PAUSED. Transfers will fail until unpaused.'
    );
  }
  if (transferHook && !transferHook.programId && transferHook.authority) {
    warningComments.push(
      `// NOTE: TransferHook is currently dormant (programId = null), but authority ${transferHook.authority} can enable one later.`
    );
  }
  if (transferFee && !hasActiveFee && transferFee.transferFeeConfigAuthority) {
    warningComments.push(
      `// NOTE: TransferFee is 0 bps right now, but fee authority ${transferFee.transferFeeConfigAuthority} can activate fees later.`
    );
  }

  const feeHelper = hasActiveFee
    ? `
const FEE_BASIS_POINTS = ${transferFee!.activeFee.transferFeeBasisPoints}n;
const MAX_FEE = ${transferFee!.activeFee.maximumFee}n;
const rawFee = (amount * FEE_BASIS_POINTS + 9_999n) / 10_000n;
const fee = rawFee > MAX_FEE ? MAX_FEE : rawFee;
`
    : '';

  const transferFn = hasActiveFee
    ? 'getTransferCheckedWithFeeInstruction'
    : 'getTransferCheckedInstruction';

  const kitImports = hasActiveHook
    ? `import {
  AccountRole,
  address,
  createSolanaRpc,
  type TransactionSigner,
} from '@solana/kit';`
    : `import {
  address,
  createSolanaRpc,
  type TransactionSigner,
} from '@solana/kit';`;

  const feeArgLine = hasActiveFee ? '\n  fee,' : '';

  const transferCode = `// Token22 X-Ray generated transfer helper for ${label}
// Cluster: ${cluster} | Program: ${isToken2022 ? TOKEN_2022_PROGRAM_ID : LEGACY_TOKEN_PROGRAM_ID}
${warningComments.length ? warningComments.join('\n') + '\n' : ''}${kitImports}
import {
  findAssociatedTokenPda,
  ${transferFn},
  ${programConst},
} from '${programPkg}';

const RPC_URL = '${defaultClusterUrl}';
const MINT = address('${mint.address}');
const DECIMALS = ${mint.base.decimals};

export async function buildTransferInstruction(
  sender: TransactionSigner,
  recipientOwner: ReturnType<typeof address>,
  amount: bigint
) {
  const rpc = createSolanaRpc(RPC_URL);

  const [source] = await findAssociatedTokenPda({
    mint: MINT,
    owner: sender.address,
    tokenProgram: ${programConst},
  });

  const [destination] = await findAssociatedTokenPda({
    mint: MINT,
    owner: recipientOwner,
    tokenProgram: ${programConst},
  });
${feeHelper}
  const baseTransferIx = ${transferFn}({
    source,
    mint: MINT,
    destination,
    authority: sender,
    amount,
    decimals: DECIMALS,${feeArgLine}
  });
${
  hasActiveHook
    ? `${extraAccountsBlock}

  // Always simulateTransaction before prompting the user to sign a hooked transfer.
  return {
    rpc,
    instruction: {
      ...baseTransferIx,
      accounts: hookExtraAccounts,
    },
  };`
    : `
  return { rpc, instruction: baseTransferIx };`
}
}
`;

const inspectCode = `// Fetch and inspect ${label} using @solana/kit (v2)
import { address, createSolanaRpc } from '@solana/kit';
import { fetchMint } from '${programPkg}';

const rpc = createSolanaRpc('${defaultClusterUrl}');
const mintAddress = address('${mint.address}');

const mintAccount = await fetchMint(rpc, mintAddress);
console.log({
  address: mintAccount.address,
  decimals: mintAccount.data.decimals,
  supply: mintAccount.data.supply,${isToken2022 ? '\n  extensions: mintAccount.data.extensions,' : ''}
});
`;

  return { transferCode, inspectCode };
}
