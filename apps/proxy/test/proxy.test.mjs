import { strict as assert } from 'node:assert';
import { after, before, test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { createApp } from '../src/server.mjs';
import { HOME_WALLET } from '../../web/collector/wallet-holdings.js';
import { mergeAssets } from '../../../packages/core/src/sources.js';

let server;
let base;
let catalogue;

/** The same merge the server does, read from the two files it reads. */
before(async () => {
  const hand = JSON.parse(await readFile(new URL('../fixtures/assets.json', import.meta.url), 'utf8'));
  let imported = [];
  try {
    imported = JSON.parse(await readFile(new URL('../fixtures/imported.json', import.meta.url), 'utf8'));
  } catch {
    imported = [];
  }
  catalogue = mergeAssets(hand, imported);
});

before(async () => {
  delete process.env.ZOO_LIVE;
  delete process.env.COINGECKO_API_KEY;
  server = createApp();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

test('health reports fixture mode without a key', async () => {
  const response = await fetch(`${base}/api/health`);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.mode, 'fixture');
  assert.match(body.attribution, /Coingecko API/);
});

test('meta lists endpoints and carries attribution', async () => {
  const body = await (await fetch(`${base}/api/meta`)).json();
  assert.equal(body.app, 'pawkaroo');
  assert.equal(body.mode, 'fixture');
  assert.match(body.attribution, /cached sample/);
  assert.ok(body.endpoints.includes('/api/familiar/:id'));
});

test('assets search filters and returns the catalogue', async () => {
  const all = await (await fetch(`${base}/api/assets`)).json();
  assert.equal(all.count, catalogue.length);
  assert.equal(all.items.length, catalogue.length);

  const sol = await (await fetch(`${base}/api/assets?q=sol`)).json();
  assert.ok(sol.items.some((item) => item.id === 'solana'), 'search still finds the curated Solana');
  assert.ok(sol.count > 0 && sol.count < all.count, 'a query narrows the catalogue');

  const exact = await (await fetch(`${base}/api/assets?q=bonk`)).json();
  assert.equal(exact.count, 1);
  assert.equal(exact.items[0].id, 'bonk');

  const none = await (await fetch(`${base}/api/assets?q=doge`)).json();
  assert.equal(none.count, 0);

  // Provenance reaches the client: curated where a person wrote the record down,
  // the source's name where an import did.
  assert.equal(all.items.find((item) => item.id === 'bonk').verifiedBy, 'curated');
  const imported = all.items.filter((item) => item.verifiedBy !== 'curated');
  assert.ok(imported.length > 0, 'the imported assets are served too');
  assert.ok(imported.every((item) => ['coingecko', 'jupiter'].includes(item.verifiedBy)));
  assert.ok(imported.every((item) => item.marketCapUsd === null || item.marketCapUsd >= 25_000_000));
  // The colours read from a mark at import time reach the client, or every pet is
  // painted from its id and the brand never shows.
  const painted = all.items.filter((item) => Array.isArray(item.palette) && item.palette.length);
  assert.ok(painted.length > 0, 'no asset carries a palette');
  for (const item of painted) for (const hex of item.palette) assert.match(hex, /^#[0-9a-f]{6}$/i, item.id);

  // Each listed token carries its CoinGecko logo; one with no listing carries none.
  assert.match(sol.items[0].image, /^https:\/\/coin-images\.coingecko\.com\//);
  assert.equal(all.items.find((item) => item.id === 'zerb-new-token').image, null);
});

test('the arena roster is served as its own list, not as the park shelf', async () => {
  const response = await fetch(`${base}/api/arena`);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.version, 1);
  assert.ok(Array.isArray(body.assets), 'the client always receives a list');
  assert.ok(body.count === undefined || body.count === body.assets.length);
  assert.match(body.attribution, /Coingecko/);
});

test('a familiar carries snapshot, traits, genome and a drawing', async () => {
  const response = await fetch(`${base}/api/familiar/solana`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('x-data-attribution') ?? '', /Coingecko/);
  const body = await response.json();

  assert.equal(body.snapshot.id, 'solana');
  assert.equal(body.traits.temperament, 'steady');
  assert.match(body.genome.genomeHash, /^[0-9a-f]{64}$/);
  assert.match(body.svg, /<svg/);
  assert.match(body.svg, />SOL</);
  assert.match(body.attribution, /Coingecko/);
});

test('the same familiar is served from cache on the second call', async () => {
  await fetch(`${base}/api/familiar/bonk`);
  const second = await fetch(`${base}/api/familiar/bonk`);
  assert.equal(second.headers.get('x-cache'), 'hit');
});

test('familiar responses are stable across calls', async () => {
  const first = await (await fetch(`${base}/api/familiar/tether-gold`)).json();
  const second = await (await fetch(`${base}/api/familiar/tether-gold`)).json();
  assert.equal(first.genome.genomeHash, second.genome.genomeHash);
  assert.equal(first.svg, second.svg);
});

test('unknown assets are a clean 404', async () => {
  const response = await fetch(`${base}/api/familiar/dogecoin`);
  assert.equal(response.status, 404);
  const body = await response.json();
  assert.match(body.error, /unknown asset/);
});

test('replies come with citations and the numbers they cite', async () => {
  const body = await (await fetch(`${base}/api/familiar/zerb-new-token/reply?topic=price`)).json();
  assert.match(body.text, /ZERB/);
  assert.match(body.text, /240\.0% volatility/);
  assert.ok(Array.isArray(body.citations) && body.citations.length >= 1);
  assert.ok(body.citations[0].endpoint.startsWith('/simple/price'));
});

test('health topic cites the security endpoint', async () => {
  const body = await (await fetch(`${base}/api/familiar/nvidia-xstock/reply?topic=health`)).json();
  assert.match(body.text, /88 out of 100/);
  assert.ok(body.citations.some((citation) => citation.endpoint.includes('security')));
});

test('the web shell is served at the root', async () => {
  const response = await fetch(`${base}/`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type') ?? '', /text\/html/);
  const html = await response.text();
  assert.match(html, /Pawkaroo/);
  assert.match(html, /Data by Coingecko API/);
});

test('unknown api routes do not fall through to static files', async () => {
  const response = await fetch(`${base}/api/nope`);
  assert.equal(response.status, 404);
  assert.match((await response.json()).error, /unknown endpoint/);
});

test('breeding two assets returns a generation-two familiar with its own replies', async () => {
  const response = await fetch(`${base}/api/breed?a=solana&b=bonk`);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('x-data-attribution'), 'Data by Coingecko API (cached sample)');
  const body = await response.json();

  assert.equal(body.lineage.generation, 2);
  assert.equal(body.lineage.parents.length, 2);
  assert.deepEqual([...body.topics], ['lineage', 'health', 'origin']);
  assert.deepEqual([...body.snapshot.missing].sort(), ['change24hPct', 'priceUsd']);
  assert.match(body.svg, /<svg viewBox="0 0 200 200"/);
  assert.match(body.replies.lineage.text, /BONK and SOL/);
  assert.match(body.replies.lineage.text, /of 100/);
  assert.equal(body.replies.lineage.citations.length, 3);
});

test('the breed response does not depend on argument order', async () => {
  const forward = await (await fetch(`${base}/api/breed?a=solana&b=bonk`)).json();
  const backward = await (await fetch(`${base}/api/breed?a=bonk&b=solana`)).json();
  assert.equal(forward.genome.genomeHash, backward.genome.genomeHash);
  assert.equal(forward.snapshot.name, backward.snapshot.name);
  assert.equal(forward.lineage.lineageHash, backward.lineage.lineageHash);
});

test('breeding refuses a missing pair, an unknown asset and a self-breed', async () => {
  const missing = await fetch(`${base}/api/breed?a=solana`);
  assert.equal(missing.status, 400);

  const unknown = await fetch(`${base}/api/breed?a=solana&b=not-a-real-asset`);
  assert.equal(unknown.status, 404);
  assert.match((await unknown.json()).error, /unknown asset: not-a-real-asset/);

  const self = await fetch(`${base}/api/breed?a=solana&b=solana`);
  assert.equal(self.status, 400);
  assert.match((await self.json()).error, /cannot breed with itself/);
});

test('a phone downloads an anatomy as the sheet it was drawn from', async () => {
  const response = await fetch(`${base}/api/pet/aave`);
  assert.equal(response.status, 200);
  const sheet = await response.json();
  assert.equal(sheet.id, 'aave');
  assert.ok(sheet.forms.length > 2, 'the sheet is the anatomy, not a summary of it');
  assert.equal((await fetch(`${base}/api/pet/nobody-has-drawn-this`)).status, 404);
});

test('Home retries failed reads and shares a successful snapshot for the designated wallet', async (t) => {
  let reads = 0;
  const readHoldings = async (owner) => {
    assert.equal(owner, HOME_WALLET);
    if (++reads === 1) throw new Error('RPC offline');
    return { nativeSol: true, mints: [], checkedAt: '2026-12-12T08:00:00Z' };
  };
  const proxy = createApp({ readHoldings });
  await new Promise((resolve) => proxy.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => proxy.close(resolve)));
  const endpoint = `http://127.0.0.1:${proxy.address().port}/api/park-wallet`;
  assert.equal((await fetch(endpoint)).status, 503);
  const responses = await Promise.all([fetch(endpoint), fetch(endpoint)]);
  for (const response of responses) {
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      owner: HOME_WALLET, nativeSol: true, mints: [], checkedAt: '2026-12-12T08:00:00Z',
    });
  }
  assert.equal(reads, 2);
});
