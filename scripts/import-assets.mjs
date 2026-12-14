#!/usr/bin/env node
// Import the verified asset set into the catalogue.
//
//     node scripts/import-assets.mjs [--limit 60] [--min-market-cap 25000000]
//         [--min-volume 2000000] [--min-assets 12] [--out PATH] [--dry]
//
// CoinGecko is the price authority and the primary source. Jupiter's verified token
// list is the fallback, and it is also the only one of the two that knows a Solana
// mint or when a token was created. The result is written to
// apps/proxy/fixtures/imported.json, which is generated and never hand-edited: the
// six records in assets.json are curation, and this file is the market.
//
// The file is committed on purpose. The phone runs with no server, so the catalogue
// it shows has to arrive with the bundle; `npm run bundle` copies the merged list
// into the web app from here.
//
// Auth is optional. Without COINGECKO_API_KEY this uses the public host and its low
// rate limit, which is enough for one import; with a key it uses the pro host.

import { readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { enrichFromCoinHistory, IMPORT_DEFAULTS, mergeAssets, refreshCatalogue } from '../packages/core/src/sources.js';
import { normaliseSnapshot } from '../packages/core/src/snapshot.js';
import { importCoinHistory, importVerifiedAssets } from '../apps/proxy/src/sources.mjs';
import { paletteFromLogo } from './lib/logo-palette.mjs';

const here = dirname(fileURLToPath(import.meta.url));
export const ROOT = join(here, '..');
export const HAND_WRITTEN = join(ROOT, 'apps', 'proxy', 'fixtures', 'assets.json');
export const IMPORTED = join(ROOT, 'apps', 'proxy', 'fixtures', 'imported.json');
export const CHARACTERS = join(ROOT, 'apps', 'lab', 'characters');

/**
 * The assets the app can actually draw. A refresh may not add one of these and may not
 * drop one: the market decides the numbers, the art decides the shelf.
 */
export async function drawableIds(directory = CHARACTERS) {
  const names = await readdir(directory);
  return new Set(names.filter((name) => name.endsWith('.character.json')).map((name) => name.replace('.character.json', '')));
}

/**
 * The only network code in the import. The CoinGecko key is attached to CoinGecko
 * URLs alone: sending someone's paid key to another host because one function
 * serves both sources would be a credential leak in the middle of a fetch.
 */
export function realFetchJson({ apiKey = null, timeoutMs = 20_000 } = {}) {
  return async (url) => {
    const headers = { accept: 'application/json' };
    if (apiKey && url.includes('coingecko.com')) headers['x-cg-pro-api-key'] = apiKey;
    const response = await fetch(url, { headers, signal: AbortSignal.timeout(timeoutMs) });
    if (!response.ok) throw new Error(`http ${response.status} for ${url}`);
    return response.json();
  };
}

/**
 * Logos are read as bytes, not json. Same rule about the key: it never leaves the
 * host it belongs to, and a logo that does not arrive is not an error — the asset
 * keeps its derived colour.
 */
export function realFetchBinary({ timeoutMs = 12_000 } = {}) {
  return async (url) => {
    const response = await fetch(url, { headers: { accept: 'image/*' }, signal: AbortSignal.timeout(timeoutMs) });
    if (!response.ok) throw new Error(`http ${response.status} for ${url}`);
    return Buffer.from(await response.arrayBuffer());
  };
}

/**
 * Paint each imported asset from its own mark. Best effort by design: a logo that
 * 404s, arrives in a format this cannot decode, or takes too long leaves the record
 * without a palette and the costume falls back to the colour its id derives.
 */
export async function applyLogoPalettes(assets, { fetchBinary, concurrency = 4 } = {}) {
  if (typeof fetchBinary !== 'function') throw new TypeError('applyLogoPalettes needs a fetchBinary');
  const queue = assets.filter((asset) => typeof asset.image === 'string' && asset.image.startsWith('https://'));
  let next = 0;
  let painted = 0;
  const lane = async () => {
    while (next < queue.length) {
      const asset = queue[next];
      next += 1;
      try {
        const palette = paletteFromLogo(await fetchBinary(asset.image));
        if (palette.length) {
          asset.palette = palette;
          painted += 1;
        }
      } catch {
        // no palette: the derived colour stands in, and the record says nothing false
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, queue.length)) }, lane));
  return { painted, unpainted: assets.length - painted };
}

export function parseArgs(argv) {
  const options = {
    ...IMPORT_DEFAULTS,
    out: IMPORTED,
    dry: false,
    logos: true,
    history: true,
    delayMs: 60,
    apiKey: process.env.COINGECKO_API_KEY ?? null,
  };
  const numbers = {
    '--limit': 'limit',
    '--min-market-cap': 'minMarketCapUsd',
    '--min-volume': 'minVolumeUsd',
    '--min-assets': 'minAssets',
  };
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    if (flag === '--dry') options.dry = true;
    else if (flag === '--no-logos') options.logos = false;
    else if (flag === '--no-history') options.history = false;
    else if (flag === '--delay') options.delayMs = Number(argv[++index]);
    else if (flag === '--out') options.out = argv[++index];
    else if (flag === '--key') options.apiKey = argv[++index];
    else if (numbers[flag]) {
      const value = Number(argv[++index]);
      if (!Number.isInteger(value) || value < 0) throw new Error(`${flag} needs a whole number`);
      options[numbers[flag]] = value;
    } else throw new Error(`unknown flag ${flag}`);
  }
  if (options.limit < 1) throw new Error('--limit needs at least one asset');
  return options;
}

/** Nothing is written that the pipeline cannot read, and no two records share an id. */
export function checkAssets(assets) {
  const seen = new Set();
  for (const asset of assets) {
    if (seen.has(asset.id)) throw new Error(`duplicate asset id: ${asset.id}`);
    seen.add(asset.id);
    if (!(asset.priceUsd > 0)) throw new Error(`${asset.id} has no usable price`);
    normaliseSnapshot(asset);
  }
  return assets;
}

/** Write through a temporary file, so an interrupted import cannot truncate the catalogue. */
export async function writeImported(assets, path = IMPORTED) {
  const payload = `${JSON.stringify(assets, null, 2)}\n`;
  const temporary = `${path}.tmp`;
  await writeFile(temporary, payload);
  await rename(temporary, path);
  return payload.length;
}

const money = (value) => {
  if (value >= 1e9) return `${(value / 1e9).toFixed(1)}B`;
  if (value >= 1e6) return `${(value / 1e6).toFixed(1)}M`;
  return value.toFixed(0);
};

export async function main(argv = process.argv.slice(2)) {
  const options = parseArgs(argv);
  const hand = existsSync(HAND_WRITTEN) ? JSON.parse(await readFile(HAND_WRITTEN, 'utf8')) : [];
  const started = Date.now();
  const result = await importVerifiedAssets({
    fetchJson: realFetchJson({ apiKey: options.apiKey }),
    ...options,
  });
  // Membership before numbers: the shelf keeps who it has and only lets in an asset
  // somebody has drawn. Without this a run silently swaps a curated-looking catalogue
  // for whatever is in the top 60 this hour.
  const previous = existsSync(options.out) ? JSON.parse(await readFile(options.out, 'utf8')) : [];
  const drawable = await drawableIds();
  const fetchedIds = new Set(result.assets.map((asset) => asset.id));
  const undrawn = result.assets.filter((asset) => !drawable.has(asset.id)).map((asset) => asset.id);
  result.assets = refreshCatalogue(result.assets, Array.isArray(previous) ? previous : [], { drawable });
  const kept = result.assets.filter((asset) => !fetchedIds.has(asset.id)).length;
  if (undrawn.length || kept) {
    console.log(`shelf: ${result.assets.length} assets — ${kept} held over from the last import, ${undrawn.length} newcomer(s) left out until they are drawn${undrawn.length ? ` (${undrawn.join(', ')})` : ''}`);
  }
  // The market rows carry no age and no history, so the habitat's state and weather
  // would both fall back to a neutral. Ask each coin for its own page and chart.
  if (result.source === 'coingecko' && options.history) {
    const histories = await importCoinHistory(result.assets, {
      fetchJson: realFetchJson({ apiKey: options.apiKey }),
      apiKey: options.apiKey,
      delayMs: options.delayMs,
      onProgress: (missed) => console.warn(`  no history for ${missed.id}: ${missed.error}`),
    });
    result.assets = enrichFromCoinHistory(result.assets, histories);
    const aged = result.assets.filter((asset) => !(asset.missing ?? []).includes('ageDays')).length;
    const swung = result.assets.filter((asset) => !(asset.missing ?? []).includes('volatilityPct')).length;
    console.log(`history: ${aged} of ${result.assets.length} have a real age, ${swung} a real volatility (${histories.length} answered)`);
  }
  checkAssets(result.assets);
  if (options.logos) {
    const paint = await applyLogoPalettes(result.assets, { fetchBinary: realFetchBinary() });
    console.log(`painted ${paint.painted} of ${result.assets.length} from their own logo (${paint.unpainted} keep a derived colour)`);
  }
  const merged = mergeAssets(hand, result.assets);
  const shadowed = hand.filter((asset) => result.assets.some((imported) => imported.id === asset.id));
  const seconds = ((Date.now() - started) / 1000).toFixed(1);

  console.log(`source: ${result.source} (${result.attempts.map((attempt) => `${attempt.source} ${attempt.ok ? attempt.count : `failed: ${attempt.error ?? attempt.reason}`}`).join('; ')})`);
  console.log(`imported ${result.assets.length} assets in ${seconds}s, floors: cap ${money(options.minMarketCapUsd)}, volume ${money(options.minVolumeUsd)}`);
  for (const asset of result.assets.slice(0, 8)) {
    console.log(`  ${asset.symbol.padEnd(8)} ${asset.assetClass.padEnd(14)} $${asset.priceUsd.toFixed(asset.priceUsd < 1 ? 4 : 2).padStart(10)}  cap ${money(asset.marketCapUsd).padStart(7)}`);
  }
  if (result.assets.length > 8) console.log(`  ... ${result.assets.length - 8} more`);
  if (shadowed.length) console.log(`hand-written records kept over imports: ${shadowed.map((asset) => asset.id).join(', ')}`);
  console.log(`catalogue: ${merged.length} assets (${hand.length} curated, ${merged.length - hand.length} imported)`);

  if (options.dry) {
    console.log('dry run: nothing written');
    return { ...result, path: null };
  }
  const bytes = await writeImported(result.assets, options.out);
  console.log(`wrote ${relative(ROOT, options.out)} (${(bytes / 1024).toFixed(1)} kB)`);
  return { ...result, path: options.out };
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  try {
    await main();
  } catch (error) {
    console.error(`import failed: ${error instanceof Error ? error.message : error}`);
    console.error('the catalogue on disk was left untouched');
    process.exitCode = 1;
  }
}
