export const GEM_TIERS = Object.freeze([
  null,
  Object.freeze({ name: 'Single-cut', minPriceUsd: 0 }),
  Object.freeze({ name: 'Double-cut', minPriceUsd: 1 }),
  Object.freeze({ name: 'Triple-cut', minPriceUsd: 100 }),
]);

export const MOMENTUM_COLORS = Object.freeze({ up: '#78e8aa', flat: '#ffd487', down: '#ef9caf' });
export const MOMENTUM_THRESHOLD_PCT = 2;
export const SPARK_THRESHOLDS = Object.freeze([.1, 5, 20]);
export const SHARE_THRESHOLDS = Object.freeze([1e-8, 1e-6, 1e-4, .01]);
const SHARE_SCALES = [.91, .96, 1.025, 1.085, 1.14];
const PEARL = '#d9e8ed';
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_TOKEN_RAW = 18446744073709551615n;
const ISO_TIMESTAMP = /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

function rawAmount(value) {
  if (typeof value !== 'string' || !/^\d{1,20}$/.test(value)) return null;
  const raw = BigInt(value);
  return raw <= MAX_TOKEN_RAW ? raw : null;
}

function freshMarket(market, now) {
  if (market?.source !== 'coingecko' || typeof market.asOf !== 'string' || !Number.isFinite(now)) return null;
  const date = ISO_TIMESTAMP.exec(market.asOf)?.[1];
  const day = Date.parse(date);
  if (!Number.isFinite(day) || new Date(day).toISOString().slice(0, 10) !== date) return null;
  const timestamp = Date.parse(market.asOf);
  return Number.isFinite(timestamp) && timestamp <= now && now - timestamp <= DAY_MS ? market : null;
}

function positive(value) {
  return Number.isFinite(value) && value > 0;
}

function shareOf(holding, market) {
  const amount = rawAmount(holding?.amountRaw);
  const decimals = holding?.decimals;
  if (amount === null || !Number.isInteger(decimals) || decimals < 0 || decimals > 255) return null;
  const circulating = market?.circulatingSupply;
  const units = Number(amount) / 10 ** decimals;
  if (positive(circulating) && circulating >= units) {
    return { pct: units / circulating * 100, basis: 'circulating' };
  }

  const total = rawAmount(holding?.totalSupplyRaw);
  if (total === null || total === 0n || total < amount) return null;
  // Both readings use the same raw units. Fixed-point division retains even
  // one base unit of a full u64 supply before converting the percentage.
  const scaledPct = amount * 100n * 10n ** 36n / total;
  const pct = Number(`${scaledPct}e-36`);
  return { pct, basis: 'onchain' };
}

/** Local pose and ornament derived from a mainnet holding and its market quote. */
export function characterAppearance(holding, market, now = Date.now()) {
  const quote = freshMarket(market, now);
  const share = shareOf(holding, quote);
  const sharePct = share?.pct ?? null;
  const scale = sharePct > 0 ? SHARE_SCALES[SHARE_THRESHOLDS.filter((limit) => sharePct >= limit).length] : 1;

  const priceUsd = positive(quote?.priceUsd) ? quote.priceUsd : null;
  const gemTier = priceUsd === null ? 0 : priceUsd >= GEM_TIERS[3].minPriceUsd ? 3 : priceUsd >= GEM_TIERS[2].minPriceUsd ? 2 : 1;
  const change = quote?.change24hPct;
  const change24hPct = Number.isFinite(change) && change >= -100 ? change : null;
  const momentum = change24hPct === null ? null : change24hPct >= MOMENTUM_THRESHOLD_PCT
    ? 'up' : change24hPct <= -MOMENTUM_THRESHOLD_PCT ? 'down' : 'flat';
  const gemColor = gemTier ? MOMENTUM_COLORS[momentum] ?? PEARL : null;

  const volume = quote?.totalVolumeUsd;
  const cap = quote?.marketCapUsd;
  const turnover = Number.isFinite(volume) && volume >= 0 && positive(cap) ? volume / cap * 100 : null;
  const turnoverPct = Number.isFinite(turnover) ? turnover : null;
  const sparks = turnoverPct === null ? 0 : SPARK_THRESHOLDS.filter((limit) => turnoverPct >= limit).length;

  return {
    scale, sharePct, supplyBasis: share?.basis ?? null, gemTier, gemColor, momentum,
    sparks, turnoverPct, priceUsd, change24hPct, marketAsOf: quote?.asOf ?? null,
  };
}
