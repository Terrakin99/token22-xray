import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { base64ToBytes, decodeBase58, encodeBase58 } from '../src/core/base58.ts';
import { decodeMintAccount, formatTokenAmount, getExtension } from '../src/core/tlv.ts';
import { TOKEN_2022_PROGRAM_ID } from '../src/core/rpc.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function loadFixture(name: string) {
  const filePath = path.join(__dirname, 'fixtures', `${name}.json`);
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

describe('Base58 and TLV Decoder on real Mainnet fixtures', () => {
  it('round-trips Base58 addresses accurately', () => {
    const addr = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
    const raw = decodeBase58(addr);
    expect(raw.length).toBe(32);
    expect(encodeBase58(raw)).toBe(addr);
  });

  it('decodes USDG mint and matches Solana jsonParsed output', () => {
    const f = loadFixture('usdg');
    const decoded = decodeMintAccount(f.address, f.owner, base64ToBytes(f.base64), f.epoch);
    const info = f.jsonParsed.info;

    expect(decoded.programKind).toBe('token-2022');
    expect(decoded.base.decimals).toBe(info.decimals);
    expect(decoded.base.supply.toString()).toBe(info.supply);
    expect(decoded.base.mintAuthority).toBe(info.mintAuthority);
    expect(decoded.base.freezeAuthority).toBe(info.freezeAuthority);
    expect(decoded.extensions.length).toBe(8);

    const perm = getExtension(decoded, 'permanentDelegate');
    expect(perm?.delegate).toBe('2apBGMsS6ti9RyF5TwQTDswXBWskiJP2LD4cUEDqYJjk');

    const hook = getExtension(decoded, 'transferHook');
    expect(hook?.authority).toBe('2apBGMsS6ti9RyF5TwQTDswXBWskiJP2LD4cUEDqYJjk');
    expect(hook?.programId).toBeNull();

    const fee = getExtension(decoded, 'transferFeeConfig');
    expect(fee?.activeFee.transferFeeBasisPoints).toBe(0);
    expect(fee?.activeFee.maximumFee).toBe(0n);

    const confFee = getExtension(decoded, 'confidentialTransferFeeConfig');
    expect(confFee?.harvestToMintEnabled).toBe(true);
    expect(confFee?.withdrawWithheldAuthorityElgamalPubkeyHex).not.toBeNull();

    const meta = getExtension(decoded, 'tokenMetadata');
    expect(meta?.name).toBe('Global Dollar');
    expect(meta?.symbol).toBe('USDG');
    expect(meta?.uri).toBe('https://token-metadata.paxos.com/usdg_metadata/prod/solana/usdg_metadata.json');
  });

  it('decodes PYUSD mint and matches Solana jsonParsed output', () => {
    const f = loadFixture('pyusd');
    const decoded = decodeMintAccount(f.address, f.owner, base64ToBytes(f.base64), f.epoch);
    const info = f.jsonParsed.info;

    expect(decoded.base.decimals).toBe(info.decimals);
    expect(decoded.base.supply.toString()).toBe(info.supply);
    expect(decoded.extensions.length).toBe(8);

    const meta = getExtension(decoded, 'tokenMetadata');
    expect(meta?.name).toBe('PayPal USD');
    expect(meta?.symbol).toBe('PYUSD');
  });

  it('decodes BUIDL mint with active TransferHook and PermanentDelegate', () => {
    const f = loadFixture('buidl');
    const decoded = decodeMintAccount(f.address, f.owner, base64ToBytes(f.base64), f.epoch);

    expect(decoded.extensions.length).toBe(5);
    const hook = getExtension(decoded, 'transferHook');
    expect(hook?.programId).toBe('FsE8mCJyvgMzqJbfHbJQm3iuf3cRZC6n2vZi1Q8rQCy2');
    expect(hook?.authority).toBe('APm3MWbXfMMKAWgsDVnxcAGbLjvRxubPu1A8a5SA2kbJ');

    const meta = getExtension(decoded, 'tokenMetadata');
    expect(meta?.symbol).toBe('BUIDL');
  });

  it('decodes BERN mint with active non-zero TransferFeeConfig', () => {
    const f = loadFixture('bern');
    const decoded = decodeMintAccount(f.address, f.owner, base64ToBytes(f.base64), f.epoch);

    const fee = getExtension(decoded, 'transferFeeConfig');
    expect(fee).not.toBeNull();
    expect(fee?.activeFee.transferFeeBasisPoints).toBe(269);
    expect(fee?.olderTransferFee.transferFeeBasisPoints).toBe(420);
    expect(fee?.withheldAmount).toBe(BigInt(f.jsonParsed.info.extensions[0].state.withheldAmount));
  });

  it('decodes Ondo RWA mint (ScaledUiAmount, Pausable, DefaultAccountState)', () => {
    const f = loadFixture('ondo');
    const decoded = decodeMintAccount(f.address, f.owner, base64ToBytes(f.base64), f.epoch);

    const scaled = getExtension(decoded, 'scaledUiAmountConfig');
    expect(scaled?.multiplier).toBe(1);
    expect(scaled?.newMultiplierEffectiveTimestamp).toBe(1792155555n);

    const pausable = getExtension(decoded, 'pausableConfig');
    expect(pausable?.paused).toBe(false);
    expect(pausable?.authority).toBe('9foMHsSDq7nMg4WPusSz9eY7tyxyukqborA8GyU5cUxD');

    const defaultState = getExtension(decoded, 'defaultAccountState');
    expect(defaultState?.accountState).toBe('initialized');

    const meta = getExtension(decoded, 'tokenMetadata');
    expect(meta?.symbol).toBe('LUNRon');
  });

  it('decodes legacy SPL USDC cleanly with zero extensions', () => {
    const f = loadFixture('usdc_legacy');
    const decoded = decodeMintAccount(f.address, f.owner, base64ToBytes(f.base64), f.epoch);

    expect(decoded.programKind).toBe('legacy-spl');
    expect(decoded.base.decimals).toBe(6);
    expect(decoded.extensions.length).toBe(0);
    expect(formatTokenAmount(1_500_000n, 6)).toBe('1.5');
  });

  it('decodes synthetic NonTransferable, InterestBearingConfig, GroupPointer, and unknown TLV', () => {
    const buf = new Uint8Array(166 + 4 + 4 + 52 + 4 + 64 + 4 + 3);
    const view = new DataView(buf.buffer);
    // Mint initialized = 1, decimals = 9
    buf[44] = 9;
    buf[45] = 1;
    // AccountType = 1 (Mint)
    buf[165] = 1;

    let off = 166;
    // Type 9: NonTransferable (len 0)
    view.setUint16(off, 9, true);
    view.setUint16(off + 2, 0, true);
    off += 4;

    // Type 10: InterestBearingConfig (len 52)
    view.setUint16(off, 10, true);
    view.setUint16(off + 2, 52, true);
    view.setInt16(off + 4 + 40, 500, true);
    view.setInt16(off + 4 + 50, 750, true);
    off += 4 + 52;

    // Type 20: GroupPointer (len 64)
    view.setUint16(off, 20, true);
    view.setUint16(off + 2, 64, true);
    buf.set(decodeBase58(TOKEN_2022_PROGRAM_ID), off + 4 + 32);
    off += 4 + 64;

    // Unknown Type 99 (len 3)
    view.setUint16(off, 99, true);
    view.setUint16(off + 2, 3, true);
    buf[off + 4] = 0xaa;
    buf[off + 5] = 0xbb;
    buf[off + 6] = 0xcc;

    const decoded = decodeMintAccount(
      'So11111111111111111111111111111111111111112',
      TOKEN_2022_PROGRAM_ID,
      buf
    );

    expect(decoded.extensions.map((e) => e.typeId)).toEqual([9, 10, 20, 99]);
    expect(getExtension(decoded, 'nonTransferable')?.enabled).toBe(true);
    expect(getExtension(decoded, 'interestBearingConfig')?.currentRateBps).toBe(750);
    expect(getExtension(decoded, 'groupPointer')?.groupAddress).toBe(TOKEN_2022_PROGRAM_ID);
    expect(decoded.extensions[3].payload.kind).toBe('unknown');
    expect(decoded.extensions[3].rawHex).toBe('aabbcc');
  });
});
