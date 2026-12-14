import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { base58Encode } from '../../../packages/core/src/tx.js';
import { characterMarketAssets, createCharacterMarkets } from '../src/character-markets.mjs';
import { createDiscoveries } from '../src/discoveries.mjs';
import { createApp } from '../src/server.mjs';
import { SKR_MINT } from '../src/skr-staking.mjs';

const BONK = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const WRAPPED_SOL = 'So11111111111111111111111111111111111111112';
const TOKEN_2022_WRAPPED_SOL = '9pan9bMn5HatX4EJdBwg9VgCa7Uz5HL8N1m5D3NdXejP';
const DEMO = 'https://api.coingecko.com';
const PRO = 'https://pro-api.coingecko.com';
const NOW = Date.parse('2026-12-12T10:00:00Z');
const mint = (seed) => base58Encode(Uint8Array.from({ length: 32 }, (_, i) => 1 + i + seed));
const asOf = (time = NOW) => new Date(time).toISOString();
const row = (id, fields = {}) => ({
  id, current_price: 2, price_change_percentage_24h: -1, circulating_supply: 150,
  total_volume: 230, market_cap: 300, last_updated: asOf(), ...fields,
});
const verified = (mint, id) => ({
  mint, chain: 'solana-mainnet', metadataSource: 'coingecko', metadataStatus: 'verified', coingeckoId: id,
});
const options = { proKey: null, demoKey: null, baseUrl: `${DEMO}/api/v3`, now: () => NOW };

test('accepts native SOL and canonical case-sensitive mints within the request limit', () => {
  const parse = (query) => characterMarketAssets(new URL(`https://example.test/api/character-markets${query}`));
  assert.deepEqual(parse(`?assets=solana,${BONK},solana`), ['solana', BONK]);
  for (const query of ['', '?assets=', '?assets=SOL', '?assets=bonk', '?assets=solana,',
    `?assets=${BONK}%0A`, '?assets=solana%0A', '?assets=22222222222222222222222222222222', '?assets=solana&assets=solana',
    `?assets=solana&owner=${mint(10)}`, `?assets=${Array(81).fill('solana').join(',')}`]) {
    assert.throws(() => parse(query), { status: 400 });
  }
});

test('batches exact native, catalogue, verified discovery and official SKR IDs, with a separate exact-contract batch', async () => {
  const listed = mint(1);
  const observed = mint(2);
  const wrongRecord = mint(3);
  const owner = mint(4);
  const unverified = mint(5);
  const calls = [];
  const markets = createCharacterMarkets({
    ...options, demoKey: 'demo-test-key',
    discoveries: {
      async get(key, options) {
        assert.deepEqual(options, { enrich: false });
        const provenance = new Map([
          [listed, verified(listed, 'listed-asset')],
          [TOKEN_2022_WRAPPED_SOL, { mint: TOKEN_2022_WRAPPED_SOL, chain: 'solana-mainnet', metadataStatus: 'pending' }],
          [observed, { mint: observed, chain: 'solana-mainnet', metadataSource: 'metaplex' }],
          [wrongRecord, verified(owner, 'lookalike')],
          [unverified, { ...verified(unverified, 'wrong-id'), metadataStatus: 'unavailable' }],
        ]).get(key);
        return provenance ? { provenance } : null;
      },
    },
    fetchImpl: async (target, { headers, redirect, signal }) => {
      const url = new URL(target);
      calls.push(url);
      assert.equal(url.origin, DEMO);
      assert.deepEqual(headers, { accept: 'application/json', 'x-cg-demo-api-key': 'demo-test-key' });
      assert.equal(redirect, 'error');
      assert.ok(signal);
      if (url.pathname.endsWith('/coins/markets')) {
        assert.equal(url.searchParams.get('ids'), 'solana,bonk,seeker,wrapped-solana,listed-asset');
        return Response.json([
          row('lookalike', { symbol: 'skr', current_price: 900 }),
          row('solana'), row('bonk'), row('seeker', {
            current_price: 0.008, circulating_supply: 7400000000, market_cap_rank: 312,
            fully_diluted_valuation: 80000000, high_24h: 0.009, low_24h: 0.006, total_supply: 9000000000,
            max_supply: 10000000000, ath: 0.045, ath_date: '2026-03-01T04:30:18.327+02:00',
            atl: 0.000002, atl_date: '2026-02-01T14:37:56Z',
          }),
          row('wrapped-solana'), row('listed-asset'),
        ]);
      }
      assert.ok(url.pathname.endsWith('/simple/token_price/solana'));
      assert.equal(url.searchParams.get('contract_addresses'), [TOKEN_2022_WRAPPED_SOL, observed, unverified].join(','));
      assert.equal(url.searchParams.get('include_last_updated_at'), 'true');
      return Response.json({
        [TOKEN_2022_WRAPPED_SOL.toLowerCase()]: { usd: 900, last_updated_at: NOW / 1000 },
        [observed]: { usd: 5, usd_24h_vol: 0, usd_24h_change: 0, last_updated_at: NOW / 1000 },
        [unverified]: { usd: 7 },
      });
    },
  });
  const result = await markets(['solana', BONK, SKR_MINT, WRAPPED_SOL, TOKEN_2022_WRAPPED_SOL, listed, observed, wrongRecord, owner, unverified]);
  assert.equal(calls.length, 2);
  assert.deepEqual(Object.keys(result), ['solana', BONK, SKR_MINT, WRAPPED_SOL, listed, observed]);
  assert.deepEqual(result[SKR_MINT], {
    priceUsd: 0.008, change24hPct: -1, circulatingSupply: 7400000000,
    totalVolumeUsd: 230, marketCapUsd: 300, rank: 312, fdvUsd: 80000000, high24hUsd: 0.009,
    low24hUsd: 0.006, totalSupply: 9000000000, maxSupply: 10000000000, athUsd: 0.045, atlUsd: 0.000002,
    asOf: asOf(), source: 'coingecko', athAt: '2026-03-01T02:30:18.327Z', atlAt: '2026-02-01T14:37:56.000Z',
  });
  assert.deepEqual(result[observed], {
    priceUsd: 5, change24hPct: 0, circulatingSupply: null, totalVolumeUsd: 0, marketCapUsd: null,
    asOf: asOf(), source: 'coingecko',
  });
  assert.equal(calls.some((url) => url.href.includes(owner)), false);
});

test('park observations resolve the two wrapped SOL mints through separate proxy detail routes', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'zoofolio-wrap-discovery-'));
  const discoveries = createDiscoveries({
    directory, now: () => NOW, proKey: null, demoKey: null,
    fetchImpl: async () => new Response(null, { status: 404 }), readMintIdentity: async () => null,
  });
  const server = createApp({ discoveries, readHoldings: async () => ({
    mints: [WRAPPED_SOL, TOKEN_2022_WRAPPED_SOL], nativeSol: true, checkedAt: asOf(), stakingStatus: 'complete',
  }) });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await rm(directory, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const holdings = await fetch(`${base}/api/park-wallet`);
  assert.equal(holdings.status, 200);
  await holdings.json();
  const [classic, extension] = await Promise.all([WRAPPED_SOL, TOKEN_2022_WRAPPED_SOL].map(async (mint) => {
    const response = await fetch(`${base}/api/familiar/${mint}`);
    assert.equal(response.status, 200);
    return response.json();
  }));
  assert.equal(classic.snapshot.id, 'wrapped-solana');
  assert.equal(extension.snapshot.id, TOKEN_2022_WRAPPED_SOL);
  assert.equal(extension.snapshot.mint, TOKEN_2022_WRAPPED_SOL);
  assert.equal(extension.snapshot.name, 'Wrapped SOL (Token-2022)');
});

test('keeps valid partial fields and drops missing, stale, future, invalid and unrelated quotes', async () => {
  const unknown = mint(6);
  const markets = createCharacterMarkets({
    ...options,
    discoveries: { get: async () => ({ provenance: verified(unknown, 'unknown') }) },
    fetchImpl: async () => Response.json([
      row('solana', { market_cap: 0, circulating_supply: 0, total_volume: '200', price_change_percentage_24h: null }),
      row('bonk', { last_updated: asOf(NOW - 11 * 60_000) }),
      row('seeker', { last_updated: asOf(NOW + 60_000) }),
      row('wrapped-solana', { last_updated: '12/12/2026' }),
      row('unrequested', { symbol: 'unknown' }),
    ]),
  });
  assert.deepEqual(await markets(['solana', BONK, SKR_MINT, WRAPPED_SOL, unknown]), {
    solana: {
      priceUsd: 2, marketCapUsd: null, circulatingSupply: null, change24hPct: null, totalVolumeUsd: null,
      rank: null, fdvUsd: null, high24hUsd: null, low24hUsd: null, totalSupply: null, maxSupply: null,
      athUsd: null, atlUsd: null, athAt: null, atlAt: null, asOf: asOf(), source: 'coingecko',
    },
  });
});

test('rejects malformed advanced metrics while retaining valid partial data', async () => {
  const markets = createCharacterMarkets({
    ...options,
    fetchImpl: async () => ({
      ok: true,
      json: async () => [
        row('solana', {
          market_cap_rank: 1.5, fully_diluted_valuation: Infinity, high_24h: -1, low_24h: 0,
          total_supply: 300.5, max_supply: '400', ath: NaN, ath_date: '2026-02-30T00:00:00Z',
          atl: 0.000002, atl_date: asOf(NOW + 60_000),
        }),
        row('bonk', {
          current_price: null, market_cap: null, total_volume: null, circulating_supply: null,
          price_change_percentage_24h: null, ath_date: '2025-01-01T00:00:00Z',
        }),
      ],
    }),
  });
  assert.deepEqual(await markets(['solana', BONK]), {
    solana: {
      priceUsd: 2, change24hPct: -1, circulatingSupply: 150, totalVolumeUsd: 230, marketCapUsd: 300,
      rank: null, fdvUsd: null, high24hUsd: null, low24hUsd: null, totalSupply: 300.5, maxSupply: null,
      athUsd: null, atlUsd: 0.000002, athAt: null, atlAt: null, asOf: asOf(), source: 'coingecko',
    },
  });
});

test('coalesces overlapping reads per asset and caches positive and negative results', async () => {
  let time = NOW;
  const calls = [];
  const { promise: wait, resolve: resume } = Promise.withResolvers();
  const markets = createCharacterMarkets({
    ...options, now: () => time,
    fetchImpl: async (target) => {
      const ids = new URL(target).searchParams.get('ids');
      calls.push(ids);
      await wait;
      return Response.json(ids.includes('solana') ? [row('solana', { last_updated: asOf(time) })] : []);
    },
  });
  const first = markets(['solana', BONK]);
  const second = markets([BONK, 'solana', SKR_MINT]);
  resume();
  assert.deepEqual(Object.keys(await first), ['solana']);
  assert.deepEqual(Object.keys(await second), ['solana']);
  assert.deepEqual(calls, ['solana,bonk', 'seeker']);
  await markets(['solana', BONK, SKR_MINT]);
  assert.equal(calls.length, 2);
  time += 60_001;
  await markets(['solana', BONK, SKR_MINT]);
  assert.deepEqual(calls, ['solana,bonk', 'seeker', 'solana']);
});

test('chunks long ID lists and preserves results when a batch fails', async () => {
  const keys = Array.from({ length: 42 }, (_, i) => mint(i + 10));
  const ids = new Map(keys.map((key, index) => [key, `asset-${index}`]));
  const calls = [];
  const markets = createCharacterMarkets({
    now: () => NOW, proKey: 'pro-test-key', demoKey: 'unused-demo-key', baseUrl: null,
    discoveries: { get: async (key) => ({ provenance: verified(key, ids.get(key)) }) },
    fetchImpl: async (target, { headers }) => {
      const url = new URL(target);
      const ids = url.searchParams.get('ids').split(',');
      assert.equal(url.origin, PRO);
      assert.deepEqual(headers, { accept: 'application/json', 'x-cg-pro-api-key': 'pro-test-key' });
      assert.equal(Number(url.searchParams.get('per_page')), ids.length);
      calls.push(ids.length);
      if (ids.length > 2) throw new Error('connection reset');
      return Response.json(ids.map((id) => row(id)));
    },
  });
  assert.deepEqual(Object.keys(await markets(keys)), keys.slice(-2));
  assert.deepEqual(calls, [40, 2]);
});

test('backs off after CoinGecko rate limits and resumes without replaying expired prices', async () => {
  let time = NOW;
  let calls = 0;
  const markets = createCharacterMarkets({
    ...options, now: () => time,
    fetchImpl: async () => {
      calls++;
      if (calls === 2) return new Response(null, { status: 429, headers: { 'retry-after': '90' } });
      return Response.json([row('solana', { last_updated: asOf(calls === 1 ? NOW - 590_000 : time) })]);
    },
  });
  assert.ok((await markets(['solana'])).solana);
  time += 11_000;
  assert.deepEqual(await markets(['solana']), {});
  time += 80_000;
  assert.deepEqual(await markets(['solana', BONK]), {});
  assert.equal(calls, 2);
  time += 10_001;
  assert.ok((await markets(['solana'])).solana);
  assert.equal(calls, 3);
});

test('the proxy exposes an Android-readable, read-only route with server-owned credentials', async (t) => {
  const server = createApp({
    readHoldings: () => assert.fail('market quotes must not read the wallet'),
    characterMarkets: { ...options, fetchImpl: async () => Response.json([row('solana')]) },
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const url = `${base}/api/character-markets?assets=solana`;
  const android = { origin: 'https://localhost' };
  const response = await fetch(url, { headers: android });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('access-control-allow-origin'), android.origin);
  assert.equal(response.headers.get('vary'), 'Origin');
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal((await response.json()).markets.solana.source, 'coingecko');
  const preflight = await fetch(url, { method: 'OPTIONS', headers: android });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-methods'), 'GET, OPTIONS');
  const post = await fetch(url, { method: 'POST', headers: android });
  assert.equal(post.status, 405);
  const invalid = await fetch(`${url}&owner=${mint(5)}`, { headers: android });
  assert.equal(invalid.status, 400);
  const other = await fetch(url, { headers: { origin: 'https://elsewhere.test' } });
  assert.equal(other.headers.get('access-control-allow-origin'), null);
  const meta = await fetch(`${base}/api/meta`);
  assert.ok((await meta.json()).endpoints.includes('/api/character-markets'));
});
