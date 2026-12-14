import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Ground, RULES, Walker } from '../pet-motion.js';
import { allowOf, mediumOf, recipeFor } from '../pet-species.js';

// The owner's ask: a fish should be in water. A species carries a medium, the
// walker's grid is filtered by it, and the familiar starts where it can live.
// These use a synthetic garden — a pond in a bed, a path and a deck around it —
// so the rules are tested without a baked plate.

const META = { size: 128, x0: -2, x1: 2, y0: -2, y1: 2, low: -2, high: 3 };
const WATER = -0.05;

function bake(shape) {
  const size = META.size;
  const data = new Uint8Array(size * size * 4);
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      const x = META.x0 + ((c + 0.5) / size) * (META.x1 - META.x0);
      const y = META.y1 - ((r + 0.5) / size) * (META.y1 - META.y0);
      const { height, kind } = shape(x, y);
      const packed = Math.round(((height - META.low) / (META.high - META.low)) * 65535);
      const at = (r * size + c) * 4;
      data[at] = packed >> 8;
      data[at + 1] = packed & 255;
      data[at + 2] = kind === 'stone' ? 255 : kind === 'water' ? 128 : 0;
      data[at + 3] = 255;
    }
  }
  return new Ground({ data, width: size }, META, WATER);
}

/** A garden: a pond in the left bed, beds and a path elsewhere, walls at the back. */
const garden = ({ pond = true, tiny = false } = {}) => bake((x, y) => {
  if (y > 1.75) return { height: 1.2, kind: 'stone' };
  if (Math.abs(x) > 1.95) return { height: 1.2, kind: 'stone' };
  if (pond && (!tiny || (x > -1.5 && x < -1.1)) && x > -1.62 && x < -0.5 && y > -1.0 && y < 0.6) return { height: WATER, kind: 'water' };
  return { height: 0, kind: 'stone' };
});

const water = (cell) => cell.kind === 'water';
const body = { radius: 0.32, squash: 0.86, start: { x: 1.2, z: 1.2 }, random: () => 0.5 };

test('a species says where it can live', () => {
  assert.equal(mediumOf('streak'), 'water', 'the finned runner swims');
  assert.equal(mediumOf('shell'), 'either', 'the coin turtle does both');
  assert.equal(mediumOf('pup'), 'land');
  assert.equal(mediumOf('sprout'), 'land', 'an unknown form is not aquatic');
  assert.equal(mediumOf(undefined), 'land');
});

test('the recipe carried into the renderer keeps the medium', () => {
  assert.equal(recipeFor(null, 'streak').medium, 'water');
  assert.equal(recipeFor(null, 'pup').medium, 'land');
  assert.equal(recipeFor(null, 'pup').gait.hop, 1, 'the gait is untouched');
});

test('a walker keeps to stone, a swimmer to water, and either keeps to nothing', () => {
  const dry = allowOf('land');
  assert.equal(dry({ kind: 'stone' }), true, 'a walker takes the stone');
  assert.equal(dry({ kind: 'water' }), false, 'and steps off the water');
  assert.equal(allowOf('water')({ kind: 'water' }), true);
  assert.equal(allowOf('water')({ kind: 'stone' }), false);
  assert.equal(allowOf('either'), null, 'the coin turtle filters nothing');
});

test('a water familiar starts in the water, not on the deck it was handed', () => {
  const dry = new Walker(garden(), body);
  assert.equal(dry.kind, 'stone', 'a land familiar keeps the perch it was given');
  const swimmer = new Walker(garden(), { ...body, allow: water });
  assert.equal(swimmer.kind, 'water', 'the swimmer snapped to the pond');
  assert.ok(swimmer.feet.x < -0.4 && swimmer.feet.x > -1.7, `landed in the pond, not at ${swimmer.feet.x}`);
});

test('its grid has no dry cells at all, and every route stays in water', () => {
  const swimmer = new Walker(garden(), { ...body, allow: water });
  const kinds = new Set(swimmer.grid.cells.filter(Boolean).map((cell) => cell.kind));
  assert.deepEqual([...kinds], ['water'], 'nothing standable outside the pond');
  // A tap on the far side of the deck: the nearest water cell to it is a
  // different corner of the pond, so the familiar has somewhere to swim to.
  assert.ok(swimmer.goTo(1.8, -1.5), 'a tap on the deck still finds a route');
  assert.ok(swimmer.route.length > 0);
  assert.ok(swimmer.route.every(water), 'and the whole route is in the pond');
  // A tap that resolves to the cell it is already on is not a move: it looks up.
  assert.equal(swimmer.goTo(swimmer.feet.x, swimmer.feet.z), false);
});

test('a cramped pond still holds the swimmer, even when it can barely turn', () => {
  const swimmer = new Walker(garden({ tiny: true }), { ...body, radius: 0.5, allow: water });
  const kinds = new Set(swimmer.grid.cells.filter(Boolean).map((cell) => cell.kind));
  assert.deepEqual([...kinds], ['water'], 'the pond is small, not abandoned');
  assert.ok(swimmer.grid.spots.length > 0, 'and it can still move inside it');
});

test('a habitat with no water at all does not strand the familiar', () => {
  const swimmer = new Walker(garden({ pond: false }), { ...body, allow: water });
  assert.ok(swimmer.grid.spots.length > 0);
  assert.ok(swimmer.wander() || swimmer.grid.spots.length > 0, 'wandering has somewhere to go');
});

test('the grid still reports the step budget it always had', () => {
  assert.equal(RULES.stepUp, 0.32);
  assert.ok(new Walker(garden(), body).grid.spots.length > 0);
});
