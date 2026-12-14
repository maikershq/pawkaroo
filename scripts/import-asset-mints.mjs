#!/usr/bin/env node
// Print the CoinGecko rows for apps/web/collector/asset-mints.js.
// Run with a saved /coins/list?include_platform=true response to refresh offline.

import { readFile } from 'node:fs/promises';
import { mergeAssets } from '../packages/core/src/sources.js';

const COINS_URL = 'https://api.coingecko.com/api/v3/coins/list?include_platform=true';
const MINT_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

const readJson = async (path) => JSON.parse(await readFile(path, 'utf8'));

async function fetchCoins() {
  const response = await fetch(COINS_URL, { signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error(`CoinGecko coins list returned HTTP ${response.status}`);
  return response.json();
}

const [hand, imported, coins] = await Promise.all([
  readJson(new URL('../apps/proxy/fixtures/assets.json', import.meta.url)),
  readJson(new URL('../apps/proxy/fixtures/imported.json', import.meta.url)),
  process.argv[2] ? readJson(process.argv[2]) : fetchCoins(),
]);

const byId = new Map(coins.map((coin) => [coin.id, coin.platforms?.solana]));
const minted = new Set();
const lines = [];
const unmapped = [];
for (const asset of mergeAssets(hand, imported).sort((a, b) => a.id.localeCompare(b.id))) {
  if (asset.id === 'solana') continue;
  const mint = byId.get(asset.coingeckoId);
  if (!mint) {
    unmapped.push(asset.id);
    continue;
  }
  if (!MINT_ADDRESS.test(mint)) throw new Error(`Invalid Solana mint for ${asset.id}`);
  if (minted.has(mint)) throw new Error(`Solana mint shared by multiple catalogue assets: ${mint}`);
  minted.add(mint);
  lines.push(`  ['${mint}', '${asset.id}'],`);
}

console.log(lines.join('\n'));
if (unmapped.length > 0) console.error(`No Solana mint in CoinGecko: ${unmapped.join(', ')}`);
