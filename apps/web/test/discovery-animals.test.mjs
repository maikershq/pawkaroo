import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSheet, sheetProblems } from '../../../scripts/build-pets.mjs';
import { buildDiscoveredFamiliar } from '../collector/discovery.js';
import { DISCOVERY_DESIGN_VERSION, discoveryAnimalSheet, identityHabitat, legacyDiscoveryAnimalSheet,
  previousDiscoveryAnimalSheet } from '../collector/discovery-animals.js';
import { IDENTITY_PROFILES } from '../collector/asset-identity-profiles.js';

const specimens = ['A', 'B', 'C', 'D', 'E', 'F'].map((char) => char.repeat(42) + 'z');

test('new mints produce unique geometry, color, and compatible fallback sheets', () => {
  const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  const species = new Map();
  const geometry = new Set();
  const motifs = new Set();
  for (const prefix of 'ABCD') {
    for (const suffix of alphabet) {
      const mint = `${prefix.repeat(43)}${suffix}`;
      const sheet = discoveryAnimalSheet(mint, 42);
      assert.deepEqual(sheetProblems(sheet), [], sheet.name);
      assert.equal(sheet.designVersion, DISCOVERY_DESIGN_VERSION);
      assert.equal(sheet.visualIdentity.source, 'mint-derived');
      assert.equal(sheet.visualIdentity.mint, mint);
      const formPositions = JSON.stringify(sheet.forms.map(({ at, scale, points }) => ({ at, scale, points })));
      assert.ok(!geometry.has(formPositions), mint);
      geometry.add(formPositions);
      species.set(sheet.visualIdentity.species, sheet);
      motifs.add(sheet.visualIdentity.motif);
    }
  }
  assert.ok(species.size >= 12);
  assert.ok(motifs.size >= 12);

  for (const [name, sheet] of species) {
    const { built, triangles, meshes } = buildSheet(sheet);
    assert.ok(triangles > 500 && triangles <= 48_000, `${name} triangles ${triangles}`);
    assert.ok(meshes <= 45, `${name} mesh count ${meshes}`);
    assert.ok(built.height > 0.6 && built.height < 2.25, `${name} height ${built.height}`);
    assert.ok(built.footprint.x > 0.2 && built.footprint.x < 0.95, `${name} width`);
    assert.ok(built.footprint.z > 0.2 && built.footprint.z < 1.05, `${name} length`);
    for (const geometry of built.painted) {
      const positions = geometry.getAttribute('position');
      assert.ok(positions.count > 0 && positions.array.every(Number.isFinite), `${name} geometry`);
    }
  }
});

test('exact verified names change body anatomy and sculpted signatures', () => {
  const [duckMint, clipMint, fishMint, duplicateMint] = specimens;
  const identity = (mint, name, symbol, verified = true) => ({ mint, name, symbol, verified });
  const duck = discoveryAnimalSheet(duckMint, 42, identity(duckMint, 'Pond Duck', 'DUP'));
  const clip = discoveryAnimalSheet(clipMint, 42, identity(clipMint, 'Clippy', 'DUP'));
  const fish = discoveryAnimalSheet(fishMint, 42, identity(fishMint, 'Lantern Fish', 'FISH'));
  const duplicate = discoveryAnimalSheet(duplicateMint, 42, identity(duplicateMint, 'Pond Duck', 'DUP'));
  assert.equal(duck.visualIdentity.source, 'verified-metadata');
  assert.equal(duck.visualIdentity.species, 'duck');
  assert.ok(duck.forms.some(({ role }) => role === 'beak'));
  assert.ok(clip.forms.some(({ role }) => role === 'paperclip'));
  assert.ok(clip.forms.some(({ role }) => role === 'head'));
  assert.notDeepEqual(clip.forms, duck.forms);
  assert.notDeepEqual(duplicate.forms, duck.forms);
  assert.deepEqual(identityHabitat(fishMint, 42, identity(fishMint, 'Lantern Fish', 'FISH')),
    { plan: 'swimmer', medium: 'water', visualIdentity: fish.visualIdentity });
  assert.equal(fish.plan, 'swimmer');
  assert.equal(fish.medium, 'water');
  assert.deepEqual(discoveryAnimalSheet(duckMint, 42, identity(fishMint, 'Pond Duck', 'DUP')), discoveryAnimalSheet(duckMint, 42));
  assert.deepEqual(discoveryAnimalSheet(duckMint, 42, identity(duckMint, 'Pond Duck', 'DUP', false)), discoveryAnimalSheet(duckMint, 42));
  assert.deepEqual(discoveryAnimalSheet(duckMint, 42, identity(duckMint, 'Duck\u202e', 'DUP')), discoveryAnimalSheet(duckMint, 42));
});

test('curated characters take precedence and distinguish mints with the same verified name', () => {
  const duckMint = '6uEUhhVQWHMT4sU3sJdh6VhjAU44ubmSgQuo6HQ5pump';
  const clipMint = 'Ax6TrTpSthzu1RNptH5VBRR53atgvK75fCSV4zQpump';
  const otterMint = '8oNKiUVaHssErFLe8dDbgB6pXmXUxAvr3YFtVemBXeQP';
  const fishMint = 'AvpZRQ4ZTimM2TQdm8cj7rcJcTqriDEFnWH7nSFC1foq';
  const duck = discoveryAnimalSheet(duckMint, 72, { mint: duckMint, name: 'Cat', verified: true });
  const clip = discoveryAnimalSheet(clipMint, 72);
  const otter = discoveryAnimalSheet(otterMint, 72);
  const fish = discoveryAnimalSheet(fishMint, 72);
  assert.equal(duck.visualIdentity.source, 'curated');
  assert.equal(duck.name, 'Quack Da Duck');
  assert.ok(duck.forms.some(({ role }) => role === 'beak'));
  assert.ok(clip.forms.some(({ name, kind }) => name.startsWith('crest.paperclip.') && kind === 'tube'));
  assert.equal(otter.name, fish.name);
  assert.equal(otter.medium, 'water');
  assert.equal(fish.medium, 'water');
  assert.notDeepEqual(otter.forms, fish.forms);
  assert.notEqual(otter.visualIdentity.motif, fish.visualIdentity.motif);
  for (const sheet of [duck, clip, otter, fish]) assert.deepEqual(sheetProblems(sheet), [], sheet.id);
});

test('key curated characters carry their cues in the modeled silhouette', () => {
  const sheetFor = (match) => discoveryAnimalSheet(Object.entries(IDENTITY_PROFILES)
    .find(([, profile]) => match(profile))[0], 42);
  const jelly = sheetFor(({ name }) => name === 'Planktos');
  const octopus = sheetFor(({ species }) => species === 'octopus');
  const bitcat = sheetFor(({ name }) => name === 'BitCat');
  const buttercat = sheetFor(({ name }) => name === 'Buttercat');
  const clippy = sheetFor(({ name }) => name === 'ClippyXP');
  const streamfish = sheetFor(({ name, species }) => name === 'stakedStreamflow' && species === 'fish');
  const vaultfish = sheetFor(({ name }) => name === 'zBTC');
  const byRole = (sheet, role) => sheet.forms.filter((form) => form.role === role);

  const dome = byRole(jelly, 'head')[0];
  assert.ok(dome.scale[0] > dome.scale[1] * 1.65);
  assert.ok(byRole(jelly, 'tentacle').every(({ points }) => points[0][1] - points.at(-1)[1] > .45));
  assert.equal(byRole(octopus, 'tentacle').length, 8);
  assert.ok(byRole(octopus, 'tentacle').every(({ points }) => Math.hypot(points.at(-1)[0], points.at(-1)[2]) > .46));
  assert.equal(byRole(bitcat, 'ear').every(({ kind }) => kind === 'blob'), true);
  assert.ok(bitcat.forms.some(({ name }) => name.startsWith('tail.pixel.')));
  assert.ok(byRole(buttercat, 'butter').some(({ kind, scale }) => kind === 'blob' && scale[0] > .16));
  const clip = byRole(clippy, 'paperclip').flatMap(({ points }) => points);
  assert.ok(Math.max(...clip.map(([x]) => x)) - Math.min(...clip.map(([x]) => x)) > byRole(clippy, 'head')[0].scale[0] * 2);
  assert.ok(byRole(streamfish, 'tail-fin').some(({ points }) => points.at(-1)[2] < -1));
  assert.equal(byRole(vaultfish, 'armor').length, 3);
  for (const sheet of [jelly, octopus, bitcat, buttercat, clippy, streamfish, vaultfish]) {
    assert.deepEqual(sheetProblems(sheet), [], sheet.id);
    const { built, triangles } = buildSheet(sheet);
    assert.ok(triangles > 500 && triangles < 50_000, `${sheet.name} triangles ${triangles}`);
    assert.ok(built.painted.every((geometry) => geometry.getAttribute('position').array.every(Number.isFinite)));
  }
});

test('mint identity stays stable and previously saved anatomy takes precedence', () => {
  const mint = 'A'.repeat(44);
  const first = buildDiscoveredFamiliar({ mint });
  const token = { name: 'Test Coin', symbol: 'test' };
  const enriched = buildDiscoveredFamiliar({ mint }, { token });
  assert.deepEqual(enriched.sheet, first.sheet);
  assert.equal(enriched.genome.genomeHash, first.genome.genomeHash);
  assert.equal(enriched.snapshot.priceUsd, null);

  const saved = { ...first.sheet, plan: 'walker', name: 'Park familiar' };
  const restored = buildDiscoveredFamiliar({ mint }, { token, sheet: saved });
  assert.equal(restored.sheet, saved);
  assert.equal(restored.genome.genomeHash, first.genome.genomeHash);
  const legacy = legacyDiscoveryAnimalSheet(mint, 42);
  assert.equal(legacy.designVersion, undefined);
  assert.equal(legacy.name, 'Turtle');
  const clipMint = 'Ax6TrTpSthzu1RNptH5VBRR53atgvK75fCSV4zQpump';
  const previous = previousDiscoveryAnimalSheet(clipMint, 42);
  assert.equal(previous.designVersion, 3);
  assert.notDeepEqual(previous.forms, discoveryAnimalSheet(clipMint, 42).forms);
});
