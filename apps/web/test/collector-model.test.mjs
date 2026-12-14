import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {
  BIOME_ORDER,
  biomesSeen,
  changeOf,
  compactMoney,
  gradeOf,
  markSeen,
  money,
  snapshotTime,
  statLines,
} from '../collector/model.js';

// The collector UI borrows trading-card cues, but every value it prints must
// come from the snapshot, the traits or this phone's storage. These tests pin
// each cue to its source and check that missing data becomes a dash.

const memoryStorage = (initial = {}) => {
  const data = { ...initial };
  return {
    getItem: (key) => (key in data ? data[key] : null),
    setItem: (key, value) => {
      data[key] = String(value);
    },
    data,
  };
};

test('the grading label is the security score and the health word, toned by health', () => {
  assert.deepEqual(gradeOf({ securityScore: 92, health: 'thriving' }), { score: '92', word: 'thriving', tone: 'mint' });
  assert.deepEqual(gradeOf({ securityScore: 31, health: 'failing' }), { score: '31', word: 'failing', tone: 'red' });
  assert.equal(gradeOf({ health: 'strained' }).score, '—');
  assert.equal(gradeOf({ securityScore: 74, health: 'strained' }).tone, 'amber');
});

test('prices and liquidity format like a market screen, unknown is a dash', () => {
  assert.equal(money(60.41), '$60.41');
  assert.equal(money(2412.5), '$2,412.5');
  assert.equal(money(0.0000214), '$0.0000214');
  assert.equal(money(null), '—');
  assert.equal(compactMoney(940000000), '$940M');
  assert.equal(compactMoney(4200000000), '$4.2B');
  assert.equal(compactMoney(12400000), '$12.4M');
  assert.equal(compactMoney(148000), '$148K');
  assert.equal(compactMoney(950), '$950');
  assert.equal(compactMoney(Number.NaN), '—');
});

test('the 24-hour change carries a direction', () => {
  assert.deepEqual(changeOf(1.12), { text: '+1.12%', dir: 'up' });
  assert.deepEqual(changeOf(-6.8), { text: '−6.80%', dir: 'down' });
  assert.deepEqual(changeOf(0), { text: '0.00%', dir: 'flat' });
  assert.deepEqual(changeOf(undefined), { text: '—', dir: 'flat' });
});

test('three stat lines come straight from the traits and their metrics', () => {
  const lines = statLines({
    wisdom: 4,
    temperament: 'feral',
    feral: 0.87,
    size: 1.96,
    depth: 0.43,
    metrics: { ageDays: 1090, volatilityPct: 128.5, drawdownPct: 61.2, liquidityUsd: 12400000 },
  });
  assert.deepEqual(lines.map((line) => line.key), ['wisdom', 'temperament', 'size']);
  assert.deepEqual(lines[0], { key: 'wisdom', label: 'Wisdom', value: '4/5', detail: '1,090 days old', pips: [true, true, true, true, false] });
  assert.equal(lines[1].value, 'feral');
  assert.equal(lines[1].detail, '128.5% volatility · 61.2% drawdown');
  assert.equal(lines[1].bar, 0.87);
  assert.equal(lines[2].value, '1.96');
  assert.equal(lines[2].detail, '$12.4M liquidity');
  assert.equal(lines[2].bar, 0.43);
});

test('stat lines survive missing metrics with dashes', () => {
  const lines = statLines({ wisdom: 2, temperament: 'steady', feral: 0.3, size: 1, depth: 0.1, metrics: {} });
  assert.equal(lines[0].detail, '— days old');
  assert.equal(lines[1].detail, '—% volatility · —% drawdown');
  assert.equal(lines[2].detail, '— liquidity');
});

test('the snapshot time reads in plain words, in UTC', () => {
  assert.equal(snapshotTime('2026-12-08T18:00:00.000Z'), '8 Dec 2026 · 18:00 UTC');
  assert.equal(snapshotTime(null), 'unrecorded');
  assert.equal(snapshotTime('not a date'), 'unrecorded');
});

test('habitats seen are stored on the phone, deduplicated and in biome order', () => {
  const storage = memoryStorage();
  assert.deepEqual(biomesSeen(storage), []);
  assert.deepEqual(markSeen(storage, 'sea'), ['sea']);
  assert.deepEqual(markSeen(storage, 'quarry'), ['quarry', 'sea']);
  assert.deepEqual(markSeen(storage, 'sea'), ['quarry', 'sea']);
  assert.deepEqual(markSeen(storage, 'moon'), ['quarry', 'sea']);
  assert.deepEqual(biomesSeen(storage), ['quarry', 'sea']);
  assert.equal(BIOME_ORDER.length, 18);
});

test('a broken or blocked store reads as nothing seen, and marking still answers', () => {
  assert.deepEqual(biomesSeen(memoryStorage({ 'zoofolio:seen': '{nope' })), []);
  const blocked = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
  assert.deepEqual(biomesSeen(blocked), []);
  assert.deepEqual(markSeen(blocked, 'forge'), ['forge']);
});
