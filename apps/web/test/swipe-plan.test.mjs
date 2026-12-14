import { strict as assert } from 'node:assert';
import { test } from 'node:test';

import { dragOf, gestureOf, stepIndex, swipeLanding, SWIPE_PX } from '../collector/swipe-plan.js';

// The plate calls the familiar to the spot you touch, so the same pointer travel
// has to serve two verbs. These are the rules that keep them apart: a shaky tap
// must still call the pet, and a sideways drag must never do both.

test('a shaky tap is still a tap', () => {
  assert.equal(gestureOf({ dx: 12, dy: 9 }), 'tap');
  assert.equal(gestureOf({ dx: -30, dy: 2 }), 'tap', 'under the 48 px slop');
});

test('a diagonal drag is a scroll, not a page turn', () => {
  assert.equal(gestureOf({ dx: 70, dy: 60 }), 'tap', '70 is not 1.4x60');
  assert.equal(gestureOf({ dx: 90, dy: 41 }), 'prev', 'the same drag, without the vertical travel, turns the page');
});

test('left goes forward and right goes back, on both axes of the device', () => {
  assert.equal(gestureOf({ dx: -120, dy: 8 }), 'next');
  assert.equal(gestureOf({ dx: 120, dy: -8 }), 'prev');
  assert.equal(gestureOf({ dx: SWIPE_PX, dy: 0 }), 'prev', 'exactly at the slop still counts');
});

test('the shelf loops in both directions', () => {
  assert.equal(stepIndex(4, 1, 5), 0, 'past the last asset comes the first');
  assert.equal(stepIndex(0, -1, 5), 4, 'before the first comes the last');
  assert.equal(stepIndex(2, 1, 5), 3);
  assert.equal(stepIndex(2, -1, 5), 1);
  assert.equal(stepIndex(0, 1, 1), 0, 'a single asset is its own neighbour');
  assert.equal(stepIndex(0, 1, 0), 0, 'and an empty shelf does not divide by zero');
});

test('the strip follows the finger, and lets go only past the slop', () => {
  const held = dragOf({ dx: -40, width: 400 });
  assert.ok(held.offset < 0 && Math.abs(held.offset) < 1, 'a short drag is a nudge');
  assert.equal(held.release, false, '40 px is under the threshold, so the pet gets the tap');
  assert.equal(dragOf({ dx: -60, width: 400 }).release, true);
  assert.equal(dragOf({ dx: 600, width: 400 }).offset, 1, 'clamped however hard you pull');
  assert.equal(dragOf({ dx: -600, width: 400 }).offset, -1);
});

test('a stage with no width does not produce infinity', () => {
  const box = dragOf({ dx: -60, width: 0 });
  assert.ok(Number.isFinite(box.offset) && Math.abs(box.offset) <= 1);
  assert.equal(box.release, true);
});

// Owner, 2026-12-11: "sliding when no more asset break the ui". The plate fades
// out before the page turns, so a swipe with nowhere to land has to be known
// before it is animated: a shelf of one, or an empty one, has no landing.
test('a shelf with nowhere to turn has no landing', () => {
  assert.equal(swipeLanding({ order: ['frax'], id: 'frax', steps: 1 }), null, 'a filtered shelf of one');
  assert.equal(swipeLanding({ order: [], id: 'frax', steps: 1 }), null, 'an empty shelf');
  assert.equal(swipeLanding({ order: ['aave', 'bonk'], id: 'solana', steps: 1 }), null, 'an asset not on the shelf');
});

test('a swipe lands on the neighbour, and wraps at both ends', () => {
  assert.equal(swipeLanding({ order: ['aave', 'bonk', 'solana'], id: 'aave', steps: 1 }), 'bonk');
  assert.equal(swipeLanding({ order: ['aave', 'bonk', 'solana'], id: 'aave', steps: -1 }), 'solana');
  assert.equal(swipeLanding({ order: ['aave', 'bonk', 'solana'], id: 'solana', steps: 1 }), 'aave');
  assert.equal(swipeLanding({ order: ['aave', 'bonk'], id: 'bonk', steps: -1 }), 'aave');
});
