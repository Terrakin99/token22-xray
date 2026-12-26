import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { base64ToBytes } from '../src/core/base58.ts';
import { generateSolanaKitCode } from '../src/core/codegen.ts';
import { decodeExtraAccountMetaList } from '../src/core/extraAccountMetas.ts';
import { analyzeRisks } from '../src/core/risks.ts';
import { decodeMintAccount } from '../src/core/tlv.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function loadFixture(name: string) {
  const filePath = path.join(__dirname, 'fixtures', `${name}.json`);
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

describe('Risk Scorecard and @solana/kit Code Generator', () => {
  it('flags Permanent Delegate, Freeze Authority, and Dormant Transfer Hook on USDG', () => {
    const f = loadFixture('usdg');
    const mint = decodeMintAccount(f.address, f.owner, base64ToBytes(f.base64), f.epoch);
    const report = analyzeRisks(mint, null);
    const ids = report.findings.map((item) => item.id);

    expect(report.overallLevel).toBe('critical');
    expect(ids).toContain('permanent-delegate');
    expect(ids).toContain('freeze-authority');
    expect(ids).toContain('transfer-hook-dormant');
  });

  it('wires BUIDL active Transfer Hook and ExtraAccountMetaList accounts into @solana/kit codegen', async () => {
    const buidl = loadFixture('buidl');
    const metas = loadFixture('buidl_extra_metas');
    const mint = decodeMintAccount(buidl.address, buidl.owner, base64ToBytes(buidl.base64), buidl.epoch);
    const decodedMetas = await decodeExtraAccountMetaList(
      base64ToBytes(metas.base64),
      buidl.address,
      'FsE8mCJyvgMzqJbfHbJQm3iuf3cRZC6n2vZi1Q8rQCy2',
      metas.address,
      253
    );

    const hookInspection = {
      pdaAddress: metas.address,
      pdaBump: 253,
      hookProgramId: 'FsE8mCJyvgMzqJbfHbJQm3iuf3cRZC6n2vZi1Q8rQCy2',
      status: 'resolved' as const,
      decoded: decodedMetas,
    };

    const report = analyzeRisks(mint, hookInspection);
    expect(report.findings.some((item) => item.id === 'transfer-hook-active')).toBe(true);

    const code = generateSolanaKitCode(mint, hookInspection, 'mainnet', 'https://solana-rpc.publicnode.com');
    expect(code.transferCode).toContain('FsE8mCJyvgMzqJbfHbJQm3iuf3cRZC6n2vZi1Q8rQCy2');
    expect(code.transferCode).toContain('GvEzD8fUqm65Bdzra3wS4w5KiA8sDpgiku9pNmRopajq');
    expect(code.transferCode).toContain('GZsnjqT3c5zbHqsctrJ4EG4rbEfo7ZXyyUG7aDJNmxfA');
    expect(code.transferCode).toContain('simulateTransaction');
  });

  it('generates getTransferCheckedWithFeeInstruction for BERN', () => {
    const f = loadFixture('bern');
    const mint = decodeMintAccount(f.address, f.owner, base64ToBytes(f.base64), f.epoch);
    const code = generateSolanaKitCode(mint, null, 'mainnet', 'https://solana-rpc.publicnode.com');

    expect(code.transferCode).toContain('getTransferCheckedWithFeeInstruction');
    expect(code.transferCode).toContain('FEE_BASIS_POINTS = 269n');
  });

  it('generates legacy @solana-program/token transfer and inspect code for USDC without extensions', () => {
    const f = loadFixture('usdc_legacy');
    const mint = decodeMintAccount(f.address, f.owner, base64ToBytes(f.base64), f.epoch);
    const code = generateSolanaKitCode(mint, null, 'mainnet', 'https://solana-rpc.publicnode.com');

    expect(code.transferCode).toContain("from '@solana-program/token'");
    expect(code.transferCode).toContain('TOKEN_PROGRAM_ADDRESS');
    expect(code.inspectCode).not.toContain('mintAccount.data.extensions');
  });

  it('decodes ConfidentialMintBurn (type 24) and PermissionedBurn (type 28) accurately', () => {
    // Build minimal Token-2022 mint (166B base+padding+AccountType=1) + TLV(24, 196B) + TLV(28, 32B)
    const buf = new Uint8Array(166 + 4 + 196 + 4 + 32);
    buf[45] = 1; // isInitialized = true in SPL Mint base layout
    buf[165] = 1; // AccountType.Mint
    const dv = new DataView(buf.buffer);
    // TLV 24 (ConfidentialMintBurn, 196 bytes)
    dv.setUint16(166, 24, true);
    dv.setUint16(168, 196, true);
    buf.fill(0xab, 170, 170 + 196);
    // TLV 28 (PermissionedBurn, 32 bytes non-zero pubkey)
    const off28 = 170 + 196;
    dv.setUint16(off28, 28, true);
    dv.setUint16(off28 + 2, 32, true);
    buf.fill(0x11, off28 + 4, off28 + 36);

    const decoded = decodeMintAccount(
      'SyntheticMint1111111111111111111111111111111',
      'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb',
      buf,
      900
    );
    const cmb = decoded.extensions.find((e) => e.payload.kind === 'confidentialMintBurn');
    expect(cmb).toBeDefined();
    if (cmb?.payload.kind === 'confidentialMintBurn') {
      expect(cmb.payload.data.supplyElgamalPubkeyHex).toHaveLength(64);
      expect('authority' in cmb.payload.data).toBe(false);
    }

    const pb = decoded.extensions.find((e) => e.payload.kind === 'permissionedBurn');
    expect(pb).toBeDefined();
    if (pb?.payload.kind === 'permissionedBurn') {
      expect(pb.payload.data.authority).toBeTruthy();
    }

    const report = analyzeRisks(decoded, null);
    expect(report.findings.some((f) => f.id === 'permissioned-burn')).toBe(true);
  });

  it('orders Transfer Hook accounts canonically with HOOK_PROGRAM_ID and EXTRA_ACCOUNT_META_LIST_PDA last', async () => {
    const f = loadFixture('buidl');
    const metas = loadFixture('buidl_extra_metas');
    const mint = decodeMintAccount(f.address, f.owner, base64ToBytes(f.base64), f.epoch);
    const decodedMetas = await decodeExtraAccountMetaList(
      base64ToBytes(metas.base64),
      f.address,
      'FsE8mCJyvgMzqJbfHbJQm3iuf3cRZC6n2vZi1Q8rQCy2',
      metas.address,
      253
    );
    const hookInspection = {
      pdaAddress: metas.address,
      pdaBump: 253,
      hookProgramId: 'FsE8mCJyvgMzqJbfHbJQm3iuf3cRZC6n2vZi1Q8rQCy2',
      status: 'resolved' as const,
      decoded: decodedMetas,
    };
    const code = generateSolanaKitCode(mint, hookInspection, 'mainnet', 'https://solana-rpc.publicnode.com');
    const entryPos = code.transferCode.indexOf('GZsnjqT3c5zbHqsctrJ4EG4rbEfo7ZXyyUG7aDJNmxfA');
    const hookPos = code.transferCode.indexOf('{ address: HOOK_PROGRAM_ID, role: AccountRole.READONLY }');
    const pdaPos = code.transferCode.indexOf('{ address: EXTRA_ACCOUNT_META_LIST_PDA, role: AccountRole.READONLY }');
    expect(entryPos).toBeGreaterThan(-1);
    expect(hookPos).toBeGreaterThan(entryPos);
    expect(pdaPos).toBeGreaterThan(hookPos);
  });
});
