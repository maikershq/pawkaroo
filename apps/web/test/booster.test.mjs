import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { TEAR_COMMIT, confettiPlan, sparklePlan, tearProgress, tiltFrom } from '../collector/booster-plan.js';

// The booster is ceremony around a deterministic result, so its pieces are
// deterministic too: the same child always tears, bursts and sparkles the same
// way. These tests pin the gesture math and the seeded layouts.

test('the tear follows the finger in either direction and saturates', () => {
  assert.deepEqual(tearProgress(0, 300), { progress: 0, dir: 1 });
  assert.deepEqual(tearProgress(120, 300), { progress: 0.5, dir: 1 });
  assert.deepEqual(tearProgress(-120, 300), { progress: 0.5, dir: -1 });
  assert.equal(tearProgress(900, 300).progress, 1);
  assert.equal(tearProgress(50, 0).progress, 0);
  assert.ok(TEAR_COMMIT > 0.3 && TEAR_COMMIT < 0.7);
});

test('confetti is the same for the same genome and different for another', () => {
  const a = confettiPlan('92e198b42b0e9f74', 28);
  assert.deepEqual(a, confettiPlan('92e198b42b0e9f74', 28));
  assert.notDeepEqual(a, confettiPlan('dcab6c3e83ed43f0', 28));
  assert.equal(a.length, 28);
});

test('confetti stays in bounds: across the tear, upward first, small bits', () => {
  for (const bit of confettiPlan('92e198b42b0e9f74', 40)) {
    assert.ok(bit.x >= 0 && bit.x <= 100, `x ${bit.x}`);
    assert.ok(bit.dy < 0 && bit.dy >= -260, `dy ${bit.dy}`);
    assert.ok(Math.abs(bit.dx) <= 160, `dx ${bit.dx}`);
    assert.ok([2, 3, 4, 6].includes(bit.w) && [2, 3, 4].includes(bit.h), `${bit.w}×${bit.h}`);
    assert.ok(bit.delay >= 0 && bit.delay <= 160);
    assert.ok(Number.isInteger(bit.colour) && bit.colour >= 0 && bit.colour < 6);
  }
});

test('sparkles land inside the stage and twinkle within the reveal', () => {
  const plan = sparklePlan('dcab6c3e83ed43f0', 14);
  assert.equal(plan.length, 14);
  for (const spark of plan) {
    assert.ok(spark.x >= 8 && spark.x <= 92 && spark.y >= 10 && spark.y <= 80, `${spark.x},${spark.y}`);
    assert.ok(spark.delay >= 0 && spark.delay <= 1400);
    assert.ok([2, 3].includes(spark.scale));
  }
});

test('a missing or short genome still gives a plan', () => {
  assert.equal(confettiPlan('', 5).length, 5);
  assert.equal(sparklePlan(undefined, 3).length, 3);
});

test('tilt is bounded whatever the pointer or the phone says', () => {
  assert.deepEqual(tiltFrom({ x: 0.5, y: 0.5 }), { rx: 0, ry: 0, sheen: 50 });
  const corner = tiltFrom({ x: 1, y: 0 });
  assert.equal(corner.ry, 10);
  assert.equal(corner.rx, 8);
  assert.equal(corner.sheen, 100);
  const wild = tiltFrom({ x: 9, y: -9 });
  assert.ok(Math.abs(wild.ry) <= 10 && Math.abs(wild.rx) <= 8 && wild.sheen <= 100);
});
