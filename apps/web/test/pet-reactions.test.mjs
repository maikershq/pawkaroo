import assert from 'node:assert/strict';
import { test } from 'node:test';

import { COMBO_MS, HINT, HOLD_MS, pressKind, tapKind, tapStep } from '../collector/pet-reactions.js';

// The owner's ask: interacting with the familiar should trigger behaviour, in a
// sequence that feels earned. Tap, then hop, then spin; hold to sit; a drag is a
// page turn and never a tap. These are the numbers behind that ladder.

const tap = (state, at) => tapStep({ ...state, at });
const stateOf = ({ streak, last }) => ({ streak, last });

test('the first tap calls, the second hops, the third delights', () => {
  const first = tap({ streak: 0, last: -Infinity }, 1000);
  assert.equal(first.kind, 'come');
  const second = tap(stateOf(first), 1200);
  assert.equal(second.kind, 'hop');
  const third = tap(stateOf(second), 1400);
  assert.equal(third.kind, 'delight');
});

test('the ladder wraps instead of going dead after the third tap', () => {
  const third = tap({ streak: 2, last: 1000 }, 1100);
  assert.equal(third.kind, 'delight');
  assert.equal(third.streak, 0, 'the next tap starts the ladder again');
  assert.equal(tap(stateOf(third), 1150).kind, 'come');
});

test('a pause longer than the combo window resets to the first rung', () => {
  const first = tap({ streak: 0, last: 0 }, COMBO_MS + 1);
  assert.equal(first.kind, 'come');
  assert.equal(first.streak, 1);
  const atEdge = tap({ streak: 1, last: 0 }, COMBO_MS);
  assert.equal(atEdge.kind, 'hop', 'the window is inclusive');
});

test('a finger held down is a sit, a still one is a tap, a moving one is a swipe', () => {
  assert.equal(pressKind({ held: 0 }), 'tap');
  assert.equal(pressKind({ held: HOLD_MS - 1 }), 'tap');
  assert.equal(pressKind({ held: HOLD_MS }), 'sit');
  assert.equal(pressKind({ held: 900 }), 'sit');
  assert.equal(pressKind({ held: 0, moved: true }), 'swipe', 'a drag never acts on the familiar');
  assert.equal(pressKind({ held: 900, moved: true }), 'swipe');
});

test('water turns a call into a dive, and leaves the rest alone', () => {
  assert.equal(tapKind('come', { water: true }), 'dive');
  assert.equal(tapKind('come'), 'come');
  assert.equal(tapKind('hop', { water: true }), 'hop');
  assert.equal(tapKind('delight', { water: true }), 'delight');
});

test('the hint is one short line', () => {
  assert.equal(typeof HINT, 'string');
  assert.ok(HINT.length > 12 && HINT.length <= 60, `a line that fits under a name: ${HINT.length}`);
  assert.ok(!HINT.includes('\n'), 'one line, not a paragraph');
});
