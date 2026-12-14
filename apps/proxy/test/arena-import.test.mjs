import { strict as assert } from 'node:assert';
import { test } from 'node:test';

import { arenaPayload, arenaRecord, checkArena, parseArgs } from '../../../scripts/import-arena.mjs';

// The roster file is the phone's only challenger list. These tests pin the two
// things a CLI can silently get wrong: the membership rule, and the shape of the
// record the arena later snapshots and draws.

const asset = (id, volumeUsd = 5_000_000) => ({
  id, symbol: id.toUpperCase(), name: id, assetClass: 'onchain-token',
  priceUsd: 1, change24hPct: 0, marketCapUsd: 9_000_000, volumeUsd,
  capturedAt: '2026-12-13T21:00:00.000Z', source: 'imported', verifiedBy: 'coingecko',
  missing: ['securityScore'], image: 'https://img.test/a.png', palette: ['#123456'],
});

test('there is no volume floor: the defaults keep every token', () => {
  const options = parseArgs([]);
  assert.equal('minVolumeUsd' in options, false);
  assert.equal(options.maxPages, 40);
  assert.equal(options.dry, false);
  assert.equal(options.delayMs, 1200);
});

test('the CLI refuses nonsense rather than clamping it silently', () => {
  assert.throws(() => parseArgs(['--min-volume', '2000000']), /unknown flag/);
  assert.throws(() => parseArgs(['--max-pages', '0']), /at least one/);
  assert.throws(() => parseArgs(['--delay', 'fast']), /whole number/);
  assert.throws(() => parseArgs(['--delay', '-1']), /zero or more/);
  assert.throws(() => parseArgs(['--unknown']), /unknown flag/);
});

test('the payload records the no-gate policy and stays in volume order', () => {
  const payload = arenaPayload({
    assets: [asset('quiet', 3e6), asset('busy', 9e6), asset('none', 0)],
    sources: ['coingecko'], pages: 25, capturedAt: '2026-12-13T21:00:00.000Z',
  });
  assert.equal(payload.version, 1);
  assert.equal(payload.count, 3);
  assert.match(payload.policy.membership, /no volume or market-cap gate/);
  assert.match(payload.policy.dedupe, /same ticker/);
  assert.match(payload.policy.unpriced, /priceUsd: 0/);
  assert.deepEqual(payload.assets.map((entry) => entry.id), ['busy', 'quiet', 'none']);
});

test('the generated file carries only what a fighter reads', () => {
  const record = arenaRecord(asset('a'));
  assert.equal(record.image, undefined, 'no image URL per token');
  assert.equal(record.palette, undefined, 'no palette per token');
  assert.equal(record.symbol, 'A');
  assert.deepEqual(record.missing, ['securityScore']);
});

test('an unpriced token is kept and declared missing; duplicate ids are refused', () => {
  const unpriced = arenaRecord({ ...asset('free'), priceUsd: 0, missing: [] });
  assert.equal(unpriced.priceUsd, 0);
  assert.ok(unpriced.missing.includes('priceUsd'));
  assert.deepEqual(checkArena([asset('a'), { ...asset('b'), priceUsd: 0 }]).map((entry) => entry.id), ['a', 'b']);
  assert.throws(() => checkArena([asset('a'), asset('a')]), /duplicate arena id/);
  assert.throws(() => checkArena([{ ...asset('a'), priceUsd: -1 }]), /invalid price/);
  assert.throws(() => checkArena([{ ...asset('a'), priceUsd: Number.NaN }]), /invalid price/);
});
