import { base64ToBytes } from './base58.ts';

export const TOKEN_2022_PROGRAM_ID = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
export const LEGACY_TOKEN_PROGRAM_ID = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
export const ASSOCIATED_TOKEN_PROGRAM_ID = 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL';

export type SolanaCluster = 'mainnet' | 'devnet';

export const DEFAULT_RPC_POOLS: Record<SolanaCluster, string[]> = {
  mainnet: [
    'https://solana-rpc.publicnode.com',
    'https://solana.leorpc.com/?api_key=FREE',
    'https://solana.publicnode.com',
  ],
  devnet: ['https://api.devnet.solana.com'],
};

export interface RawAccountResult {
  owner: string;
  lamports: number;
  executable: boolean;
  space: number;
  data: Uint8Array;
}

export interface RpcAccountFetchResult {
  account: RawAccountResult | null;
  rpcUrl: string;
  latencyMs: number;
  slot: number | null;
}

export interface RpcOptions {
  cluster: SolanaCluster;
  customRpc?: string;
  timeoutMs?: number;
}

function getCandidateRpcs(options: RpcOptions): string[] {
  const custom = options.customRpc?.trim();
  const pool = DEFAULT_RPC_POOLS[options.cluster];
  if (!custom) return pool;
  return [custom, ...pool.filter((url) => url !== custom)];
}

async function postJsonRpc<T>(
  rpcUrl: string,
  method: string,
  params: unknown[],
  timeoutMs: number
): Promise<{ result: T; latencyMs: number }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const started = performance.now();

  try {
    const response = await fetch(rpcUrl, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method,
        params,
      }),
    });

    const latencyMs = Math.round(performance.now() - started);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} ${response.statusText}`.trim());
    }

    const payload = (await response.json()) as {
      result?: T;
      error?: { code?: number; message?: string };
    };

    if (payload.error) {
      throw new Error(payload.error.message || `RPC error ${payload.error.code ?? ''}`);
    }

    if (payload.result === undefined) {
      throw new Error('Malformed JSON-RPC response (missing result).');
    }

    return { result: payload.result, latencyMs };
  } finally {
    clearTimeout(timer);
  }
}

interface GetAccountInfoResponse {
  context?: { slot?: number };
  value: {
    owner: string;
    lamports: number;
    executable: boolean;
    space?: number;
    data: [string, string] | string;
  } | null;
}

export async function fetchAccountInfo(
  address: string,
  options: RpcOptions
): Promise<RpcAccountFetchResult> {
  const candidates = getCandidateRpcs(options);
  const timeoutMs = options.timeoutMs ?? 8000;
  const failures: string[] = [];

  for (const rpcUrl of candidates) {
    try {
      const { result, latencyMs } = await postJsonRpc<GetAccountInfoResponse>(
        rpcUrl,
        'getAccountInfo',
        [address, { encoding: 'base64', commitment: 'confirmed' }],
        timeoutMs
      );

      if (!result.value) {
        return {
          account: null,
          rpcUrl,
          latencyMs,
          slot: result.context?.slot ?? null,
        };
      }

      const rawBase64 = Array.isArray(result.value.data)
        ? result.value.data[0]
        : result.value.data;
      const data = base64ToBytes(rawBase64);

      return {
        account: {
          owner: result.value.owner,
          lamports: result.value.lamports,
          executable: result.value.executable,
          space: result.value.space ?? data.length,
          data,
        },
        rpcUrl,
        latencyMs,
        slot: result.context?.slot ?? null,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      failures.push(`${rpcUrl} (${msg})`);
    }
  }

  throw new Error(`All Solana RPC endpoints failed:\n${failures.join('\n')}`);
}

export async function fetchCurrentEpoch(options: RpcOptions): Promise<number | null> {
  const candidates = getCandidateRpcs(options);
  const timeoutMs = options.timeoutMs ?? 4500;
  for (const rpcUrl of candidates) {
    try {
      const { result } = await postJsonRpc<{ epoch?: number }>(
        rpcUrl,
        'getEpochInfo',
        [{ commitment: 'confirmed' }],
        timeoutMs
      );
      if (typeof result.epoch === 'number') {
        return result.epoch;
      }
    } catch {
      // Best-effort call; fall back cleanly.
    }
  }
  return null;
}
