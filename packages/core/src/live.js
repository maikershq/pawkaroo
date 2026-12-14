// Turn CoinGecko responses into the snapshot the genome is derived from.
//
// Kept in the core, away from the server, for one reason: this is the mapping the
// whole product rests on, and a mapping that can only run with a paid key never
// gets tested. Everything here is a pure function of the documented payloads, so
// the tests can pin it and the live server only has to fetch.
//
// What cannot be derived from these two endpoints is recorded, not invented:
// there is no security score in `/coins/{id}` and no age for an asset without a
// genesis date, so those land in `missing` and fall back to a neutral value.

const DEFAULT_AGE_DAYS = 30;
const NEUTRAL_SECURITY = 50;

const number = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null);

const round = (value, places = 2) => Number(value.toFixed(places));

/** Daily closes from the market-chart payload, oldest first, de-duplicated by day. */
export function closesFromChart(chart) {
  const prices = Array.isArray(chart?.prices) ? chart.prices : [];
  const byDay = new Map();
  for (const point of prices) {
    if (!Array.isArray(point) || point.length < 2) continue;
    const [timestamp, price] = point;
    if (!Number.isFinite(timestamp) || !Number.isFinite(price) || price <= 0) continue;
    byDay.set(Math.floor(timestamp / 86_400_000), price);
  }
  return [...byDay.entries()].sort((left, right) => left[0] - right[0]).map(([, price]) => price);
}

// A chart answers in days — a normal token moves 3 to 6 percent a day — while a
// hand-written record answers in years (SOL at 38, a stablecoin near 1). √365 is what
// puts the two on one scale; without it a real chart scores near zero against the trait
// mapping and every asset in the catalogue comes out placid.
const ANNUALISE = Math.sqrt(365);

/**
 * Volatility in percent, the way it is quoted: the standard deviation of daily
 * percentage returns, annualised.
 */
export function volatilityFromCloses(closes) {
  if (closes.length < 3) return null;
  const returns = [];
  for (let index = 1; index < closes.length; index += 1) {
    returns.push((closes[index] / closes[index - 1] - 1) * 100);
  }
  const mean = returns.reduce((total, value) => total + value, 0) / returns.length;
  const variance = returns.reduce((total, value) => total + (value - mean) ** 2, 0) / returns.length;
  return round(Math.sqrt(variance) * ANNUALISE);
}

/** Peak-to-last fall over the window, in percent. Zero when the window ends at its peak. */
export function drawdownFromCloses(closes) {
  if (closes.length < 2) return null;
  const peak = Math.max(...closes);
  const last = closes.at(-1);
  return round(Math.max(0, ((peak - last) / peak) * 100));
}

export function ageDaysFrom(genesisDate, now = new Date()) {
  if (!genesisDate) return null;
  const genesis = new Date(`${genesisDate}T00:00:00Z`);
  if (Number.isNaN(genesis.getTime())) return null;
  const days = Math.floor((now.getTime() - genesis.getTime()) / 86_400_000);
  return days >= 0 ? days : null;
}

/**
 * How long the source has been pricing this asset, read from the first point of its
 * own history.
 *
 * A genesis date exists for a coin that has a chain, and for nothing else: of the 60
 * assets on the shelf, exactly one carries one (owner, 2026-12-12: "the state
 * dimension still clusters on young ... a real listing-age signal"). Every asset with
 * a price has a first price, though, and that is a real reading rather than a guess:
 * it is the day the asset became something you could buy, which is the age the place
 * is actually drawn from. Asked for with `days=max`, so the window reaches the whole
 * life of the asset; a caller that passes 90 days gets a 90-day answer.
 */
export function ageDaysFromChart(chart, now = new Date()) {
  const prices = Array.isArray(chart?.prices) ? chart.prices : [];
  let first = null;
  for (const point of prices) {
    if (!Array.isArray(point) || point.length < 1) continue;
    const timestamp = point[0];
    if (!Number.isFinite(timestamp)) continue;
    if (first === null || timestamp < first) first = timestamp;
  }
  if (first === null) return null;
  const days = Math.floor((now.getTime() - first) / 86_400_000);
  return days >= 0 ? days : null;
}

/**
 * `asset` is the fixture the familiar is being refreshed from: it supplies the id,
 * class and the fallbacks for anything the payload cannot answer. Returns the
 * plain asset shape the proxy already serves, plus what was approximated.
 */
export function mapLiveAsset(payload, chart, asset, { now = new Date() } = {}) {
  const market = payload?.market_data;
  const priceUsd = number(market?.current_price?.usd);
  if (priceUsd === null) {
    throw new Error('coingecko payload has no usd price');
  }

  const closes = closesFromChart(chart);
  const volatilityPct = volatilityFromCloses(closes);
  const drawdownPct = drawdownFromCloses(closes);
  const ageDays = ageDaysFrom(payload?.genesis_date, now);
  const volumeUsd = number(market?.total_volume?.usd) ?? asset.volumeUsd ?? 0;
  const missing = [];
  const proxies = [];

  if (volatilityPct === null) missing.push('volatilityPct');
  if (drawdownPct === null) missing.push('drawdownPct');
  if (ageDays === null) missing.push('ageDays');
  missing.push('securityScore');

  if (number(market?.total_volume?.usd) !== null) proxies.push('liquidityFromVolume');

  return {
    id: asset.id,
    coingeckoId: asset.coingeckoId ?? asset.id,
    symbol: asset.symbol,
    name: asset.name,
    assetClass: asset.assetClass,
    priceUsd,
    change24hPct: number(market?.price_change_percentage_24h) ?? 0,
    volatilityPct: volatilityPct ?? asset.volatilityPct,
    drawdownPct: drawdownPct ?? asset.drawdownPct,
    volumeUsd,
    liquidityUsd: volumeUsd,
    ageDays: ageDays ?? asset.ageDays ?? DEFAULT_AGE_DAYS,
    securityScore: asset.securityScore ?? NEUTRAL_SECURITY,
    capturedAt: now.toISOString(),
    source: 'live',
    missing,
    proxies,
    image: payload?.image?.large ?? asset.image ?? null,
  };
}
