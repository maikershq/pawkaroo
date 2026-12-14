const ASSET_CLASSES = new Set([
  'coin',
  'onchain-token',
  'stablecoin',
  'tokenized-stock',
  'commodity',
  'rwa',
]);

const DEFAULTS = {
  volatilityPct: 40,
  drawdownPct: 30,
  volumeUsd: 0,
  liquidityUsd: 0,
  ageDays: 30,
  securityScore: 50,
};

function numberOr(value, fallback, missing, key, min, max) {
  const parsed = typeof value === 'number' && Number.isFinite(value) ? value : null;
  if (parsed === null) {
    // A layer above may already have declared this key missing, and the screen prints
    // the list: the same metric twice reads as two gaps ("securityScore, securityScore").
    if (!missing.includes(key)) missing.push(key);
    return fallback;
  }
  return Math.min(max, Math.max(min, parsed));
}

/**
 * Turn a raw asset payload into the snapshot the genome is derived from.
 * Every missing metric falls back to a neutral value and is recorded, so a
 * familiar built from thin data is honest about it rather than invented.
 */
export function normaliseSnapshot(raw) {
  if (!raw || typeof raw !== 'object') {
    throw new TypeError('snapshot must be an object');
  }
  const id = String(raw.id ?? '').trim();
  if (!id) {
    throw new Error('snapshot.id is required');
  }

  const missing = [];
  const assetClass = ASSET_CLASSES.has(raw.assetClass) ? raw.assetClass : 'coin';
  if (!ASSET_CLASSES.has(raw.assetClass)) missing.push('assetClass');
  // A layer above may already know a value is a fallback rather than a reading:
  // the live mapping declares exactly that. Its list is kept, not overwritten.
  const declared = Array.isArray(raw.missing) ? raw.missing.map(String) : [];
  for (const key of declared) {
    if (!missing.includes(key)) missing.push(key);
  }

  const symbol = String(raw.symbol ?? id.slice(0, 4)).toUpperCase();

  return Object.freeze({
    id,
    symbol,
    name: String(raw.name ?? symbol),
    assetClass,
    priceUsd: numberOr(raw.priceUsd, 0, missing, 'priceUsd', 0, Number.MAX_SAFE_INTEGER),
    change24hPct: numberOr(raw.change24hPct, 0, missing, 'change24hPct', -100, 10000),
    volatilityPct: numberOr(raw.volatilityPct, DEFAULTS.volatilityPct, missing, 'volatilityPct', 0, 500),
    drawdownPct: numberOr(raw.drawdownPct, DEFAULTS.drawdownPct, missing, 'drawdownPct', 0, 100),
    volumeUsd: numberOr(raw.volumeUsd, DEFAULTS.volumeUsd, missing, 'volumeUsd', 0, Number.MAX_SAFE_INTEGER),
    liquidityUsd: numberOr(raw.liquidityUsd, DEFAULTS.liquidityUsd, missing, 'liquidityUsd', 0, Number.MAX_SAFE_INTEGER),
    ageDays: numberOr(raw.ageDays, DEFAULTS.ageDays, missing, 'ageDays', 0, 100000),
    securityScore: numberOr(raw.securityScore, DEFAULTS.securityScore, missing, 'securityScore', 0, 100),
    capturedAt: raw.capturedAt ? String(raw.capturedAt) : null,
    source: raw.source === 'live' ? 'live' : 'fixture',
    missing: Object.freeze(missing),
    proxies: Object.freeze(Array.isArray(raw.proxies) ? raw.proxies.map(String) : []),
    // The token's logo as its data source serves it; https only, never invented.
    image: typeof raw.image === 'string' && raw.image.startsWith('https://') ? raw.image : null,
  });
}
