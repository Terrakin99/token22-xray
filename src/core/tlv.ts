import {
  bytesToHex,
  decodeOptionalPubkey,
  decodePubkey,
  decodeUtf8,
  isZeroBytes,
} from './base58.ts';
import { LEGACY_TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID } from './rpc.ts';

export type ProgramKind = 'token-2022' | 'legacy-spl' | 'unknown';

export interface BaseMintData {
  mintAuthority: string | null;
  supply: bigint;
  decimals: number;
  isInitialized: boolean;
  freezeAuthority: string | null;
}

export interface TransferFeeEpochConfig {
  epoch: bigint;
  maximumFee: bigint;
  transferFeeBasisPoints: number;
}

export interface TransferFeeConfigData {
  transferFeeConfigAuthority: string | null;
  withdrawWithheldAuthority: string | null;
  withheldAmount: bigint;
  olderTransferFee: TransferFeeEpochConfig;
  newerTransferFee: TransferFeeEpochConfig;
  activeFee: TransferFeeEpochConfig;
}

export interface TransferHookData {
  authority: string | null;
  programId: string | null;
}

export interface PermanentDelegateData {
  delegate: string | null;
}

export interface MintCloseAuthorityData {
  closeAuthority: string | null;
}

export interface DefaultAccountStateData {
  stateCode: number;
  accountState: 'uninitialized' | 'initialized' | 'frozen';
}

export interface InterestBearingConfigData {
  rateAuthority: string | null;
  initializationTimestamp: bigint;
  preUpdateAverageRateBps: number;
  lastUpdateTimestamp: bigint;
  currentRateBps: number;
}

export interface ConfidentialTransferMintData {
  authority: string | null;
  autoApproveNewAccounts: boolean;
  auditorElgamalPubkeyHex: string | null;
}

export interface ConfidentialTransferFeeConfigData {
  authority: string | null;
  withdrawWithheldAuthorityElgamalPubkeyHex: string | null;
  harvestToMintEnabled: boolean;
  withheldAmountHex: string;
}

export interface MetadataPointerData {
  authority: string | null;
  metadataAddress: string | null;
}

export interface TokenMetadataData {
  updateAuthority: string | null;
  mint: string;
  name: string;
  symbol: string;
  uri: string;
  additionalMetadata: Array<[string, string]>;
}

export interface GroupPointerData {
  authority: string | null;
  groupAddress: string | null;
}

export interface GroupMemberPointerData {
  authority: string | null;
  memberAddress: string | null;
}

export interface ScaledUiAmountData {
  authority: string | null;
  multiplier: number;
  newMultiplierEffectiveTimestamp: bigint;
  newMultiplier: number;
  effectiveMultiplier: number;
}

export interface PausableData {
  authority: string | null;
  paused: boolean;
}

export interface ConfidentialMintBurnData {
  confidentialSupplyHex: string;
  decryptableSupplyHex: string;
  supplyElgamalPubkeyHex: string | null;
  pendingBurnHex: string;
}

export interface PermissionedBurnData {
  authority: string | null;
}

export type DecodedExtensionPayload =
  | { kind: 'transferFeeConfig'; data: TransferFeeConfigData }
  | { kind: 'mintCloseAuthority'; data: MintCloseAuthorityData }
  | { kind: 'confidentialTransferMint'; data: ConfidentialTransferMintData }
  | { kind: 'defaultAccountState'; data: DefaultAccountStateData }
  | { kind: 'nonTransferable'; data: { enabled: true } }
  | { kind: 'interestBearingConfig'; data: InterestBearingConfigData }
  | { kind: 'permanentDelegate'; data: PermanentDelegateData }
  | { kind: 'transferHook'; data: TransferHookData }
  | { kind: 'confidentialTransferFeeConfig'; data: ConfidentialTransferFeeConfigData }
  | { kind: 'metadataPointer'; data: MetadataPointerData }
  | { kind: 'tokenMetadata'; data: TokenMetadataData }
  | { kind: 'groupPointer'; data: GroupPointerData }
  | { kind: 'groupMemberPointer'; data: GroupMemberPointerData }
  | { kind: 'confidentialMintBurn'; data: ConfidentialMintBurnData }
  | { kind: 'scaledUiAmountConfig'; data: ScaledUiAmountData }
  | { kind: 'pausableConfig'; data: PausableData }
  | { kind: 'permissionedBurn'; data: PermissionedBurnData }
  | { kind: 'unknown'; data: { note: string } };

export interface DecodedExtension {
  typeId: number;
  name: string;
  byteOffset: number;
  headerLength: number;
  valueLength: number;
  totalLength: number;
  rawHex: string;
  payload: DecodedExtensionPayload;
}

export interface DecodedMint {
  address: string;
  owner: string;
  programKind: ProgramKind;
  byteLength: number;
  accountType: number | null;
  base: BaseMintData;
  extensions: DecodedExtension[];
  currentEpoch: number | null;
}

const EXTENSION_NAMES: Record<number, string> = {
  0: 'Uninitialized',
  1: 'TransferFeeConfig',
  2: 'TransferFeeAmount',
  3: 'MintCloseAuthority',
  4: 'ConfidentialTransferMint',
  5: 'ConfidentialTransferAccount',
  6: 'DefaultAccountState',
  7: 'ImmutableOwner',
  8: 'MemoTransfer',
  9: 'NonTransferable',
  10: 'InterestBearingConfig',
  11: 'CpiGuard',
  12: 'PermanentDelegate',
  13: 'NonTransferableAccount',
  14: 'TransferHook',
  15: 'TransferHookAccount',
  16: 'ConfidentialTransferFeeConfig',
  17: 'ConfidentialTransferFeeAmount',
  18: 'MetadataPointer',
  19: 'TokenMetadata',
  20: 'GroupPointer',
  21: 'TokenGroup',
  22: 'GroupMemberPointer',
  23: 'TokenGroupMember',
  24: 'ConfidentialMintBurn',
  25: 'ScaledUiAmountConfig',
  26: 'PausableConfig',
  27: 'PausableAccount',
  28: 'PermissionedBurn',
};

function readCOptionPubkey(view: DataView, bytes: Uint8Array, offset: number): string | null {
  const tag = view.getUint32(offset, true);
  if (tag === 0) return null;
  return decodePubkey(bytes, offset + 4);
}

function readBorshString(
  view: DataView,
  bytes: Uint8Array,
  offset: number
): { value: string; nextOffset: number } {
  if (offset + 4 > bytes.length) {
    throw new Error(`Truncated Borsh string length at ${offset}.`);
  }
  const len = view.getUint32(offset, true);
  const start = offset + 4;
  const end = start + len;
  if (end > bytes.length) {
    throw new Error(`Truncated Borsh string payload (${len} bytes) at ${offset}.`);
  }
  return {
    value: decodeUtf8(bytes.subarray(start, end)),
    nextOffset: end,
  };
}

function decodeBaseMint(bytes: Uint8Array): BaseMintData {
  if (bytes.length < 82) {
    throw new Error(`Account data too small for SPL Mint (${bytes.length} bytes, need >= 82).`);
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const mintAuthority = readCOptionPubkey(view, bytes, 0);
  const supply = view.getBigUint64(36, true);
  const decimals = bytes[44];
  const isInitialized = bytes[45] !== 0;
  const freezeAuthority = readCOptionPubkey(view, bytes, 46);

  return {
    mintAuthority,
    supply,
    decimals,
    isInitialized,
    freezeAuthority,
  };
}

function decodeTransferFeeEpoch(view: DataView, offset: number): TransferFeeEpochConfig {
  return {
    epoch: view.getBigUint64(offset, true),
    maximumFee: view.getBigUint64(offset + 8, true),
    transferFeeBasisPoints: view.getUint16(offset + 16, true),
  };
}

function decodeExtensionPayload(
  typeId: number,
  slice: Uint8Array,
  currentEpoch: number | null
): DecodedExtensionPayload {
  const view = new DataView(slice.buffer, slice.byteOffset, slice.byteLength);

  switch (typeId) {
    case 1: {
      // TransferFeeConfig (108 bytes)
      const transferFeeConfigAuthority = decodeOptionalPubkey(slice, 0);
      const withdrawWithheldAuthority = decodeOptionalPubkey(slice, 32);
      const withheldAmount = view.getBigUint64(64, true);
      const olderTransferFee = decodeTransferFeeEpoch(view, 72);
      const newerTransferFee = decodeTransferFeeEpoch(view, 90);
      const activeFee =
        currentEpoch !== null
          ? BigInt(currentEpoch) >= newerTransferFee.epoch
            ? newerTransferFee
            : olderTransferFee
          : newerTransferFee.epoch <= olderTransferFee.epoch
            ? newerTransferFee
            : olderTransferFee;
      return {
        kind: 'transferFeeConfig',
        data: {
          transferFeeConfigAuthority,
          withdrawWithheldAuthority,
          withheldAmount,
          olderTransferFee,
          newerTransferFee,
          activeFee,
        },
      };
    }

    case 3:
      return {
        kind: 'mintCloseAuthority',
        data: { closeAuthority: decodeOptionalPubkey(slice, 0) },
      };

    case 4: {
      const authority = decodeOptionalPubkey(slice, 0);
      const autoApproveNewAccounts = slice[32] !== 0;
      const auditorElgamalPubkeyHex = isZeroBytes(slice, 33, 32)
        ? null
        : bytesToHex(slice.subarray(33, 65));
      return {
        kind: 'confidentialTransferMint',
        data: { authority, autoApproveNewAccounts, auditorElgamalPubkeyHex },
      };
    }

    case 6: {
      const stateCode = slice[0] ?? 0;
      const accountState =
        stateCode === 1 ? 'initialized' : stateCode === 2 ? 'frozen' : 'uninitialized';
      return {
        kind: 'defaultAccountState',
        data: { stateCode, accountState },
      };
    }

    case 9:
      return { kind: 'nonTransferable', data: { enabled: true } };

    case 10: {
      const rateAuthority = decodeOptionalPubkey(slice, 0);
      const initializationTimestamp = view.getBigInt64(32, true);
      const preUpdateAverageRateBps = view.getInt16(40, true);
      const lastUpdateTimestamp = view.getBigInt64(42, true);
      const currentRateBps = view.getInt16(50, true);
      return {
        kind: 'interestBearingConfig',
        data: {
          rateAuthority,
          initializationTimestamp,
          preUpdateAverageRateBps,
          lastUpdateTimestamp,
          currentRateBps,
        },
      };
    }

    case 12:
      return {
        kind: 'permanentDelegate',
        data: { delegate: decodeOptionalPubkey(slice, 0) },
      };

    case 14:
      return {
        kind: 'transferHook',
        data: {
          authority: decodeOptionalPubkey(slice, 0),
          programId: decodeOptionalPubkey(slice, 32),
        },
      };

    case 16: {
      const authority = decodeOptionalPubkey(slice, 0);
      const withdrawWithheldAuthorityElgamalPubkeyHex = isZeroBytes(slice, 32, 32)
        ? null
        : bytesToHex(slice.subarray(32, 64));
      const harvestToMintEnabled = slice[64] !== 0;
      const withheldAmountHex = bytesToHex(slice.subarray(65, 129));
      return {
        kind: 'confidentialTransferFeeConfig',
        data: {
          authority,
          withdrawWithheldAuthorityElgamalPubkeyHex,
          harvestToMintEnabled,
          withheldAmountHex,
        },
      };
    }

    case 18:
      return {
        kind: 'metadataPointer',
        data: {
          authority: decodeOptionalPubkey(slice, 0),
          metadataAddress: decodeOptionalPubkey(slice, 32),
        },
      };

    case 19: {
      const updateAuthority = decodeOptionalPubkey(slice, 0);
      const mint = decodePubkey(slice, 32);
      const nameRes = readBorshString(view, slice, 64);
      const symbolRes = readBorshString(view, slice, nameRes.nextOffset);
      const uriRes = readBorshString(view, slice, symbolRes.nextOffset);

      const additionalMetadata: Array<[string, string]> = [];
      let cursor = uriRes.nextOffset;
      if (cursor + 4 <= slice.length) {
        const pairCount = view.getUint32(cursor, true);
        cursor += 4;
        for (let i = 0; i < pairCount && cursor + 4 <= slice.length; i++) {
          const keyRes = readBorshString(view, slice, cursor);
          const valRes = readBorshString(view, slice, keyRes.nextOffset);
          additionalMetadata.push([keyRes.value, valRes.value]);
          cursor = valRes.nextOffset;
        }
      }

      return {
        kind: 'tokenMetadata',
        data: {
          updateAuthority,
          mint,
          name: nameRes.value,
          symbol: symbolRes.value,
          uri: uriRes.value,
          additionalMetadata,
        },
      };
    }

    case 20:
      return {
        kind: 'groupPointer',
        data: {
          authority: decodeOptionalPubkey(slice, 0),
          groupAddress: decodeOptionalPubkey(slice, 32),
        },
      };

    case 22:
      return {
        kind: 'groupMemberPointer',
        data: {
          authority: decodeOptionalPubkey(slice, 0),
          memberAddress: decodeOptionalPubkey(slice, 32),
        },
      };

    case 24: {
      // ConfidentialMintBurn (196 bytes):
      // confidential_supply (64B) | decryptable_supply (36B) | supply_elgamal_pubkey (32B) | pending_burn (64B)
      const confidentialSupplyHex = slice.length >= 64 ? bytesToHex(slice.subarray(0, 64)) : bytesToHex(slice);
      const decryptableSupplyHex = slice.length >= 100 ? bytesToHex(slice.subarray(64, 100)) : '';
      const supplyElgamalPubkeyHex =
        slice.length >= 132 && !isZeroBytes(slice, 100, 32)
          ? bytesToHex(slice.subarray(100, 132))
          : null;
      const pendingBurnHex = slice.length >= 196 ? bytesToHex(slice.subarray(132, 196)) : '';
      return {
        kind: 'confidentialMintBurn',
        data: {
          confidentialSupplyHex,
          decryptableSupplyHex,
          supplyElgamalPubkeyHex,
          pendingBurnHex,
        },
      };
    }

    case 25: {
      const authority = decodeOptionalPubkey(slice, 0);
      const multiplier = view.getFloat64(32, true);
      const newMultiplierEffectiveTimestamp = view.getBigInt64(40, true);
      const newMultiplier = view.getFloat64(48, true);
      const nowSec = BigInt(Math.floor(Date.now() / 1000));
      const effectiveMultiplier =
        newMultiplierEffectiveTimestamp > 0n && nowSec >= newMultiplierEffectiveTimestamp
          ? newMultiplier
          : multiplier;
      return {
        kind: 'scaledUiAmountConfig',
        data: {
          authority,
          multiplier,
          newMultiplierEffectiveTimestamp,
          newMultiplier,
          effectiveMultiplier,
        },
      };
    }

    case 26: {
      const authority = decodeOptionalPubkey(slice, 0);
      const paused = slice[32] !== 0;
      return {
        kind: 'pausableConfig',
        data: { authority, paused },
      };
    }

    case 28: {
      // PermissionedBurn (32 bytes): OptionalNonZeroPubkey authority
      return {
        kind: 'permissionedBurn',
        data: { authority: slice.length >= 32 ? decodeOptionalPubkey(slice, 0) : null },
      };
    }

    default:
      return {
        kind: 'unknown',
        data: { note: `Unrecognized TLV extension type ${typeId}` },
      };
  }
}

export function decodeMintAccount(
  address: string,
  owner: string,
  data: Uint8Array,
  currentEpoch: number | null = null
): DecodedMint {
  const programKind: ProgramKind =
    owner === TOKEN_2022_PROGRAM_ID
      ? 'token-2022'
      : owner === LEGACY_TOKEN_PROGRAM_ID
        ? 'legacy-spl'
        : 'unknown';

  if (programKind === 'unknown') {
    throw new Error(
      `Account ${address} is owned by ${owner}, not a Solana SPL Token program.`
    );
  }

  const base = decodeBaseMint(data);
  if (!base.isInitialized) {
    throw new Error(`Mint ${address} is not initialized.`);
  }

  const extensions: DecodedExtension[] = [];
  let accountType: number | null = null;

  if (programKind === 'token-2022' && data.length > 165) {
    accountType = data[165];
    if (accountType !== 1) {
      throw new Error(
        `Account ${address} has Token-2022 account type ${accountType} (expected 1 = Mint).`
      );
    }

    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    let offset = 166;
    while (offset + 4 <= data.length) {
      const typeId = view.getUint16(offset, true);
      const valueLength = view.getUint16(offset + 2, true);
      if (typeId === 0) break;

      const valueStart = offset + 4;
      const valueEnd = valueStart + valueLength;
      if (valueEnd > data.length) {
        throw new Error(
          `Corrupt TLV entry (type ${typeId}, length ${valueLength}) at offset ${offset}.`
        );
      }

      const slice = data.subarray(valueStart, valueEnd);
      const payload = decodeExtensionPayload(typeId, slice, currentEpoch);
      extensions.push({
        typeId,
        name: EXTENSION_NAMES[typeId] ?? `Extension#${typeId}`,
        byteOffset: offset,
        headerLength: 4,
        valueLength,
        totalLength: 4 + valueLength,
        rawHex: bytesToHex(slice),
        payload,
      });

      offset = valueEnd;
    }
  }

  return {
    address,
    owner,
    programKind,
    byteLength: data.length,
    accountType,
    base,
    extensions,
    currentEpoch,
  };
}

export function formatTokenAmount(raw: bigint, decimals: number): string {
  if (decimals === 0) return raw.toLocaleString('en-US');
  const divisor = 10n ** BigInt(decimals);
  const whole = raw / divisor;
  const frac = raw % divisor;
  const wholeStr = whole.toLocaleString('en-US');
  if (frac === 0n) return wholeStr;
  const fracStr = frac.toString().padStart(decimals, '0').replace(/0+$/, '');
  return `${wholeStr}.${fracStr}`;
}

export type ExtensionDataMap = {
  [P in DecodedExtensionPayload as P['kind']]: P['data'];
};

export function getExtension<K extends keyof ExtensionDataMap>(
  mint: DecodedMint,
  kind: K
): ExtensionDataMap[K] | null {
  const found = mint.extensions.find((ext) => ext.payload.kind === kind);
  if (!found) return null;
  return found.payload.data as ExtensionDataMap[K];
}
