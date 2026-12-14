import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { PublicKey } from '@solana/web3.js';
import { createCosmeticService, COSMETIC_CATALOG } from '../src/cosmetics.mjs';
import { createApp } from '../src/server.mjs';
import { MEMO_PROGRAM_ID, TREASURY_REGISTRY, TREASURY_VAULT, treasuryTokenAccount } from '../src/treasury-registry.ts';

const OWNER = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU';
const OTHER = '7ytz8nC61oANn6mtJG7ZaQZEieP4ZkqeeB6A7XzcNS1r';
const USDC = TREASURY_REGISTRY.mints.USDC;
const TREASURY_USDC = treasuryTokenAccount('USDC');
const SIG_1 = '5'.repeat(88);
const SIG_2 = '6'.repeat(88);

function mockTx({ memo, pre = '0', post = '5000000', err = null }) {
  return {
    meta: {
      err,
      preTokenBalances: [{ accountIndex: 1, mint: USDC, owner: TREASURY_VAULT, uiTokenAmount: { amount: pre, decimals: 6 } }],
      postTokenBalances: [{ accountIndex: 1, mint: USDC, owner: TREASURY_VAULT, uiTokenAmount: { amount: post, decimals: 6 } }],
      loadedAddresses: { writable: [], readonly: [] },
    },
    transaction: {
      message: {
        staticAccountKeys: [new PublicKey(OWNER), new PublicKey(TREASURY_USDC), new PublicKey(MEMO_PROGRAM_ID)],
        compiledInstructions: [{ programIdIndex: 2, accountKeyIndexes: [], data: Buffer.from(memo, 'utf8') }],
      },
    },
  };
}

test('cosmetic service verifies mainnet USDC receipts, prevents duplicate buys/replays, grants bundles and persists', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'zoofolio-cosmetics-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  let txReply = null;
  const makeService = () => createCosmeticService({
    directory: dir,
    prepareTransaction: async (args) => ({
      transaction: 'AQ==', networkFeeLamports: '5000', lastValidBlockHeight: 777,
      memo: `mk1:zoofolio:cosmetic:${args.memoRef}`,
    }),
    readTransaction: async () => txReply,
  });

  const service = makeService();
  assert.equal(COSMETIC_CATALOG['card-gold-foil'].amountRaw, '5000000');
  assert.equal(COSMETIC_CATALOG['card-obsidian-holo'].amountRaw, '5000000');
  assert.equal(COSMETIC_CATALOG['park-crown-charm'].amountRaw, '10000000');
  assert.equal(COSMETIC_CATALOG['collector-bundle'].amountRaw, '15000000');

  await assert.rejects(service.build({ owner: OWNER, itemId: 'unknown' }), { status: 400 });

  const order = await service.build({ owner: OWNER, itemId: 'card-gold-foil' });
  assert.equal(order.amountUsdc, '5');
  assert.equal(order.destination, TREASURY_USDC);
  assert.match(order.memo, /^mk1:zoofolio:cosmetic:[a-f0-9]{24}$/);

  assert.deepEqual(await service.confirm({ owner: OWNER, orderId: order.orderId, signature: SIG_1 }), { status: 'pending' });

  txReply = mockTx({ memo: order.memo, post: '4999999' });
  await assert.rejects(service.confirm({ owner: OWNER, orderId: order.orderId, signature: SIG_1 }), { status: 422 });

  txReply = mockTx({ memo: order.memo, post: '5000000' });
  const confirmed = await service.confirm({ owner: OWNER, orderId: order.orderId, signature: SIG_1 });
  assert.equal(confirmed.status, 'confirmed');
  assert.deepEqual(confirmed.unlocked, ['card-gold-foil']);

  // Duplicate purchase of owned item is blocked before transaction build
  await assert.rejects(service.build({ owner: OWNER, itemId: 'card-gold-foil' }), { status: 409 });

  // Bundle grants remaining unlocks and rejects replayed SIG_1
  const bundle = await service.build({ owner: OWNER, itemId: 'collector-bundle' });
  await assert.rejects(service.confirm({ owner: OWNER, orderId: bundle.orderId, signature: SIG_1 }), { status: 409 });

  txReply = mockTx({ memo: bundle.memo, pre: '5000000', post: '20000000' });
  const bundleConfirmed = await service.confirm({ owner: OWNER, orderId: bundle.orderId, signature: SIG_2 });
  assert.deepEqual(bundleConfirmed.unlocked.sort(), ['card-gold-foil', 'card-obsidian-holo', 'park-crown-charm']);

  // Bundle blocked once all constituent items are unlocked
  await assert.rejects(service.build({ owner: OWNER, itemId: 'collector-bundle' }), { status: 409 });

  // Reload from disk preserves wallet entitlements and keeps other wallets separate
  const reloaded = makeService();
  await reloaded.ready;
  assert.deepEqual(reloaded.entitlementsFor(OWNER).unlocked.sort(), ['card-gold-foil', 'card-obsidian-holo', 'park-crown-charm']);
  assert.deepEqual(reloaded.entitlementsFor(OTHER).unlocked, []);
});

test('proxy exposes GET /api/cosmetics and wallet cosmetic routes with Android CORS', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'zoofolio-cosmetics-http-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const cosmetics = createCosmeticService({
    directory: dir,
    prepareTransaction: async (args) => ({
      transaction: 'AQ==', networkFeeLamports: '5000', lastValidBlockHeight: 777,
      memo: `mk1:zoofolio:cosmetic:${args.memoRef}`,
    }),
    readTransaction: async () => null,
  });
  const server = createApp({ cosmetics });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;

  const catalog = await fetch(`${base}/api/cosmetics`, { headers: { origin: 'https://localhost' } });
  assert.equal(catalog.status, 200);
  assert.equal(catalog.headers.get('access-control-allow-origin'), 'https://localhost');
  assert.equal((await catalog.json()).items.length, 4);

  const owned = await fetch(`${base}/api/wallet/cosmetics?owner=${OWNER}`, { headers: { origin: 'https://localhost' } });
  assert.equal(owned.status, 200);
  assert.deepEqual((await owned.json()).unlocked, []);

  const build = await fetch(`${base}/api/wallet/cosmetic/build`, {
    method: 'POST',
    headers: { origin: 'https://localhost', 'content-type': 'application/json' },
    body: JSON.stringify({ owner: OWNER, itemId: 'park-crown-charm' }),
  });
  assert.equal(build.status, 200);
  const built = await build.json();
  assert.equal(built.amountUsdc, '10');

  const confirm = await fetch(`${base}/api/wallet/cosmetic/confirm`, {
    method: 'POST',
    headers: { origin: 'https://localhost', 'content-type': 'application/json' },
    body: JSON.stringify({ owner: OWNER, orderId: built.orderId, signature: SIG_1 }),
  });
  assert.equal(confirm.status, 202);
  assert.deepEqual(await confirm.json(), { status: 'pending' });
});

test('pending cosmetic order survives restart and unlocks after confirmed USDC payment', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'zoofolio-cosmetics-restart-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  let txReply = null;
  const makeService = () => createCosmeticService({
    directory: dir,
    prepareTransaction: async (args) => ({
      transaction: 'AQ==', networkFeeLamports: '5000', lastValidBlockHeight: 777,
      memo: `mk1:zoofolio:cosmetic:${args.memoRef}`,
    }),
    readTransaction: async () => txReply,
  });

  const beforeRestart = makeService();
  const order = await beforeRestart.build({ owner: OWNER, itemId: 'collector-bundle' });

  // Simulate container restart between /build and /confirm
  const afterRestart = makeService();
  await afterRestart.ready;
  txReply = mockTx({ memo: order.memo, pre: '0', post: '15000000' });
  const confirmed = await afterRestart.confirm({ owner: OWNER, orderId: order.orderId, signature: SIG_1 });
  assert.equal(confirmed.status, 'confirmed');
  assert.deepEqual(confirmed.unlocked.sort(), ['card-gold-foil', 'card-obsidian-holo', 'park-crown-charm']);
});
