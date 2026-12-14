import test from 'node:test';
import assert from 'node:assert/strict';
import { playAt, PLAY_DURATION } from '../collector/play-cycle.js';

for (const water of [false, true]) {
  const medium = water ? 'water' : 'land';
  test(`play on ${medium} keeps a subject in shot and joins each interaction without a pose cut`, () => {
    const kinds = new Set();
    let last = playAt(0, water);
    let transitions = 0;
    for (let frame = 1; frame <= PLAY_DURATION * 60; frame++) {
      const current = playAt(frame / 60, water);
      const { toys, reach, squash, jump } = current;
      assert.ok(toys.length >= 1 && toys.length <= 2);
      assert.ok(toys.some(toy => toy.scale >= .5));
      assert.ok(reach >= 0 && reach <= 1 && squash > .68 && squash < 1.18);
      assert.ok(water ? Math.abs(jump) <= .4 : jump >= 0 && jump <= 1.6);
      if (last.toys.length === 1 && toys.length === 2) transitions++;
      for (const toy of toys) {
        kinds.add(toy.kind);
        assert.ok(toy.away >= 0 && toy.away <= 1 && toy.scale > 0 && toy.scale <= 1);
        const before = last.toys.find(t => t.kind === toy.kind);
        assert.ok(Math.abs((before?.scale ?? 0) - toy.scale) < .09);
        if (before) assert.ok(Math.abs(before.height - toy.height) < .25, toy.kind);
      }
      for (const key of ['jump', 'squash', 'reach', 'turn']) {
        assert.ok(Math.abs(last[key] - current[key]) < .16, key);
      }
      last = current;
    }
    assert.equal(transitions, 4);
    assert.deepEqual([...kinds], water ? ['ring', 'bubble', 'boat', 'duck'] : ['ball', 'butterfly', 'top', 'disc']);
    assert.deepEqual(last, playAt(0, water));
    assert.deepEqual(playAt(0, water, true), playAt(18, water, true));
  });
}
