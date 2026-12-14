import { strict as assert } from 'node:assert';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { BIOMES, habitatFamily } from '../vendor/core/habitat.js';
import { buildDiscoveredFamiliar } from '../collector/discovery.js';
import { cardDesign } from '../collector/card-art.js';
import { imageAt } from '../collector/collector-card.js';
import { IDENTITY_PROFILES } from '../collector/asset-identity-profiles.js';

const read = async path => JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8'));

test('older WebViews can load a portrait or signal an error without image.decode()', async t => {
  const original = globalThis.Image;
  t.after(() => {
    if (original) globalThis.Image = original;
    else delete globalThis.Image;
  });
  globalThis.Image = class {
    set src(url) { this.path = url; url ? this.onload() : this.onerror(); }
  };
  assert.equal((await imageAt('bonk.webp')).path, 'bonk.webp');
  await assert.rejects(imageAt(''), /unavailable/);
});

test('cards have an identity per asset and never project holdings, prices or wallet into the design', async () => {
  const all = await read('../vendor/fixtures.json');
  const codes = new Set();
  for (const asset of all) {
    const sheet = await read(`../vendor/baked/characters/${asset.id}.character.json`);
    const snapshot = { id: asset.id, name: asset.name, symbol: asset.symbol };
    const design = cardDesign({ snapshot, sheet }, 'quarry');
    const changed = { ...snapshot, owner: 'private', balance: 42, priceUsd: 99 };
    assert.deepEqual(design, cardDesign({ snapshot: changed, sheet }, 'quarry'));
    assert.ok(design.name && design.title && design.story);
    assert.match(design.code, /^[A-F0-9]{8}$/);
    codes.add(design.code);
  }
  assert.equal(codes.size, all.length);
});

test('same-name mints get their own card, and ticker alone cannot claim a signature', () => {
  const designs = Object.keys(IDENTITY_PROFILES).map(mint => cardDesign(buildDiscoveredFamiliar({ mint }), 'sea'));
  assert.equal(new Set(designs.map(card => card.code)).size, designs.length);
  const [a, b] = designs.filter(card => card.name === 'stakedStreamflow');
  assert.notEqual(a.title, b.title);
  const impostor = cardDesign({ snapshot: { name: 'Bonk', symbol: 'BONK', id: 'B'.repeat(44) } }, 'shrine');
  assert.notEqual(impostor.title, cardDesign({ snapshot: { id: 'bonk' } }, 'shrine').title);
});

test('card backgrounds follow the 18 habitats across six offline paintings', () => {
  const design = biome => cardDesign({ snapshot: { id: 'solana' } }, biome);
  assert.equal(new Set(BIOMES.map(b => design(b).panel)).size, 6);
  for (const biome of BIOMES) {
    assert.equal(design(biome).panel, design(habitatFamily(biome)).panel);
    assert.ok(Number.isInteger(design(biome).panel) && design(biome).panel < 6);
  }
  assert.equal(design('__proto__').panel, design('quarry').panel);
});
