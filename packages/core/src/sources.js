// Turn the two market feeds into the asset records the app already understands.
//
// Kept here, next to the snapshot and the genome, for the reason live.js gives:
// a mapping that can only run against a paid API never gets tested. Everything
// below is a pure function of a payload, so the tests pin the whole policy and the
// only thing the server adds is transport.
//
// What a feed cannot answer is declared in `missing` rather than filled with a
// plausible number: 30-day volatility and drawdown need a price history, and no
// security score exists in either source. The genome already treats a missing
// input as neutral, and it says so on the familiar.

import { ageDaysFrom, ageDaysFromChart, closesFromChart, drawdownFromCloses, volatilityFromCloses } from './live.js';

export const IMPORT_DEFAULTS = Object.freeze({
  limit: 60,
  minMarketCapUsd: 25_000_000,
  minVolumeUsd: 2_000_000,
  minAssets: 12,
});

/**
 * The arena roster is a different question from the park shelf. The shelf is
 * bounded by the characters somebody has drawn; the arena wants every token the
 * two sources publish, because a challenger nobody can fight is not a roster.
 * There is deliberately no volume or market-cap gate here: the owner removed
 * the high-volume filter on 2026-12-13, so membership is the source's list.
 */
export const ARENA_DEFAULTS = Object.freeze({
  perPage: 250,
  maxPages: 40,
});

// What counts as a native coin rather than a token: CoinGecko names it one way and
// Jupiter, which has no CoinGecko ids, names it by wrapped mint.
const NATIVE_IDS = new Set(['solana', 'wrapped-solana']);
const NATIVE_MINTS = new Set(['So11111111111111111111111111111111111111112']);

const finite = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null);

/** A price or a size only counts when it is strictly positive. */
const positive = (value) => {
  const number = finite(value);
  return number !== null && number > 0 ? number : null;
};

/** Jupiter tags arrive as ids or as objects, depending on the endpoint version. */
const tagIds = (tags) =>
  (Array.isArray(tags) ? tags : [])
    .map((tag) => (typeof tag === 'string' ? tag : tag?.id))
    .filter((tag) => typeof tag === 'string');

/**
 * The strongest class the evidence supports, and no more. CoinGecko can only say
 * stable/coin/token, because its category is the only hint it publishes; Jupiter
 * tags carry rwa and stocks, so the same rule reads better data when it is there.
 */
export function classifyAsset({ id = '', mint = null, symbol = '', tags = [], stableIds = new Set() }) {
  if (stableIds.has(id) || tags.includes('stable')) return 'stablecoin';
  if (tags.includes('stocks')) return 'tokenized-stock';
  if (tags.includes('rwa')) return 'rwa';
  if (NATIVE_IDS.has(id) || (mint && NATIVE_MINTS.has(mint))) return 'coin';
  return 'onchain-token';
}

const symbolFor = (row, id) => String(row?.symbol ?? '').trim().toUpperCase() || id.slice(0, 4).toUpperCase();

/**
 * `/coins/markets` rows become records. The price authority is CoinGecko; the
 * address, the age and the history are simply not in this payload, so a CoinGecko
 * asset has no mint and no age until a per-coin call fills them.
 */
export function assetsFromCoinGeckoMarkets(rows, { stableIds = new Set(), now = new Date(), includeUnpriced = false } = {}) {
  const assets = [];
  for (const row of Array.isArray(rows) ? rows : []) {
    const id = String(row?.id ?? '').trim();
    const priceUsd = positive(row?.current_price);
    if (!id || (priceUsd === null && !includeUnpriced)) continue;
    const symbol = symbolFor(row, id);
    const volumeUsd = positive(row?.total_volume) ?? 0;
    assets.push({
      id,
      coingeckoId: id,
      mint: null,
      symbol,
      name: String(row?.name ?? symbol).trim() || symbol,
      assetClass: classifyAsset({ id, symbol, stableIds }),
      priceUsd: priceUsd ?? 0,
      change24hPct: finite(row?.price_change_percentage_24h) ?? 0,
      marketCapUsd: positive(row?.market_cap) ?? 0,
      volumeUsd,
      // Depth is not published per market row. Volume stands in, and the record
      // says which of the two it is holding.
      liquidityUsd: volumeUsd,
      capturedAt: now.toISOString(),
      source: 'imported',
      verifiedBy: 'coingecko',
      image: typeof row?.image === 'string' ? row.image : null,
      missing: ['volatilityPct', 'drawdownPct', 'ageDays', 'securityScore', ...(priceUsd === null ? ['priceUsd'] : [])],
      proxies: ['liquidityFromVolume'],
    });
  }
  return assets;
}

/**
 * Jupiter verified tokens become records. This source has no CoinGecko id, so it
 * leaves that null rather than guessing one from the ticker, and it does carry the
 * two things the primary cannot: the mint and the creation date.
 */
export function assetsFromJupiterTokens(tokens, { now = new Date(), includeUnpriced = false } = {}) {
  const assets = [];
  const used = new Set();
  for (const token of Array.isArray(tokens) ? tokens : []) {
    const mint = String(token?.id ?? '').trim();
    const priceUsd = positive(token?.usdPrice);
    if (!mint || (priceUsd === null && !includeUnpriced)) continue;
    const tags = tagIds(token?.tags);
    const symbol = symbolFor(token, mint);
    // Tickers repeat in this set — three different mints call themselves USDC — so
    // the slug takes a mint prefix when it has to, and never collides in the catalogue.
    const base = symbol.toLowerCase() || mint;
    const id = used.has(base) ? `${base}-${mint.slice(0, 4).toLowerCase()}` : base;
    used.add(id);
    const stats = token?.stats24h ?? {};
    const volume = (finite(stats.buyVolume) ?? 0) + (finite(stats.sellVolume) ?? 0);
    const created = token?.createdAt ? new Date(token.createdAt) : null;
    const ageDays =
      created && !Number.isNaN(created.getTime()) ? Math.max(0, Math.floor((now.getTime() - created.getTime()) / 86_400_000)) : null;
    const record = {
      id,
      coingeckoId: null,
      mint,
      symbol,
      name: String(token?.name ?? symbol).trim() || symbol,
      assetClass: classifyAsset({ mint, symbol, tags }),
      priceUsd: priceUsd ?? 0,
      change24hPct: finite(stats.priceChange) ?? 0,
      marketCapUsd: positive(token?.mcap) ?? 0,
      volumeUsd: volume,
      liquidityUsd: positive(token?.liquidity) ?? 0,
      capturedAt: now.toISOString(),
      source: 'imported',
      verifiedBy: 'jupiter',
      image: typeof token?.icon === 'string' ? token.icon : null,
      missing: ['volatilityPct', 'drawdownPct', 'securityScore', ...(priceUsd === null ? ['priceUsd'] : [])],
      proxies: ['liquidityFromMarket'],
    };
    if (ageDays !== null) record.ageDays = ageDays;
    else record.missing.push('ageDays');
    assets.push(record);
  }
  return assets;
}

/**
 * The policy: above both floors, biggest market cap first, cut to the limit. One
 * function so the fallback cannot accidentally be held to a different bar than the
 * primary.
 */
export function selectVerified(assets, { limit, minMarketCapUsd, minVolumeUsd } = IMPORT_DEFAULTS) {
  const floorCap = minMarketCapUsd ?? IMPORT_DEFAULTS.minMarketCapUsd;
  const floorVolume = minVolumeUsd ?? IMPORT_DEFAULTS.minVolumeUsd;
  return (Array.isArray(assets) ? assets : [])
    .filter((asset) => asset.marketCapUsd >= floorCap && asset.volumeUsd >= floorVolume)
    .sort((left, right) => right.marketCapUsd - left.marketCapUsd || left.id.localeCompare(right.id))
    .slice(0, limit ?? IMPORT_DEFAULTS.limit);
}

/**
 * The catalogue the app serves: everything curated, then everything imported that
 * curation did not already cover. A hand-written id wins, so a person can always
 * correct an import by writing the record down.
 */
export function mergeAssets(handWritten, imported) {
  const hand = Array.isArray(handWritten) ? handWritten : [];
  const seen = new Set(hand.map((asset) => asset.id));
  const extra = (Array.isArray(imported) ? imported : []).filter((asset) => asset && !seen.has(asset.id));
  return [...hand, ...extra];
}

/**
 * `/coins/markets` cannot answer the three inputs the habitat leans on hardest, and
 * the per-coin payload plus its chart can: when the project started, and how far the
 * price has swung since. Without them a record falls back to a neutral age of 30
 * days, which reads as "young": 57 of 62 habitats shipped in the same state.
 *
 * Filled only from real payloads, and labelled: an age taken from the first point of
 * the price history — which every listed asset has — is recorded in `proxies`. A coin
 * with neither a genesis date nor a usable chart keeps the key in `missing` rather
 * than gaining a plausible number.
 */
export function enrichFromCoinHistory(assets, histories, { now = new Date() } = {}) {
  const byId = new Map();
  for (const entry of Array.isArray(histories) ? histories : []) {
    if (entry?.id) byId.set(String(entry.id), entry);
  }
  return (Array.isArray(assets) ? assets : []).map((asset) => {
    const entry = byId.get(asset.id);
    if (!entry) return asset;
    const closes = closesFromChart(entry.chart);
    // The whole series answers one question — when the asset started — and the recent
    // window answers the other two. Measuring drawdown from an all-time high makes
    // every asset old enough to have one read as distressed, which is how a catalogue
    // of fourteen weathers ended up as one.
    const recent = closes.slice(-90);
    const genesisAge = ageDaysFrom(entry.payload?.genesis_date, now);
    const chartAge = ageDaysFromChart(entry.chart, now);
    const filled = {
      ageDays: genesisAge ?? chartAge,
      volatilityPct: volatilityFromCloses(recent),
      drawdownPct: drawdownFromCloses(recent),
    };
    const known = Object.entries(filled).filter(([, value]) => value !== null && value !== undefined);
    if (!known.length) return asset;
    const record = { ...asset, missing: [...(asset.missing ?? [])] };
    for (const [key, value] of known) {
      record[key] = value;
      record.missing = record.missing.filter((missing) => missing !== key);
    }
    if (genesisAge === null && chartAge !== null) {
      record.proxies = [...new Set([...(asset.proxies ?? []), 'ageFromFirstChartPoint'])];
    }
    return record;
  });
}

/**
 * The catalogue a refresh is allowed to produce.
 *
 * A refresh used to replace the file outright, and the file is the shelf: one run
 * quietly dropped four assets the art had drawn and added two it had not
 * (owner, 2026-12-12). Market membership changes every hour; the pictures do not. So
 * the set of assets is kept, each one takes the freshest numbers it has, and a
 * newcomer is let in only when `drawable` says a character exists for it.
 *
 * Fetched order is market order and is kept; assets that have fallen out of the fetch
 * but are still in the catalogue keep their place at the end, with the record they
 * already had.
 */
export function refreshCatalogue(fetched, previous, { drawable = null } = {}) {
  const canDraw = drawable instanceof Set ? (id) => drawable.has(id) : () => true;
  const latest = new Map();
  for (const asset of Array.isArray(previous) ? previous : []) {
    if (asset?.id) latest.set(String(asset.id), asset);
  }
  const seen = new Set();
  const out = [];
  for (const asset of Array.isArray(fetched) ? fetched : []) {
    const id = String(asset?.id ?? '');
    if (!id || seen.has(id) || !canDraw(id)) continue;
    seen.add(id);
    out.push(asset);
  }
  for (const [id, asset] of latest) {
    if (seen.has(id) || !canDraw(id)) continue;
    seen.add(id);
    out.push(asset);
  }
  return out;
}

/**
 * The arena roster has no volume or market-cap gate. Every record a source
 * publishes is kept, in trade order, so the arena can offer a challenger for a
 * token that has never traded a dollar and for one that trades a billion.
 */
export function selectArenaTokens(assets) {
  return (Array.isArray(assets) ? assets : [])
    .filter((asset) => asset?.id)
    .sort((left, right) => (right.volumeUsd ?? 0) - (left.volumeUsd ?? 0)
      || (right.marketCapUsd ?? 0) - (left.marketCapUsd ?? 0)
      || String(left.id).localeCompare(String(right.id)));
}

/** A ticker is the first key two feeds share; a name or a price confirms it. */
const symbolKey = (asset) => String(asset?.symbol ?? '').trim().toUpperCase();
const nameKey = (asset) => String(asset?.name ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * One roster from two feeds, with no token thrown away for being small.
 *
 * CoinGecko is the primary because it is the price authority and its record
 * survives the park's snapshot pipeline. Jupiter contributes its verified list,
 * the mints and the creation dates. A Jupiter token is the same listing as a
 * CoinGecko one when its ticker matches and either its name is the same or its
 * price is within 1% of the primary's. Everything else is kept, even when two
 * different projects share a ticker: the arena is a catalogue of the market, not
 * a ticker dictionary.
 */
export function mergeArenaSources(primary, secondary) {
  const out = [];
  const ids = new Set();
  const bySymbol = new Map();
  const index = (asset) => {
    const key = symbolKey(asset);
    if (!key) return;
    if (!bySymbol.has(key)) bySymbol.set(key, []);
    bySymbol.get(key).push(asset);
  };
  const add = (asset) => {
    const id = String(asset?.id ?? '');
    if (!id || ids.has(id)) return false;
    ids.add(id);
    out.push(asset);
    index(asset);
    return true;
  };
  for (const asset of Array.isArray(primary) ? primary : []) add(asset);
  for (const asset of Array.isArray(secondary) ? secondary : []) {
    if (ids.has(String(asset?.id ?? ''))) continue;
    const key = symbolKey(asset);
    const group = key ? bySymbol.get(key) ?? [] : [];
    const duplicate = group.some((known) => {
      const sameName = nameKey(asset) && nameKey(asset) === nameKey(known);
      const priced = (asset.priceUsd ?? 0) > 0 && (known.priceUsd ?? 0) > 0;
      const samePrice = priced && Math.abs(asset.priceUsd / known.priceUsd - 1) <= 0.01;
      return sameName || samePrice;
    });
    if (duplicate) continue;
    add(asset);
  }
  return out.sort((left, right) => (right.volumeUsd ?? 0) - (left.volumeUsd ?? 0)
    || (right.marketCapUsd ?? 0) - (left.marketCapUsd ?? 0)
    || String(left.id).localeCompare(String(right.id)));
}
