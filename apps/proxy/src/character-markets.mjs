import { base58Decode } from '../../../packages/core/src/tx.js';
import { catalogueIdForMint } from '../../web/collector/asset-mints.js';
import { SKR_MINT } from './skr-staking.mjs';

const MAX_ASSETS = 80;
const MAX_PENDING_ASSETS = 4 * MAX_ASSETS;
const MAX_CACHE_SIZE = 1024;
const MAX_IDS_PER_BATCH = 40;
const CALLS_PER_MINUTE = 18;
const MINUTE = 60_000;
const MISSING_TTL = 2 * MINUTE;
const RETRY_TTL = 10_000;
const MAX_QUOTE_AGE = 10 * MINUTE;
const MAX_CLOCK_SKEW = 30_000;
const INVALID_BASE58 = /[^1-9A-HJ-NP-Za-km-z]/;
const COINGECKO_ID = /^[a-z0-9][a-z0-9-]{0,127}$/;
const MARKET_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

export function characterMarketAssets(url) {
  const all = [...url.searchParams];
  const keys = all.length === 1 && all[0][0] === 'assets' ? all[0][1].split(',') : [];
  if (!keys.length || keys.length > MAX_ASSETS || keys.some((key) =>
    key !== 'solana' && (key.length < 32 || key.length > 44 || INVALID_BASE58.test(key) || base58Decode(key).length !== 32))) {
    throw Object.assign(new Error(`Supply 1 to ${MAX_ASSETS} assets as solana or exact Solana mint addresses.`), { status: 400 });
  }
  return [...new Set(keys)];
}

async function marketIdentity(key, discoveries) {
  if (key === 'solana') return { id: key };
  // CoinGecko's Seeker entry links to the exact mint published by Solana Mobile.
  if (key === SKR_MINT) return { id: 'seeker' };
  const catalogueId = catalogueIdForMint(key);
  if (catalogueId) return { id: catalogueId };
  const { provenance } = await discoveries?.get(key, { enrich: false }) ?? {};
  if (provenance?.chain !== 'solana-mainnet' || provenance.mint !== key) return null;
  const { coingeckoId: id } = provenance;
  if (provenance.metadataStatus === 'verified' && provenance.metadataSource === 'coingecko' &&
      typeof id === 'string' && id.trim() === id && COINGECKO_ID.test(id)) return { id };
  // A saved discovery is a mint previously observed in SPL token holdings.
  return { contract: key };
}

const finite = (value) => Number.isFinite(value) ? value : null;
const positive = (value) => Number.isFinite(value) && value > 0 ? value : null;
const nonnegative = (value) => Number.isFinite(value) && value >= 0 ? value : null;
const isFresh = (time, now) => Number.isFinite(time) && time >= now - MAX_QUOTE_AGE && time <= now + MAX_CLOCK_SKEW;

function parseMarketTimestamp(value) {
  if (typeof value !== 'string' || !MARKET_TIMESTAMP.test(value)) return NaN;
  const localDateTime = value.slice(0, 19);
  const localTime = Date.parse(`${localDateTime}Z`);
  // Date.parse can roll an impossible date, such as February 30, into the next month.
  if (!Number.isFinite(localTime) || !new Date(localTime).toISOString().startsWith(localDateTime)) return NaN;
  return Date.parse(value);
}

function marketEventDate(value, now) {
  const time = parseMarketTimestamp(value);
  return Number.isFinite(time) && time <= now + MAX_CLOCK_SKEW ? new Date(time).toISOString() : null;
}

function marketAt(time, now, fields) {
  if (!isFresh(time, now) || Object.values(fields).every((value) => value === null)) return null;
  return { ...fields, asOf: new Date(time).toISOString(), source: 'coingecko' };
}

function coinMarket(row, now) {
  const market = marketAt(parseMarketTimestamp(row.last_updated), now, {
    priceUsd: positive(row.current_price),
    change24hPct: finite(row.price_change_percentage_24h),
    circulatingSupply: positive(row.circulating_supply),
    totalVolumeUsd: nonnegative(row.total_volume),
    marketCapUsd: positive(row.market_cap),
    rank: Number.isSafeInteger(row.market_cap_rank) ? positive(row.market_cap_rank) : null,
    fdvUsd: positive(row.fully_diluted_valuation),
    high24hUsd: positive(row.high_24h),
    low24hUsd: positive(row.low_24h),
    totalSupply: positive(row.total_supply),
    maxSupply: positive(row.max_supply),
    athUsd: positive(row.ath),
    atlUsd: positive(row.atl),
  });
  if (!market) return null;
  return { ...market, athAt: marketEventDate(row.ath_date, now), atlAt: marketEventDate(row.atl_date, now) };
}

function contractMarket(row, now) {
  if (!row || !Number.isSafeInteger(row.last_updated_at)) return null;
  return marketAt(row.last_updated_at * 1000, now, {
    priceUsd: positive(row.usd),
    change24hPct: finite(row.usd_24h_change),
    circulatingSupply: null,
    totalVolumeUsd: nonnegative(row.usd_24h_vol),
    marketCapUsd: positive(row.usd_market_cap),
  });
}

function retryDelay(value, now) {
  const delay = /^\d+$/.test(value ?? '') ? Number(value) * 1000 : Date.parse(value) - now;
  return Number.isFinite(delay) ? Math.max(MINUTE, delay) : MINUTE;
}

export function createCharacterMarkets({
  discoveries,
  fetchImpl = globalThis.fetch,
  now = Date.now,
  baseUrl = process.env.COINGECKO_BASE_URL,
  proKey = process.env.COINGECKO_API_KEY,
  demoKey = process.env.COINGECKO_DEMO_API_KEY,
} = {}) {
  const base = (baseUrl ?? (proKey ? 'https://pro-api.coingecko.com/api/v3' : 'https://api.coingecko.com/api/v3')).replace(/\/+$/, '');
  const headers = { accept: 'application/json' };
  if (proKey) headers['x-cg-pro-api-key'] = proKey;
  else if (demoKey) headers['x-cg-demo-api-key'] = demoKey;

  const cache = new Map();
  const pending = new Map();
  let backoffUntil = 0;
  let calls = [];

  function remember(key, market, ttl) {
    cache.delete(key);
    cache.set(key, { market, expiresAt: now() + ttl });
    if (cache.size > MAX_CACHE_SIZE) cache.delete(cache.keys().next().value);
  }

  function cached(key) {
    const entry = cache.get(key);
    const time = now();
    if (entry?.expiresAt > time && (!entry.market || isFresh(Date.parse(entry.market.asOf), time))) return entry;
    cache.delete(key);
    return undefined;
  }

  async function request(path, query) {
    const time = now();
    if (time < backoffUntil) return null;
    calls = calls.filter((at) => at > time - MINUTE);
    if (calls.length >= CALLS_PER_MINUTE) return null;
    calls.push(time);
    try {
      const response = await fetchImpl(`${base}${path}?${new URLSearchParams(query)}`, {
        headers, signal: AbortSignal.timeout(3500), redirect: 'error',
      });
      if (response.status === 429) {
        const received = now();
        backoffUntil = Math.max(backoffUntil, received + retryDelay(response.headers.get('retry-after'), received));
      }
      if (response.status === 401 || response.status === 403) backoffUntil = Math.max(backoffUntil, now() + MINUTE);
      return response.ok ? await response.json() : null;
    } catch {
      return null;
    }
  }

  async function fetchCoins(ids, keysById) {
    const payload = await request('/coins/markets', {
      vs_currency: 'usd', ids: ids.join(','), per_page: String(ids.length), precision: 'full',
    });
    const valid = Array.isArray(payload);
    const rows = new Map(valid ? payload.filter((row) => row?.id).map((row) => [row.id, row]) : []);
    for (const id of ids) {
      const row = rows.get(id);
      const market = row ? coinMarket(row, now()) : null;
      for (const key of keysById.get(id)) remember(key, market, market ? MINUTE : valid ? MISSING_TTL : RETRY_TTL);
    }
  }

  async function fetchContracts(contracts) {
    const payload = await request('/simple/token_price/solana', {
      vs_currencies: 'usd', contract_addresses: contracts.join(','), precision: 'full',
      include_market_cap: 'true', include_24hr_vol: 'true', include_24hr_change: 'true', include_last_updated_at: 'true',
    });
    const valid = Boolean(payload && typeof payload === 'object' && !Array.isArray(payload));
    for (const mint of contracts) {
      const market = valid && Object.hasOwn(payload, mint) ? contractMarket(payload[mint], now()) : null;
      remember(mint, market, market ? MINUTE : valid ? MISSING_TTL : RETRY_TTL);
    }
  }

  async function load(keys) {
    const resolved = await Promise.allSettled(keys.map((key) => marketIdentity(key, discoveries)));
    const keysById = new Map();
    const contracts = [];
    for (const [index, result] of resolved.entries()) {
      const key = keys[index];
      const identity = result.value;
      if (identity?.id) {
        if (!keysById.has(identity.id)) keysById.set(identity.id, []);
        keysById.get(identity.id).push(key);
      } else if (identity?.contract) {
        contracts.push(identity.contract);
      } else {
        remember(key, null, RETRY_TTL);
      }
    }

    const ids = [...keysById.keys()];
    const batches = [];
    for (let i = 0; i < ids.length; i += MAX_IDS_PER_BATCH) {
      batches.push(fetchCoins(ids.slice(i, i + MAX_IDS_PER_BATCH), keysById));
    }
    if (contracts.length) batches.push(fetchContracts(contracts));
    await Promise.all(batches);
  }

  return async function readMarkets(keys) {
    const start = [];
    const waits = new Set();
    for (const key of keys) {
      if (cached(key)) continue;
      const work = pending.get(key);
      if (work) waits.add(work);
      else if (pending.size + start.length < MAX_PENDING_ASSETS) start.push(key);
    }

    if (start.length) {
      const work = load(start).finally(() => {
        for (const key of start) pending.delete(key);
      });
      for (const key of start) pending.set(key, work);
      waits.add(work);
    }
    await Promise.all(waits);
    const markets = {};
    for (const key of keys) {
      const market = cached(key)?.market;
      if (market) markets[key] = market;
    }
    return markets;
  };
}
