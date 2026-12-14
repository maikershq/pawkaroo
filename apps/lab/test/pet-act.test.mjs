import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ACTS, Ground, temperamentOf, Walker } from '../pet-motion.js';
import { SHEETS } from '../pet-library.js';

// A tap on the familiar is a performance, not a journey: hop on the spot, spin
// once, or sit down and stay there until something asks for the body again. These
// tests drive the walker's own clock, which is what the renderer feeds it.

const META = { size: 64, x0: -2, x1: 2, y0: -2, y1: 2, low: -2, high: 3 };

/** A flat disc of stone, so nothing here depends on a baked plate. */
function plateau() {
  const size = META.size;
  const data = new Uint8Array(size * size * 4);
  const packed = Math.round(((0 - META.low) / (META.high - META.low)) * 65535);
  for (let texel = 0; texel < size * size; texel += 1) {
    const at = texel * 4;
    data[at] = packed >> 8;
    data[at + 1] = packed & 255;
    data[at + 2] = 255;
    data[at + 3] = 255;
  }
  return new Ground({ data, width: size }, META, -0.05);
}

const walker = (temperament = null) => new Walker(plateau(), {
  radius: 0.26, squash: 0.86, start: { x: 0, z: 0 }, random: () => 0.5, temperament,
});

/** Frames over a span, the way the renderer steps the clock. */
function frames(pet, from, to, step = 0.02) {
  const poses = [pet.update(from)];
  for (let at = from + step; at <= to + 1e-9; at += step) poses.push(pet.update(at));
  return poses;
}

test('a hop lifts the body off the ground and lands it back', () => {
  const pet = walker();
  assert.equal(pet.perform('hop'), true);
  const poses = frames(pet, 10, 10 + ACTS.hop.seconds);
  assert.equal(poses[0].acting, 'hop', 'it starts on the frame it is asked for');
  const high = Math.max(...poses.map((pose) => pose.y));
  assert.ok(high > 0.1, `airborne: ${high}`);
  const landed = pet.update(10 + ACTS.hop.seconds + 0.02);
  assert.equal(landed.acting, null, 'the hop is over');
  assert.ok(landed.y <= 0.02, `back on the deck: ${landed.y}`);
});

test('a spin turns the body a full turn and leaves the heading where it started', () => {
  const pet = walker();
  const before = pet.heading;
  assert.equal(pet.perform('spin'), true);
  const poses = frames(pet, 20, 20 + ACTS.spin.seconds);
  const turn = Math.max(...poses.map((pose) => Math.abs(Math.atan2(Math.sin(pose.heading - before), Math.cos(pose.heading - before)))));
  assert.ok(turn > 1.5, `turned a long way while spinning: ${turn}`);
  const after = pet.update(20 + ACTS.spin.seconds + 0.02);
  assert.equal(after.acting, null);
  assert.ok(Math.abs(Math.atan2(Math.sin(after.heading - before), Math.cos(after.heading - before))) < 0.02, 'a whole turn, not a drift');
});

test('the third rung is a longer show than the second, and it lands back home', () => {
  const pet = walker();
  const before = pet.heading;
  assert.equal(pet.perform('delight'), true);
  assert.ok(ACTS.delight.seconds > ACTS.hop.seconds, 'the show is worth the extra tap');
  const poses = frames(pet, 50, 50 + ACTS.delight.seconds);
  const turn = Math.max(...poses.map((pose) => Math.abs(Math.atan2(Math.sin(pose.heading - before), Math.cos(pose.heading - before)))));
  assert.ok(turn > 2, `two turns, not one: ${turn}`);
  assert.equal(poses.at(-1).acting, null, 'and it is still going nowhere at the end');
  assert.ok(Math.abs(Math.atan2(Math.sin(pet.heading - before), Math.cos(pet.heading - before))) < 0.02, 'two whole turns, back to where it started');
});

test('a sit holds until the familiar is asked to move', () => {
  const pet = walker();
  assert.equal(pet.perform('sit'), true);
  const sitting = frames(pet, 30, 30.5).at(-1);
  assert.equal(sitting.acting, 'sit');
  assert.ok(sitting.squash < 0.9, `settled down: ${sitting.squash}`);
  const later = frames(pet, 31, 36).at(-1);
  assert.equal(later.acting, 'sit', 'still sitting five seconds on');
  assert.equal(later.moving, false, 'and not walking while it sits');
  pet.goTo(1.2, 1.2);
  assert.equal(pet.update(36.2).acting, null, 'the next tap gets it up');
});

test('a tap in mid-hop lets the hop finish before the performance starts', () => {
  const pet = walker();
  assert.equal(pet.goTo(1.6, 0), true, 'somewhere to walk to');
  assert.ok(pet.update(40.05).moving, 'it is walking');
  assert.ok(pet.hop, 'and airborne on the first hop');
  pet.perform('spin');
  assert.equal(pet.want, 'spin', 'the spin waits its turn');
  let started = null;
  for (let at = 40.1; at < 43 && started === null; at += 0.02) if (pet.update(at).acting === 'spin') started = at;
  assert.ok(started !== null, 'the spin starts once the body is free');
  assert.equal(pet.want, null);
});

test('an act that is not a performance is refused, not swallowed', () => {
  const pet = walker();
  assert.equal(pet.perform('sneeze'), false);
  assert.equal(pet.perform(''), false);
  assert.equal(pet.want, null);
});

test('a watchful familiar tracks a call longer before moving', () => {
  const eager = temperamentOf(SHEETS.bonk);
  const watchful = temperamentOf(SHEETS.solana);
  const start = (temperament) => {
    const pet = walker(temperament);
    pet.perform('sit');
    pet.update(10);
    pet.restUntil = 100;
    assert.ok(pet.goTo(1, 0, { pause: temperament.pause }));
    return pet;
  };
  const dog = start(eager);
  const bird = start(watchful);
  assert.ok(eager.head > watchful.head);
  assert.ok(watchful.eyes > eager.eyes);
  assert.equal(dog.update(10.24).mode, 'hop');
  const alert = bird.update(10.24);
  assert.equal(alert.mode, 'watch');
  assert.equal(alert.x, 0);
  assert.equal(alert.moving, false);
  assert.equal(bird.update(10.52).mode, 'hop');
});

test('eager and gentle familiars play the same cue with different silhouettes', () => {
  const show = (sheet) => {
    const pet = walker(temperamentOf(sheet));
    assert.ok(pet.perform('spin'));
    const poses = frames(pet, 10, 11);
    assert.equal(poses.at(-1).acting, null);
    assert.equal(poses.at(-1).moving, false);
    return {
      lift: Math.max(...poses.map((pose) => pose.y)),
      turn: Math.max(...poses.map((pose) => Math.abs(Math.atan2(Math.sin(pose.heading), Math.cos(pose.heading))))),
    };
  };
  const dog = show(SHEETS.bonk);
  const turtle = show(SHEETS['usd-coin']);
  assert.ok(dog.turn > 2);
  assert.ok(turtle.turn < 0.4);
  assert.ok(turtle.lift < dog.lift * 0.5);
});
