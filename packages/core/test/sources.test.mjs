import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  ARENA_DEFAULTS,
  IMPORT_DEFAULTS,
  assetsFromCoinGeckoMarkets,
  assetsFromJupiterTokens,
  classifyAsset,
  mergeArenaSources,
  mergeAssets,
  selectArenaTokens,
  selectVerified,
} from '../src/sources.js';

const here = new URL('.', import.meta.url).pathname;
const apiFixture = async (name) => JSON.parse(await readFile(join(here, '..', '..', '..', 'apps', 'proxy', 'fixtures', 'api', name), 'utf8'));

const markets = await apiFixture('coingecko-solana-markets.json');
const stables = await apiFixture('coingecko-stablecoin-markets.json');
const jupiter = await apiFixture('jupiter-verified.json');
const stableIds = new Set(stables.map((row) => row.id));
const now = new Date('2026-12-11T12:00:00.000Z');

const sol = { id: 'solana', mint: null, tags: [], stableIds: new Set(), symbol: 'SOL' };

test('a CoinGecko market row becomes an imported asset', () => {
  const assets = assetsFromCoinGeckoMarkets(markets, { stableIds, now });
  const record = assets.find((asset) => asset.id === 'solana');
  assert.ok(record, 'solana survived the mapping');
  assert.equal(record.coingeckoId, 'solana');
  assert.equal(record.symbol, 'SOL', 'symbols are upper case like every other asset record');
  assert.equal(record.assetClass, 'coin', 'solana is a coin, not a token');
  assert.equal(record.source, 'imported');
  assert.equal(record.verifiedBy, 'coingecko');
  assert.equal(record.capturedAt, now.toISOString());
  assert.ok(record.priceUsd > 0);
  assert.ok(record.marketCapUsd > 0);
  assert.ok(record.image.startsWith('https://'));
  assert.equal(record.mint, null, 'coinGecko markets carry no address, and none is invented');
});

test('what a market feed cannot answer is declared missing, not defaulted', () => {
  const [record] = assetsFromCoinGeckoMarkets([markets.find((row) => row.id === 'solana')], { stableIds, now });
  assert.deepEqual([...record.missing].sort(), ['ageDays', 'drawdownPct', 'securityScore', 'volatilityPct']);
  assert.equal('volatilityPct' in record, false, 'an unknown volatility is absent, not zero');
  assert.deepEqual(record.proxies, ['liquidityFromVolume']);
  assert.equal(record.liquidityUsd, record.volumeUsd, 'volume stands in for depth, and says so');
});

test('the stablecoin set decides the class, and Solana stays a coin', () => {
  const assets = assetsFromCoinGeckoMarkets(markets, { stableIds, now });
  const byId = new Map(assets.map((asset) => [asset.id, asset]));
  assert.equal(byId.get('usd-coin').assetClass, 'stablecoin');
  assert.equal(byId.get('tether').assetClass, 'stablecoin');
  assert.equal(byId.get('solana').assetClass, 'coin');
  const plain = assets.find((asset) => !stableIds.has(asset.id) && asset.id !== 'solana');
  assert.equal(plain.assetClass, 'onchain-token');
});

test('a row with no usable price is dropped, not shipped at zero', () => {
  const broken = [
    { ...markets[2], id: 'no-price', current_price: null },
    { ...markets[2], id: 'zero-price', current_price: 0 },
    { ...markets[2], id: 'negative', current_price: -1 },
    { ...markets[2], id: '', current_price: 3 },
    { ...markets[2], id: 'fine', current_price: 3 },
  ];
  const ids = assetsFromCoinGeckoMarkets(broken, { stableIds, now }).map((asset) => asset.id);
  assert.deepEqual(ids, ['fine']);
});

test('the arena may keep an unpriced row, but it says the price is missing', () => {
  const row = { ...markets[2], id: 'no-price', symbol: 'NOP', current_price: null, total_volume: 0, market_cap: 0 };
  const [asset] = assetsFromCoinGeckoMarkets([row], { stableIds, now, includeUnpriced: true });
  assert.equal(asset.priceUsd, 0);
  assert.ok(asset.missing.includes('priceUsd'), 'the zero is declared, not passed off as a price');
  const jup = { ...jupiter[0], id: 'unpriced-mint', symbol: 'NOP', usdPrice: null, stats24h: {}, mcap: 0, liquidity: 0 };
  const [token] = assetsFromJupiterTokens([jup], { now, includeUnpriced: true });
  assert.equal(token.priceUsd, 0);
  assert.ok(token.missing.includes('priceUsd'));
});

test('a Jupiter token becomes an imported asset with the address CoinGecko could not give', () => {
  const assets = assetsFromJupiterTokens(jupiter, { now });
  const record = assets.find((asset) => asset.symbol === 'SOL');
  assert.ok(record, 'SOL is in the verified set');
  assert.match(record.mint, /^[1-9A-HJ-NP-Za-km-z]{32,44}$/, 'the mint is a base58 address');
  assert.equal(record.coingeckoId, null, 'no CoinGecko id is invented for it');
  assert.equal(record.verifiedBy, 'jupiter');
  assert.equal(record.assetClass, 'coin', 'wrapped SOL is a coin');
  assert.equal(record.source, 'imported');
  assert.ok(record.marketCapUsd > 0);
  assert.ok(record.ageDays > 0, 'createdAt answers the age');
  assert.equal(record.change24hPct, jupiter.find((token) => token.symbol === 'SOL').stats24h.priceChange);
});

test('Jupiter tags carry classes a price feed cannot: stable, rwa, stocks', () => {
  assert.equal(classifyAsset({ id: 'x', mint: null, symbol: 'USDC', tags: ['verified', 'stable'] }), 'stablecoin');
  assert.equal(classifyAsset({ id: 'x', mint: null, symbol: 'ANT', tags: ['stocks', 'rwa', 'verified'] }), 'tokenized-stock');
  assert.equal(classifyAsset({ id: 'x', mint: null, symbol: 'ONDO', tags: ['rwa', 'verified'] }), 'rwa');
  assert.equal(classifyAsset(sol), 'coin');
  assert.equal(classifyAsset({ id: 'bonk', mint: null, symbol: 'BONK', tags: ['verified'] }), 'onchain-token');
});

test('two mints that share a ticker do not share an id', () => {
  const base = jupiter[0];
  const twins = [
    { ...base, id: '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R', symbol: 'DUPE' },
    { ...base, id: '9n4nbM75f5Ui33ZbPYXn59EwSgE8CGsHtAeTH5YFeJ9E', symbol: 'DUPE' },
  ];
  const ids = assetsFromJupiterTokens(twins, { now }).map((asset) => asset.id);
  assert.equal(ids.length, 2);
  assert.equal(new Set(ids).size, 2, `collided: ${ids.join(' ')}`);
  assert.equal(ids[0], 'dupe');
  assert.match(ids[1], /^dupe-9n4n$/, 'the second one keeps its ticker and takes a mint prefix');
});

test('the floors, the order and the cap are one policy', () => {
  const rows = [
    { ...markets[2], id: 'small', market_cap: 5_000_000, total_volume: 90_000_000 },
    { ...markets[2], id: 'thin', market_cap: 900_000_000, total_volume: 10_000 },
    { ...markets[2], id: 'low', market_cap: 100_000_000, total_volume: 50_000_000 },
    { ...markets[2], id: 'high', market_cap: 900_000_000, total_volume: 50_000_000 },
  ];
  const assets = assetsFromCoinGeckoMarkets(rows, { stableIds: new Set(), now });
  const chosen = selectVerified(assets, { limit: 10 });
  assert.deepEqual(chosen.map((asset) => asset.id), ['high', 'low'], 'below either floor is out, biggest cap first');
  assert.equal(selectVerified(assets, { limit: 1 }).length, 1, 'the limit is respected');
  assert.equal(selectVerified(assets, { limit: 10, minMarketCapUsd: 0, minVolumeUsd: 0 }).length, 4);
});

test('the defaults are the documented policy', () => {
  assert.deepEqual(IMPORT_DEFAULTS, { limit: 60, minMarketCapUsd: 25_000_000, minVolumeUsd: 2_000_000, minAssets: 12 });
});

test('a hand-written fixture always beats an import with the same id', () => {
  const hand = [{ id: 'usd-coin', name: 'USD Coin (curated)', symbol: 'USDC' }];
  const imported = [{ id: 'usd-coin', name: 'USD Coin', symbol: 'USDC' }, { id: 'bonk', name: 'Bonk', symbol: 'BONK' }];
  const merged = mergeAssets(hand, imported);
  assert.equal(merged[0].name, 'USD Coin (curated)', 'curation wins the collision');
  assert.deepEqual(merged.map((asset) => asset.id), ['usd-coin', 'bonk'], 'and comes first');
});

test('every mapped asset survives the snapshot the genome is built from', async () => {
  const { normaliseSnapshot } = await import('../src/snapshot.js');
  const { deriveTraits } = await import('../src/traits.js');
  const { buildGenome } = await import('../src/genome.js');
  const assets = [
    ...assetsFromCoinGeckoMarkets(markets, { stableIds, now }),
    ...assetsFromJupiterTokens(jupiter, { now }),
  ];
  assert.ok(assets.length >= 5);
  for (const asset of assets) {
    const snapshot = normaliseSnapshot(asset);
    const traits = deriveTraits(snapshot);
    const genome = buildGenome(snapshot, traits);
    assert.match(genome.genomeHash, /^[0-9a-f]{64}$/, `${asset.id} produced no genome`);
    assert.ok(traits.species, `${asset.id} produced no species`);
  }
});

test('a coin\'s history fills the three inputs the market row cannot carry', async () => {
  // The catalogue shipped with 56 of 62 records missing ageDays, volatilityPct and
  // drawdownPct, so every habitat fell back to a neutral: one state, one weather,
  // whatever the biome. The per-coin payload and its chart answer all three, and
  // the record stops claiming they are missing.
  const { assetsFromCoinGeckoMarkets, enrichFromCoinHistory } = await import('../src/sources.js');
  const row = { id: 'solana', symbol: 'SOL', name: 'Solana', current_price: 21.4, price_change_percentage_24h: 1.2, market_cap: 1e10, total_volume: 5e8 };
  const [asset] = assetsFromCoinGeckoMarkets([row], { now });
  assert.deepEqual(asset.missing, ['volatilityPct', 'drawdownPct', 'ageDays', 'securityScore']);

  const closes = Array.from({ length: 90 }, (_, day) => day === 60 ? 40 : 20 + day * 0.1);
  const chart = { prices: closes.map((close, day) => [day * 86_400_000, close]) };
  const [filled] = enrichFromCoinHistory([asset], [{ id: 'solana', payload: { genesis_date: '2021-06-10' }, chart }], { now });

  assert.equal(filled.ageDays, Math.floor((now.getTime() - new Date('2021-06-10T00:00:00Z').getTime()) / 86_400_000));
  assert.ok(filled.volatilityPct > 0, 'volatility came from the closes');
  assert.ok(filled.drawdownPct > 0, 'drawdown came from the closes');
  assert.deepEqual(filled.missing, ['securityScore'], 'and the three keys left the missing list');
  assert.equal(filled.securityScore, asset.securityScore, 'the security score is still not invented');
});

test('a coin with no genesis date or no chart keeps saying so', async () => {
  const { assetsFromCoinGeckoMarkets, enrichFromCoinHistory } = await import('../src/sources.js');
  const row = { id: 'brand-new', symbol: 'NEW', name: 'New', current_price: 1, market_cap: 1e8, total_volume: 1e7 };
  const [asset] = assetsFromCoinGeckoMarkets([row], { now });
  const [untouched] = enrichFromCoinHistory([asset], [{ id: 'brand-new', payload: {}, chart: { prices: [] } }], { now });
  assert.deepEqual(untouched.missing, asset.missing, 'nothing was invented to fill the gap');
  assert.equal(untouched.ageDays, undefined);
});

test('a token with no genesis date takes its age from the first day it had a price', async () => {
  // 59 of the 60 imported assets are tokens, and a token has no genesis date: the
  // only listing age the source can give is where its own history begins. That is a
  // reading, not a guess, so it is taken — and labelled as a proxy.
  const { assetsFromCoinGeckoMarkets, enrichFromCoinHistory } = await import('../src/sources.js');
  const row = { id: 'wrapped-bitcoin', symbol: 'WBTC', name: 'Wrapped Bitcoin', current_price: 46969, market_cap: 5.5e9, total_volume: 3e8 };
  const [asset] = assetsFromCoinGeckoMarkets([row], { now });
  assert.ok(asset.missing.includes('ageDays'), 'a market row never carries an age');

  const listed = new Date('2019-01-31T00:00:00Z').getTime();
  const chart = { prices: [listed, listed + 86_400_000, listed + 2 * 86_400_000].map((at) => [at, 20]) };
  const [filled] = enrichFromCoinHistory([asset], [{ id: 'wrapped-bitcoin', payload: { genesis_date: null }, chart }], { now });

  assert.equal(filled.ageDays, Math.floor((now.getTime() - listed) / 86_400_000));
  assert.ok(!filled.missing.includes('ageDays'), 'the age is no longer missing');
  assert.ok(filled.proxies.includes('ageFromFirstChartPoint'), 'and the record says where it came from');
});

test('a genesis date still beats the chart, and an empty chart still says so', async () => {
  const { ageDaysFromChart } = await import('../src/live.js');
  const now = new Date('2026-12-12T00:00:00Z');
  assert.equal(ageDaysFromChart({ prices: [] }, now), null);
  assert.equal(ageDaysFromChart({}, now), null);
  assert.equal(ageDaysFromChart({ prices: [[Number.NaN, 1]] }, now), null);
  assert.equal(ageDaysFromChart({ prices: [[Date.parse('2026-11-12T00:00:00Z'), 5]] }, now), 30);
  assert.equal(ageDaysFromChart({ prices: [[Date.parse('2026-12-13T00:00:00Z'), 5]] }, now), null, 'a point in the future is not an age');
});

test('a refresh updates the shelf without rewriting who is on it', async () => {
  // The market churns; the character art does not. A run that swaps in an asset with
  // no sheet breaks the shelf (and the app has a test that says so), so membership is
  // a decision, not a side effect of the top 60 by market cap.
  const { refreshCatalogue } = await import('../src/sources.js');
  const drawable = new Set(['solana', 'usd-coin', 'link']);
  const previous = [{ id: 'solana', priceUsd: 20 }, { id: 'usd-coin', priceUsd: 1 }];
  const fetched = [{ id: 'solana', priceUsd: 56 }, { id: 'usdtb', priceUsd: 1 }, { id: 'link', priceUsd: 7 }];

  const shelf = refreshCatalogue(fetched, previous, { drawable });
  assert.deepEqual(shelf.map((asset) => asset.id), ['solana', 'link', 'usd-coin'], 'fetch order, then what it missed');
  assert.equal(shelf[0].priceUsd, 56, 'the fresh number wins');
  assert.equal(shelf[2].priceUsd, 1, 'and an asset that fell out keeps its own record');
  assert.ok(!shelf.some((asset) => asset.id === 'usdtb'), 'an asset with no character does not get in');
});

test('with nothing to go on, a refresh keeps everything it was given', async () => {
  const { refreshCatalogue } = await import('../src/sources.js');
  assert.deepEqual(refreshCatalogue([{ id: 'a' }, { id: 'a' }], [{ id: 'b' }]).map((asset) => asset.id), ['a', 'b']);
  assert.deepEqual(refreshCatalogue([], [{ id: 'b' }]).map((asset) => asset.id), ['b']);
  assert.deepEqual(refreshCatalogue(null, null), []);
});

test('the arena roster keeps every token, priced or not, in trade order', () => {
  assert.deepEqual(ARENA_DEFAULTS, { perPage: 250, maxPages: 40 });
  const assets = [
    { id: 'quiet', symbol: 'QUIET', volumeUsd: 1_999_999, marketCapUsd: 9e12 },
    { id: 'busy', symbol: 'BUSY', volumeUsd: 9_000_000, marketCapUsd: 10 },
    { id: 'none', symbol: 'NONE', volumeUsd: 0, marketCapUsd: 0, priceUsd: 0, missing: ['priceUsd'] },
    { id: 'steady', symbol: 'STEADY', volumeUsd: 3_000_000, marketCapUsd: 100 },
  ];
  assert.deepEqual(selectArenaTokens(assets).map((asset) => asset.id), ['busy', 'steady', 'quiet', 'none']);
  assert.deepEqual(selectArenaTokens(null), []);
});

test('two feeds become one roster without discarding a small or unpriced token', () => {
  const coingecko = [
    { id: 'solana', symbol: 'SOL', name: 'Solana', priceUsd: 58, volumeUsd: 9e8, marketCapUsd: 3e10, verifiedBy: 'coingecko' },
    { id: 'bonk', symbol: 'BONK', name: 'Bonk', priceUsd: 0.00002, volumeUsd: 2e7, marketCapUsd: 2e9, verifiedBy: 'coingecko' },
    { id: 'tiny', symbol: 'TINY', name: 'Tiny', priceUsd: 0.0001, volumeUsd: 12, marketCapUsd: 500, verifiedBy: 'coingecko' },
  ];
  const jupiter = [
    { id: 'wrapped-solana', symbol: 'SOL', name: 'Wrapped SOL', priceUsd: 58.01, volumeUsd: 8e8, marketCapUsd: 3e10, verifiedBy: 'jupiter' },
    { id: 'jlp', symbol: 'JLP', name: 'Jupiter Perps', priceUsd: 1, volumeUsd: 5e8, marketCapUsd: 5e8, verifiedBy: 'jupiter' },
    { id: 'bonk-again', symbol: 'BONK', name: 'Bonk again', priceUsd: 0.00003, volumeUsd: 1e8, marketCapUsd: 1e8, verifiedBy: 'jupiter' },
    { id: 'unpriced-mint', symbol: 'NO$', name: 'No price', priceUsd: 0, volumeUsd: 0, marketCapUsd: 0, verifiedBy: 'jupiter', missing: ['priceUsd'] },
  ];
  const roster = mergeArenaSources(coingecko, jupiter);
  assert.deepEqual(roster.map((asset) => asset.id), ['solana', 'jlp', 'bonk-again', 'bonk', 'tiny', 'unpriced-mint'], 'volume order; only the SOL duplicate is dropped');
  assert.equal(roster.find((asset) => asset.id === 'solana').verifiedBy, 'coingecko', 'provenance is not rewritten');
  assert.equal(roster.find((asset) => asset.id === 'jlp').verifiedBy, 'jupiter');
  assert.equal(roster.find((asset) => asset.id === 'bonk-again').priceUsd, 0.00003, 'a second BONK at another price is a different token');
  assert.ok(roster.some((asset) => asset.id === 'unpriced-mint'), 'an unpriced verified token still enters the arena');
});
test('the roster merge deduplicates ids even when the tickers differ', () => {
  const primary = [{ id: 'same', symbol: 'AAA', volumeUsd: 5, marketCapUsd: 1 }];
  const secondary = [{ id: 'same', symbol: 'BBB', volumeUsd: 9, marketCapUsd: 2 }];
  assert.deepEqual(mergeArenaSources(primary, secondary).map((asset) => asset.id), ['same']);
  assert.deepEqual(mergeArenaSources(null, null), []);
});
