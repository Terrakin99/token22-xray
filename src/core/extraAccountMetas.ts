import { bytesToHex, decodeBase58, decodePubkey, decodeUtf8, encodeBase58 } from './base58.ts';
import { findProgramAddress } from './pda.ts';

/** spl-transfer-hook-interface::ExecuteInstruction discriminator */
export const EXECUTE_DISCRIMINATOR_HEX = '692565c54bfb661a';

const FIXED_TRANSFER_ACCOUNTS: Record<number, string> = {
  0: 'sourceTokenAccount',
  1: 'mint',
  2: 'destinationTokenAccount',
  3: 'ownerAuthority',
  4: 'extraAccountMetaListPda',
};

export type ParsedSeed =
  | { kind: 'literal'; bytesHex: string; ascii: string | null }
  | { kind: 'instructionData'; index: number; length: number }
  | { kind: 'accountKey'; index: number; roleLabel: string }
  | {
      kind: 'accountData';
      accountIndex: number;
      accountLabel: string;
      dataIndex: number;
      length: number;
      note: string | null;
    };

export type ParsedPubkeyData =
  | { kind: 'instructionData'; index: number }
  | {
      kind: 'accountData';
      accountIndex: number;
      accountLabel: string;
      dataIndex: number;
      note: string | null;
    };

export interface DecodedExtraAccountMeta {
  index: number;
  txAccountIndex: number;
  discriminator: number;
  kind: 'static-pubkey' | 'hook-pda' | 'external-pda' | 'pubkey-from-data' | 'uninitialized';
  kindLabel: string;
  isSigner: boolean;
  isWritable: boolean;
  staticPubkey: string | null;
  pdaProgramIndex: number | null;
  pdaProgramId: string | null;
  seeds: ParsedSeed[];
  pubkeyData: ParsedPubkeyData | null;
  resolvedAddress: string | null;
  resolvedBump: number | null;
  ruleSummary: string;
}

export interface DecodedExtraAccountMetaList {
  pdaAddress: string;
  pdaBump: number;
  hookProgramId: string;
  mintAddress: string;
  discriminatorHex: string;
  discriminatorValid: boolean;
  tlvLength: number;
  count: number;
  entries: DecodedExtraAccountMeta[];
}

function describeAccountIndex(index: number): string {
  if (FIXED_TRANSFER_ACCOUNTS[index]) {
    return `#${index} (${FIXED_TRANSFER_ACCOUNTS[index]})`;
  }
  return `#${index} (extra[${index - 5}])`;
}

function printableAscii(bytes: Uint8Array): string | null {
  if (bytes.length === 0) return null;
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] < 0x20 || bytes[i] > 0x7e) return null;
  }
  return decodeUtf8(bytes);
}

function annotateAccountDataSlice(accountIndex: number, dataIndex: number, length: number): string | null {
  if ((accountIndex === 0 || accountIndex === 2) && dataIndex === 32 && length === 32) {
    return 'SPL Token Account owner pubkey (bytes 32..64)';
  }
  if ((accountIndex === 0 || accountIndex === 2) && dataIndex === 0 && length === 32) {
    return 'SPL Token Account mint pubkey (bytes 0..32)';
  }
  return null;
}

function parseSeedsFromConfig(config: Uint8Array): ParsedSeed[] {
  const seeds: ParsedSeed[] = [];
  let cursor = 0;
  while (cursor < config.length) {
    const tag = config[cursor];
    if (tag === 0) break;

    if (tag === 1) {
      const len = config[cursor + 1] ?? 0;
      const slice = config.subarray(cursor + 2, cursor + 2 + len);
      seeds.push({
        kind: 'literal',
        bytesHex: bytesToHex(slice),
        ascii: printableAscii(slice),
      });
      cursor += 2 + len;
    } else if (tag === 2) {
      seeds.push({
        kind: 'instructionData',
        index: config[cursor + 1] ?? 0,
        length: config[cursor + 2] ?? 0,
      });
      cursor += 3;
    } else if (tag === 3) {
      const index = config[cursor + 1] ?? 0;
      seeds.push({
        kind: 'accountKey',
        index,
        roleLabel: describeAccountIndex(index),
      });
      cursor += 2;
    } else if (tag === 4) {
      const accountIndex = config[cursor + 1] ?? 0;
      const dataIndex = config[cursor + 2] ?? 0;
      const length = config[cursor + 3] ?? 0;
      seeds.push({
        kind: 'accountData',
        accountIndex,
        accountLabel: describeAccountIndex(accountIndex),
        dataIndex,
        length,
        note: annotateAccountDataSlice(accountIndex, dataIndex, length),
      });
      cursor += 4;
    } else {
      break;
    }
  }
  return seeds;
}

function parsePubkeyDataConfig(config: Uint8Array): ParsedPubkeyData | null {
  const tag = config[0];
  if (tag === 1) {
    return { kind: 'instructionData', index: config[1] ?? 0 };
  }
  if (tag === 2) {
    const accountIndex = config[1] ?? 0;
    const dataIndex = config[2] ?? 0;
    return {
      kind: 'accountData',
      accountIndex,
      accountLabel: describeAccountIndex(accountIndex),
      dataIndex,
      note: annotateAccountDataSlice(accountIndex, dataIndex, 32),
    };
  }
  return null;
}

function formatSeedSummary(seed: ParsedSeed): string {
  switch (seed.kind) {
    case 'literal':
      return seed.ascii ? `"${seed.ascii}"` : `0x${seed.bytesHex}`;
    case 'instructionData':
      return `ixData[${seed.index}..${seed.index + seed.length}]`;
    case 'accountKey':
      return `key(${seed.roleLabel})`;
    case 'accountData':
      return seed.note
        ? `${seed.accountLabel}.data[${seed.dataIndex}..${seed.dataIndex + seed.length}] (${seed.note})`
        : `${seed.accountLabel}.data[${seed.dataIndex}..${seed.dataIndex + seed.length}]`;
  }
}

export async function decodeExtraAccountMetaList(
  bytes: Uint8Array,
  mintAddress: string,
  hookProgramId: string,
  pdaAddress: string,
  pdaBump: number
): Promise<DecodedExtraAccountMetaList> {
  if (bytes.length < 16) {
    throw new Error(`ExtraAccountMetaList account too small (${bytes.length} bytes).`);
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const discriminatorHex = bytesToHex(bytes.subarray(0, 8));
  const discriminatorValid = discriminatorHex === EXECUTE_DISCRIMINATOR_HEX;
  const tlvLength = view.getUint32(8, true);
  const count = view.getUint32(12, true);

  // Known static keys indexed by transaction account slot (0..4 are fixed TransferHook accounts)
  const knownKeys = new Map<number, string>([
    [1, mintAddress],
    [4, pdaAddress],
  ]);

  const entries: DecodedExtraAccountMeta[] = [];

  for (let i = 0; i < count; i++) {
    const offset = 16 + i * 35;
    if (offset + 35 > bytes.length) {
      throw new Error(`Truncated ExtraAccountMeta entry #${i} at offset ${offset}.`);
    }

    const discriminator = bytes[offset];
    const addressConfig = bytes.subarray(offset + 1, offset + 33);
    const isSigner = bytes[offset + 33] !== 0;
    const isWritable = bytes[offset + 34] !== 0;
    const txAccountIndex = 5 + i;

    let kind: DecodedExtraAccountMeta['kind'] = 'uninitialized';
    let kindLabel = 'Uninitialized';
    let staticPubkey: string | null = null;
    let pdaProgramIndex: number | null = null;
    let pdaProgramId: string | null = null;
    let seeds: ParsedSeed[] = [];
    let pubkeyData: ParsedPubkeyData | null = null;
    let resolvedAddress: string | null = null;
    let resolvedBump: number | null = null;
    let ruleSummary = '';

    if (discriminator === 0) {
      kind = 'static-pubkey';
      kindLabel = 'Static Pubkey';
      staticPubkey = decodePubkey(addressConfig, 0);
      resolvedAddress = staticPubkey;
      knownKeys.set(txAccountIndex, staticPubkey);
      ruleSummary = `Fixed account ${staticPubkey}`;
    } else if (discriminator === 1 || discriminator >= 128) {
      const isExternal = discriminator >= 128;
      kind = isExternal ? 'external-pda' : 'hook-pda';
      pdaProgramIndex = isExternal ? discriminator - 128 : null;
      pdaProgramId = isExternal
        ? knownKeys.get(pdaProgramIndex!) ?? null
        : hookProgramId;
      kindLabel = isExternal
        ? `External PDA (program at ${describeAccountIndex(pdaProgramIndex!)})`
        : 'Hook Program PDA';
      seeds = parseSeedsFromConfig(addressConfig);

      // Attempt deterministic PDA resolution if all seeds and the program ID are static/known
      if (pdaProgramId && seeds.length > 0) {
        const seedBuffers: Uint8Array[] = [];
        let allKnown = true;
        for (const seed of seeds) {
          if (seed.kind === 'literal') {
            const raw = new Uint8Array(seed.bytesHex.length / 2);
            for (let b = 0; b < raw.length; b++) {
              raw[b] = Number.parseInt(seed.bytesHex.slice(b * 2, b * 2 + 2), 16);
            }
            seedBuffers.push(raw);
          } else if (seed.kind === 'accountKey' && knownKeys.has(seed.index)) {
            const addr = knownKeys.get(seed.index)!;
            seedBuffers.push(decodeBase58(addr));
          } else {
            allKnown = false;
            break;
          }
        }
        if (allKnown) {
          const derived = await findProgramAddress(seedBuffers, pdaProgramId);
          resolvedAddress = derived.address;
          resolvedBump = derived.bump;
          knownKeys.set(txAccountIndex, derived.address);
        }
      }

      const seedText = seeds.map(formatSeedSummary).join(' + ');
      ruleSummary = `PDA(${seedText || 'empty'})`;
    } else if (discriminator === 2) {
      kind = 'pubkey-from-data';
      kindLabel = 'Pubkey From Data';
      pubkeyData = parsePubkeyDataConfig(addressConfig);
      if (pubkeyData?.kind === 'instructionData') {
        ruleSummary = `32-byte pubkey at ixData[${pubkeyData.index}..${pubkeyData.index + 32}]`;
      } else if (pubkeyData?.kind === 'accountData') {
        ruleSummary = pubkeyData.note
          ? `${pubkeyData.accountLabel}.data[${pubkeyData.dataIndex}..${pubkeyData.dataIndex + 32}] (${pubkeyData.note})`
          : `${pubkeyData.accountLabel}.data[${pubkeyData.dataIndex}..${pubkeyData.dataIndex + 32}]`;
      } else {
        ruleSummary = `Unparsed PubkeyData (${encodeBase58(addressConfig)})`;
      }
    }

    entries.push({
      index: i,
      txAccountIndex,
      discriminator,
      kind,
      kindLabel,
      isSigner,
      isWritable,
      staticPubkey,
      pdaProgramIndex,
      pdaProgramId,
      seeds,
      pubkeyData,
      resolvedAddress,
      resolvedBump,
      ruleSummary,
    });
  }

  return {
    pdaAddress,
    pdaBump,
    hookProgramId,
    mintAddress,
    discriminatorHex,
    discriminatorValid,
    tlvLength,
    count,
    entries,
  };
}
