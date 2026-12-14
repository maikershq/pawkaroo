// The live path, exercised without a CoinGecko key.
//
// A stub server stands in for the API, so the request the proxy makes, the two
// endpoints it reads and the shape it maps are all covered by a test. What is
// still not covered is CoinGecko's real behaviour: rate limits, plan quirks and
// field drift can only be learned with a key.

import { strict as assert } from 'node:assert';
import { createServer } from 'node:http';
import { after, before, test } from 'node:test';
import { createApp } from '../src/server.mjs';

let stub;
let stubUrl;
let proxy;
let proxyUrl;

const payload = {
  id: 'solana',
  symbol: 'sol',
  name: 'Solana',
  genesis_date: '2020-04-10',
  market_data: {
    current_price: { usd: 61.11 },
    price_change_percentage_24h: 2.4,
    total_volume: { usd: 3_100_000_000 },
  },
};

const chart = {
  prices: [
    [Date.UTC(2026, 10, 20), 55],
    [Date.UTC(2026, 10, 21), 58],
    [Date.UTC(2026, 10, 22), 54],
    [Date.UTC(2026, 11, 8), 61.11],
  ],
};

before(async () => {
  stub = createServer((request, response) => {
    const { pathname } = new URL(request.url ?? '/', 'http://stub');
    if (pathname === '/coins/solana') {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify(payload));
      return;
    }
    if (pathname === '/coins/solana/market_chart') {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify(chart));
      return;
    }
    response.writeHead(404, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ error: 'no such path' }));
  });
  await new Promise((resolve) => stub.listen(0, '127.0.0.1', resolve));
  stubUrl = `http://127.0.0.1:${stub.address().port}`;

  process.env.ZOO_LIVE = '1';
  process.env.COINGECKO_API_KEY = 'test-key-not-a-real-one';
  process.env.COINGECKO_BASE_URL = stubUrl;

  proxy = createApp();
  await new Promise((resolve) => proxy.listen(0, '127.0.0.1', resolve));
  proxyUrl = `http://127.0.0.1:${proxy.address().port}`;
});

after(async () => {
  delete process.env.ZOO_LIVE;
  delete process.env.COINGECKO_API_KEY;
  delete process.env.COINGECKO_BASE_URL;
  await new Promise((resolve) => proxy.close(resolve));
  await new Promise((resolve) => stub.close(resolve));
});

test('live mode reports itself and keeps the attribution', async () => {
  const response = await fetch(`${proxyUrl}/api/health`);
  const body = await response.json();
  assert.equal(body.mode, 'live');
  assert.equal(body.attribution, 'Data by Coingecko API');
});

test('the familiar carries live numbers and the declared gaps', async () => {
  const response = await fetch(`${proxyUrl}/api/familiar/solana`);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('x-data-attribution'), 'Data by Coingecko API');
  const body = await response.json();

  assert.equal(body.snapshot.source, 'live');
  assert.equal(body.snapshot.priceUsd, 61.11);
  assert.equal(body.snapshot.change24hPct, 2.4);
  assert.equal(body.snapshot.volumeUsd, 3_100_000_000);
  assert.ok(body.snapshot.volatilityPct > 0, 'volatility came from the chart');
  assert.ok(body.snapshot.ageDays > 2000, 'age came from the genesis date');
  assert.ok(body.snapshot.missing.includes('securityScore'), 'the inherited score is declared');
  assert.deepEqual([...body.snapshot.proxies], ['liquidityFromVolume']);
  assert.equal(body.meta.mode, 'live');
  assert.match(body.genome.genomeHash, /^[0-9a-f]{64}$/);
  assert.match(body.svg, /<svg viewBox="0 0 200 200"/);
});

test('a live reply quotes the live snapshot, not the fixture', async () => {
  const familiar = await (await fetch(`${proxyUrl}/api/familiar/solana`)).json();
  const reply = await (await fetch(`${proxyUrl}/api/familiar/solana/reply?topic=price`)).json();

  assert.match(reply.text, /\$61\.11/, 'the live price must be the one quoted');
  assert.match(reply.text, /\+2\.40%/);
  assert.equal(reply.generatedFrom.priceUsd, familiar.snapshot.priceUsd);
  assert.equal(reply.generatedFrom.volatilityPct, familiar.snapshot.volatilityPct);
  assert.ok(!reply.text.includes('60.41'), 'fixture numbers leaked into a live reply');
  assert.equal(reply.attribution, 'Data by Coingecko API');
});

test('the second request is served from the cache, and the key never leaks', async () => {
  await fetch(`${proxyUrl}/api/familiar/solana`);
  const response = await fetch(`${proxyUrl}/api/familiar/solana`);
  assert.equal(response.headers.get('x-cache'), 'hit');
  const body = await response.json();
  assert.ok(!JSON.stringify(body).includes('test-key-not-a-real-one'), 'the api key leaked into a response');
});

test('a live upstream failure falls back to the fixture instead of erroring', async () => {
  process.env.COINGECKO_BASE_URL = `${stubUrl}/nowhere`;
  try {
    const response = await fetch(`${proxyUrl}/api/familiar/bonk`);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.snapshot.source, 'fixture', 'a broken upstream keeps the last known snapshot');
    assert.equal(body.attribution, 'Data by Coingecko API (cached sample)');
  } finally {
    process.env.COINGECKO_BASE_URL = stubUrl;
  }
});
