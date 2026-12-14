import { strict as assert } from 'node:assert';
import { test } from 'node:test';

import { SEEN_KEY } from '../collector/model.js';
import { AWAY_CAP, AWAY_STEP, WALK_KEY, WALK_LIMIT, awayBetween, readWalk, writeWalk } from '../baked/world.js';

// Owner, 2026-12-12: "Animation of character in habitat should not restart it
// should continue even when user not looking. Implement optimized solution." The
// walk is a simulation, so the only honest way to continue it is to replay the time
// nobody watched — bounded, so an hour away costs what a minute costs. This file
// holds the arithmetic; the walker itself is driven by live-pet.js.

const NOW = 1_800_000_000_000;

const memoryStorage = (initial = {}) => {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
    size: () => data.size,
  };
};

test('the time nobody watched is the gap, capped', () => {
  assert.equal(awayBetween(null, NOW), 0, 'never seen: no life to replay');
  assert.equal(awayBetween(undefined, NOW), 0, 'no record at all');
  assert.equal(awayBetween(NOW - 5000, NOW), 5, 'five seconds away is five seconds of walk');
  assert.equal(awayBetween(NOW - 5000, NOW - 4000), 1, 'measured against the moment asked');
  assert.equal(awayBetween(NOW + 5000, NOW), 0, 'a stamp in the future is a clock that moved, not a walk');
  assert.equal(awayBetween(NOW - 1e9, NOW), AWAY_CAP, 'a week away is capped like a minute');
  assert.equal(awayBetween(NaN, NOW), 0, 'a broken stamp is no life');
});

test('the replay fits in one screen budget', () => {
  // The cap is what makes "optimized" true: the work does not grow with the absence.
  const steps = Math.ceil(AWAY_CAP / AWAY_STEP);
  assert.ok(steps <= 900, `${steps} steps of the walker's own clock`);
  assert.equal(AWAY_STEP, 0.05, 'the walker integrates at most 50 ms per call (pet-motion.js)');
});

test('a seen stamp round-trips, and the store is prune-safe', () => {
  const store = memoryStorage();
  assert.equal(readWalk('bonk', store), null, 'nothing recorded yet');
  writeWalk('bonk', { at: NOW }, store);
  assert.deepEqual(readWalk('bonk', store), { at: NOW, x: null, z: null }, 'a moment without a spot');
  // The spot is what a resting familiar needs: it stood still, so a restart shows.
  writeWalk('bonk', { at: NOW, x: 1.25, z: -0.5 }, store);
  assert.deepEqual(readWalk('bonk', store), { at: NOW, x: 1.25, z: -0.5 });
  assert.equal(readWalk('solana', store), null, 'keys do not bleed');
  // A store that throws is a store the app does without, not a crash on Home.
  const broken = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
  assert.equal(readWalk('bonk', broken), null);
  assert.equal(writeWalk('bonk', { at: NOW }, broken), null);
  assert.equal(readWalk('bonk', memoryStorage({ [WALK_KEY]: 'not json' })), null);
  assert.equal(readWalk('bonk', memoryStorage({ [WALK_KEY]: '{"bonk":"yesterday"}' })), null, 'numbers only');
  assert.equal(readWalk('bonk', memoryStorage({ [WALK_KEY]: '{"bonk":{"at":"now"}}' })), null, 'a stamp that is not a number');
  assert.equal(writeWalk('bonk', { at: NaN, x: 1, z: 1 }, memoryStorage()), null, 'nothing to record is nothing written');
  assert.equal(readWalk(null, store), null, 'a familiar with no id is not recorded at all');
});

test('the record keeps only the most recent residents', () => {
  const store = memoryStorage();
  for (let i = 0; i < WALK_LIMIT + 12; i += 1) writeWalk(`asset-${i}`, { at: NOW + i, x: i, z: 0 }, store);
  const kept = JSON.parse(store.getItem(WALK_KEY));
  assert.equal(Object.keys(kept).length, WALK_LIMIT, 'pruned, so the record cannot grow for ever');
  assert.ok(readWalk(`asset-${WALK_LIMIT + 11}`, store) !== null, 'the newest is kept');
  assert.equal(readWalk('asset-0', store), null, 'the oldest went');
});

test('the walk keeps its own key', () => {
  // The wildlife tracker stores the biomes already visited as an array under its own
  // key (collector/model.js markSeen). Sharing one key had the two overwrite each
  // other: the tracker wrote `["quarry"]` over the walk record, readWalk saw an array
  // and answered "never seen", and every visit looked like the first one. On a phone
  // that is a familiar restarting at its spawn, which is the bug this file is about.
  assert.notEqual(WALK_KEY, SEEN_KEY, 'two features, two keys');
  const store = memoryStorage({ [SEEN_KEY]: '["quarry"]' });
  writeWalk('solana', { at: NOW, x: 1, z: 2 }, store);
  assert.deepEqual(readWalk('solana', store), { at: NOW, x: 1, z: 2 }, 'the walk is unaffected by the tracker');
  assert.equal(store.getItem(SEEN_KEY), '["quarry"]', 'and the tracker is unaffected by the walk');
});
