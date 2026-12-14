import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { validateSheet } from '../../lab/pet-character.js';
import { HOME_WALLET } from '../../web/collector/wallet-holdings.js';
import { buildDiscoveredFamiliar } from '../../web/collector/discovery.js';
import {
  DISCOVERY_DESIGN_VERSION, legacyDiscoveryAnimalSheet, previousDiscoveryAnimalSheet,
} from '../../web/collector/discovery-animals.js';
import { deriveHabitat, biomeOfAsset } from '../../../packages/core/src/habitat.js';
import { sha256Hex } from '../../../packages/core/src/sha256.js';
import { createDiscoveries } from '../src/discoveries.mjs';
import { createApp } from '../src/server.mjs';

const FIRST = 'A'.repeat(44);
const SECOND = 'B'.repeat(44);
const UNSEEN = 'C'.repeat(44);
const BONK = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const CHECKED_AT = '2026-12-12T08:00:00Z';

test('prototype residents receive current art in place without losing identity or discovery time', async (t) => {
  const directory = await setupDirectory(t);
  const path = join(directory, `${FIRST}.json`);
  const original = {
    version: 1, mint: FIRST, discoveredAt: CHECKED_AT, metadataStatus: 'verified', retryAt: Date.now() + 60_000,
    token: { name: 'Field Mouse', symbol: 'MOUSE', coingeckoId: 'field-mouse' },
    sheet: { id: FIRST, name: 'Park familiar', notes: ['The mint sets its palette, ears and proportions.'] },
    progress: { visits: 9, bond: 4 },
  };
  await writeFile(path, JSON.stringify(original));
  const registry = createDiscoveries({ directory });
  t.after(() => registry.close());
  const [a, b] = await Promise.all([registry.get(FIRST), registry.get(FIRST)]);
  assert.deepEqual(a.sheet, buildDiscoveredFamiliar({ mint: FIRST }, { token: { ...original.token, mint: FIRST } }).sheet);
  assert.deepEqual(a, b);
  const { generatedSheetHash, ...saved } = JSON.parse(await readFile(path));
  assert.match(generatedSheetHash, /^[a-f0-9]{64}$/);
  assert.deepEqual(saved, { ...original, version: 3, sheet: a.sheet });
});

test('version two art migrates and an edited untagged sheet survives read and enrichment', async (t) => {
  const directory = await setupDirectory(t);
  const makeRecord = (mint) => ({
    version: 2, mint, discoveredAt: CHECKED_AT, metadataStatus: 'pending', retryAt: 0, token: null,
    progress: { visits: 11 },
    sheet: legacyDiscoveryAnimalSheet(mint, Number.parseInt(sha256Hex(`park-familiar:${mint}`).slice(0, 8), 16)),
  });
  const generated = makeRecord(FIRST);
  const custom = makeRecord(SECOND);
  custom.sheet.palette.body = '#112233';
  await Promise.all([generated, custom].map((record) =>
    writeFile(join(directory, `${record.mint}.json`), JSON.stringify(record))));
  const registry = createDiscoveries({ directory, fetchImpl: async () => lookup(SECOND) });
  t.after(() => registry.close());

  const migrated = await registry.get(FIRST, { enrich: false });
  assert.equal(migrated.sheet.designVersion, DISCOVERY_DESIGN_VERSION);
  const { generatedSheetHash, ...saved } = JSON.parse(await readFile(join(directory, `${FIRST}.json`)));
  assert.match(generatedSheetHash, /^[a-f0-9]{64}$/);
  assert.deepEqual(saved, { ...generated, version: 3, sheet: migrated.sheet });
  assert.deepEqual((await registry.get(SECOND, { enrich: false })).sheet, custom.sheet);
  const enriched = await until(async () => registry.get(SECOND), (view) => view.provenance.metadataStatus === 'verified');
  assert.equal(enriched.provenance.metadataStatus, 'verified');
  assert.deepEqual(enriched.sheet, custom.sheet);
  const savedCustom = JSON.parse(await readFile(join(directory, `${SECOND}.json`)));
  assert.deepEqual(savedCustom.sheet, custom.sheet);
  assert.equal(savedCustom.discoveredAt, CHECKED_AT);
  assert.deepEqual(savedCustom.progress, custom.progress);
});
const snapshot = (mints) => ({ nativeSol: true, mints, checkedAt: CHECKED_AT });
const lookup = (mint, extra) => Response.json({
  id: 'moss-bloom', name: 'Moss Bloom', symbol: 'moss', platforms: { solana: mint },
  image: { large: 'https://coin-images.coingecko.com/moss.png' },
  ...extra,
});

for (const designVersion of [3, 4]) test(`tagged v${designVersion} edits and later edits to fingerprinted sheets survive enrichment`, async (t) => {
  const directory = await setupDirectory(t);
  const makeRecord = (mint) => ({
    version: 3, mint, discoveredAt: CHECKED_AT, metadataStatus: 'pending', retryAt: 0, token: null,
    progress: { visits: 11 },
    sheet: previousDiscoveryAnimalSheet(mint, Number.parseInt(sha256Hex(`park-familiar:${mint}`).slice(0, 8), 16), {}, designVersion),
  });
  const generated = makeRecord(FIRST);
  const edited = makeRecord(SECOND);
  assert.equal(generated.sheet.designVersion, designVersion);
  assert.equal(edited.sheet.designVersion, designVersion);
  edited.sheet.forms[0].scale[0] += 0.04;
  await Promise.all([generated, edited].map((record) =>
    writeFile(join(directory, `${record.mint}.json`), JSON.stringify(record))));
  const readCoinGecko = async (url) => lookup(url.split('/').at(-1), { name: 'Quack Da Duck' });
  const registry = createDiscoveries({ directory, fetchImpl: readCoinGecko, readMintIdentity: null });
  t.after(() => registry.close());

  const migrated = await registry.get(FIRST, { enrich: false });
  assert.equal(migrated.sheet.designVersion, DISCOVERY_DESIGN_VERSION);
  assert.deepEqual(migrated.sheet, buildDiscoveredFamiliar({ mint: FIRST }).sheet);
  const editedView = await until(async () => registry.get(SECOND), (view) => view.provenance.metadataStatus === 'verified');
  assert.deepEqual(editedView.sheet, edited.sheet);
  const savedEdit = JSON.parse(await readFile(join(directory, `${SECOND}.json`)));
  assert.deepEqual(savedEdit.sheet, edited.sheet);
  assert.deepEqual(savedEdit.progress, edited.progress);

  const generatedPath = join(directory, `${FIRST}.json`);
  const current = JSON.parse(await readFile(generatedPath));
  assert.match(current.generatedSheetHash, /^[a-f0-9]{64}$/);
  current.sheet.forms[0].scale[0] += 0.05;
  await writeFile(generatedPath, JSON.stringify(current));
  const restarted = createDiscoveries({ directory, fetchImpl: readCoinGecko, readMintIdentity: null });
  t.after(() => restarted.close());
  const currentView = await until(async () => restarted.get(FIRST), (view) => view.provenance.metadataStatus === 'verified');
  assert.deepEqual(currentView.sheet, current.sheet);
});

async function setupDirectory(t) {
  const directory = await mkdtemp(join(tmpdir(), 'zoofolio-discovery-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

async function start(t, directory, fetchImpl, readHoldings, options = {}) {
  const discoveries = createDiscoveries({
    directory, fetchImpl, proKey: '', demoKey: '', baseUrl: 'https://api.coingecko.com/api/v3',
    readMintIdentity: null, ...options,
  });
  const proxy = createApp({ discoveries, readHoldings });
  await new Promise((resolve) => proxy.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => proxy.close(resolve)));
  return (path, options) => fetch(`http://127.0.0.1:${proxy.address().port}${path}`, options);
}

async function until(read, predicate) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const value = await read();
    if (predicate(value)) return value;
    await delay(5);
  }
  assert.fail('Discovery metadata did not settle.');
}

const readFamiliar = async (request, mint) => (await request(`/api/familiar/${mint}`)).json();
const settledFamiliar = (request, mint, status) => until(
  () => readFamiliar(request, mint), (familiar) => familiar.provenance?.metadataStatus === status,
);

test('a cold familiar link discovers the whole wallet and shares exact-mint lookups', async (t) => {
  const directory = await setupDirectory(t);
  const calls = [];
  let walletReads = 0;
  const request = await start(t, directory, async (url) => {
    calls.push(url);
    return lookup(FIRST);
  }, async (owner) => {
    assert.equal(owner, HOME_WALLET);
    walletReads++;
    return snapshot([FIRST, FIRST, BONK]);
  });

  const [detail, repeated, pet] = await Promise.all([
    request(`/api/familiar/${FIRST}`), request(`/api/familiar/${FIRST}`), request(`/api/pet/${FIRST}`),
  ]);
  assert.deepEqual([detail.status, repeated.status, pet.status], [200, 200, 200]);
  const [firstRead, repeatedRead] = await Promise.all([detail.json(), repeated.json()]);
  assert.equal(firstRead.genome.genomeHash, repeatedRead.genome.genomeHash);
  const familiar = await settledFamiliar(request, FIRST, 'verified');
  const provisionalSheet = await pet.json();
  assert.equal(provisionalSheet.id, FIRST);
  assert.deepEqual(validateSheet(provisionalSheet), []);
  assert.deepEqual(await (await request(`/api/pet/${FIRST}`)).json(), familiar.sheet);
  assert.deepEqual(validateSheet(familiar.sheet), []);
  assert.equal(familiar.snapshot.id, FIRST);
  assert.equal(familiar.snapshot.name, 'Moss Bloom');
  assert.equal(familiar.snapshot.symbol, 'MOSS');
  assert.equal(familiar.snapshot.priceUsd, null);
  assert.equal(familiar.snapshot.securityScore, null);
  assert.equal(familiar.provenance.metadataStatus, 'verified');
  assert.equal(familiar.provenance.discoveredAt, CHECKED_AT);
  assert.equal(familiar.provenance.coingeckoId, 'moss-bloom');
  assert.match(familiar.attribution, /Coingecko API/);
  assert.equal(walletReads, 1);
  assert.deepEqual(calls, [`https://api.coingecko.com/api/v3/coins/solana/contract/${FIRST}`]);
  assert.deepEqual(await readdir(directory), [`${FIRST}.json`]);

  const wallet = await (await request('/api/park-wallet')).json();
  assert.equal(wallet.metadata[FIRST].name, 'Moss Bloom');
  assert.equal(wallet.metadata[FIRST].mint, FIRST);
  assert.equal(wallet.metadata[BONK], undefined);
  assert.equal((await (await request(`/api/familiar/${BONK}`)).json()).snapshot.id, 'bonk');
  assert.equal((await (await request(`/api/pet/${BONK}`)).json()).id, 'bonk');
  assert.equal((await request(`/api/familiar/${UNSEEN}`)).status, 404);
  assert.equal((await request(`/api/pet/${UNSEEN}`)).status, 404);
  assert.equal(calls.length, 1);
});

test('wallet scans persist generated sheets and positive and negative metadata across restarts', async (t) => {
  const directory = await setupDirectory(t);
  const calls = [];
  const request = await start(t, directory, async (url) => {
    calls.push(url);
    return url.endsWith(FIRST) ? lookup(FIRST) : new Response(null, { status: 404 });
  }, async () => snapshot([FIRST, SECOND]));
  assert.equal((await request('/api/park-wallet')).status, 200);
  const first = await settledFamiliar(request, FIRST, 'verified');
  const second = await settledFamiliar(request, SECOND, 'unlisted');
  assert.equal(second.provenance.metadataStatus, 'unlisted');
  assert.equal(second.provenance.metadataSource, null);
  assert.equal(second.snapshot.priceUsd, null);
  assert.notDeepEqual(first.sheet.forms, second.sheet.forms);

  const afterRestart = await start(t, directory, async (url) => {
    calls.push(url);
    throw new Error('offline');
  }, async () => { throw new Error('offline'); });
  assert.deepEqual(await (await afterRestart(`/api/familiar/${FIRST}`)).json(), first);
  assert.deepEqual(await (await afterRestart(`/api/familiar/${SECOND}`)).json(), second);
  assert.deepEqual(await (await afterRestart(`/api/pet/${SECOND}`)).json(), second.sheet);
  assert.equal((await afterRestart(`/api/familiar/${UNSEEN}`)).status, 503);
  assert.equal(calls.length, 2);
});

test('rate limiting backs off across mints and process restarts without suppressing their familiars', async (t) => {
  const directory = await setupDirectory(t);
  let timestamp = Date.parse(CHECKED_AT);
  let calls = 0;
  const request = await start(t, directory, async () => {
    calls++;
    return new Response(null, { status: 429, headers: { 'Retry-After': '120' } });
  }, async () => snapshot([FIRST, SECOND]), { now: () => timestamp });
  const first = await settledFamiliar(request, FIRST, 'unavailable');
  const second = await readFamiliar(request, SECOND);
  assert.equal(first.provenance.metadataStatus, 'unavailable');
  assert.equal(second.provenance.metadataSource, null);
  assert.equal(first.snapshot.priceUsd, null);
  assert.equal(calls, 1);

  const afterRestart = await start(t, directory, async () => {
    calls++;
    return lookup(SECOND);
  }, async () => { throw new Error('offline'); }, { now: () => timestamp });
  assert.equal((await afterRestart(`/api/familiar/${SECOND}`)).status, 200);
  assert.equal(calls, 1);
  timestamp += 120_001;
  const enriched = await settledFamiliar(afterRestart, SECOND, 'verified');
  assert.equal(enriched.provenance.metadataStatus, 'verified');
  assert.deepEqual(enriched.sheet, buildDiscoveredFamiliar({ mint: SECOND }, {
    token: { mint: SECOND, name: 'Moss Bloom', symbol: 'MOSS', coingeckoId: 'moss-bloom' },
  }).sheet);
  assert.equal(enriched.genome.genomeHash, second.genome.genomeHash);
  assert.equal(calls, 2);
});

for (const status of [401, 429]) {
  test(`CoinGecko HTTP ${status} cools down while each mint can still get on-chain identity`, async (t) => {
    const directory = await setupDirectory(t);
    const coinReads = [];
    const mintReads = [];
    const now = () => Date.parse(CHECKED_AT);
    const readCoinGecko = async (url) => {
      coinReads.push(url);
      return new Response(null, { status, headers: { 'Retry-After': '120' } });
    };
    const readMintIdentity = async (mint) => {
      mintReads.push(mint);
      return { mint, name: 'Quack Da Duck', symbol: 'CAT', source: 'metaplex' };
    };
    const options = { now, readMintIdentity };
    const request = await start(t, directory, readCoinGecko, async () => snapshot([FIRST, SECOND]), options);
    assert.equal((await request('/api/park-wallet')).status, 200);
    for (const mint of [FIRST, SECOND]) {
      const familiar = await settledFamiliar(request, mint, 'verified');
      assert.equal(familiar.provenance.metadataSource, 'metaplex');
      assert.equal(familiar.sheet.visualIdentity.species, 'duck');
      const record = JSON.parse(await readFile(join(directory, `${mint}.json`)));
      assert.ok(record.retryAt > now());
    }

    // A restart reads the persisted CoinGecko cooldown before trying another mint.
    const restart = await start(t, directory, readCoinGecko, async () => snapshot([UNSEEN]), options);
    const familiar = await settledFamiliar(restart, UNSEEN, 'verified');
    assert.equal(familiar.provenance.metadataSource, 'metaplex');
    assert.deepEqual(mintReads, [FIRST, SECOND, UNSEEN]);
    assert.deepEqual(coinReads, [`https://api.coingecko.com/api/v3/coins/solana/contract/${FIRST}`]);
  });
}

test('a provider response for a different contract cannot change the wallet familiar', async (t) => {
  const directory = await setupDirectory(t);
  const request = await start(t, directory, async () => lookup(FIRST, {
    name: 'Quack Da Duck',
    detail_platforms: { solana: { contract_address: SECOND } },
    market_data: { current_price: { usd: 7 } },
  }), async () => snapshot([FIRST]));
  const familiar = await settledFamiliar(request, FIRST, 'unavailable');
  assert.equal(familiar.provenance.metadataStatus, 'unavailable');
  assert.equal(familiar.provenance.coingeckoId, null);
  assert.equal(familiar.snapshot.name, 'AAAAA…AAAAA');
  assert.deepEqual(familiar.sheet, buildDiscoveredFamiliar({ mint: FIRST }).sheet);
  assert.equal(familiar.snapshot.priceUsd, null);
  const reply = await (await request(`/api/familiar/${FIRST}/reply?topic=price`)).json();
  assert.deepEqual(reply.citations, []);
  assert.match(reply.text, /Token information for available market data/);
  assert.match(reply.text, /security score is unavailable/);
});

test('new mints persist art derived from exact verified names instead of conflicting symbols', async (t) => {
  const directory = await setupDirectory(t);
  const request = await start(t, directory, async () => lookup(FIRST, {
    name: 'Quack Da Duck', symbol: 'cat', id: 'quack-da-duck-test',
  }), async () => snapshot([FIRST]));
  const provisional = buildDiscoveredFamiliar({ mint: FIRST, symbol: 'CAT' });
  assert.equal((await request('/api/park-wallet')).status, 200);
  const familiar = await settledFamiliar(request, FIRST, 'verified');
  const { metadata } = await (await request('/api/park-wallet')).json();
  assert.equal(familiar.sheet.designVersion, DISCOVERY_DESIGN_VERSION);
  assert.equal(familiar.sheet.visualIdentity.source, 'verified-metadata');
  assert.equal(familiar.sheet.visualIdentity.species, 'duck');
  assert.notDeepEqual(familiar.sheet.forms, provisional.sheet.forms);
  const offline = buildDiscoveredFamiliar({ mint: FIRST }, { token: metadata[FIRST] });
  assert.deepEqual(offline.sheet, familiar.sheet);
  assert.equal(offline.genome.genomeHash, provisional.genome.genomeHash);
  assert.deepEqual(await (await request(`/api/pet/${FIRST}`)).json(), offline.sheet);
  const saved = JSON.parse(await readFile(join(directory, `${FIRST}.json`)));
  assert.deepEqual(saved.sheet, offline.sheet);
  assert.equal(saved.discoveredAt, CHECKED_AT);

  const mismatched = buildDiscoveredFamiliar({ mint: FIRST }, { token: { ...metadata[FIRST], mint: SECOND } });
  assert.deepEqual(mismatched.sheet, provisional.sheet);
});

test('unlisted mints return provisional art and persist matching on-chain identity in the background', async (t) => {
  const directory = await setupDirectory(t);
  let release;
  const identityRequest = new Promise((resolve) => { release = resolve; });
  t.after(() => release());
  const calls = [];
  const request = await start(t, directory, async () => new Response(null, { status: 404 }),
    async () => snapshot([FIRST, SECOND]), {
      readMintIdentity: async (mint) => {
        calls.push(mint);
        await identityRequest;
        if (mint === SECOND) return { mint: FIRST, name: 'Quack Da Duck', symbol: 'CAT', source: 'metaplex' };
        return { mint, name: 'Quack Da Duck', symbol: 'CAT', source: 'spl-token-metadata' };
      },
    });
  const preview = await request(`/api/familiar/${FIRST}`, { signal: AbortSignal.timeout(1000) });
  assert.equal(preview.status, 200);
  assert.equal((await preview.json()).sheet.visualIdentity.source, 'mint-derived');
  release();
  const familiar = await settledFamiliar(request, FIRST, 'verified');
  const second = await settledFamiliar(request, SECOND, 'unlisted');
  assert.deepEqual(calls, [FIRST, SECOND]);
  assert.equal(second.provenance.metadataSource, null);
  assert.equal(familiar.provenance.metadataSource, 'spl-token-metadata');
  assert.equal(familiar.provenance.coingeckoId, null);
  assert.doesNotMatch(familiar.attribution, /Coingecko API/);
  assert.equal(familiar.sheet.visualIdentity.species, 'duck');
  const { metadata } = await (await request('/api/park-wallet')).json();
  assert.deepEqual(metadata[FIRST], {
    mint: FIRST, name: 'Quack Da Duck', symbol: 'CAT', source: 'spl-token-metadata', checkedAt: familiar.provenance.metadataCheckedAt,
  });
  assert.deepEqual(buildDiscoveredFamiliar({ mint: FIRST }, { token: metadata[FIRST] }).sheet, familiar.sheet);
  assert.deepEqual(JSON.parse(await readFile(join(directory, `${FIRST}.json`))).token, metadata[FIRST]);
});

test('one scan generates every holding and drains its lookups under the shared request budget', { timeout: 5000 }, async (t) => {
  const directory = await setupDirectory(t);
  const mints = Array.from('ABCDEFGHJKLMN', (letter) => letter.repeat(44));
  let verifyBatch;
  const batchLookedUp = new Promise((resolve) => { verifyBatch = resolve; });
  const calls = [];
  const request = await start(t, directory, async (url) => {
    calls.push(url);
    if (calls.length === 12) verifyBatch();
    return new Response(null, { status: 404 });
  }, async () => snapshot(mints), { now: () => Date.parse(CHECKED_AT) });

  assert.equal((await request('/api/park-wallet')).status, 200);
  assert.equal((await readdir(directory)).length, mints.length);
  await batchLookedUp;
  const last = await (await request(`/api/familiar/${mints.at(-1)}`)).json();
  assert.equal(calls.length, 12);
  assert.equal(last.provenance.metadataStatus, 'pending');
  assert.deepEqual(validateSheet(last.sheet), []);
});

test('only the packaged Android origin can read the discovery API cross-origin', async (t) => {
  const directory = await setupDirectory(t);
  const request = await start(t, directory, async () => lookup(FIRST), async () => snapshot([FIRST]));
  const paths = ['/api/meta', '/api/assets', '/api/park-wallet', `/api/familiar/${FIRST}`, `/api/pet/${FIRST}`];
  for (const path of paths) {
    const mobile = await request(path, { headers: { origin: 'https://localhost' } });
    assert.equal(mobile.status, 200);
    assert.equal(mobile.headers.get('access-control-allow-origin'), 'https://localhost');
    assert.equal(mobile.headers.get('vary'), 'Origin');
    const other = await request(path, { headers: { origin: 'https://example.com' } });
    assert.equal(other.headers.get('access-control-allow-origin'), null);
    assert.equal(other.headers.get('vary'), 'Origin');
  }
});

test('the offline builder uses the same validated anatomy, genome and biome as an enriched familiar', () => {
  for (const letter of 'ABCDEFGHJKLMN') {
    const mint = letter.repeat(44);
    const offline = buildDiscoveredFamiliar({ mint });
    const labels = buildDiscoveredFamiliar({ mint }, { token: { name: 'Moss Bloom', symbol: 'moss' }, discoveredAt: CHECKED_AT });
    assert.deepEqual(validateSheet(offline.sheet), []);
    assert.deepEqual(offline.sheet, labels.sheet);
    assert.equal(offline.genome.genomeHash, labels.genome.genomeHash);
    assert.equal(deriveHabitat(offline.traits).biome, biomeOfAsset('onchain-token', mint));
  }
});
