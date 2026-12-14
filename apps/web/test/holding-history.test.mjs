import assert from 'node:assert/strict';
import test from 'node:test';
import { createHoldingHistory } from '../collector/holding-history.js';

const OWNER = '7ytz8nC61oANn6mtJG7ZaQZEieP4ZkqeeB6A7XzcNS1r';
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const SKR = 'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3';
const OTHER = '7n42L5YipB117BKoF57iuLuBRNTu5RntzdSwF8UweRZB';
const OTHER_OWNER = '9pan9bMn5HatX4EJdBwg9VgCa7Uz5HL8N1m5D3NdXejP';

function deviceStorage() {
  const data = new Map();
  return { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
}

const date = (day) => `2026-12-${String(day).padStart(2, '0')}T12:00:00.000Z`;
const wallet = (day, values) => ({
  owner: OWNER, checkedAt: date(day), nativeSol: false, mints: [], zeroMints: [], stakingStatus: 'complete', ...values,
});
const usdc = { id: 'usd-coin', mint: USDC, name: 'USD Coin', symbol: 'USDC' };

test('records a known positive mint as away when a live scan finds its open zero account', () => {
  const store = deviceStorage();
  const history = createHoldingHistory(store, OWNER);
  history.observe(wallet(1, { mints: [USDC] }), [usdc], { live: true });
  const reloaded = createHoldingHistory(store, OWNER);
  assert.deepEqual(reloaded.observe(wallet(2, { zeroMints: [USDC] }), [], { live: true }), [{
    key: USDC, id: 'usd-coin', name: 'USD Coin', symbol: 'USDC', status: 'zero', since: date(2), everHeld: true,
    lastHeldAt: date(1), lastDepartedAt: date(2),
  }]);
});

test('remembers a zero-only account after closure and records its first positive without a return', () => {
  const store = deviceStorage();
  let history = createHoldingHistory(store, OWNER);
  const metadata = { [USDC]: { name: 'USD Coin', symbol: 'USDC' } };
  assert.deepEqual(history.observe(wallet(1, { zeroMints: [USDC], metadata }), [], { live: true }), [{
    key: USDC, id: 'usd-coin', name: 'USD Coin', symbol: 'USDC', status: 'zeroOnly', since: date(1), everHeld: false,
  }]);
  history.observe(wallet(2), [], { live: true });
  history = createHoldingHistory(store, OWNER);
  assert.deepEqual(history.entries(), [{
    key: USDC, id: 'usd-coin', name: 'USD Coin', symbol: 'USDC', status: 'closed', since: date(2), everHeld: false,
  }]);
  assert.deepEqual(history.observe(wallet(3, { mints: [USDC] }), [usdc], { live: true }), [{
    key: USDC, id: 'usd-coin', name: 'USD Coin', symbol: 'USDC', status: 'present', since: date(3), everHeld: true,
    lastHeldAt: date(3),
  }]);
});

test('preserves SKR through partial staking reads while reconciling native SOL and other tokens', () => {
  const store = deviceStorage();
  const history = createHoldingHistory(store, OWNER);
  history.observe(wallet(1, { nativeSol: true, mints: [USDC, SKR] }), [usdc], { live: true });
  const partial = { stakingStatus: 'unavailable', zeroMints: [SKR] };
  history.observe(wallet(2, partial), [], { live: true });
  assert.deepEqual(history.entries().map(({ key, status, lastHeldAt }) => [key, status, lastHeldAt]), [
    ['solana', 'zero', date(1)], [USDC, 'closed', date(1)], [SKR, 'present', date(1)],
  ]);
  history.observe(wallet(3, { ...partial, mints: [SKR], carriedMints: [SKR] }), [], { live: true });
  const reloaded = createHoldingHistory(store, OWNER);
  assert.equal(reloaded.lastScanAt(), date(3));
  assert.equal(reloaded.entries().find(({ key }) => key === SKR).lastHeldAt, date(1));
  reloaded.observe(wallet(4, { zeroMints: [SKR] }), [], { live: true });
  assert.equal(reloaded.entries().find(({ key }) => key === SKR).lastDepartedAt, date(4));
});

test('only observed SKR during partial staking can establish or restore a holding', () => {
  const history = createHoldingHistory(deviceStorage(), OWNER);
  const carried = { stakingStatus: 'unavailable', mints: [SKR], carriedMints: [SKR] };
  assert.deepEqual(history.observe(wallet(1, carried), [], { live: true }), []);
  history.observe(wallet(2, { mints: [SKR] }), [], { live: true });
  history.observe(wallet(3), [], { live: true });
  history.observe(wallet(4, carried), [], { live: true });
  const away = history.entries()[0];
  assert.equal(away.status, 'closed');
  assert.equal(away.lastHeldAt, date(2));

  const [present] = history.observe(wallet(5, { stakingStatus: 'unavailable', mints: [SKR] }), [], { live: true });
  assert.equal(present.status, 'present');
  assert.equal(present.lastHeldAt, date(5));
  assert.equal(present.lastReturnedAt, date(5));
});

test('preserves known lifecycle state for unverified mints while reconciling other holdings', () => {
  const history = createHoldingHistory(deviceStorage(), OWNER);
  const newMint = 'So11111111111111111111111111111111111111112';
  history.observe(wallet(1, { nativeSol: true, mints: [USDC, OTHER] }), [usdc], { live: true });
  const previous = history.observe(wallet(2, { nativeSol: true, mints: [USDC] }), [usdc], { live: true });
  const current = history.observe(wallet(3, {
    mints: [OTHER], zeroMints: [newMint], unverifiedMints: [USDC, OTHER, newMint],
  }), [], { live: true });

  assert.equal(current.find(({ key }) => key === 'solana').status, 'zero');
  assert.deepEqual(current.filter(({ key }) => key !== 'solana'), previous.filter(({ key }) => key !== 'solana'));
});

test('preserves an absence date across account status changes and remembers a genuine return by exact mint', () => {
  const history = createHoldingHistory(deviceStorage(), OWNER);
  const other = { id: OTHER, mint: OTHER, name: 'Another USD Coin', symbol: 'USDC' };
  history.observe(wallet(1, { mints: [USDC, OTHER] }), [usdc, other], { live: true });
  history.observe(wallet(2, { zeroMints: [USDC] }), [], { live: true });
  const missingLabels = { id: USDC, mint: USDC, name: 'EPjFW…TDt1v', symbol: 'EPjFW…TDt1v' };
  const absence = history.observe(wallet(3), [], { live: true });
  assert.deepEqual(absence.map(({ key, status, since }) => [key, status, since]), [
    [USDC, 'closed', date(2)], [OTHER, 'closed', date(2)],
  ]);
  const dust = { amountRaw: '1', decimals: 15 };
  const returned = history.observe(wallet(4, { mints: [USDC], holdings: { [USDC]: dust } }), [missingLabels], { live: true });
  assert.deepEqual(returned[0], {
    key: USDC, id: 'usd-coin', name: 'USD Coin', symbol: 'USDC', status: 'present', since: date(4), everHeld: true,
    lastHeldAt: date(4), lastDepartedAt: date(2), lastReturnedAt: date(4),
  });
  assert.deepEqual(returned[1], absence[1]);
});

test('only a comprehensive live scan can change the lifecycle of a known mint', () => {
  const history = createHoldingHistory(deviceStorage(), OWNER);
  history.observe(wallet(1, { mints: [USDC] }), [usdc], { live: false });
  history.observe(wallet(2, { zeroMints: undefined }), [], { live: true });
  history.observe(wallet(3, { zeroMints: [USDC, OTHER] }), [], { live: false });
  assert.equal(history.lastScanAt(), null);
  assert.deepEqual(history.entries().map(({ key, status }) => [key, status]), [[USDC, 'present']]);

  history.observe(wallet(3, { zeroMints: [USDC] }), [], { live: true });
  const absent = history.entries();
  assert.equal(history.lastScanAt(), date(3));
  assert.equal(absent[0].status, 'zero');
  history.observe(wallet(4, { mints: [USDC] }), [usdc], { live: false });
  assert.deepEqual(history.entries(), absent);
  assert.equal(history.lastScanAt(), date(3));
});

test('repeated, stale, and wrong-owner snapshots leave stored history intact', () => {
  const store = deviceStorage();
  const history = createHoldingHistory(store, OWNER);
  history.observe(wallet(1, { mints: [USDC] }), [usdc], { live: true });
  history.observe(wallet(2), [], { live: true });
  const saved = createHoldingHistory(store, OWNER);
  const absent = saved.entries();
  for (const snapshot of [wallet(2, { mints: [USDC] }), wallet(1, { mints: [USDC] }), wallet(3, { owner: OTHER_OWNER })]) {
    assert.deepEqual(saved.observe(snapshot, [usdc], { live: true }), absent);
  }
  const other = createHoldingHistory(store, OTHER_OWNER);
  assert.deepEqual(other.entries(), []);
  other.observe(wallet(3, { owner: OTHER_OWNER, nativeSol: true }), [], { live: true });
  assert.deepEqual(createHoldingHistory(store, OWNER).entries(), absent);
  assert.equal(createHoldingHistory(store, OTHER_OWNER).entries()[0].key, 'solana');
});

test('continues tracking when local storage is corrupt or unavailable', () => {
  const store = { getItem: () => 'invalid json', setItem: () => { throw new Error('Storage disabled'); } };
  const history = createHoldingHistory(store, OWNER);
  assert.deepEqual(history.entries(), []);
  history.observe(wallet(1, { mints: [USDC] }), [usdc], { live: true });
  assert.equal(history.observe(wallet(2), [], { live: true })[0].status, 'closed');
});

test('recovers display strings for saved lifecycle records with malformed identities', () => {
  const store = { getItem: () => JSON.stringify({ owner: OWNER, checkedAt: date(1), records: [
    { key: USDC, status: 'zeroOnly', since: date(1), everHeld: false, name: 7, symbol: {} },
    { key: OTHER, status: 'present', since: date(1), everHeld: true, lastHeldAt: date(1), id: '\ud800', symbol: null },
  ] }) };
  const history = createHoldingHistory(store, OWNER);
  assert.deepEqual(history.entries().map(({ id, name, symbol }) => [id, name, symbol]), [
    ['usd-coin', 'EPjFW…TDt1v', 'EPjFW…TDt1v'], [OTHER, '7n42L…weRZB', '7n42L…weRZB'],
  ]);
});

test('rejects non-32-byte base58 mint evidence', () => {
  const history = createHoldingHistory(deviceStorage(), OWNER);
  const invalid = '1'.repeat(33);
  assert.deepEqual(history.observe(wallet(1, { mints: [invalid] }), [], { live: true }), []);
  history.observe(wallet(2, { mints: [USDC] }), [usdc], { live: true });
  assert.equal(history.observe(wallet(3, { zeroMints: [invalid] }), [], { live: true })[0].status, 'present');
  assert.equal(history.lastScanAt(), date(2));
});

test('a second history instance observes previously known holdings before recording a fresh absence', () => {
  const store = deviceStorage();
  const first = createHoldingHistory(store, OWNER);
  const second = createHoldingHistory(store, OWNER);
  first.observe(wallet(1, { mints: [USDC] }), [usdc], { live: true });
  assert.deepEqual(second.observe(wallet(2), [], { live: true }).map(({ key, status }) => [key, status]), [[USDC, 'closed']]);
  assert.equal(first.lastScanAt(), date(2));
});
