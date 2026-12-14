import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createWalletActionFlow } from '../collector/wallet-action-flow.js';
import { fromRawAmount, SOL, toRawAmount, USDC } from '../collector/wallet-amount.js';
import { JUPITER_JLP_MINT, JUPITER_JLP_POOL_URL, canUseJupiterJlp, jupiterJlpTrade } from '../collector/wallet-actions.js';

const address = '11111111111111111111111111111111';
const signature = '2'.repeat(88);
const body = { owner: address, inputMint: USDC, outputMint: SOL, amount: '3000000', slippageBps: 50 };

function setup(overrides = {}) {
  const calls = [];
  const memory = new Map();
  const options = {
    getOwner: () => address,
    storage: { getItem: (key) => memory.get(key), setItem: (key, value) => memory.set(key, value) },
    send: async (transaction) => { calls.push(['sign', transaction]); return { signature }; },
    request: async (path, payload) => {
      calls.push([path, payload]);
      if (path.endsWith('/quote')) return { ...body, quoteId: 'one', expiresAt: Date.now() + 30000, inAmount: body.amount, outAmount: '90000', minOutAmount: '89900' };
      if (path.endsWith('/build')) return { transaction: 'base64', networkFeeLamports: '5000', lastValidBlockHeight: 12345 };
      if (path.includes('/balances?')) return { balances: [{ mint: USDC, amount: '3000000' }, { mint: SOL, amount: '5000' }] };
      return { status: 'pending' };
    },
    ...overrides,
  };
  return { calls, options, flow: createWalletActionFlow(options) };
}

test('raw amount conversion preserves all digits and accepts mobile decimal commas', () => {
  assert.equal(toRawAmount('18446744073.709551615', 9), '18446744073709551615');
  assert.equal(fromRawAmount('18446744073709551615', 9), '18446744073.709551615');
  assert.equal(toRawAmount(',000001', 6), '1');
  assert.equal(toRawAmount('3.', 6), '3000000');
  for (const value of ['1e-6', '-1', '1.0000001', '18446744073.709551616', '1,000.00', '0']) {
    assert.throws(() => toRawAmount(value, 6), { name: 'RangeError' });
  }
  assert.equal(toRawAmount('', 6, { allowZero: true }), '0');
  assert.throws(() => toRawAmount('18446744073.709551616', 9), /token limit/);
});

test('Jupiter Perps JLP share access only accepts SOL, USDC, and verified JLP', () => {
  assert.equal(JUPITER_JLP_POOL_URL, 'https://jup.ag/perps/jlp-earn');
  assert.equal(canUseJupiterJlp(SOL), true);
  assert.equal(canUseJupiterJlp(USDC), true);
  assert.equal(canUseJupiterJlp(JUPITER_JLP_MINT), true);
  assert.equal(canUseJupiterJlp('not-a-jlp-mint'), false);
  assert.deepEqual(jupiterJlpTrade('buy', SOL), { inputMint: SOL, outputMint: JUPITER_JLP_MINT });
  assert.deepEqual(jupiterJlpTrade('buy', USDC), { inputMint: USDC, outputMint: JUPITER_JLP_MINT });
  assert.deepEqual(jupiterJlpTrade('sell', USDC), { inputMint: JUPITER_JLP_MINT, outputMint: USDC });
  assert.equal(jupiterJlpTrade('deposit', SOL), null);
  assert.equal(jupiterJlpTrade('buy', JUPITER_JLP_MINT), null);
});

test('quote and build review the fee before explicit signing; approval cannot double-send', async () => {
  const { calls, flow } = setup();
  await flow.prepare('capture', body, [{ mint: USDC, amount: body.amount, label: 'USDC' }]);
  assert.equal(flow.state.stage, 'review');
  assert.equal(flow.state.build.networkFeeLamports, '5000');
  assert.equal(calls.length, 3);
  await Promise.all([flow.approve(), flow.approve()]);
  assert.deepEqual(calls.filter(([path]) => path === 'sign'), [['sign', { address, transaction: 'base64' }]]);
  assert.equal(flow.state.receipt.signature, signature);
  assert.equal(flow.state.stage, 'pending');
});

test('approval refuses a stale quote or different wallet account', async (t) => {
  let owner = address;
  const { flow, calls } = setup({ getOwner: () => owner });
  await flow.prepare('capture', body);
  owner = 'another wallet';
  await flow.approve();
  assert.equal(flow.state.error.code, 'WALLET_ACCOUNT_CHANGED');
  owner = address;
  await flow.prepare('capture', body);
  t.mock.method(Date, 'now', () => flow.state.quote.expiresAt + 1);
  await flow.approve();
  assert.equal(flow.state.error.code, 'QUOTE_EXPIRED');
  assert.ok(calls.every(([path]) => path !== 'sign'));
});

test('an unfinished signature survives reopening and only confirmation refreshes holdings', async () => {
  let completed;
  const { flow, options } = setup({ onConfirmed: (receipt) => { completed = receipt; } });
  await flow.prepare('capture', body);
  await flow.approve();
  assert.equal(completed, undefined);
  const restarted = createWalletActionFlow({ ...options, request: async () => ({ status: 'finalized' }) });
  restarted.restore(address);
  assert.equal(restarted.state.receipt.signature, signature);
  await restarted.poll();
  assert.equal(restarted.state.stage, 'confirmed');
  assert.equal(completed.signature, signature);
});

test('a pending transaction blocks a new quote until the chain check reports expiry', async () => {
  const { flow, options } = setup();
  await flow.prepare('capture', body);
  await flow.approve();
  let status = 'pending';
  const restarted = createWalletActionFlow({ ...options, request: async (path, payload) => {
    if (!path.includes('/confirmation?')) return options.request(path, payload);
    assert.match(path, /lastValidBlockHeight=12345/);
    return { status };
  } });
  await restarted.prepare('capture', body);
  assert.equal(restarted.state.stage, 'pending');
  status = 'expired';
  await restarted.poll();
  assert.equal(restarted.state.stage, 'expired');
  restarted.restore(address);
  await restarted.prepare('capture', body);
  assert.equal(restarted.state.stage, 'review');
});

test('an uncertain send survives remount and blocks another approval', async () => {
  let sends = 0;
  const { flow, options } = setup({ send: async () => { sends += 1; throw new Error('Connection closed'); } });
  await flow.prepare('capture', body);
  await flow.approve();
  assert.equal(flow.state.stage, 'uncertain');
  const restarted = createWalletActionFlow(options);
  await restarted.prepare('capture', body);
  await restarted.approve();
  assert.equal(restarted.state.stage, 'uncertain');
  assert.equal(sends, 1);
});

test('pool quotes bind the familiar and account for refreshed rent and native SOL wrap', async () => {
  const deposit = { owner: address, mint: SOL, poolId: '4'.repeat(43), action: 'deposit', amountA: '10000000', amountB: '5000000' };
  let validQuote = false;
  let balance = '5100';
  const { flow } = setup({ request: async (path, payload) => {
    if (path.endsWith('/quote')) return { ...payload, mint: validQuote ? payload.mint : USDC, quoteId: 'two', expiresAt: Date.now() + 30000 };
    if (path.endsWith('/build')) return { transaction: 'base64', networkFeeLamports: '5000', expectedWrapLamports: '50', estimatedRentLamports: '100' };
    return { balances: [{ mint: SOL, amount: balance }] };
  } });
  await flow.prepare('breed', deposit);
  assert.equal(flow.state.error.code, 'QUOTE_INVALID');
  validQuote = true;
  await flow.prepare('breed', deposit);
  assert.equal(flow.state.error.code, 'INSUFFICIENT_FUNDS');
  balance = '5150';
  await flow.prepare('breed', deposit);
  assert.equal(flow.state.stage, 'review');
});

test('wallet dismissal releases the draft; an account switch preserves a submitted receipt', async () => {
  let owner = address;
  let finish;
  const { flow } = setup({ getOwner: () => owner, send: () => new Promise((resolve) => { finish = resolve; }) });
  await flow.prepare('capture', body);
  const signing = flow.approve();
  owner = '5'.repeat(43);
  assert.equal(flow.restore(owner), false);
  finish({ signature });
  await signing;
  flow.restore(owner);
  assert.equal(flow.state.stage, 'form');
  owner = address;
  flow.restore(owner);
  assert.equal(flow.state.receipt.signature, signature);

  const { flow: declined } = setup({ send: async () => { throw Object.assign(new Error('Cancelled'), { code: 'WALLET_CANCELLED' }); } });
  await declined.prepare('capture', body);
  await declined.approve();
  assert.equal(declined.latest(address), null);
  assert.equal(declined.state.error.code, 'WALLET_CANCELLED');
});
