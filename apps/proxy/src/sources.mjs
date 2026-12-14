// Fetch the verified asset set, CoinGecko first and Jupiter as the fallback.
//
// Two reasons this lives beside the server rather than in the core: it is the only
// part that touches the network, and it takes its fetch as an argument, so the
// tests can drive every branch — a 429, a thin answer, both sources down — without
// a socket. The mapping and the policy are in packages/core/src/sources.js.
//
// Neither endpoint needs a key. A COINGECKO_API_KEY does two things: it moves the
// calls to the pro host, which is the one that accepts the key, and it raises the
// rate limit from handfuls per minute to thousands.

import {
  ARENA_DEFAULTS,
  IMPORT_DEFAULTS,
  assetsFromCoinGeckoMarkets,
  assetsFromJupiterTokens,
  mergeArenaSources,
  selectArenaTokens,
  selectVerified,
} from '../../../packages/core/src/sources.js';

export const JUPITER_TOKENS_URL = 'https://lite-api.jup.ag/tokens/v2/tag?query=verified';

const PUBLIC_HOST = 'https://api.coingecko.com/api/v3';
const PRO_HOST = 'https://pro-api.coingecko.com/api/v3';

export const coingeckoBase = (apiKey) => (apiKey ? PRO_HOST : PUBLIC_HOST);

/** The two CoinGecko calls the import makes: one for the family, one for the stables. */
export function coingeckoUrls({ apiKey = null, perPage = 250 } = {}) {
  const base = coingeckoBase(apiKey);
  const markets = (category) =>
    `${base}/coins/markets?vs_currency=usd&category=${category}&order=market_cap_desc&per_page=${perPage}&page=1&sparkline=false`;
  return { markets: markets('solana-ecosystem'), stables: markets('stablecoins') };
}

/**
 * The arena roster reads the whole Solana category, not its first page. The
 * category is larger than one 250-row response, and taking page one is how the
 * park catalogue quietly became a top-sixty instead of a market.
 */
export function arenaMarketsUrl({ apiKey = null, page = 1, perPage = ARENA_DEFAULTS.perPage, category = 'solana-ecosystem' } = {}) {
  return `${coingeckoBase(apiKey)}/coins/markets?vs_currency=usd&category=${category}&order=market_cap_desc&per_page=${perPage}&page=${page}&sparkline=false`;
}

const reason = (error) => (error instanceof Error ? error.message : String(error));

/** Jupiter tags arrive as ids or as objects, depending on the endpoint version. */
const tagIds = (tags) =>
  (Array.isArray(tags) ? tags : [])
    .map((tag) => (typeof tag === 'string' ? tag : tag?.id))
    .filter((tag) => typeof tag === 'string');

/** The verified tag is the claim the endpoint makes; the flag is the second witness. */
const isVerifiedToken = (token) =>
  token?.isVerified === true || tagIds(token?.tags).includes('verified');

/**
 * Try CoinGecko, fall back to Jupiter, and refuse to return a catalogue that is too
 * thin to be useful: a nearly empty file is worse than a loud failure, because the
 * app would ship it to a phone as if it were the market.
 *
 * Resolves with { assets, source, attempts } so the caller can report what happened,
 * and rejects only when neither source produced enough.
 */
export async function importVerifiedAssets({
  fetchJson,
  now = new Date(),
  limit = IMPORT_DEFAULTS.limit,
  minMarketCapUsd = IMPORT_DEFAULTS.minMarketCapUsd,
  minVolumeUsd = IMPORT_DEFAULTS.minVolumeUsd,
  minAssets = IMPORT_DEFAULTS.minAssets,
  apiKey = null,
} = {}) {
  if (typeof fetchJson !== 'function') throw new TypeError('importVerifiedAssets needs a fetchJson');
  const policy = { limit, minMarketCapUsd, minVolumeUsd };
  const attempts = [];

  try {
    const urls = coingeckoUrls({ apiKey, perPage: Math.max(limit, 250) });
    const [markets, stables] = await Promise.all([fetchJson(urls.markets), fetchJson(urls.stables)]);
    const stableIds = new Set((Array.isArray(stables) ? stables : []).map((row) => row?.id).filter(Boolean));
    const assets = selectVerified(assetsFromCoinGeckoMarkets(markets, { stableIds, now }), policy);
    attempts.push({ source: 'coingecko', ok: true, count: assets.length });
    if (assets.length >= minAssets) return { assets, source: 'coingecko', attempts };
    attempts.at(-1).reason = `fewer than ${minAssets} assets cleared the floors`;
  } catch (error) {
    attempts.push({ source: 'coingecko', ok: false, count: 0, error: reason(error) });
  }

  try {
    const assets = selectVerified(assetsFromJupiterTokens(await fetchJson(JUPITER_TOKENS_URL), { now }), policy);
    attempts.push({ source: 'jupiter', ok: true, count: assets.length });
    if (assets.length >= minAssets) return { assets, source: 'jupiter', attempts };
    attempts.at(-1).reason = `fewer than ${minAssets} assets cleared the floors`;
  } catch (error) {
    attempts.push({ source: 'jupiter', ok: false, count: 0, error: reason(error) });
  }

  const detail = attempts.map((attempt) => `${attempt.source}: ${attempt.error ?? attempt.reason}`).join('; ');
  throw new Error(`no verified assets, from either source (${detail})`);
}

/**
 * The arena roster: every Solana token the two feeds publish, with the whole
 * CoinGecko category read page by page and no volume gate.
 *
 * Unlike `importVerifiedAssets`, this is not a fallback chain. CoinGecko brings
 * the price authority and the stablecoin classification; Jupiter brings the
 * mints, creation dates and verified tokens the category missed. The source's
 * own list is the membership rule: an unpriced token is still a token, and the
 * arena can draw a fighter for it.
 */
export async function importArenaRoster({
  fetchJson,
  now = new Date(),
  apiKey = null,
  perPage = ARENA_DEFAULTS.perPage,
  maxPages = ARENA_DEFAULTS.maxPages,
  delayMs = 1200,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
} = {}) {
  if (typeof fetchJson !== 'function') throw new TypeError('importArenaRoster needs a fetchJson');
  const pages = Math.max(1, Math.min(ARENA_DEFAULTS.maxPages, Math.trunc(maxPages) || ARENA_DEFAULTS.maxPages));
  const size = Math.max(1, Math.min(ARENA_DEFAULTS.perPage, Math.trunc(perPage) || ARENA_DEFAULTS.perPage));
  const attempts = [];

  // The stable set only decides an asset class. A failure here costs the stable
  // label, never the roster, so it is recorded and the import continues.
  let stableIds = new Set();
  try {
    const stables = await fetchJson(arenaMarketsUrl({ apiKey, category: 'stablecoins', perPage: size }));
    stableIds = new Set((Array.isArray(stables) ? stables : []).map((row) => row?.id).filter(Boolean));
  } catch (error) {
    attempts.push({ source: 'coingecko-stables', ok: false, count: 0, error: reason(error) });
  }

  const rows = [];
  let readPages = 0;
  let complete = false;
  let coinGeckoError = null;
  try {
    for (let page = 1; page <= pages; page += 1) {
      const payload = await fetchJson(arenaMarketsUrl({ apiKey, page, perPage: size }));
      const batch = Array.isArray(payload) ? payload : [];
      rows.push(...batch);
      readPages = page;
      if (batch.length < size) {
        complete = true;
        break;
      }
      if (page < pages) await sleep(delayMs);
    }
  } catch (error) {
    coinGeckoError = error;
  }
  const coinGeckoAssets = selectArenaTokens(assetsFromCoinGeckoMarkets(rows, { stableIds, now, includeUnpriced: true }));
  attempts.push({
    source: 'coingecko',
    ok: !coinGeckoError,
    count: coinGeckoAssets.length,
    pages: readPages,
    complete,
    ...(coinGeckoError ? { error: reason(coinGeckoError) } : {}),
  });

  let jupiterAssets = [];
  try {
    const tokens = await fetchJson(JUPITER_TOKENS_URL);
    const verified = (Array.isArray(tokens) ? tokens : []).filter(isVerifiedToken);
    jupiterAssets = selectArenaTokens(assetsFromJupiterTokens(verified, { now, includeUnpriced: true }));
    attempts.push({ source: 'jupiter', ok: true, count: jupiterAssets.length });
  } catch (error) {
    attempts.push({ source: 'jupiter', ok: false, count: 0, error: reason(error) });
  }

  const assets = mergeArenaSources(coinGeckoAssets, jupiterAssets);
  if (!assets.length) {
    const detail = attempts.map((attempt) => `${attempt.source}: ${attempt.error ?? `${attempt.count} records`}`).join('; ');
    throw new Error(`no arena roster from either source (${detail})`);
  }
  return {
    assets,
    sources: [...new Set(assets.map((asset) => asset.verifiedBy))].sort(),
    pages: readPages,
    complete,
    attempts,
    capturedAt: now.toISOString(),
  };
}

/**
 * Where a coin's age and its price history live: a market row carries neither.
 *
 * The chart is asked for `days=max`, not a recent window, because its first point is
 * the only listing date most assets have: 59 of 60 have no genesis date, so the start
 * of the series is what tells the habitat whether it is a seedling or a ruin.
 */
export const coinHistoryUrls = (base, id) => ({
  detail: `${base}/coins/${encodeURIComponent(id)}?localization=false&tickers=false&community_data=false&developer_data=false&sparkline=false&market_data=false`,
  chart: `${base}/coins/${encodeURIComponent(id)}/market_chart?vs_currency=usd&days=max`,
});

/**
 * Ask each imported coin for its own page and chart. Best effort by design: a coin
 * that times out or has no history is left as it was, because a record that says
 * `ageDays` is missing is already a state the app can draw.
 */
export async function importCoinHistory(assets, {
  fetchJson,
  apiKey = null,
  delayMs = 0,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  onProgress = null,
} = {}) {
  if (typeof fetchJson !== 'function') throw new TypeError('importCoinHistory needs a fetchJson');
  const base = coingeckoBase(apiKey);
  const histories = [];
  for (const asset of Array.isArray(assets) ? assets : []) {
    const urls = coinHistoryUrls(base, asset.coingeckoId ?? asset.id);
    try {
      const payload = await fetchJson(urls.detail);
      const chart = await fetchJson(urls.chart);
      histories.push({ id: asset.id, payload, chart });
    } catch (error) {
      onProgress?.({ id: asset.id, ok: false, error: reason(error) });
    }
    if (delayMs) await sleep(delayMs);
  }
  return histories;
}
