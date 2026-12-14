import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  arenaMarketsUrl,
  coingeckoUrls,
  importArenaRoster,
  importVerifiedAssets,
  JUPITER_TOKENS_URL,
} from '../src/sources.mjs';

const here = new URL('.', import.meta.url).pathname;
const apiFixture = async (name) => JSON.parse(await readFile(join(here, '..', 'fixtures', 'api', name), 'utf8'));

const markets = await apiFixture('coingecko-solana-markets.json');
const stables = await apiFixture('coingecko-stablecoin-markets.json');
const jupiter = await apiFixture('jupiter-verified.json');
const now = new Date('2026-12-11T12:00:00.000Z');

/** A fetch stand-in that answers per host and records what was asked for. */
const fakeFetch = (routes) => {
  const asked = [];
  const fetchJson = async (url) => {
    asked.push(url);
    const route = Object.entries(routes).find(([fragment]) => url.includes(fragment));
    if (!route) throw new Error(`unexpected url ${url}`);
    const value = route[1];
    return typeof value === 'function' ? value(url) : value;
  };
  return { asked, fetchJson };
};

test('the endpoints are the documented ones, on the public host without a key', () => {
  const urls = coingeckoUrls({ apiKey: null, perPage: 250 });
  assert.equal(urls.markets.startsWith('https://api.coingecko.com/api/v3/coins/markets?'), true);
  assert.match(urls.markets, /category=solana-ecosystem/);
  assert.match(urls.markets, /order=market_cap_desc/);
  assert.match(urls.markets, /per_page=250/);
  assert.match(urls.stables, /category=stablecoins/);
  assert.equal(JUPITER_TOKENS_URL, 'https://lite-api.jup.ag/tokens/v2/tag?query=verified');
});

test('a key moves CoinGecko to the pro host it belongs to', () => {
  const urls = coingeckoUrls({ apiKey: 'secret', perPage: 100 });
  assert.equal(urls.markets.startsWith('https://pro-api.coingecko.com/api/v3/coins/markets?'), true);
  assert.match(urls.markets, /per_page=100/);
});

test('CoinGecko answering well means Jupiter is never called', async () => {
  const { asked, fetchJson } = fakeFetch({
    'category=solana-ecosystem': markets,
    'category=stablecoins': stables,
    'jup.ag': jupiter,
  });
  const result = await importVerifiedAssets({ fetchJson, now, limit: 5, minAssets: 3 });
  assert.equal(result.source, 'coingecko');
  assert.equal(result.assets.length, 5);
  assert.ok(result.assets.every((asset) => asset.verifiedBy === 'coingecko'));
  assert.ok(!asked.some((url) => url.includes('jup.ag')), `Jupiter was called: ${asked.join(' ')}`);
});

test('a CoinGecko outage falls back to the verified Jupiter list', async () => {
  const { fetchJson } = fakeFetch({
    'category=solana-ecosystem': () => {
      throw new Error('429 rate limited');
    },
    'jup.ag': jupiter,
  });
  const result = await importVerifiedAssets({ fetchJson, now, minAssets: 3 });
  assert.equal(result.source, 'jupiter');
  assert.ok(result.assets.length >= 1);
  assert.ok(result.assets.every((asset) => asset.verifiedBy === 'jupiter'), 'provenance follows the source that answered');
  assert.match(result.attempts[0].error, /429/);
});

test('a thin CoinGecko answer is treated as a failure, not as a small catalogue', async () => {
  const { fetchJson } = fakeFetch({
    'category=solana-ecosystem': markets.slice(0, 2),
    'category=stablecoins': stables,
    'jup.ag': jupiter,
  });
  const result = await importVerifiedAssets({ fetchJson, now, minAssets: 4 });
  assert.equal(result.source, 'jupiter');
  assert.equal(result.attempts[0].count, 2, 'what CoinGecko returned is recorded');
  assert.match(result.attempts[0].reason, /fewer than 4/);
});

test('the fallback is held to the same floors as the primary', async () => {
  const thin = jupiter.map((token) => ({ ...token, mcap: 1_000 }));
  const { fetchJson } = fakeFetch({
    'category=solana-ecosystem': () => {
      throw new Error('500');
    },
    'jup.ag': thin,
  });
  await assert.rejects(() => importVerifiedAssets({ fetchJson, now, minAssets: 3 }), /jupiter/);
});

test('both sources failing is an error, and says what each one did', async () => {
  const { fetchJson } = fakeFetch({});
  await assert.rejects(
    () => importVerifiedAssets({ fetchJson, now, minAssets: 3 }),
    (error) => {
      assert.match(error.message, /coingecko/);
      assert.match(error.message, /jupiter/);
      assert.match(error.message, /unexpected url/);
      return true;
    },
  );
});

test('the same asset is only imported once, even if both sources saw it', async () => {
  const { fetchJson } = fakeFetch({
    'category=solana-ecosystem': markets,
    'category=stablecoins': stables,
  });
  const result = await importVerifiedAssets({ fetchJson, now, limit: 20, minAssets: 4 });
  const ids = result.assets.map((asset) => asset.id);
  assert.equal(new Set(ids).size, ids.length, `duplicate ids: ${ids.join(' ')}`);
});

test('each imported coin is asked for its own page and chart, and a failure is skipped', async () => {
  // The market row carries no genesis date and no history. Without this call the
  // importer recorded three metrics as missing and every habitat fell back to a
  // neutral, which is how 57 of 62 ended up in one state.
  const { coinHistoryUrls, importCoinHistory } = await import('../src/sources.mjs');
  const base = 'https://api.coingecko.com/api/v3';
  const urls = coinHistoryUrls(base, 'solana');
  assert.equal(urls.detail, `${base}/coins/solana?localization=false&tickers=false&community_data=false&developer_data=false&sparkline=false&market_data=false`);
  assert.equal(urls.chart, `${base}/coins/solana/market_chart?vs_currency=usd&days=max`);
  // `max`, not a window: the first point of the series is the only listing date most
  // assets have, so a 90-day window would hand back an age of 90 for everything.

  const asked = [];
  const fetchJson = async (url) => {
    asked.push(url);
    if (url.includes('/coins/broken')) throw new Error('http 404');
    return url.includes('market_chart') ? { prices: [[0, 1], [86_400_000, 2]] } : { id: 'solana', genesis_date: '2021-06-10' };
  };
  const histories = await importCoinHistory([{ id: 'solana', coingeckoId: 'solana' }, { id: 'broken', coingeckoId: 'broken' }], { fetchJson, sleep: async () => {} });
  assert.equal(asked.length, 3, 'two calls for the coin that answers, one for the one that does not');
  assert.deepEqual(histories.map((entry) => entry.id), ['solana'], 'the failure is skipped, not fatal');
  assert.equal(histories[0].payload.genesis_date, '2021-06-10');
});

const arenaRow = (id, symbol, volume, cap = volume * 10) => ({
  id, symbol, name: symbol, current_price: 1, price_change_percentage_24h: 0,
  market_cap: cap, total_volume: volume, image: `https://img.test/${id}.png`,
});

test('the arena reads every CoinGecko page, not only the first', async () => {
  const asked = [];
  const fetchJson = async (url) => {
    asked.push(url);
    if (url.includes('category=stablecoins')) return [];
    if (url.includes('page=1')) return [arenaRow('one', 'ONE', 9e6), arenaRow('two', 'TWO', 8e6)];
    if (url.includes('page=2')) return [arenaRow('three', 'THREE', 0)];
    throw new Error(`unexpected url ${url}`);
  };
  const result = await importArenaRoster({
    fetchJson, now, perPage: 2, maxPages: 5, delayMs: 0,
  });
  assert.equal(result.pages, 2, 'the second page was short, so the read stopped there');
  assert.ok(asked.some((url) => url.includes('page=2')), 'page two was requested');
  assert.deepEqual(result.assets.map((asset) => asset.id), ['one', 'two', 'three'], 'a zero-volume token is still a token');
  assert.deepEqual(result.sources, ['coingecko']);
  assert.equal(result.complete, true);
});

test('a verified Jupiter token joins the roster when its ticker is new', async () => {
  const jupiterRow = {
    id: 'So11111111111111111111111111111111111111112', symbol: 'SOL', name: 'Wrapped SOL',
    usdPrice: 1, mcap: 3e10, liquidity: 2e9, isVerified: true, tags: ['verified'],
    createdAt: '2024-06-05T08:55:25.527Z', stats24h: { buyVolume: 6e8, sellVolume: 5e8, priceChange: 1.2 },
  };
  const fetchJson = async (url) => {
    if (url.includes('category=stablecoins')) return [];
    if (url.includes('category=solana-ecosystem')) return [arenaRow('usd-coin', 'USDC', 6e9), arenaRow('solana', 'SOL', 5e9)];
    if (url.includes('jup.ag')) return [
      jupiterRow,
      { ...jupiterRow, id: 'jlp-mint', symbol: 'JLP', name: 'Jupiter Perps', isVerified: true },
      { ...jupiterRow, id: 'unverified', symbol: 'NOPE', name: 'Nope', isVerified: false, tags: [] },
      { ...jupiterRow, id: 'unpriced-mint', symbol: 'UNPRICED', name: 'No price', usdPrice: null, stats24h: {} },
    ];
    throw new Error(`unexpected url ${url}`);
  };
  const result = await importArenaRoster({ fetchJson, now, perPage: 250, maxPages: 1, delayMs: 0 });
  const ids = result.assets.map((asset) => asset.id);
  assert.ok(ids.includes('usd-coin'));
  assert.ok(ids.includes('jlp'), 'the Jupiter-only verified token is in the roster');
  assert.ok(!ids.includes('sol'), 'the shared SOL ticker is not a second creature');
  assert.ok(!ids.includes('unverified'), 'a token whose flag is false is not verified');
  assert.ok(ids.includes('unpriced'), 'an unpriced verified token is kept and declared missing');
  assert.equal(result.assets.find((asset) => asset.id === 'unpriced').priceUsd, 0);
  assert.equal(result.assets.find((asset) => asset.id === 'jlp').verifiedBy, 'jupiter');
});

test('the arena survives one feed failing and reports what happened', async () => {
  const fetchJson = async (url) => {
    if (url.includes('category=stablecoins')) throw new Error('429');
    if (url.includes('category=solana-ecosystem')) throw new Error('503');
    if (url.includes('jup.ag')) return [{
      id: 'mint', symbol: 'JLP', name: 'Jupiter Perps', usdPrice: 1, mcap: 5e8, liquidity: 5e8,
      isVerified: true, tags: ['verified'], stats24h: { buyVolume: 4e6, sellVolume: 2e6, priceChange: 0 },
    }];
    throw new Error(`unexpected url ${url}`);
  };
  const result = await importArenaRoster({ fetchJson, now, delayMs: 0 });
  assert.deepEqual(result.sources, ['jupiter']);
  assert.equal(result.attempts.find((attempt) => attempt.source === 'coingecko').ok, false);
  assert.match(result.attempts.find((attempt) => attempt.source === 'coingecko').error, /503/);
  assert.equal(result.assets.length, 1);
});

test('both arena feeds failing is loud, with both attempts named', async () => {
  const fetchJson = async () => { throw new Error('offline'); };
  await assert.rejects(() => importArenaRoster({ fetchJson, now, delayMs: 0 }), (error) => {
    assert.match(error.message, /coingecko/);
    assert.match(error.message, /jupiter/);
    assert.match(error.message, /offline/);
    return true;
  });
});

test('the arena page url is on the documented host and carries the page', () => {
  assert.match(arenaMarketsUrl({ page: 3, perPage: 100 }), /api\.coingecko\.com\/api\/v3\/coins\/markets\?/);
  assert.match(arenaMarketsUrl({ page: 3, perPage: 100 }), /page=3/);
  assert.match(arenaMarketsUrl({ page: 3, perPage: 100 }), /per_page=100/);
  assert.match(arenaMarketsUrl({ apiKey: 'secret', page: 2 }), /pro-api\.coingecko\.com/);
});
