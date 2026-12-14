import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { PublicKey } from '@solana/web3.js';
import { addressOf, base58Decode, base58Encode } from '../../../packages/core/src/tx.js';
import { createBoostService, BOOST_TIERS } from '../src/boosts.mjs';
import { buildUsdcTreasuryTransfer, verifyMainnetUsdcReceipt } from '../src/treasury-payment.mjs';
import { createApp } from '../src/server.mjs';
import { MEMO_PROGRAM_ID, TREASURY_REGISTRY, TREASURY_VAULT, treasuryTokenAccount } from '../src/treasury-registry.ts';

const OWNER = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU';
const OTHER = '7ytz8nC61oANn6mtJG7ZaQZEieP4ZkqeeB6A7XzcNS1r';
const BONK = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const USDC = TREASURY_REGISTRY.mints.USDC;
const TREASURY_USDC = treasuryTokenAccount('USDC');
const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const ASSOCIATED_TOKEN = 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL';
const SIG_1 = '3'.repeat(88);
const SIG_2 = '4'.repeat(88);

function mockTx({ memo, pre = '1000000', post = '16000000', err = null, mint = USDC, vaultOwner = TREASURY_VAULT, dest = TREASURY_USDC }) {
  const keys = [new PublicKey(OWNER), new PublicKey(dest), new PublicKey(MEMO_PROGRAM_ID)];
  return {
    meta: {
      err,
      preTokenBalances: [{ accountIndex: 1, mint, owner: vaultOwner, uiTokenAmount: { amount: pre, decimals: 6 } }],
      postTokenBalances: [{ accountIndex: 1, mint, owner: vaultOwner, uiTokenAmount: { amount: post, decimals: 6 } }],
      loadedAddresses: { writable: [], readonly: [] },
    },
    transaction: {
      message: {
        staticAccountKeys: keys,
        compiledInstructions: [{ programIdIndex: 2, accountKeyIndexes: [], data: Buffer.from(memo, 'utf8') }],
      },
    },
  };
}

test('buildUsdcTreasuryTransfer produces a verified SPL TransferChecked instruction to the treasury USDC ATA', () => {
  const ix = buildUsdcTreasuryTransfer({ owner: OWNER, amountRaw: 15_000_000n });
  assert.equal(ix.programId, TOKEN_PROGRAM);
  const ownerAta = addressOf([OWNER, TOKEN_PROGRAM, USDC].map(base58Decode), ASSOCIATED_TOKEN);
  assert.deepEqual(ix.accounts, [
    { pubkey: ownerAta, isSigner: false, isWritable: true },
    { pubkey: USDC, isSigner: false, isWritable: false },
    { pubkey: TREASURY_USDC, isSigner: false, isWritable: true },
    { pubkey: OWNER, isSigner: true, isWritable: false },
  ]);
  const bytes = Buffer.from(ix.data, 'base64');
  assert.equal(bytes.length, 10);
  assert.equal(bytes[0], 12);
  assert.equal(bytes.readBigUInt64LE(1), 15_000_000n);
  assert.equal(bytes[9], 6);
});

test('boost service validates inputs, verifies on-chain USDC receipts, rejects tampering/replays, stacks and persists', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'zoofolio-boosts-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  let clock = 1_700_000_000_000;
  let txReply = null;
  const prepared = [];
  const makeService = () => createBoostService({
    directory: dir,
    now: () => clock,
    isSupportedMint: async (mint) => mint === BONK,
    prepareTransaction: async (args) => {
      prepared.push(args);
      return { transaction: 'AQ==', networkFeeLamports: '5000', lastValidBlockHeight: 999, memo: `mk1:zoofolio:boost:${args.memoRef}` };
    },
    readTransaction: async () => txReply,
  });

  const service = makeService();
  assert.equal(BOOST_TIERS.spotlight.amountRaw, '15000000');
  assert.equal(BOOST_TIERS.featured.amountRaw, '75000000');
  assert.equal(BOOST_TIERS.crown.amountRaw, '250000000');

  await assert.rejects(service.build({ owner: OWNER, mint: OTHER, tier: 'spotlight' }), { status: 422 });
  await assert.rejects(service.build({ owner: OWNER, mint: BONK, tier: 'invalid' }), { status: 400 });
  await assert.rejects(service.build({ owner: OWNER, mint: BONK, tier: 'spotlight', tagline: 'Visit https://scam.example' }), { status: 400 });
  await assert.rejects(service.build({ owner: OWNER, mint: BONK, tier: 'spotlight', tagline: 'a'.repeat(101) }), { status: 400 });

  const order = await service.build({ owner: OWNER, mint: BONK, tier: 'spotlight', tagline: '  Good dog of Solana  ' });
  assert.equal(order.amountRaw, '15000000');
  assert.equal(order.destination, TREASURY_USDC);
  assert.equal(prepared[0].product, 'boost');
  assert.match(order.memo, /^mk1:zoofolio:boost:[a-f0-9]{24}$/);

  // Pending while RPC has not indexed the transaction
  assert.deepEqual(await service.confirm({ owner: OWNER, orderId: order.orderId, signature: SIG_1 }), { status: 'pending' });

  // Rejects failed tx, wrong memo, short USDC delta, wrong recipient
  for (const bad of [
    mockTx({ memo: order.memo, err: { InstructionError: [0, 'Custom'] } }),
    mockTx({ memo: 'mk1:zoofolio:boost:wrongref0000000000000000' }),
    mockTx({ memo: order.memo, pre: '1000000', post: '15999999' }),
    mockTx({ memo: order.memo, dest: OTHER }),
  ]) {
    txReply = bad;
    await assert.rejects(service.confirm({ owner: OWNER, orderId: order.orderId, signature: SIG_1 }), { status: 422 });
  }
  assert.equal(service.list().active.length, 0);

  // Confirmed on valid mainnet receipt
  txReply = mockTx({ memo: order.memo, pre: '1000000', post: '16000000' });
  const confirmed = await service.confirm({ owner: OWNER, orderId: order.orderId, signature: SIG_1 });
  assert.equal(confirmed.status, 'confirmed');
  assert.equal(confirmed.boost.mint, BONK);
  assert.equal(confirmed.boost.weight, 1);
  assert.equal(confirmed.boost.tagline, 'Good dog of Solana');
  assert.equal(confirmed.boost.expiresAt, clock + 24 * 60 * 60 * 1000);

  // Idempotent on repeat confirm of same order + signature (does not double-stack)
  const repeat = await service.confirm({ owner: OWNER, orderId: order.orderId, signature: SIG_1 });
  assert.equal(repeat.boost.weight, 1);

  // Replay guard: another order cannot reuse SIG_1
  const second = await service.build({ owner: OWNER, mint: BONK, tier: 'featured', tagline: 'Community week' });
  await assert.rejects(service.confirm({ owner: OWNER, orderId: second.orderId, signature: SIG_1 }), { status: 409 });

  // Stacking with fresh verified signature adds weight & extends expiry
  txReply = mockTx({ memo: second.memo, pre: '16000000', post: '91000000' });
  const stacked = await service.confirm({ owner: OWNER, orderId: second.orderId, signature: SIG_2 });
  assert.equal(stacked.boost.weight, 4);
  assert.equal(stacked.boost.tagline, 'Community week');

  // Persists across restart
  const reloaded = makeService();
  await reloaded.ready;
  assert.equal(reloaded.list().active.length, 1);
  assert.equal(reloaded.list().active[0].weight, 4);

  // Drops after expiry
  clock = stacked.boost.expiresAt + 1;
  assert.equal(reloaded.list().active.length, 0);
});

test('proxy exposes public GET /api/boosts and wallet-scoped boost build/confirm routes', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'zoofolio-boosts-http-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const boostService = createBoostService({
    directory: dir,
    isSupportedMint: async (mint) => mint === BONK,
    prepareTransaction: async (args) => ({ transaction: 'AQ==', networkFeeLamports: '5000', lastValidBlockHeight: 555, memo: `mk1:zoofolio:boost:${args.memoRef}` }),
    readTransaction: async () => null,
  });
  const server = createApp({ boosts: boostService });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;

  const publicRes = await fetch(`${base}/api/boosts`, { headers: { origin: 'https://localhost' } });
  assert.equal(publicRes.status, 200);
  assert.equal(publicRes.headers.get('access-control-allow-origin'), 'https://localhost');
  const publicBody = await publicRes.json();
  assert.equal(publicBody.tiers.length, 3);
  assert.deepEqual(publicBody.active, []);

  const buildRes = await fetch(`${base}/api/wallet/boost/build`, {
    method: 'POST',
    headers: { origin: 'https://localhost', 'content-type': 'application/json' },
    body: JSON.stringify({ owner: OWNER, mint: BONK, tier: 'spotlight' }),
  });
  assert.equal(buildRes.status, 200);
  const built = await buildRes.json();
  assert.equal(built.amountUsdc, '15');

  const confirmRes = await fetch(`${base}/api/wallet/boost/confirm`, {
    method: 'POST',
    headers: { origin: 'https://localhost', 'content-type': 'application/json' },
    body: JSON.stringify({ owner: OWNER, orderId: built.orderId, signature: SIG_1 }),
  });
  assert.equal(confirmRes.status, 202);
  assert.deepEqual(await confirmRes.json(), { status: 'pending' });
});

test('pending boost order survives restart and multi-memo receipts are rejected across services', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'zoofolio-boosts-restart-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  let clock = 1_700_000_000_000;
  let txReply = null;
  const makeService = () => createBoostService({
    directory: dir,
    now: () => clock,
    isSupportedMint: async (mint) => mint === BONK,
    prepareTransaction: async (args) => ({
      transaction: 'AQ==', networkFeeLamports: '5000', lastValidBlockHeight: 999,
      memo: `mk1:zoofolio:boost:${args.memoRef}`,
    }),
    readTransaction: async () => txReply,
  });

  const beforeRestart = makeService();
  const order = await beforeRestart.build({ owner: OWNER, mint: BONK, tier: 'spotlight', tagline: 'Survives deploy' });

  // Simulate container restart between /build and /confirm
  const afterRestart = makeService();
  await afterRestart.ready;

  // Reject a transaction stuffing two mk1: revenue memos (boost + cosmetic double-redeem attack)
  const keys = [new PublicKey(OWNER), new PublicKey(TREASURY_USDC), new PublicKey(MEMO_PROGRAM_ID)];
  txReply = {
    meta: {
      err: null,
      preTokenBalances: [],
      postTokenBalances: [{ accountIndex: 1, mint: USDC, owner: TREASURY_VAULT, uiTokenAmount: { amount: '15000000', decimals: 6 } }],
      loadedAddresses: { writable: [], readonly: [] },
    },
    transaction: {
      message: {
        staticAccountKeys: keys,
        compiledInstructions: [
          { programIdIndex: 2, accountKeyIndexes: [], data: Buffer.from(order.memo, 'utf8') },
          { programIdIndex: 2, accountKeyIndexes: [], data: Buffer.from('mk1:zoofolio:cosmetic:aaaaaaaaaaaaaaaaaaaaaaaa', 'utf8') },
        ],
      },
    },
  };
  await assert.rejects(afterRestart.confirm({ owner: OWNER, orderId: order.orderId, signature: SIG_1 }), {
    status: 422, message: /multiple revenue memos/i,
  });

  // Accept legacy base58 memo instruction when preTokenBalances is absent (0 -> 15 USDC)
  const legacyTx = {
    meta: {
      err: null,
      preTokenBalances: [],
      postTokenBalances: [{ accountIndex: 1, mint: USDC, owner: TREASURY_VAULT, uiTokenAmount: { amount: '15000000', decimals: 6 } }],
    },
    transaction: {
      message: {
        accountKeys: keys,
        instructions: [{ programIdIndex: 2, accounts: [], data: base58Encode(Buffer.from(order.memo, 'utf8')) }],
      },
    },
  };
  assert.deepEqual(
    verifyMainnetUsdcReceipt({ tx: legacyTx, expectedAmountRaw: '15000000', expectedMemo: order.memo }),
    { ok: true, amountRaw: '15000000' },
  );

  // Confirming the persisted pending order after restart succeeds
  txReply = legacyTx;
  const confirmed = await afterRestart.confirm({ owner: OWNER, orderId: order.orderId, signature: SIG_1 });
  assert.equal(confirmed.status, 'confirmed');
  assert.equal(confirmed.boost.tagline, 'Survives deploy');
});
