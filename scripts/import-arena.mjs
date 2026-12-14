#!/usr/bin/env node
// Import the arena roster: every token the two public Solana lists publish.
//
//     node scripts/import-arena.mjs [--max-pages 40] [--delay 1200]
//         [--out PATH] [--dry]
//
// There is no volume or market-cap filter. The owner removed the high-volume
// gate on 2026-12-13 ("Can't be only 127 tokens! Fetch all tokens!"), so the
// roster is all of CoinGecko's Solana category plus Jupiter's verified list.
// A token without a price is still kept and declared missing; the arena can
// draw a fighter for it.
//
// This is deliberately a second import, not a bigger park catalogue. The park
// shelf waits for a bespoke character sheet; the arena is the market. See
// docs/specs/01a27137cad9dfd7-arena-combat.md.
//
// The file is committed because the phone has no proxy: `npm run bundle` copies
// it into apps/web/vendor/arena.json and the arena reads it offline.

import { rename, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ARENA_DEFAULTS } from '../packages/core/src/sources.js';
import { normaliseSnapshot } from '../packages/core/src/snapshot.js';
import { importArenaRoster } from '../apps/proxy/src/sources.mjs';
import { realFetchJson, ROOT } from './import-assets.mjs';

export const ARENA = join(ROOT, 'apps', 'proxy', 'fixtures', 'arena.json');

export function parseArgs(argv) {
  const options = {
    maxPages: ARENA_DEFAULTS.maxPages,
    out: ARENA,
    dry: false,
    delayMs: 1200,
    apiKey: process.env.COINGECKO_API_KEY ?? null,
  };
  const numbers = { '--max-pages': 'maxPages', '--delay': 'delayMs' };
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    if (flag === '--dry') options.dry = true;
    else if (flag === '--out') options.out = argv[++index];
    else if (flag === '--key') options.apiKey = argv[++index];
    else if (numbers[flag]) {
      const value = Number(argv[++index]);
      const minimum = flag === '--delay' ? 0 : 1;
      if (!Number.isInteger(value) || value < minimum) {
        throw new Error(flag === '--delay' ? '--delay needs a whole number of zero or more' : `${flag} needs a whole number of at least one`);
      }
      options[numbers[flag]] = value;
    } else throw new Error(`unknown flag ${flag}`);
  }
  if (options.delayMs < 0) throw new Error('--delay cannot be negative');
  return options;
}

const FIELDS = Object.freeze([
  'id', 'symbol', 'name', 'assetClass', 'priceUsd', 'change24hPct', 'marketCapUsd',
  'volumeUsd', 'liquidityUsd', 'ageDays', 'volatilityPct', 'drawdownPct',
  'capturedAt', 'source', 'verifiedBy', 'missing',
]);

/**
 * The arena only needs what a fighter reads. Logos and palettes are dropped:
 * the generated creature takes its colour from the asset id, and a ten-thousand
 * record roster cannot carry an image URL per token into a phone bundle.
 */
export function arenaRecord(asset) {
  const record = {};
  for (const field of FIELDS) {
    if (asset?.[field] !== undefined) record[field] = asset[field];
  }
  record.missing = Array.isArray(asset?.missing) ? [...asset.missing] : [];
  if (!(record.priceUsd > 0) && !record.missing.includes('priceUsd')) record.missing.push('priceUsd');
  return record;
}

/** Nothing is written that the app cannot draw: the core snapshot is the gate. */
export function checkArena(assets) {
  const seen = new Set();
  for (const asset of assets) {
    if (!asset?.id) throw new Error('an arena asset needs an id');
    if (seen.has(asset.id)) throw new Error(`duplicate arena id: ${asset.id}`);
    seen.add(asset.id);
    if (!Number.isFinite(asset.priceUsd) || asset.priceUsd < 0) throw new Error(`${asset.id} has an invalid price`);
    normaliseSnapshot(asset);
  }
  return assets;
}

export function arenaPayload(result) {
  const assets = result.assets.map(arenaRecord).sort((left, right) => (right.volumeUsd ?? 0) - (left.volumeUsd ?? 0)
    || (right.marketCapUsd ?? 0) - (left.marketCapUsd ?? 0)
    || String(left.id).localeCompare(String(right.id)));
  return {
    version: 1,
    capturedAt: result.capturedAt,
    policy: {
      sources: ['coingecko:solana-ecosystem (all pages)', 'jupiter:tokens/v2/tag?query=verified'],
      membership: 'every token either source publishes; no volume or market-cap gate',
      order: '24h volume, descending',
      dedupe: 'same ticker and (same name or price within 1%); otherwise both records stay',
      unpriced: 'kept with priceUsd: 0 and priceUsd in missing',
    },
    sources: result.sources,
    pages: result.pages,
    count: assets.length,
    assets,
  };
}

export async function writeArena(payload, path = ARENA) {
  // Compact JSON: this file is generated market data, and the compact form is
  // roughly a third smaller than the pretty one on a roster this size.
  const body = `${JSON.stringify(payload)}\n`;
  const temporary = `${path}.tmp`;
  await writeFile(temporary, body);
  await rename(temporary, path);
  return body.length;
}

const money = (value) => {
  if (value >= 1e9) return `${(value / 1e9).toFixed(1)}B`;
  if (value >= 1e6) return `${(value / 1e6).toFixed(1)}M`;
  return value.toFixed(0);
};

export async function main(argv = process.argv.slice(2)) {
  const options = parseArgs(argv);
  const started = Date.now();
  const result = await importArenaRoster({
    fetchJson: realFetchJson({ apiKey: options.apiKey }),
    apiKey: options.apiKey,
    maxPages: options.maxPages,
    delayMs: options.delayMs,
  });
  const payload = arenaPayload(result);
  checkArena(payload.assets);
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  console.log(`sources: ${result.attempts.map((attempt) => `${attempt.source} ${attempt.ok ? attempt.count : `failed: ${attempt.error ?? attempt.reason}`}`).join('; ')}`);
  console.log(`roster: ${payload.count} tokens, ${result.pages} market pages, ${seconds}s, no volume gate`);
  for (const asset of payload.assets.slice(0, 8)) {
    console.log(`  ${asset.symbol.padEnd(9)} ${asset.verifiedBy.padEnd(10)} $${(asset.priceUsd || 0).toFixed(asset.priceUsd < 1 ? 4 : 2).padStart(10)}  vol ${money(asset.volumeUsd ?? 0).padStart(7)}  cap ${money(asset.marketCapUsd ?? 0).padStart(7)}`);
  }
  if (payload.count > 8) console.log(`  ... ${payload.count - 8} more`);

  if (options.dry) {
    console.log('dry run: nothing written');
    return { ...payload, path: null };
  }
  const bytes = await writeArena(payload, options.out);
  console.log(`wrote ${relative(ROOT, options.out)} (${(bytes / 1024 / 1024).toFixed(2)} MB)`);
  return { ...payload, path: options.out };
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  try {
    await main();
  } catch (error) {
    console.error(`arena import failed: ${error instanceof Error ? error.message : error}`);
    console.error('the roster on disk was left untouched');
    process.exitCode = 1;
  }
}
