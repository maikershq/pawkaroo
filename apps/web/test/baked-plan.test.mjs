import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';

import { deriveHabitat } from '../../../packages/core/src/habitat.js';
import { deriveTraits } from '../../../packages/core/src/traits.js';
import { normaliseSnapshot } from '../../../packages/core/src/snapshot.js';
import { bakedPlan, hueOf, moodOf, nearestState, STATES } from '../baked/plan.js';
import { BAKED_FILES, BAKED_STATES } from '../../../scripts/bundle-web.mjs';
import { KNOWN_CRESTS, petCostume } from '../collector/crests.js';

const snapshot = (overrides) => normaliseSnapshot({
  id: 'solana', symbol: 'SOL', name: 'Solana', assetClass: 'coin', priceUsd: 60, change24hPct: 1, volatilityPct: 38, drawdownPct: 22,
  volumeUsd: 2e9, liquidityUsd: 9.4e8, ageDays: 1900, securityScore: 92, capturedAt: '2026-12-08T18:00:00.000Z', source: 'fixture', ...overrides,
});

test('every state the plan can pick is baked and vendored', () => {
  assert.deepEqual(Object.keys(STATES).sort(), [...BAKED_STATES].sort());
});

test('each baked state is its own nearest state', () => {
  for (const [name, numbers] of Object.entries(STATES)) assert.equal(nearestState(numbers), name);
});

test('age picks the state first: a new asset is young, an old one old', () => {
  assert.equal(nearestState({ age: 1, lushness: 1, water: 0.8 }), 'young');
  assert.equal(nearestState({ age: 5, lushness: 0.3, water: 0.4 }), 'old');
  assert.equal(nearestState({ age: 3, lushness: 0.55, water: 0.6 }), 'grown');
  assert.equal(nearestState({}), 'grown', 'missing numbers fall back to the middle state');
});

test('the mood is the asset health and nothing else', () => {
  assert.equal(moodOf(1), 'good');
  assert.equal(moodOf(0.8), 'calm');
  assert.equal(moodOf(0.55), 'calm');
  assert.equal(moodOf(0.3), 'bad');
  assert.equal(moodOf(0.1), 'bad');
  assert.equal(moodOf(undefined), 'calm');
});

test('a brand costume lends its colour; grey or missing colours do not', () => {
  assert.equal(hueOf('#ff0000'), 0);
  assert.equal(hueOf('#00ff00'), 120);
  assert.equal(hueOf('#f7931a'), 33);
  assert.equal(hueOf('#808080'), null);
  assert.equal(hueOf('nope'), null);
});

test('the plan carries the derived familiar through for a real snapshot', () => {
  const habitat = deriveHabitat(deriveTraits(snapshot()));
  const plan = bakedPlan(habitat);
  assert.equal(plan.state, 'old', 'SOL is 1900 days old: wisdom 5');
  assert.deepEqual(plan.traits, {
    hue: habitat.familiar.hue, feral: habitat.familiar.feral, scale: habitat.familiar.scale, opacity: habitat.familiar.opacity,
    seed: habitat.seed % 1_000_000, mood: 'good', species: null, costume: null, sheet: null,
  });
  const failing = bakedPlan(deriveHabitat(deriveTraits(snapshot({ securityScore: 20, ageDays: 2 }))));
  assert.equal(failing.state, 'young');
  assert.equal(failing.traits.mood, 'bad');
  assert.equal(bakedPlan(habitat, { costume: { body: '#00ff00' } }).traits.hue, 120);
});

test('an asset\'s own anatomy rides on the traits, so the familiar wears it', () => {
  const habitat = deriveHabitat(deriveTraits(snapshot()));
  const sheet = { id: 'solana', palette: { coat: '#9945ff', ink: '#1b1d2a' }, forms: [] };
  assert.equal(bakedPlan(habitat, { sheet }).traits.sheet, sheet);
  assert.equal(bakedPlan(habitat).traits.sheet, null, 'no anatomy is the fallback familiar, not a crash');
});

// docs/specs/01a261853e6f7976-familiar-species-from-token.md: the costume picks
// the live familiar's species, so the plan hands it over whole (marks and colours).
test('the plan hands the costume to the live familiar, which picks its species from it', () => {
  const habitat = deriveHabitat(deriveTraits(snapshot()));
  const costume = petCostume([KNOWN_CRESTS.bonk]);
  const { traits } = bakedPlan(habitat, { costume });
  assert.deepEqual(traits.costume, { marks: costume.marks, body: costume.body, trim: costume.trim, dark: costume.dark });
  assert.equal(traits.costume.marks.at(-1).kind, 'shiba');
  assert.equal(bakedPlan(habitat).traits.costume, null, 'no brand, no costume: the class body');

  // No crest: the asset class is what shapes the body, so the plan carries it.
  assert.equal(bakedPlan(habitat, { species: 'commodity' }).traits.species, 'commodity');
  assert.equal(bakedPlan(habitat).traits.species, null);
});

// A vendored module reaches its neighbours by relative path, and the app ships
// BAKED_FILES and nothing else. A new module nobody added to that list makes the
// whole renderer fail to load, and the hero falls back to a grey orb, so the list
// answers to what the modules import rather than to memory (2026-12-11).
test('every module the live familiar imports ships with the app', async () => {
  const queue = BAKED_FILES.filter((name) => name.endsWith('.js') && !name.startsWith('lib/'));
  const seen = new Set();
  while (queue.length) {
    const name = queue.pop();
    if (seen.has(name)) continue;
    seen.add(name);
    const source = await readFile(new URL(`../vendor/baked/${name}`, import.meta.url), 'utf8');
    for (const [, path] of source.matchAll(/from\s+'(\.\/[^']+)'/g)) {
      const next = path.slice(2);
      assert.ok(BAKED_FILES.includes(next), `${name} imports ${next}, which the app does not ship`);
      queue.push(next);
    }
  }
  assert.ok(seen.has('pet-shadow.js'), 'the familiar\'s shadow is part of the vendored set');
  assert.ok(seen.has('pet-view.js'), 'and so is the window the plate is looked at through');
});
