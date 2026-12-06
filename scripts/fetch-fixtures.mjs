import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES_DIR = path.resolve(__dirname, '../tests/fixtures');

const RPCS = [
  'https://solana-rpc.publicnode.com',
  'https://solana.leorpc.com/?api_key=FREE',
  'https://solana.publicnode.com',
];

const ACCOUNTS = [
  { name: 'usdg', address: '2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH', jsonParsed: true },
  { name: 'pyusd', address: '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo', jsonParsed: true },
  { name: 'buidl', address: 'GyWgeqpy5GueU2YbkE8xqUeVEokCMMCEeUrfbtMw6phr', jsonParsed: true },
  { name: 'buidl_extra_metas', address: 'GvEzD8fUqm65Bdzra3wS4w5KiA8sDpgiku9pNmRopajq', jsonParsed: false },
  { name: 'bern', address: 'CKfatsPMUf8SkiURsDXs7eK6GWb4Jsd6UDbs7twMCWxo', jsonParsed: true },
  { name: 'ondo', address: 'DiDWPZ7vQXfpaeQ8BX68XuDYeiQLv7diDxdeUpaondo', jsonParsed: true },
  { name: 'usdc_legacy', address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', jsonParsed: true },
];

async function rpcCall(method, params) {
  let lastError;
  for (const url of RPCS) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (json.error) throw new Error(json.error.message || JSON.stringify(json.error));
      return { result: json.result, rpcUrl: url };
    } catch (err) {
      lastError = err;
    }
  }
  throw new Error(`All RPCs failed for ${method}: ${lastError?.message}`);
}

async function main() {
  await fs.mkdir(FIXTURES_DIR, { recursive: true });
  const { result: epochInfo } = await rpcCall('getEpochInfo', []);

  for (const item of ACCOUNTS) {
    const rawRes = await rpcCall('getAccountInfo', [
      item.address,
      { encoding: 'base64', commitment: 'confirmed' },
    ]);
    const val = rawRes.result?.value;
    if (!val || !val.data?.[0]) {
      throw new Error(`Missing account data for ${item.name} (${item.address})`);
    }

    let parsed = null;
    if (item.jsonParsed) {
      const parsedRes = await rpcCall('getAccountInfo', [
        item.address,
        { encoding: 'jsonParsed', commitment: 'confirmed' },
      ]);
      parsed = parsedRes.result?.value?.data?.parsed ?? null;
    }

    const fixture = {
      name: item.name,
      address: item.address,
      fetchedAt: new Date().toISOString(),
      rpcUrl: rawRes.rpcUrl,
      slot: rawRes.result.context?.slot ?? null,
      epoch: epochInfo?.epoch ?? null,
      owner: val.owner,
      lamports: val.lamports,
      space: val.space ?? Buffer.from(val.data[0], 'base64').length,
      base64: val.data[0],
      jsonParsed: parsed,
    };

    const outPath = path.join(FIXTURES_DIR, `${item.name}.json`);
    await fs.writeFile(outPath, JSON.stringify(fixture, null, 2) + '\n', 'utf8');
    console.log(`Saved ${item.name}.json (${fixture.space} bytes, owner=${fixture.owner})`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
