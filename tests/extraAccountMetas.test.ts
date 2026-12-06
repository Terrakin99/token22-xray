import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { base64ToBytes, decodeBase58 } from '../src/core/base58.ts';
import {
  decodeExtraAccountMetaList,
  EXECUTE_DISCRIMINATOR_HEX,
} from '../src/core/extraAccountMetas.ts';
import { deriveExtraAccountMetaListPda } from '../src/core/pda.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function loadFixture(name: string) {
  const filePath = path.join(__dirname, 'fixtures', `${name}.json`);
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

describe('PDA derivation and ExtraAccountMetaList decoder', () => {
  it('derives BUIDL ExtraAccountMetaList PDA matching on-chain Mainnet address', async () => {
    const buidlMint = 'GyWgeqpy5GueU2YbkE8xqUeVEokCMMCEeUrfbtMw6phr';
    const hookProg = 'FsE8mCJyvgMzqJbfHbJQm3iuf3cRZC6n2vZi1Q8rQCy2';
    const derived = await deriveExtraAccountMetaListPda(buidlMint, hookProg);

    expect(derived.address).toBe('GvEzD8fUqm65Bdzra3wS4w5KiA8sDpgiku9pNmRopajq');
    expect(derived.bump).toBe(253);
  });

  it('decodes BUIDL live ExtraAccountMetaList (9 entries) and resolves static/deterministic PDAs', async () => {
    const f = loadFixture('buidl_extra_metas');
    const buidlMint = 'GyWgeqpy5GueU2YbkE8xqUeVEokCMMCEeUrfbtMw6phr';
    const hookProg = 'FsE8mCJyvgMzqJbfHbJQm3iuf3cRZC6n2vZi1Q8rQCy2';

    const decoded = await decodeExtraAccountMetaList(
      base64ToBytes(f.base64),
      buidlMint,
      hookProg,
      f.address,
      253
    );

    expect(decoded.discriminatorHex).toBe(EXECUTE_DISCRIMINATOR_HEX);
    expect(decoded.discriminatorValid).toBe(true);
    expect(decoded.count).toBe(9);
    expect(decoded.entries.length).toBe(9);

    // Entry 0: Hook PDA with seed AccountKey(1 = mint), writable
    expect(decoded.entries[0].kind).toBe('hook-pda');
    expect(decoded.entries[0].isWritable).toBe(true);
    expect(decoded.entries[0].isSigner).toBe(false);
    expect(decoded.entries[0].resolvedAddress).not.toBeNull();

    // Entry 1: Static Pubkey GZsnjqT3c5zbHqsctrJ4EG4rbEfo7ZXyyUG7aDJNmxfA
    expect(decoded.entries[1].kind).toBe('static-pubkey');
    expect(decoded.entries[1].staticPubkey).toBe('GZsnjqT3c5zbHqsctrJ4EG4rbEfo7ZXyyUG7aDJNmxfA');
    expect(decoded.entries[1].resolvedAddress).toBe('GZsnjqT3c5zbHqsctrJ4EG4rbEfo7ZXyyUG7aDJNmxfA');

    // Entry 2: External PDA owned by account #6 (entry #1 = GZsnjqT3c5zbHqsctrJ4EG4rbEfo7ZXyyUG7aDJNmxfA)
    expect(decoded.entries[2].kind).toBe('external-pda');
    expect(decoded.entries[2].pdaProgramIndex).toBe(6);
    expect(decoded.entries[2].pdaProgramId).toBe('GZsnjqT3c5zbHqsctrJ4EG4rbEfo7ZXyyUG7aDJNmxfA');
    expect(decoded.entries[2].resolvedAddress).not.toBeNull();

    // Entries 3 & 4: External PDAs reading SPL Token Account owner pubkeys from source (#0) and destination (#2)
    expect(decoded.entries[3].kind).toBe('external-pda');
    expect(decoded.entries[3].ruleSummary).toContain('SPL Token Account owner pubkey');
    expect(decoded.entries[4].kind).toBe('external-pda');
    expect(decoded.entries[4].ruleSummary).toContain('#2 (destinationTokenAccount)');

    // Entries 5 & 6: PubkeyData from extra[3] (#8) and extra[4] (#9) at offset 8..40
    expect(decoded.entries[5].kind).toBe('pubkey-from-data');
    expect(decoded.entries[5].pubkeyData?.kind).toBe('accountData');
    expect(decoded.entries[5].ruleSummary).toBe('#8 (extra[3]).data[8..40]');
    expect(decoded.entries[6].kind).toBe('pubkey-from-data');
    expect(decoded.entries[6].ruleSummary).toBe('#9 (extra[4]).data[8..40]');
  });

  it('decodes synthetic Seed::Literal, Seed::InstructionData, and PubkeyData::InstructionData', async () => {
    const bytes = new Uint8Array(16 + 2 * 35);
    const view = new DataView(bytes.buffer);
    // Execute discriminator
    for (let i = 0; i < 8; i++) {
      bytes[i] = Number.parseInt(EXECUTE_DISCRIMINATOR_HEX.slice(i * 2, i * 2 + 2), 16);
    }
    view.setUint32(8, 74, true);
    view.setUint32(12, 2, true);

    // Entry 0: discriminator 1 (Hook PDA), Literal("vault") + AccountKey(1)
    let off = 16;
    bytes[off] = 1;
    bytes[off + 1] = 1; // Seed::Literal
    bytes[off + 2] = 5;
    bytes.set(new TextEncoder().encode('vault'), off + 3);
    bytes[off + 8] = 3; // Seed::AccountKey
    bytes[off + 9] = 1; // mint
    bytes[off + 34] = 1; // writable

    // Entry 1: discriminator 2 (PubkeyData::InstructionData at index 8)
    off += 35;
    bytes[off] = 2;
    bytes[off + 1] = 1; // InstructionData
    bytes[off + 2] = 8;

    const mint = 'GyWgeqpy5GueU2YbkE8xqUeVEokCMMCEeUrfbtMw6phr';
    const hook = 'FsE8mCJyvgMzqJbfHbJQm3iuf3cRZC6n2vZi1Q8rQCy2';
    const decoded = await decodeExtraAccountMetaList(bytes, mint, hook, hook, 255);

    expect(decoded.entries[0].resolvedAddress).not.toBeNull();
    expect(decodeBase58(decoded.entries[0].resolvedAddress!).length).toBe(32);
    expect(decoded.entries[0].ruleSummary).toContain('"vault"');
    expect(decoded.entries[1].ruleSummary).toContain('ixData[8..40]');
  });
});
