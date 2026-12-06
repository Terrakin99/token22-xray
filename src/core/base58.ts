const BASE58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const BASE58_MAP = new Map<string, number>(
  BASE58_ALPHABET.split('').map((ch, idx) => [ch, idx])
);

export function encodeBase58(bytes: Uint8Array): string {
  if (bytes.length === 0) return '';

  let value = 0n;
  for (const byte of bytes) {
    value = (value << 8n) + BigInt(byte);
  }

  let out = '';
  while (value > 0n) {
    const mod = Number(value % 58n);
    out = BASE58_ALPHABET[mod] + out;
    value /= 58n;
  }

  for (const byte of bytes) {
    if (byte === 0) out = '1' + out;
    else break;
  }

  return out || '1';
}

export function decodeBase58(input: string): Uint8Array {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new Error('Address cannot be empty.');
  }

  let value = 0n;
  for (const ch of trimmed) {
    const digit = BASE58_MAP.get(ch);
    if (digit === undefined) {
      throw new Error(`Invalid Base58 character "${ch}" in address.`);
    }
    value = value * 58n + BigInt(digit);
  }

  const bytes: number[] = [];
  while (value > 0n) {
    bytes.push(Number(value & 0xffn));
    value >>= 8n;
  }

  for (const ch of trimmed) {
    if (ch === '1') bytes.push(0);
    else break;
  }

  return new Uint8Array(bytes.reverse());
}

export function isValidSolanaAddress(input: string): boolean {
  try {
    return decodeBase58(input).length === 32;
  } catch {
    return false;
  }
}

export function isZeroBytes(bytes: Uint8Array, offset = 0, length = 32): boolean {
  for (let i = 0; i < length; i++) {
    if (bytes[offset + i] !== 0) return false;
  }
  return true;
}

export function decodePubkey(bytes: Uint8Array, offset = 0): string {
  if (offset + 32 > bytes.length) {
    throw new Error(`Unexpected end of buffer reading pubkey at offset ${offset}.`);
  }
  return encodeBase58(bytes.subarray(offset, offset + 32));
}

export function decodeOptionalPubkey(bytes: Uint8Array, offset = 0): string | null {
  if (offset + 32 > bytes.length) {
    throw new Error(`Unexpected end of buffer reading optional pubkey at offset ${offset}.`);
  }
  if (isZeroBytes(bytes, offset, 32)) return null;
  return encodeBase58(bytes.subarray(offset, offset + 32));
}

export function base64ToBytes(base64: string): Uint8Array {
  const binary = globalThis.atob(base64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

export function utf8Bytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

export function decodeUtf8(bytes: Uint8Array): string {
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}
