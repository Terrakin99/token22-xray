import {
  getExtension,
  type DecodedMint,
} from './tlv.ts';
import type { DecodedExtraAccountMetaList } from './extraAccountMetas.ts';

export type RiskSeverity = 'critical' | 'high' | 'medium' | 'low';

export interface RiskFinding {
  id: string;
  severity: RiskSeverity;
  title: string;
  detail: string;
  mitigation: string;
}

export interface ExtraAccountMetaInspection {
  pdaAddress: string;
  pdaBump: number;
  hookProgramId: string;
  status: 'resolved' | 'missing-pda' | 'decode-error' | 'dormant';
  errorMessage?: string;
  decoded: DecodedExtraAccountMetaList | null;
}

export interface RiskReport {
  overallLevel: RiskSeverity;
  scoreLabel: string;
  summary: string;
  findings: RiskFinding[];
  compatibilityChecklist: string[];
}

const SEVERITY_RANK: Record<RiskSeverity, number> = {
  critical: 4,
  high: 3,
  medium: 2,
  low: 1,
};

export function analyzeRisks(
  mint: DecodedMint,
  hookInspection: ExtraAccountMetaInspection | null
): RiskReport {
  const findings: RiskFinding[] = [];
  const checklist: string[] = [];

  if (mint.programKind === 'legacy-spl') {
    findings.push({
      id: 'legacy-spl',
      severity: 'low',
      title: 'Legacy SPL Token program',
      detail: 'This mint uses the original SPL Token program with no Token-2022 TLV extensions.',
      mitigation: 'Standard Tokenkeg transfer instructions and ATAs apply.',
    });
  } else {
    checklist.push(
      'Derive Associated Token Accounts using TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb (never Tokenkeg).'
    );
    checklist.push('Always call transferChecked instead of unchecked transfer.');
  }

  const permDelegate = getExtension(mint, 'permanentDelegate');
  if (permDelegate?.delegate) {
    findings.push({
      id: 'permanent-delegate',
      severity: 'critical',
      title: 'Active Permanent Delegate custody power',
      detail: `Authority ${permDelegate.delegate} can transfer or burn tokens from any holder token account without the holder's signature.`,
      mitigation:
        'Verify issuer governance and custody controls before holding or listing this asset.',
    });
  }

  const pausable = getExtension(mint, 'pausableConfig');
  if (pausable) {
    if (pausable.paused) {
      findings.push({
        id: 'pausable-paused',
        severity: 'critical',
        title: 'Transfers are currently paused',
        detail: 'The Pausable extension has paused = true. All transfers, mints, and burns fail on-chain.',
        mitigation: 'Do not route swaps or deposits until the pause authority unpauses the mint.',
      });
    } else if (pausable.authority) {
      findings.push({
        id: 'pausable-authority',
        severity: 'medium',
        title: 'Global pause switch enabled',
        detail: `Authority ${pausable.authority} can freeze all token transfers globally in a single transaction.`,
        mitigation: 'Monitor pause events and handle Pausable errors cleanly in transaction UX.',
      });
    }
  }

  const hook = getExtension(mint, 'transferHook');
  if (hook) {
    if (hook.programId) {
      if (hookInspection?.status === 'missing-pda') {
        findings.push({
          id: 'transfer-hook-missing-pda',
          severity: 'critical',
          title: 'Active Transfer Hook with missing ExtraAccountMetaList PDA',
          detail: `Hook program ${hook.programId} is active, but PDA ${hookInspection.pdaAddress} is uninitialized on-chain.`,
          mitigation: 'Transfers requiring hook account resolution will revert until the issuer initializes the PDA.',
        });
      } else {
        const countText = hookInspection?.decoded
          ? `${hookInspection.decoded.count} extra account(s)`
          : 'dynamic extra accounts';
        findings.push({
          id: 'transfer-hook-active',
          severity: 'high',
          title: 'Active Transfer Hook CPI on every transfer',
          detail: `Every transfer invokes hook program ${hook.programId} and requires ${countText} from ExtraAccountMetaList.`,
          mitigation:
            'Resolve extra accounts from the PDA before signing and run simulateTransaction first (compliance hooks reject non-whitelisted wallets).',
        });
        checklist.push(
          `Append ExtraAccountMetaList PDA (${hookInspection?.pdaAddress ?? 'derived PDA'}) and all resolved hook accounts to every transferChecked instruction.`
        );
      }
    } else if (hook.authority) {
      findings.push({
        id: 'transfer-hook-dormant',
        severity: 'medium',
        title: 'Dormant Transfer Hook authority can activate a hook later',
        detail: `TransferHook programId is currently null, but authority ${hook.authority} can attach an active hook program at any time.`,
        mitigation:
          'Use hook-aware transfer builders or poll the mint so a future hook activation does not break hardcoded checkout flows.',
      });
      checklist.push(
        'Use hook-aware builders even when programId is null in case the issuer enables a hook later.'
      );
    }
  }

  const transferFee = getExtension(mint, 'transferFeeConfig');
  if (transferFee) {
    const bps = transferFee.activeFee.transferFeeBasisPoints;
    if (bps > 0) {
      const pct = (bps / 100).toFixed(2);
      findings.push({
        id: 'transfer-fee-active',
        severity: 'high',
        title: `Active transfer fee (${bps} bps / ${pct}%)`,
        detail: `Recipients receive less than the gross amount sent (capped at ${transferFee.activeFee.maximumFee.toString()} base units per transfer).`,
        mitigation:
          'Use getTransferCheckedWithFeeInstruction, pass the exact computed fee, and update DEX slippage/accounting logic.',
      });
      checklist.push(
        `Compute the ${bps} bps withheld fee and call transferCheckedWithFee instead of plain transferChecked.`
      );
    } else if (transferFee.newerTransferFee.transferFeeBasisPoints > 0) {
      const nextBps = transferFee.newerTransferFee.transferFeeBasisPoints;
      const nextPct = (nextBps / 100).toFixed(2);
      findings.push({
        id: 'transfer-fee-scheduled',
        severity: 'high',
        title: `Scheduled transfer fee increase (${nextBps} bps / ${nextPct}% at epoch ${transferFee.newerTransferFee.epoch.toString()})`,
        detail: `Current fee is 0 bps, but a non-zero fee is already scheduled to activate at epoch ${transferFee.newerTransferFee.epoch.toString()}.`,
        mitigation:
          'Switch to getTransferCheckedWithFeeInstruction ahead of the activation epoch to prevent transfer reverts.',
      });
    } else if (transferFee.transferFeeConfigAuthority) {
      findings.push({
        id: 'transfer-fee-dormant',
        severity: 'medium',
        title: 'Transfer Fee set to 0 bps, but fee authority is active',
        detail: `Authority ${transferFee.transferFeeConfigAuthority} can raise transfer fees (effective after an epoch delay).`,
        mitigation:
          'Check epoch fee schedules dynamically instead of hardcoding 0 fee assumptions.',
      });
    }
  }

  const defaultState = getExtension(mint, 'defaultAccountState');
  if (defaultState?.accountState === 'frozen') {
    findings.push({
      id: 'default-frozen',
      severity: 'high',
      title: 'New token accounts default to Frozen',
      detail: 'Every newly created ATA starts frozen until the Freeze Authority thaws it.',
      mitigation: 'Users cannot transfer received tokens without issuer KYC or thaw approval.',
    });
  }

  const nonTransferable = getExtension(mint, 'nonTransferable');
  if (nonTransferable) {
    findings.push({
      id: 'non-transferable',
      severity: 'high',
      title: 'Non-Transferable soulbound mint',
      detail: 'Tokens cannot be transferred between wallets once minted.',
      mitigation: 'Disable send/swap flows in UI; only burn or close flows are valid.',
    });
  }

  if (mint.base.freezeAuthority) {
    findings.push({
      id: 'freeze-authority',
      severity: 'high',
      title: 'Freeze Authority is active',
      detail: `Authority ${mint.base.freezeAuthority} can freeze individual holder token accounts at any time.`,
      mitigation: 'Account for issuer compliance freezes in custodian or escrow workflows.',
    });
  }

  if (mint.base.mintAuthority) {
    findings.push({
      id: 'mint-authority',
      severity: 'medium',
      title: 'Mint Authority is active (uncapped supply)',
      detail: `Authority ${mint.base.mintAuthority} can mint additional supply.`,
      mitigation: 'Verify issuer supply caps or backing attestations.',
    });
  }

  const closeAuth = getExtension(mint, 'mintCloseAuthority');
  if (closeAuth?.closeAuthority) {
    findings.push({
      id: 'mint-close-authority',
      severity: 'medium',
      title: 'Mint Close Authority enabled',
      detail: `Authority ${closeAuth.closeAuthority} can close this mint account once total supply reaches zero.`,
      mitigation: 'Handle closed mint accounts cleanly if supply can drop to zero.',
    });
  }

  const scaledUi = getExtension(mint, 'scaledUiAmountConfig');
  if (scaledUi) {
    findings.push({
      id: 'scaled-ui',
      severity: 'medium',
      title: `Scaled UI Amount active (effective multiplier: ${scaledUi.effectiveMultiplier})`,
      detail: 'Raw base units do not map 1:1 to display balances when the multiplier changes from 1.',
      mitigation: 'Multiply raw balances by the effective ScaledUiAmount multiplier for UI display only; send raw amounts on-chain.',
    });
  }

  const confidentialFee = getExtension(mint, 'confidentialTransferFeeConfig');
  if (confidentialFee && (confidentialFee.authority || confidentialFee.harvestToMintEnabled)) {
    findings.push({
      id: 'confidential-transfer-fee',
      severity: 'medium',
      title: 'Confidential Transfer Fee configuration present',
      detail: `Harvest to mint enabled: ${confidentialFee.harvestToMintEnabled}. Authority: ${confidentialFee.authority ?? 'none'}.`,
      mitigation: 'Track encrypted withheld fees separately when supporting confidential transfers.',
    });
  }

  const permissionedBurn = getExtension(mint, 'permissionedBurn');
  if (permissionedBurn?.authority) {
    findings.push({
      id: 'permissioned-burn',
      severity: 'medium',
      title: 'Permissioned Burn authority active',
      detail: `Authority ${permissionedBurn.authority} is required to authorize burns on this mint.`,
      mitigation: 'Include the configured permissioned burn authority in burn workflows.',
    });
  }

  const interest = getExtension(mint, 'interestBearingConfig');
  if (interest) {
    findings.push({
      id: 'interest-bearing',
      severity: 'medium',
      title: `Interest-Bearing mint (${interest.currentRateBps} bps)`,
      detail: 'Display amount accrues interest over time while raw on-chain balance stays constant.',
      mitigation: 'Use amountToUiAmount / uiAmountToAmount RPC helpers for accurate UI balances.',
    });
  }

  const confidential = getExtension(mint, 'confidentialTransferMint');
  if (confidential) {
    findings.push({
      id: 'confidential-transfer',
      severity: confidential.autoApproveNewAccounts ? 'low' : 'medium',
      title: confidential.autoApproveNewAccounts
        ? 'Confidential Transfers enabled (auto-approve)'
        : 'Confidential Transfers require authority approval',
      detail: confidential.autoApproveNewAccounts
        ? 'Token accounts can opt into encrypted balances without manual approval.'
        : `Authority ${confidential.authority ?? 'issuer'} must approve accounts before using confidential encrypted balances.`,
      mitigation: 'Standard public transferChecked still works unless confidential mode is explicitly configured.',
    });
  }

  findings.sort((a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity]);

  const top = findings[0]?.severity ?? 'low';
  const criticalCount = findings.filter((f) => f.severity === 'critical').length;
  const highCount = findings.filter((f) => f.severity === 'high').length;
  const mediumCount = findings.filter((f) => f.severity === 'medium').length;

  const scoreLabel =
    top === 'critical'
      ? 'Critical custody or execution risk'
      : top === 'high'
        ? 'High integration constraints'
        : top === 'medium'
          ? 'Moderate authority surface'
          : 'Minimal extension risk';

  const summary =
    findings.length === 0
      ? 'No restrictive authorities or risky Token-2022 extensions detected.'
      : `${criticalCount} critical, ${highCount} high, and ${mediumCount} medium findings across ${mint.extensions.length} decoded extension(s).`;

  if (checklist.length === 0) {
    checklist.push('Standard legacy SPL Token instructions apply.');
  }

  return {
    overallLevel: top,
    scoreLabel,
    summary,
    findings,
    compatibilityChecklist: checklist,
  };
}
