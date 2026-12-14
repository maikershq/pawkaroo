import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

import { BAKED_BIOMES, statePath } from '../baked/index.js';
import { BIOMES, habitatFamily } from '../vendor/core/habitat.js';
import { BAKED_BIOMES as VENDORED } from '../../../scripts/bundle-web.mjs';

// docs/specs/01a25f6cc9227174-baked-habitat-live-familiar.md: a habitat is a
// place, not a tint. Each biome loads the maps baked for it; a biome with no
// bake yet is drawn in the quarry rather than a broken screen.

test('the park names all eighteen habitats across six families', () => {
  assert.deepEqual([...BIOMES].sort(), [
    'canopy', 'courtyard', 'forge', 'foundry', 'garden', 'geode', 'glacier', 'lantern', 'mesa',
    'mushroom', 'observatory', 'quarry', 'reef', 'sanctuary', 'sea', 'shrine', 'steamworks', 'tidepool',
  ]);
  const families = new Set(BIOMES.map(habitatFamily));
  assert.equal(families.size, 6);
  for (const family of families) assert.equal(BIOMES.filter((biome) => habitatFamily(biome) === family).length, 3);
});

test('a baked biome loads its own maps, a missing one falls back to the quarry', () => {
  assert.equal(statePath('sea', 'grown'), '../../collector/habitats/sea');
  assert.equal(statePath('made-up', 'grown'), 'quarry/grown', 'a class with no composition falls back');
});

test('Home and detail share the same park composition at every age', () => {
  const vendor = new URL('../vendor/baked/', import.meta.url);
  for (const biome of BIOMES) {
    const expected = new URL(`../collector/habitats/${biome}`, import.meta.url);
    for (const age of ['young', 'grown', 'old']) {
      assert.equal(new URL(statePath(biome, age), vendor).href, expected.href, `${biome} · ${age}`);
    }
  }
});

test('each habitat ships a distinct plate and all six WebP maps required by the renderer', async () => {
  const plates = await Promise.all(BIOMES.map(async (biome) => {
    const stage = new URL(`../collector/habitats/${biome}/`, import.meta.url);
    const meta = JSON.parse(await readFile(new URL('meta.json', stage), 'utf8'));
    assert.equal(meta.habitat.biome, biome);
    assert.equal(meta.size, 1536);
    assert.equal(meta.depthSize, 768);
    const tile = await readFile(new URL('tile.webp', stage));
    assert.equal(tile.toString('ascii', 12, 16), 'VP8X');
    assert.equal(tile.readUIntLE(24, 3) + 1, 704);
    assert.equal(tile.readUIntLE(27, 3) + 1, 608);
    assert.ok(meta.camera.orthoScale > 0, `${biome} has an orthographic camera`);
    assert.equal(meta.perch.length, 3, `${biome} has a spawn point`);
    assert.ok(meta.perch.every(Number.isFinite), `${biome} spawn coordinates are finite`);

    const maps = {};
    for (const kind of ['plate', 'depth', 'env', 'mask', 'ground', 'sun']) {
      const file = meta.files[kind];
      assert.match(file, /^[a-z]+\.webp$/, `${biome} specifies a ${kind} file`);
      const data = await readFile(new URL(file, stage));
      const label = `${biome}/${file}`;
      assert.ok(data.length > 20, `${label} contains image data`);
      assert.equal(data.toString('ascii', 0, 4), 'RIFF', label);
      assert.equal(data.readUInt32LE(4), data.length - 8, label);
      assert.equal(data.toString('ascii', 8, 12), 'WEBP', label);
      assert.match(data.toString('ascii', 12, 16), /^VP8[ LX]$/, label);
      maps[kind] = data;
    }
    assert.equal(maps.plate.toString('ascii', 12, 16), 'VP8X');
    assert.equal(maps.plate.readUIntLE(24, 3) + 1, meta.size);
    assert.equal(maps.plate.readUIntLE(27, 3) + 1, meta.size);
    assert.equal(maps.depth.toString('ascii', 12, 16), 'VP8L');
    const dimensions = maps.depth.readUInt32LE(21);
    assert.equal((dimensions & 0x3fff) + 1, meta.depthSize);
    assert.equal(((dimensions >>> 14) & 0x3fff) + 1, meta.depthSize);
    return createHash('sha256').update(maps.plate).digest('hex');
  }));
  assert.equal(new Set(plates).size, BIOMES.length, 'each place has its own composition');
});

test('the renderer and the bundler agree on what is baked', () => {
  assert.deepEqual([...BAKED_BIOMES].sort(), [...VENDORED].sort());
});
