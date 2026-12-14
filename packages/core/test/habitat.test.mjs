import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { normaliseSnapshot } from '../src/snapshot.js';
import { deriveTraits } from '../src/traits.js';
import { breedFamiliars } from '../src/breed.js';
import { buildGenome } from '../src/genome.js';
import { BIOMES, WEATHERS, deriveHabitat, seededRandom } from '../src/habitat.js';

const fixtures = JSON.parse(await readFile(new URL('../../../apps/proxy/fixtures/assets.json', import.meta.url), 'utf8'));
const byId = (id) => fixtures.find((asset) => asset.id === id);
const traitsOf = (asset) => deriveTraits(normaliseSnapshot(asset));

test('the same traits always give the same frozen habitat', () => {
  const traits = traitsOf(byId('solana'));
  const first = deriveHabitat(traits);
  const second = deriveHabitat(traits);
  assert.deepEqual(first, second);
  assert.ok(Object.isFrozen(first));
  assert.ok(Object.isFrozen(first.familiar));
});

test('a different pattern seed moves the habitat seed', () => {
  const traits = traitsOf(byId('solana'));
  const moved = deriveHabitat({ ...traits, patternSeed: (traits.patternSeed + 1) % 997 });
  assert.notEqual(moved.seed, deriveHabitat(traits).seed);
});

test('a class names a range of places, its signature first, and an unknown class lives in a coin country', async () => {
  const { biomesOfClass, biomeOfClass, habitatFamily } = await import('../src/habitat.js');
  const ranges = {
    coin: ['quarry', 'courtyard', 'shrine'],
    'onchain-token': ['sea', 'forge', 'shrine'],
    stablecoin: ['garden', 'courtyard'],
    'tokenized-stock': ['courtyard', 'quarry'],
    commodity: ['forge', 'quarry'],
    rwa: ['shrine', 'garden'],
  };
  for (const [assetClass, range] of Object.entries(ranges)) {
    assert.deepEqual([...new Set(biomesOfClass(assetClass).map(habitatFamily))], range, assetClass);
    assert.equal(biomesOfClass(assetClass).length, range.length * 3);
    assert.equal(biomeOfClass(assetClass), range[0], `${assetClass} keeps its signature place first`);
    for (const biome of range) assert.ok(BIOMES.includes(biome), `${assetClass} -> ${biome} is a place`);
  }
  // An unknown class becomes an orb (coin) in deriveTraits, so it takes the coin range.
  assert.deepEqual(biomesOfClass('meme-index'), biomesOfClass('coin'));
  assert.equal(biomeOfClass('meme-index'), 'quarry');
  assert.equal(new Set(BIOMES).size, 18);
});

test('temperament picks the weather in order of calm to storm', () => {
  const traits = traitsOf(byId('solana'));
  const order = ['placid', 'steady', 'restless', 'wild', 'feral'];
  assert.deepEqual(order.map((temperament) => deriveHabitat({ ...traits, temperament }).weather), [...WEATHERS]);
});

test('the fixtures land where the spec says', () => {
  const cases = {
    solana: { biome: 'quarry' },
    'usd-coin': { biome: 'garden', weather: 'clear' },
    'zerb-new-token': { biome: 'forge', weather: 'storm' },
    'tether-gold': { biome: 'quarry' },
    'nvidia-xstock': { biome: 'courtyard' },
    bonk: { biome: 'shrine' },
  };
  for (const [id, expected] of Object.entries(cases)) {
    const habitat = deriveHabitat(traitsOf(byId(id)));
    for (const [key, value] of Object.entries(expected)) assert.equal(habitat[key], value, `${id}.${key}`);
  }
});

test('health, age and depth stay inside their ranges for every reachable trait', () => {
  const healths = { thriving: 1, healthy: 0.8, strained: 0.55, sickly: 0.3, failing: 0.1 };
  const traits = traitsOf(byId('solana'));
  for (const [health, lushness] of Object.entries(healths)) {
    assert.equal(deriveHabitat({ ...traits, health }).lushness, lushness, health);
  }
  for (const wisdom of [1, 2, 3, 4, 5]) assert.equal(deriveHabitat({ ...traits, wisdom }).age, wisdom);
  for (const depth of [0, 0.25, 0.5, 1]) {
    const { water } = deriveHabitat({ ...traits, depth });
    assert.ok(water >= 0.35 && water <= 0.85, `water ${water} for depth ${depth}`);
  }
  for (const feral of [0, 0.5, 1]) assert.equal(deriveHabitat({ ...traits, feral }).wave, feral);
});

test('the familiar carries its body, colour and scale into the habitat', () => {
  const traits = traitsOf(byId('bonk'));
  const { familiar, accent } = deriveHabitat(traits);
  assert.equal(familiar.body, traits.body);
  assert.equal(familiar.hue, traits.hue);
  assert.equal(familiar.feral, traits.feral);
  assert.ok(familiar.scale > 0.4 && familiar.scale <= 1.2, `scale ${familiar.scale}`);
  assert.equal(accent, (traits.hue + 180) % 360);
});

test('a hybrid gets a habitat from its own traits', async () => {
  const parent = (id) => {
    const snapshot = normaliseSnapshot(byId(id));
    const traits = deriveTraits(snapshot);
    return { snapshot, traits, genome: buildGenome(snapshot, traits) };
  };
  const hybrid = breedFamiliars(parent('solana'), parent('bonk'));
  const habitat = deriveHabitat(hybrid.traits);
  assert.ok(BIOMES.includes(habitat.biome));
  assert.ok(WEATHERS.includes(habitat.weather));
  const { biomesOfClass } = await import('../src/habitat.js');
  assert.ok(biomesOfClass(hybrid.traits.species).includes(habitat.biome), 'the child lives in its own class range');
});

test('seeded random is deterministic and stays in [0, 1)', () => {
  const a = seededRandom(42);
  const b = seededRandom(42);
  const values = Array.from({ length: 500 }, () => a());
  assert.deepEqual(values, Array.from({ length: 500 }, () => b()));
  assert.ok(values.every((value) => value >= 0 && value < 1));
  assert.notDeepEqual(values.slice(0, 5), Array.from({ length: 5 }, seededRandom(43)));
});

test('the same asset lands in the same place, and deriveHabitat agrees with biomeOfAsset', async () => {
  const { biomeOfAsset, biomesOfClass } = await import('../src/habitat.js');
  for (const asset of fixtures) {
    const traits = traitsOf(asset);
    const habitat = deriveHabitat(traits);
    assert.equal(biomeOfAsset(traits.species, asset.id), habitat.biome, `${asset.id} agrees with its traits`);
    assert.equal(biomeOfAsset(traits.species, asset.id), biomeOfAsset(traits.species, asset.id), 'and never moves');
    assert.ok(biomesOfClass(traits.species).includes(habitat.biome), `${asset.id} stays inside its class range`);
  }
});

test('a full hash spreads a class over its range, without piling onto one place', async () => {
  const { biomeOfAsset, biomesOfClass } = await import('../src/habitat.js');
  const counts = new Map();
  const ids = Array.from({ length: 240 }, (_, index) => `asset-${index}`);
  for (const id of ids) {
    const biome = biomeOfAsset('onchain-token', id);
    counts.set(biome, (counts.get(biome) ?? 0) + 1);
  }
  assert.deepEqual([...counts.keys()].sort(), [...biomesOfClass('onchain-token')].sort(), 'every place in the range is reachable');
  const largest = Math.max(...counts.values());
  assert.ok(largest < ids.length * 0.5, `largest share ${largest} of ${ids.length}`);
});
