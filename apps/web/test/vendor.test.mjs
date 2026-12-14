import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildVendor, ROOT, WEB_VENDOR } from '../../../scripts/bundle-web.mjs';
import { normaliseSnapshot } from '../../../packages/core/src/snapshot.js';
import { deriveTraits } from '../../../packages/core/src/traits.js';
import { buildGenome } from '../../../packages/core/src/genome.js';

const load = (name) => import(pathToFileURL(join(WEB_VENDOR, 'core', name)).href);

test('Home imports only modules shipped in the Android web root', async () => {
  const root = join(ROOT, 'apps/web');
  const visited = new Set();
  async function check(path) {
    if (visited.has(path)) return;
    visited.add(path);
    assert.ok(!relative(root, path).startsWith('..'), `Unshipped browser module: ${relative(root, path)}`);
    const source = await readFile(path, 'utf8');
    const imports = source.matchAll(/(?:\bfrom\s+|\bimport\s*(?:\(\s*)?)['"](\.{1,2}\/[^'"]+)['"]/g);
    for (const [, specifier] of imports) await check(resolve(dirname(path), specifier));
  }
  await check(join(root, 'collector/app.js'));
});

const fixture = {
  id: 'solana',
  symbol: 'SOL',
  name: 'Solana',
  assetClass: 'coin',
  priceUsd: 60.41,
  change24hPct: 1.12,
  volatilityPct: 38.4,
  drawdownPct: 22.6,
  volumeUsd: 2_840_000_000,
  liquidityUsd: 940_000_000,
  ageDays: 1900,
  securityScore: 92,
  capturedAt: '2026-12-08T18:00:00.000Z',
  source: 'fixture',
};

test('the vendored core is the current core', async () => {
  const { manifest } = await buildVendor();
  const onDisk = JSON.parse(await readFile(join(WEB_VENDOR, 'manifest.json'), 'utf8'));
  assert.deepEqual(onDisk, manifest, 'run `npm run bundle` to refresh the vendored core');
});

test('the vendored core derives the same familiar as the app core', async () => {
  const [snapshotModule, traitsModule, genomeModule] = await Promise.all([
    load('snapshot.js'),
    load('traits.js'),
    load('genome.js'),
  ]);

  const vendored = snapshotModule.normaliseSnapshot(fixture);
  const vendoredTraits = traitsModule.deriveTraits(vendored);
  const vendoredGenome = genomeModule.buildGenome(vendored, vendoredTraits);

  const canonical = normaliseSnapshot(fixture);
  const canonicalGenome = buildGenome(canonical, deriveTraits(canonical));

  assert.deepEqual(vendored, canonical);
  assert.deepEqual(vendoredTraits, deriveTraits(canonical));
  assert.equal(vendoredGenome.genomeHash, canonicalGenome.genomeHash);
});

test('the vendored fixtures are the merged catalogue the proxy serves', async () => {
  const { mergeAssets } = await import('../../../packages/core/src/sources.js');
  const vendored = JSON.parse(await readFile(join(WEB_VENDOR, 'fixtures.json'), 'utf8'));
  const hand = JSON.parse(await readFile(join(ROOT, 'apps', 'proxy', 'fixtures', 'assets.json'), 'utf8'));
  let imported = [];
  try {
    imported = JSON.parse(await readFile(join(ROOT, 'apps', 'proxy', 'fixtures', 'imported.json'), 'utf8'));
  } catch {
    imported = [];
  }
  assert.deepEqual(vendored, mergeAssets(hand, imported));
  assert.ok(vendored.length >= 6);
  assert.equal(new Set(vendored.map((asset) => asset.id)).size, vendored.length, 'no duplicate ids reach the phone');
});

test('every vendored fixture can become a familiar', async () => {
  const [snapshotModule, traitsModule, genomeModule] = await Promise.all([
    load('snapshot.js'),
    load('traits.js'),
    load('genome.js'),
  ]);
  const assets = JSON.parse(await readFile(join(WEB_VENDOR, 'fixtures.json'), 'utf8'));

  for (const asset of assets) {
    const snapshot = snapshotModule.normaliseSnapshot(asset);
    const traits = traitsModule.deriveTraits(snapshot);
    const genome = genomeModule.buildGenome(snapshot, traits);
    assert.match(genome.genomeHash, /^[0-9a-f]{64}$/, `${asset.id} produced no genome`);
    assert.ok(traits.species, `${asset.id} produced no species`);
  }
});

test('the vendored habitat maps every fixture the way the core does', async () => {
  const [snapshotModule, traitsModule, habitatModule] = await Promise.all([
    load('snapshot.js'),
    load('traits.js'),
    load('habitat.js'),
  ]);
  const canonical = await import('../../../packages/core/src/habitat.js');
  const assets = JSON.parse(await readFile(join(WEB_VENDOR, 'fixtures.json'), 'utf8'));

  for (const asset of assets) {
    const traits = traitsModule.deriveTraits(snapshotModule.normaliseSnapshot(asset));
    assert.deepEqual(habitatModule.deriveHabitat(traits), canonical.deriveHabitat(traits), asset.id);
  }
});

test('the on-device asset list is the proxy list, logos included', async () => {
  const vendored = await readFile(join(WEB_VENDOR, 'fixtures.json'), 'utf8');
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => JSON.parse(vendored) });
  try {
    const local = await import(pathToFileURL(join(ROOT, 'apps/web/local-engine.js')).href);
    const { listAssets } = await import(pathToFileURL(join(ROOT, 'apps/proxy/src/store.js')).href);
    const items = await local.assets('');
    assert.deepEqual(items, listAssets(''));
    assert.ok(items.filter((item) => item.image).length >= 5, 'the listed samples carry their logos');
  } finally {
    globalThis.fetch = realFetch;
  }
});
