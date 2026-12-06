import { decodeBase58, encodeBase58, utf8Bytes } from './base58.ts';

const P = (1n << 255n) - 19n;
const D =
  37095705934669439343138083508754565189542113879843219016388785533085940283555n;
const PDA_MARKER = utf8Bytes('ProgramDerivedAddress');
const EXTRA_ACCOUNT_METAS_SEED = utf8Bytes('extra-account-metas');

function modPow(base: bigint, exp: bigint, mod: bigint): bigint {
  let result = 1n;
  let b = ((base % mod) + mod) % mod;
  let e = exp;
  while (e > 0n) {
    if (e & 1n) result = (result * b) % mod;
    b = (b * b) % mod;
    e >>= 1n;
  }
  return result;
}

/**
 * Checks whether a 32-byte compressed Edwards Y point lies on Ed25519.
 * Valid PDAs MUST be off-curve.
 */
export function isOnEd25519Curve(bytes: Uint8Array): boolean {
  if (bytes.length !== 32) return false;
  let y = 0n;
  for (let i = 0; i < 32; i++) {
    y |= BigInt(bytes[i]) << BigInt(8 * i);
  }
  const sign = y >> 255n;
  y &= (1n << 255n) - 1n;
  if (y >= P) return false;

  const y2 = (y * y) % P;
  const u = (y2 - 1n + P) % P;
  const v = (D * y2 + 1n) % P;
  const x2 = (u * modPow(v, P - 2n, P)) % P;

  if (x2 === 0n) return sign === 0n;

  // Euler's criterion: x^2 is a quadratic residue mod p iff x2^((p-1)/2) === 1 mod p
  const legendre = modPow(x2, (P - 1n) / 2n, P);
  return legendre === 1n;
}

async function sha256(bytes: Uint8Array): Promise<Uint8Array> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', copy.buffer);
  return new Uint8Array(digest);
}

export async function createProgramAddress(
  seeds: Uint8Array[],
  programId: string
): Promise<string | null> {
  const programBytes = decodeBase58(programId);
  if (programBytes.length !== 32) {
    throw new Error(`Invalid program ID "${programId}".`);
  }

  let totalLen = programBytes.length + PDA_MARKER.length;
  for (const seed of seeds) {
    if (seed.length > 32) {
      throw new Error(`Seed exceeds 32 bytes (${seed.length} bytes).`);
    }
    totalLen += seed.length;
  }

  const buffer = new Uint8Array(totalLen);
  let offset = 0;
  for (const seed of seeds) {
    buffer.set(seed, offset);
    offset += seed.length;
  }
  buffer.set(programBytes, offset);
  offset += programBytes.length;
  buffer.set(PDA_MARKER, offset);

  const hash = await sha256(buffer);
  if (isOnEd25519Curve(hash)) {
    return null;
  }
  return encodeBase58(hash);
}

export async function findProgramAddress(
  seeds: Uint8Array[],
  programId: string
): Promise<{ address: string; bump: number }> {
  for (let bump = 255; bump >= 0; bump--) {
    const candidate = await createProgramAddress(
      [...seeds, new Uint8Array([bump])],
      programId
    );
    if (candidate !== null) {
      return { address: candidate, bump };
    }
  }
  throw new Error('Unable to find a viable Program Derived Address bump.');
}

export async function deriveExtraAccountMetaListPda(
  mintAddress: string,
  hookProgramId: string
): Promise<{ address: string; bump: number }> {
  const mintBytes = decodeBase58(mintAddress);
  if (mintBytes.length !== 32) {
    throw new Error(`Invalid mint address "${mintAddress}".`);
  }
  return findProgramAddress([EXTRA_ACCOUNT_METAS_SEED, mintBytes], hookProgramId);
}
