import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { BIOMES } from '../vendor/core/habitat.js';
import { validateSheet } from '../vendor/baked/pet-character.js';
import { generatedSheet } from '../vendor/baked/pet-sheets.js';
import { crestOf, petCostume } from '../collector/crests.js';
import { buildDiscoveredFamiliar } from '../collector/discovery.js';
import { vinylSheet } from '../collector/vinyl-sheet.js';
import { sheetSignature } from '../collector/park-portrait.js';
import { statePath } from '../baked/index.js';
import { resolveCharacterHabitat, SWIM_BIOMES } from '../collector/character-habitat.js';
import { habitatSky } from '../collector/habitat-sky.js';
import { plateUrl, pocketHabitat, TERRAIN_REV } from '../collector/pocket-habitat.js';
import { habitatRoomArt, shelfTileHtml } from '../collector/views.js';

const fixtures = JSON.parse(await readFile(new URL('../vendor/fixtures.json', import.meta.url), 'utf8'));
const vendor = new URL('../vendor/baked/', import.meta.url);
const pilots = { solana: 'quarry', bonk: 'shrine', 'usd-coin': 'garden' };

for (const [id, biome] of Object.entries(pilots)) {
  test(`${id} uses one pocket habitat in the park, shelf, illustrated and live views`, async () => {
    const resident = fixtures.find(asset => asset.id === id);
    assert.equal(resolveCharacterHabitat(resident).biome, biome);
    const dir = new URL(`../collector/pawkaroo/${id}/`, import.meta.url);
    for (const age of ['young', 'grown', 'old']) {
      assert.equal(new URL(statePath(biome, age, id) + '/', vendor).href, dir.href);
    }
    assert.equal(plateUrl(id, biome), new URL(`plate.webp?v=${TERRAIN_REV}`, dir).href);
    assert.ok(shelfTileHtml(resident).includes(plateUrl(id, biome)));
    assert.ok(habitatSky(biome, id).endsWith('/pocket-backdrop.svg'));
    const { tile } = habitatRoomArt({ biome, resident }, { x: 0, y: 0 });
    assert.ok(tile.includes(`collector/pawkaroo/${id}/tile.webp`));
    assert.ok(pocketHabitat(id, biome).signature);

    const meta = JSON.parse(await readFile(new URL('meta.json', dir), 'utf8'));
    assert.equal(meta.habitat.biome, biome);
    assert.equal(meta.size, 1536);
    assert.equal(meta.depthSize, 768);
    const { position, target, orthoScale } = meta.camera;
    const [x, y, z] = meta.perch.map((value, i) => value - target[i]);
    const angle = Math.atan2(position[1] - target[1], Math.hypot(position[0], position[2]));
    const [u, v] = pocketHabitat(id, biome).anchor;
    assert.ok(Math.abs(u - (.5 + (x - z) / Math.SQRT2 / orthoScale)) < .002);
    assert.ok(Math.abs(v - (.5 + ((x + z) / Math.SQRT2 * Math.sin(angle) - y * Math.cos(angle)) / orthoScale)) < .002);
    for (const kind of ['tile', 'plate', 'depth', 'env', 'mask', 'ground', 'sun']) {
      const file = await readFile(new URL(kind === 'tile' ? 'tile.webp' : meta.files[kind], dir));
      assert.equal(file.toString('ascii', 8, 12), 'WEBP');
      if (kind === 'tile') {
        assert.equal(file.readUIntLE(24, 3) + 1, 704);
        assert.equal(file.readUIntLE(27, 3) + 1, 608);
      }
    }
  });
}

test('every shared room has a matching projected perch, maps and a safe path', async () => {
  for (const biome of BIOMES) {
    const dir = new URL(`../collector/habitats/${biome}/`, import.meta.url);
    const meta = JSON.parse(await readFile(new URL('meta.json', dir), 'utf8'));
    assert.equal(meta.habitat.biome, biome);
    assert.equal(meta.size, 1536);
    assert.equal(meta.depthSize, 768);
    const { position, target, orthoScale } = meta.camera;
    const angle = Math.atan2(position[1] - target[1], Math.hypot(position[0], position[2]));
    function checkAnchor(scene, [x, y, z]) {
      const [u, v] = scene.anchor;
      assert.ok(Math.abs(u - (.5 + (x - z) / Math.SQRT2 / orthoScale)) < .002, biome);
      assert.ok(Math.abs(v - (.5 + ((x + z) / Math.SQRT2 * Math.sin(angle) - (y - target[1]) * Math.cos(angle)) / orthoScale)) < .004, biome);
    }
    const scene = pocketHabitat('sample', biome);
    checkAnchor(scene, meta.perch);
    if (SWIM_BIOMES.includes(biome)) {
      const swim = pocketHabitat('sample', biome, true);
      checkAnchor(swim, [swim.spawn.x, meta.water, swim.spawn.z]);
      assert.ok(meta.water < meta.perch[1]);
    }
    for (const kind of ['plate', 'depth', 'env', 'mask', 'ground', 'sun']) {
      const file = await readFile(new URL(meta.files[kind], dir));
      assert.equal(file.toString('ascii', 8, 12), 'WEBP');
    }
    assert.equal(plateUrl('sample', biome), new URL(`plate.webp?v=${TERRAIN_REV}`, dir).href);
  }
  for (const id of ['wrapped-solana', 'SOL', '__proto__', 'bonk', 'usd-coin', undefined]) {
    assert.equal(statePath('quarry', 'old', id), '../../collector/habitats/quarry');
    assert.equal(habitatSky('quarry', id), habitatSky('quarry'));
  }
  assert.equal(plateUrl('__proto__', '../unexpected'), plateUrl('sample', 'quarry'));
});

test('all catalogue models get vinyl surfaces without changing their stored anatomy or signature', async () => {
  for (const asset of fixtures) {
    const biome = resolveCharacterHabitat(asset).biome;
    const scene = pocketHabitat(asset.id, biome);
    assert.equal(Boolean(scene.signature), Object.hasOwn(pilots, asset.id));
    const sheet = JSON.parse(await readFile(new URL(`characters/${asset.id}.character.json`, vendor), 'utf8'));
    const key = sheetSignature(sheet);
    const model = vinylSheet(sheet);
    assert.equal(model.finish, 'vinyl', asset.id);
    assert.deepEqual(validateSheet(model), [], asset.id);
    assert.equal(model.id, asset.id);
    assert.equal(vinylSheet(sheet), model);
    assert.equal(vinylSheet(model), model);
    assert.equal(model.palette, sheet.palette);
    assert.equal(sheetSignature(sheet), key);
    if (scene.signature) assert.equal(model, sheet);
  }
});

test('a new discovery or derived costume gets the same finish without changing its identity', () => {
  const mint = '21HXyVtZi7RZmjV8DSJM2dzxPdZx49QvD6Kg9wxzkx8i';
  const familiar = buildDiscoveredFamiliar({ mint });
  const { sheet } = familiar;
  const original = structuredClone(sheet);
  const model = vinylSheet(sheet);
  assert.equal(model.finish, 'vinyl');
  assert.deepEqual(sheet, original);
  assert.equal(model.id, mint);
  assert.equal(model.visualIdentity, sheet.visualIdentity);
  const { biome, motion } = resolveCharacterHabitat(familiar);
  assert.equal(biome, 'tidepool');
  assert.equal(motion, 'swim');
  assert.ok(pocketHabitat(mint, biome, true).spawn);
  sheet.palette.body = '#112244';
  assert.notEqual(vinylSheet(sheet), model, 'repainted discoveries need fresh geometry');
  for (const asset of fixtures) {
    const derived = generatedSheet(petCostume([crestOf(asset)]));
    const rendered = vinylSheet(derived);
    assert.equal(rendered.finish, 'vinyl', asset.id);
    assert.deepEqual(validateSheet(rendered), validateSheet(derived), asset.id);
  }
});
