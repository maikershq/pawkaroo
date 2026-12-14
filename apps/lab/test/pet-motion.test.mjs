import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Ground, RULES, Walker, WalkGrid, canMove, standable } from '../pet-motion.js';

const META = { size: 128, x0: -2, x1: 2, y0: -2, y1: 2, low: -2, high: 3 };
const WATER = -0.5;

/** Encode a ground map the way look_maps.py bakes it, from shape(blenderX, blenderY). */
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

// A pool in the middle, a deck on the right (x > 1) at 0.0, a tall wall on the
// back (Blender y > 1.4), and optional steps from the pool up to the deck.
function quarry({ steps }) {
  return bake((x, y) => {
    if (y > 1.4) return { height: 1.5, kind: 'stone' };
    if (x > 1) return { height: 0, kind: 'stone' };
    if (steps && x > 0.8 && y > 0.6) return { height: -0.25, kind: 'stone' };
    return { height: WATER, kind: 'water' };
  });
}

test('ground reads height and surface, with Blender y running against three.js z', () => {
  const ground = quarry({ steps: false });
  const back = ground.sample(0, -1.7); // Blender y = 1.7: the wall
  assert.equal(back.kind, 'stone');
  assert.ok(Math.abs(back.height - 1.5) < 0.001);
  assert.equal(ground.sample(0, 1.7).kind, 'water');
  assert.equal(ground.sample(1.5, 0).kind, 'stone');
  assert.equal(ground.sample(0, 0).height, WATER);
  assert.equal(ground.sample(5, 0).kind, 'none');
});

test('moves: a step up, a ledge down, a dive, never a wall', () => {
  const deck = { height: 0, kind: 'stone' };
  assert.ok(canMove(deck, { height: 0.2, kind: 'stone' }));
  assert.ok(!canMove(deck, { height: 0.5, kind: 'stone' }));
  assert.ok(canMove(deck, { height: -0.45, kind: 'stone' }));
  assert.ok(!canMove(deck, { height: -0.7, kind: 'stone' }));
  assert.ok(canMove(deck, { height: -0.7, kind: 'water' }));
  assert.ok(!canMove({ height: WATER, kind: 'water' }, deck), 'no climbing out up a 0.5 wall');
});

test('a familiar cannot stand with its side inside a wall', () => {
  const ground = quarry({ steps: false });
  assert.ok(standable(ground, 1.5, 0, 0.26));
  assert.equal(standable(ground, 1.5, -1.3, 0.26), null, 'the wall starts 0.1 behind this spot');
  assert.equal(standable(ground, 1.95, 0, 0.26), null, 'half of it would hang off the block');
});

test('paths dive into the pool but need steps to climb out', () => {
  const sheer = new WalkGrid(quarry({ steps: false }), 0.26);
  const deck = sheer.nearest(1.5, 0);
  const pool = sheer.nearest(-0.5, 0.5);
  assert.ok(sheer.path(deck, pool), 'dive from the deck');
  assert.equal(sheer.path(pool, deck), null, 'no way out without steps');
  const stepped = new WalkGrid(quarry({ steps: true }), 0.26);
  const out = stepped.path(stepped.nearest(-0.5, 0.5), stepped.nearest(1.5, 0));
  assert.ok(out, 'out by the steps');
  assert.ok(out.some((cell) => Math.abs(cell.height + 0.25) < 0.01), 'the route uses the step');
});

test('a walker dives, swims half under, and hops back out by the steps', () => {
  const ground = quarry({ steps: true });
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const walker = new Walker(ground, { radius: 0.26, squash: 0.86, start: { x: 1.5, z: 0 }, random });
  let clock = 0;
  // Step at 60 fps until the walker has arrived and rests (it wanders off again later).
  const arrive = (limit) => {
    let pose = walker.update(clock);
    for (const end = clock + limit; clock < end && walker.mode === 'travel'; clock += 1 / 60) pose = walker.update(clock);
    for (let settle = 0; settle < 60; settle += 1, clock += 1 / 60) pose = walker.update(clock);
    assert.equal(walker.mode, 'rest', 'arrived in time');
    return pose;
  };
  assert.ok(walker.goTo(-0.5, 0.5));
  let pose = arrive(12);
  assert.equal(walker.kind, 'water');
  assert.ok(walker.splash.at > 0, 'the dive left a splash');
  assert.ok(pose.swimming);
  assert.ok(Math.abs(walker.feet.y - walker.swimDepth()) < 0.02, 'floats half under');
  assert.ok(walker.goTo(1.5, 0));
  pose = arrive(20);
  assert.equal(walker.kind, 'stone');
  assert.ok(Math.abs(pose.y) < 0.02, 'back on the deck');
});

test('hops on flat stone are short; a ledge gets a hop of its own', () => {
  const ground = quarry({ steps: true });
  const walker = new Walker(ground, { radius: 0.26, squash: 0.86, start: { x: 1.5, z: 0.5 }, random: () => 0.5 });
  walker.goTo(1.5, -1);
  const hop = walker.nextHop(0);
  assert.ok(Math.hypot(hop.to.x - hop.from.x, hop.to.z - hop.from.z) <= RULES.hop + 0.07);
});

test('a clock that runs backwards does not move the familiar', () => {
  const ground = quarry({ steps: true });
  const walker = new Walker(ground, { radius: 0.26, squash: 0.86, start: { x: -0.5, z: 0.5 }, random: () => 0.5 });
  walker.update(10);
  assert.ok(walker.goTo(-0.5, -0.5));
  const before = { ...walker.feet };
  for (let t = 5; t < 9; t += 1 / 60) walker.update(t);
  assert.deepEqual(walker.feet, before);
});

test('a clock that jumps back mid-hop does not fling the familiar off the block', () => {
  const ground = quarry({ steps: true });
  // Along the deck, so it hops rather than swims.
  const walker = new Walker(ground, { radius: 0.26, squash: 0.86, start: { x: 1.5, z: -1 }, random: () => 0.5 });
  walker.update(3000);
  assert.ok(walker.goTo(1.5, 1));
  let t = 3000;
  while (walker.update(t).mode !== 'hop' && t < 3010) t += 1 / 60;
  assert.equal(walker.update(t + 0.05).mode, 'hop', 'mid-hop');
  // A still drawn with a made-up time, or a clock reset, lands far before the hop began.
  for (const back of [1.5, 2, 2999]) {
    const pose = walker.update(back);
    for (const value of [pose.x, pose.y, pose.z]) assert.ok(Number.isFinite(value) && Math.abs(value) < 3, `pose ${JSON.stringify(pose)} at ${back}`);
  }
});

// docs/specs/01a261853e6f7976-familiar-species-from-token.md: each species walks
// its own way. A gait multiplies the walker's rules: hop length, hop time, hop
// height, the rest after a hop and the pause between walks.
test('a species gait stretches or slows the same walk', () => {
  const ground = quarry({ steps: false });
  const first = (gait) => {
    const walker = new Walker(ground, { radius: 0.26, squash: 0.86, start: { x: 1.3, z: 0.6 }, random: () => 0.5, gait });
    assert.ok(walker.goTo(1.3, -0.9), 'the deck is walkable');
    return walker.nextHop(0);
  };
  const plain = first(undefined);
  const runner = first({ hop: 1.45, seconds: 0.72, arc: 0.8 });
  const turtle = first({ hop: 0.6, seconds: 1.35, arc: 0.45 });
  assert.ok(Math.hypot(runner.to.x - runner.from.x, runner.to.z - runner.from.z) > Math.hypot(plain.to.x - plain.from.x, plain.to.z - plain.from.z), 'a runner goes farther per hop');
  assert.ok(Math.hypot(turtle.to.x - turtle.from.x, turtle.to.z - turtle.from.z) < Math.hypot(plain.to.x - plain.from.x, plain.to.z - plain.from.z), 'a turtle steps shorter');
  assert.ok(Math.abs(runner.seconds - plain.seconds * 0.72) < 1e-9 && Math.abs(turtle.seconds - plain.seconds * 1.35) < 1e-9);
  assert.ok(turtle.arc < plain.arc && runner.arc < plain.arc, 'flat ground: a lower hop for both');
  const walker = new Walker(ground, { radius: 0.26, squash: 0.86, start: { x: 1.3, z: 0.6 }, random: () => 0.5, gait: { pause: 2 } });
  walker.arrive(10);
  assert.equal(walker.restUntil, 10 + (1.5 + 0.5 * 3) * 2, 'a slow species pauses longer between walks');
});

// Owner, 2026-12-11: "Ensure character doesn't walk on water :)". A channel
// narrow enough for a leap used to be no obstacle at all: `path` refused a leap
// only when something stood too high across it, and the water surface is below
// the deck, so a body that cannot swim skipped straight over the pool's corner.
// A dry bank on either side of a brook, stone elsewhere.
function brook() {
  return bake((x) => (x > 0.4 && x < 0.5 ? { height: WATER, kind: 'water' } : { height: 0, kind: 'stone' }));
}

const dry = (cell) => cell.kind !== 'water';

test('a familiar that cannot swim never crosses water, not even a narrow channel', () => {
  const ground = brook();
  assert.equal(ground.sample(0, 0).kind, 'stone');
  assert.equal(ground.sample(0.45, 0).kind, 'water', 'the fixture has a channel to cross');
  const walker = new Walker(ground, { radius: 0.26, squash: 0.86, start: { x: -0.6, z: 0 }, random: () => 0.5, allow: dry });
  assert.equal(walker.goTo(1.5, 0), false, 'the far bank is not reachable without swimming');
  let waded = 0;
  let crossed = 0;
  for (let t = 0; t < 90; t += 1 / 60) {
    const pose = walker.update(t);
    if (ground.sample(pose.x, pose.z).kind === 'water') waded += 1;
    if (pose.x > 0.55) crossed += 1;
  }
  assert.equal(waded, 0, `the familiar spent ${waded} frames over water`);
  assert.equal(crossed, 0, 'a brook it cannot swim is a wall, not a step');
});

test('a body that cannot swim keeps its sides off the water', () => {
  const ground = brook();
  // 0.36 is dry ground, but a body of radius 0.26 there would hang over the channel.
  assert.equal(standable(ground, 0.36, 0, 0.26, { dry: true }), null, 'too close to the water');
  assert.ok(standable(ground, 0.05, 0, 0.26, { dry: true }), 'a step back from the edge is fine');
  assert.ok(standable(ground, 0.36, 0, 0.26), 'a swimmer may hang over the water it belongs in');
});

test('a swimmer keeps its flanks out of a low pier even when it could step on it', () => {
  const ground = bake((x) => x > 0
    ? { height: WATER + .08, kind: 'stone' } : { height: WATER, kind: 'water' });
  const swimmer = new Walker(ground, { radius: .46, squash: .86, start: { x: .1, z: 0 },
    allow: cell => cell.kind === 'water' });
  assert.ok(swimmer.feet.x < -.38);
  assert.ok(swimmer.grid.spots.every(index => swimmer.grid.cells[index].x < -.38));
});

test('a swimmer still takes the pond: every frame of its walk is in the water', () => {
  const ground = quarry({ steps: true });
  let seed = 11;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const walker = new Walker(ground, { radius: 0.26, squash: 0.86, start: { x: 1.5, z: 0 }, random, allow: (cell) => cell.kind === 'water' });
  assert.equal(walker.kind, 'water', 'it starts in the water it belongs in');
  let dry = 0;
  for (let t = 0; t < 60; t += 1 / 60) {
    const pose = walker.update(t);
    if (ground.sample(pose.x, pose.z).kind !== 'water') dry += 1;
  }
  assert.equal(dry, 0, `a swimmer left the pond for ${dry} frames`);
});

// The mirror of the owner's rule, found while fixing it: a swimmer that leapt the
// courtyard fountain's rim was drawn flying over stone. A body that lives in the
// water stays in the water.
test('a swimmer never hops across stone to reach another patch of water', () => {
  const ground = bake((x) => (x > 0.4 && x < 0.5 ? { height: 0, kind: 'stone' } : { height: WATER, kind: 'water' }));
  const walker = new Walker(ground, { radius: 0.26, squash: 0.86, start: { x: -0.6, z: 0 }, random: () => 0.5, allow: (cell) => cell.kind === 'water' });
  assert.equal(walker.goTo(1.5, 0), false, 'the far basin is another pond, not a step');
  let dry = 0;
  for (let t = 0; t < 60; t += 1 / 60) {
    const pose = walker.update(t);
    if (ground.sample(pose.x, pose.z).kind !== 'water') dry += 1;
  }
  assert.equal(dry, 0, `the swimmer left the water for ${dry} frames`);
});
