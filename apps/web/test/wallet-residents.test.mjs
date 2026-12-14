import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { tradeMint } from '../collector/asset-mints.js';
import { parseRoute } from '../collector/routes.js';
import { walletResidents } from '../collector/wallet-residents.js';
import { familiar, registerResidents } from '../local-engine.js';

const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const WRAPPED_SOL = 'So11111111111111111111111111111111111111112';
const WRAPPED_SOL_2022 = '9pan9bMn5HatX4EJdBwg9VgCa7Uz5HL8N1m5D3NdXejP';
const UNKNOWN = '7n42L5YipB117BKoF57iuLuBRNTu5RntzdSwF8UweRZB';
const UNKNOWN_LABEL = '7n42L…weRZB';

const sol = { id: 'solana', name: 'Solana', symbol: 'SOL', assetClass: 'coin' };
const usdc = { id: 'usd-coin', name: 'USD Coin', symbol: 'USDC', assetClass: 'stablecoin' };
const wrapped = { id: 'wrapped-solana', name: 'Wrapped SOL', symbol: 'WSOL', assetClass: 'coin' };

test('describes native SOL and each distinct positive mint', () => {
  const assets = [sol, usdc, wrapped];
  const mints = [WRAPPED_SOL, USDC, WRAPPED_SOL, WRAPPED_SOL_2022, USDC];
  assert.deepEqual(walletResidents({ nativeSol: true, mints }, assets), [
    { ...sol, catalogued: true, mint: null },
    { ...wrapped, catalogued: true, mint: WRAPPED_SOL },
    { ...usdc, catalogued: true, mint: USDC },
    { id: WRAPPED_SOL_2022, name: '9pan9…dXejP', symbol: '9pan9…dXejP', assetClass: 'onchain-token', mint: WRAPPED_SOL_2022, catalogued: false },
  ]);
});

test('classic and Token-2022 wrapped SOL open separate routes and trade their exact mints', async () => {
  const metadata = JSON.parse(await readFile(new URL('../collector/wallet-labels.json', import.meta.url), 'utf8'));
  const snapshot = { nativeSol: true, mints: [WRAPPED_SOL_2022, WRAPPED_SOL] };
  const residents = walletResidents(snapshot, [sol, wrapped], metadata);
  registerResidents(residents, snapshot);
  const [native, extended, classic] = residents;
  const routeOf = (resident) => parseRoute(`#/f/${encodeURIComponent(resident.id)}`);
  assert.deepEqual(residents.map((resident) => routeOf(resident).id), ['solana', WRAPPED_SOL_2022, 'wrapped-solana']);
  assert.deepEqual(classic, { ...wrapped, catalogued: true, mint: WRAPPED_SOL });
  assert.deepEqual([tradeMint(native), tradeMint(extended), tradeMint(classic)], [WRAPPED_SOL, WRAPPED_SOL_2022, WRAPPED_SOL]);
  const detail = await familiar(routeOf(extended).id);
  assert.equal(detail.snapshot.name, 'Wrapped SOL (Token-2022)');
  assert.equal(detail.snapshot.id, WRAPPED_SOL_2022);
  assert.equal(tradeMint(detail), WRAPPED_SOL_2022);
});

test('uses metadata only to label an owned mint and keeps same-ticker tokens separate', () => {
  const mints = [UNKNOWN, UNKNOWN, USDC];
  const metadata = {
    [UNKNOWN]: { name: '  Another  USD Coin  ', symbol: ' USDC ' },
    [USDC]: { name: 'Untrusted override', symbol: 'OTHER' },
    [WRAPPED_SOL]: { name: 'Unowned', symbol: 'WSOL' },
  };
  assert.deepEqual(walletResidents({ nativeSol: false, mints }, [usdc], metadata), [
    { id: UNKNOWN, name: 'Another USD Coin', symbol: 'USDC', assetClass: 'onchain-token', mint: UNKNOWN, catalogued: false },
    { ...usdc, catalogued: true, mint: USDC },
  ]);
});

test('uses the abbreviated mint when metadata is missing or unsafe', () => {
  const snapshot = { nativeSol: false, mints: [UNKNOWN, 'not a mint'] };
  const expected = [{
    id: UNKNOWN, name: UNKNOWN_LABEL, symbol: UNKNOWN_LABEL, assetClass: 'onchain-token', mint: UNKNOWN, catalogued: false,
  }];
  assert.deepEqual(walletResidents(snapshot, []), expected);
  for (const token of [
    { name: '<markup>', symbol: 'a\u202Eb' },
    { name: 'a'.repeat(65), symbol: 'b'.repeat(17) },
    { name: 123, symbol: '  ' },
  ]) {
    assert.deepEqual(walletResidents(snapshot, [], { [UNKNOWN]: token }), expected);
  }
});

test('can describe native SOL when the market catalogue has no native entry', () => {
  assert.deepEqual(walletResidents({ nativeSol: true, mints: [] }, []), [{ ...sol, catalogued: false, mint: null }]);
  assert.deepEqual(walletResidents(null, []), []);
});
