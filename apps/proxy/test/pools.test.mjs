import assert from 'node:assert/strict';
import test from 'node:test';
import { createPoolService } from '../src/pools.mjs';

const poolId = '1k1LKNtugkPkSVGFfMAFXQoVGRsBNJzphNoghLNGtps';
const otherId = '9ckR7pPPvyPadACDTzLwK2ZAEeUJ3qGSnzPs8bVaHrSy';
const retiredId = '2H4xebnp2M9JYgPPfUw58uUQahWF8f1YTNxwwtmdqVYV';
const owner = '7ytz8nC61oANn6mtJG7ZaQZEieP4ZkqeeB6A7XzcNS1r';
const anotherOwner = 'BfhBWymEAUii7PsA1cEw1fH3DztvdCTEFN5PiN9TRiRh';
const mintA = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const mintB = 'J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn';
const shareMint = 'Ay9H7GYTF7HqJu2Tk2CQWd7vreC6ZKtxKv37YqXTGoRp';
const live = { address: poolId, status: 'LIVE', tokenAMint: mintA, tokenBMint: mintB, shareMint };
const state = {
  tokenAMint: mintA, tokenBMint: mintB, sharesMint: shareMint,
  tokenAMintDecimals: 6n, tokenBMintDecimals: 9n, sharesMintDecimals: 6n,
  strategyDex: 0n, creationStatus: 2, depositBlocked: 0, withdrawBlocked: 0,
  tokenATokenProgram: '11111111111111111111111111111111', tokenBTokenProgram: '11111111111111111111111111111111',
};
const deposit = { owner, poolId, mint: mintA, action: 'deposit', amountA: '1000000', amountB: '20000000' };
const depositAmount = {
  expectedShares: '1000', expectedAmountA: '900000', expectedAmountB: '18000000', expectedWrapLamports: '0',
};

function fixture(overrides = {}) {
  const calls = [];
  const metrics = new Map([[poolId, {
    tokenAMint: mintA, tokenBMint: mintB, tokenA: 'USDC', tokenB: 'JITOSOL', totalValueLocked: '164328.43',
  }]]);
  const adapter = {
    getCatalog: () => ({ pools: Promise.resolve([live]), metrics: Promise.resolve(metrics) }),
    async readStrategies() { return [state]; },
    async readShares() { return [31_000n]; },
    async prepare(pool, input) {
      calls.push({ pool, input });
      return {
        instructions: [{ programId: 'kamino' }], lookupTables: ['lookup-table'], simulationAccounts: ['wallet-ata'],
        measure: () => depositAmount,
      };
    },
    ...overrides,
  };
  const compileCalls = [];
  const compile = async (input) => {
    compileCalls.push(input);
    return { transaction: 'unsigned', networkFeeLamports: 5_000, lastValidBlockHeight: 123, simulationAccounts: [null] };
  };
  let time = 1_000;
  const service = createPoolService({ adapter, compile, now: () => time });
  return { service, calls, compileCalls, setTime: (value) => { time = value; } };
}

test('lists exact underlying mints with on-chain decimals and wallet share balance', async () => {
  const { service } = fixture();
  const { pools } = await service.list({ mint: mintB, owner });
  assert.deepEqual(pools, [{
    id: poolId, name: 'USDC / JITOSOL · Orca', provider: 'Kamino', dex: 'Orca',
    mintA, mintB, symbolA: 'USDC', symbolB: 'JITOSOL', decimalsA: 6, decimalsB: 9,
    shareMint, shareDecimals: 6, shareBalance: '31000', url: `https://kamino.com/liquidity/${poolId}`,
    canDeposit: true, canWithdraw: true, execution: 'in-app', tvlUsd: '164328.43',
  }]);
  assert.equal((await service.list({ mint: shareMint, owner })).pools[0].id, poolId);
  assert.deepEqual(await service.list({ mint: otherId, owner }), { pools: [] });
});

test('keeps vault links for an RPC failure and owned deprecated vaults for withdrawal', async () => {
  const { service } = fixture({
    getCatalog: () => ({
      pools: Promise.resolve([live, { ...live, address: retiredId, status: 'DEPRECATED' }, { ...live, address: otherId, tokenAMint: owner }]),
      metrics: Promise.resolve(new Map()),
    }),
    async readShares() { return [0n, 31000n]; },
    async readStrategies() { return [null, { ...state, creationStatus: 3 }]; },
  });
  const result = await service.list({ mint: mintA, owner });
  assert.deepEqual(result.pools.map(({ id, canDeposit, canWithdraw, execution }) => ({ id, canDeposit, canWithdraw, execution })), [
    { id: retiredId, canDeposit: false, canWithdraw: true, execution: 'in-app' },
    { id: poolId, canDeposit: false, canWithdraw: false, execution: 'external' },
  ]);
  await assert.rejects(service.quote({ ...deposit, poolId: retiredId }), { status: 409 });
});

test('simulates a deposit and binds a single unsigned build to its owner and inputs', async () => {
  const { service, calls, compileCalls } = fixture();
  const quote = await service.quote(deposit);
  assert.equal(quote.expectedShares, depositAmount.expectedShares);
  assert.equal(quote.expectedAmountA, depositAmount.expectedAmountA);
  assert.equal(quote.mint, mintA);
  assert.equal(quote.slippageProtected, false);
  assert.equal(quote.expiresAt, 61_000);
  await assert.rejects(service.build({ owner: anotherOwner, quoteId: quote.quoteId }), { status: 404 });
  quote.amountA = '1';
  const request = { owner, quoteId: quote.quoteId, mint: otherId, amountA: '2', action: 'withdraw' };
  const [first, second] = await Promise.all([service.build(request), service.build(request)]);
  assert.deepEqual(first, {
    transaction: 'unsigned', networkFeeLamports: 5_000, lastValidBlockHeight: 123, ...depositAmount, expiresAt: quote.expiresAt,
  });
  assert.deepEqual(second, first);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].input.amountA, deposit.amountA);
  assert.equal(calls[1].input.mint, mintA);
  assert.equal(calls[1].input.action, 'deposit');
  assert.deepEqual(compileCalls[1], {
    owner, product: 'breed', instructions: [{ programId: 'kamino' }], lookupTables: ['lookup-table'], simulationAccounts: ['wallet-ata'],
  });
});

test('rejects expired or materially changed quotes', async () => {
  let simulations = 0;
  const { service, setTime } = fixture({
    async prepare() {
      const current = simulations++;
      return { measure: () => ({ ...depositAmount, expectedShares: current === 0 ? '1000' : '900' }) };
    },
  });
  const quote = await service.quote(deposit);
  await assert.rejects(service.build({ owner, quoteId: quote.quoteId }), { status: 409 });
  setTime(quote.expiresAt);
  await assert.rejects(service.build({ owner, quoteId: quote.quoteId }), { status: 404 });
});

test('validates pool identifiers and u64 request amounts before preparing a withdrawal', async () => {
  const withdraw = { owner, poolId, mint: shareMint, action: 'withdraw', shares: '18446744073709551615' };
  const result = { expectedAmountA: '0', expectedAmountB: '49', expectedWrapLamports: '0' };
  const { service, compileCalls } = fixture({
    async prepare() { return { measure: () => result }; },
  });
  const quote = await service.quote(withdraw);
  assert.equal(quote.shares, withdraw.shares);
  assert.equal(quote.expectedAmountB, '49');
  await assert.rejects(service.quote({ ...withdraw, shares: '18446744073709551616' }), { status: 400 });
  await assert.rejects(service.quote({ ...withdraw, shares: 5 }), { status: 400 });
  await assert.rejects(service.quote({ ...withdraw, poolId: 'bad' }), { status: 400 });
  await assert.rejects(service.quote({ ...withdraw, poolId: otherId }), { status: 404 });
  await assert.rejects(service.quote({ ...withdraw, mint: undefined }), { status: 400 });
  await assert.rejects(service.quote({ ...withdraw, mint: 'bad' }), { status: 400 });
  await assert.rejects(service.quote({ ...withdraw, mint: otherId }), { status: 404 });
  await assert.rejects(service.quote({ ...deposit, amountA: '0', amountB: '0' }), { status: 400 });
  assert.equal(compileCalls.length, 1);
});
