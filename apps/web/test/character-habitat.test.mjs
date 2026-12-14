import { strict as assert } from 'node:assert';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

import { resolveCharacterHabitat, SWIM_BIOMES } from '../collector/character-habitat.js';
import { buildDiscoveredFamiliar } from '../collector/discovery.js';
import { occupiedHabitats } from '../collector/park.js';
import { walletResidents } from '../collector/wallet-residents.js';
import { biomeOfAsset } from '../vendor/core/habitat.js';

const load = async (path) => JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8'));

test('a bundled mint with fish anatomy uses a water habitat on both screens', async () => {
  const mint = 'zBTCug3er3tLyffELcvDNrKkCymbPWysGcWihESYfLg';
  const snapshot = await load('../collector/wallet-snapshot.json');
  const residents = walletResidents(snapshot, [], await load('../collector/wallet-labels.json'));
  const resident = residents.find((asset) => asset.mint === mint);
  assert.ok(resident);
  assert.equal(SWIM_BIOMES.includes(biomeOfAsset(resident.assetClass, resident.id)), false);
  const [{ resident: homeResident, ...home }] = occupiedHabitats([resident]);
  const fish = buildDiscoveredFamiliar(resident);
  const details = resolveCharacterHabitat(fish);
  assert.equal(homeResident, resident);
  assert.equal(home.plan, 'swimmer');
  assert.ok(fish.sheet.forms.some((form) => form.role === 'tail-fin'));
  assert.equal(home.medium, 'water');
  assert.equal(home.motion, 'swim');
  assert.ok(SWIM_BIOMES.includes(home.biome));
  assert.deepEqual(details, home);
});

test('a land resident gets a dry habitat when its class placement picked the sea', () => {
  const mint = '3XFiHA2gexzBjqtM5Z7FjJhP6f28D2m79UihBCfkpump';
  const resident = walletResidents({ mints: [mint] }, [])[0];
  assert.equal(biomeOfAsset(resident.assetClass, resident.id), 'sea');
  const home = resolveCharacterHabitat(resident);
  assert.equal(home.medium, 'land');
  assert.equal(home.plan, 'quadruped');
  assert.equal(home.motion, 'walk');
  assert.equal(SWIM_BIOMES.includes(home.biome), false);
  assert.deepEqual(resolveCharacterHabitat(buildDiscoveredFamiliar(resident)), home);
});

test('catalogued anatomy is available offline and agrees with the full sheet', async () => {
  const mint = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
  const asset = { id: 'usd-coin', assetClass: 'stablecoin', mint, catalogued: true };
  const sheet = await load('../vendor/baked/characters/usd-coin.character.json');
  const offline = resolveCharacterHabitat(asset);
  assert.equal(offline.medium, sheet.medium);
  assert.equal(offline.plan, sheet.plan);
  assert.equal(offline.motion, 'walk');
  assert.deepEqual(resolveCharacterHabitat({ snapshot: asset, sheet }), offline);
});

test('discovered woodland, gemstone, and machine designs use matching places', () => {
  const cases = [
    { mint: '9Fdne837tZp97nDZTUqxv9t8Gwp2BwRf8EF7PGAAfoNe', species: 'fox', biomes: ['garden', 'canopy', 'mushroom'] },
    { mint: '2Z8iN4rwQxj7ANCmF4BuWm7JYv1pLVTGXsjfWncXLffy', species: 'dragon', biomes: ['geode'] },
    { mint: 'Ax6TrTpSthzu1RNptH5VBRR53atgvK75fCSV4zQpump', species: 'robot', biomes: ['forge', 'foundry', 'steamworks'] },
    { mint: '4FZx6dEXdq22xC7mviT7a4w8botD4Fpbay3MnoVALzB6', species: 'axolotl', biomes: SWIM_BIOMES },
  ];
  for (const { mint, species, biomes } of cases) {
    const resident = walletResidents({ mints: [mint] }, [])[0];
    const familiar = buildDiscoveredFamiliar(resident);
    assert.equal(familiar.sheet.visualIdentity.species, species);
    const home = resolveCharacterHabitat(resident);
    assert.ok(biomes.includes(home.biome), `${species} placed in ${home.biome}`);
    assert.deepEqual(resolveCharacterHabitat(familiar), home);
  }
});
