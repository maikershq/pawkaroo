import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';

import { CAPTURED_KEY, KEPT_KEY, capturedFrom, migrateCaptured, isWalletSnapshot, occupiedHabitats, toggleCapture } from '../collector/park.js';
import { HOME_WALLET } from '../collector/wallet-holdings.js';
import { walletResidents } from '../collector/wallet-residents.js';

const memoryStorage = (initial = {}) => {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
  };
};

const CATALOGUE = JSON.parse(await readFile(new URL('../vendor/fixtures.json', import.meta.url), 'utf8'));

test('a captured creature joins the park, and catches again to leave it', () => {
  const store = memoryStorage();
  assert.deepEqual(capturedFrom(store), [], 'a new phone has an empty park');
  assert.deepEqual(toggleCapture(store, 'bonk'), ['bonk'], 'the first catch');
  assert.deepEqual(toggleCapture(store, 'solana'), ['bonk', 'solana'], 'the set grows in catch order');
  assert.deepEqual(toggleCapture(store, 'bonk'), ['solana'], 'catching it again lets it go');
  assert.deepEqual(capturedFrom(store), ['solana'], 'and the store says so');
});

test('a creature kept by the one-creature screen is in the park the first time', () => {
  // Owner, 2026-12-12: "Move current Home screen to Wildlife". The old dock kept
  // exactly one (`zoofolio:kept`); a park holds many, so the old key seeds the set
  // once instead of being dropped on the floor.
  const store = memoryStorage({ [KEPT_KEY]: 'bonk' });
  assert.deepEqual(migrateCaptured(store), ['bonk'], 'seeded from the old key');
  assert.equal(store.getItem(CAPTURED_KEY), '["bonk"]', 'and written, so the old key stops mattering');
  assert.deepEqual(migrateCaptured(store), ['bonk'], 'a second read is the same set');
});

test('a store that is not JSON, or not a list, is an empty park rather than a crash', () => {
  assert.deepEqual(capturedFrom(memoryStorage({ [CAPTURED_KEY]: 'not json' })), []);
  assert.deepEqual(capturedFrom(memoryStorage({ [CAPTURED_KEY]: '{"bonk":true}' })), []);
  assert.deepEqual(capturedFrom(memoryStorage({ [CAPTURED_KEY]: '[1,"bonk",null]' })), ['bonk'], 'strings only');
});

test('each distinct wallet resident has its own room, even in a shared biome', async () => {
  const snapshot = JSON.parse(await readFile(new URL('../collector/wallet-snapshot.json', import.meta.url), 'utf8'));
  const labels = JSON.parse(await readFile(new URL('../collector/wallet-labels.json', import.meta.url), 'utf8'));
  assert.ok(isWalletSnapshot(snapshot, HOME_WALLET));
  const owned = walletResidents(snapshot, CATALOGUE, labels);
  const rooms = occupiedHabitats(owned);
  const placed = rooms.map(({ resident }) => resident);
  assert.equal(placed.length, Number(snapshot.nativeSol) + new Set(snapshot.mints).size);
  assert.equal(new Set(placed.map((asset) => asset.mint)).size, placed.length);
  assert.equal(rooms.length, owned.length);
  assert.ok(new Set(rooms.map((room) => room.biome)).size < rooms.length);
  assert.deepEqual(placed, owned);
  assert.deepEqual(occupiedHabitats([]), []);
});

test('rejects cached holdings for another wallet or an incomplete read', () => {
  const value = { owner: HOME_WALLET, nativeSol: true, mints: [], checkedAt: '2026-12-12T00:00:00Z' };
  assert.ok(isWalletSnapshot(value, HOME_WALLET));
  for (const change of [{ owner: 'other' }, { mints: null }, { mints: ['wrong'] }, { checkedAt: 'bad' }, { nativeSol: null }]) {
    assert.equal(isWalletSnapshot({ ...value, ...change }, HOME_WALLET), false);
  }
});
