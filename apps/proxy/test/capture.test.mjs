import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { addressOf, base58Decode } from '../../../packages/core/src/tx.js';
import { createCaptureService, PLATFORM_FEE_BPS } from '../src/capture.mjs';
import { TREASURY_VAULT, treasuryTokenAccount } from '../src/treasury-registry.ts';

const OWNER = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU';
const OTHER_OWNER = '7ytz8nC61oANn6mtJG7ZaQZEieP4ZkqeeB6A7XzcNS1r';
const INPUT = 'So11111111111111111111111111111111111111112';
const OUTPUT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const TREASURY_USDC = treasuryTokenAccount('USDC');
const JUPITER = 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4';
const EVENT = 'D8cy77BBepLMngZx6ZukaTff5hCt1HrWyKk3Hnd9oitf';
const ALT = 'EkSnNWid2cvwEVnVx9aBqawnmiCNiDgp3gUdkDPTKN1N';
const BONK = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const TOKEN = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const ASSOCIATED_TOKEN = 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL';
const SYSTEM = '11111111111111111111111111111111';
const QUOTE = { owner: OWNER, inputMint: INPUT, outputMint: OUTPUT, amount: '9007199254740993', slippageBps: 50 };
const PREPARATION = { transaction: 'AQ==', networkFeeLamports: '5000', lastValidBlockHeight: 123 };
const ata = (owner, mint) => addressOf([owner, TOKEN, mint].map(base58Decode), ASSOCIATED_TOKEN);
const SOURCE = ata(OWNER, INPUT);
const DESTINATION = ata(OWNER, OUTPUT);
const meta = (pubkey, isSigner = false, isWritable = false) => ({ pubkey, isSigner, isWritable });
const ix = (programId, accounts, data) => ({ programId, accounts, data });

function exactInData({ amount = QUOTE.amount, output = 10000, slippage = 50, fee = 50, shared = false } = {}) {
  const offset = shared ? 9 : 8;
  const data = Buffer.alloc(offset + 31);
  Buffer.from(shared ? 'd19853937cfed8e9' : 'bb64facc31c4af14', 'hex').copy(data);
  data.writeBigUInt64LE(BigInt(amount), offset);
  data.writeBigUInt64LE(BigInt(output), offset + 8);
  data.writeUInt16LE(slippage, offset + 16);
  data.writeUInt16LE(fee, offset + 18);
  data.writeUInt32LE(1, offset + 22);
  Buffer.from('6910270001', 'hex').copy(data, offset + 26);
  return data.toString('base64');
}

function nativeTransfer(destination = SOURCE, amount = QUOTE.amount) {
  const data = Buffer.alloc(12);
  data.writeUInt32LE(2);
  data.writeBigUInt64LE(BigInt(amount), 4);
  return ix(SYSTEM, [meta(OWNER, true, true), meta(destination, false, true)], data.toString('base64'));
}

function createAta(mint, destination) {
  return ix(ASSOCIATED_TOKEN, [meta(OWNER, true, true), meta(destination, false, true),
    meta(OWNER), meta(mint), meta(SYSTEM), meta(TOKEN)], 'AQ==');
}

function route(overrides = {}, { feeAccount = TREASURY_USDC, fee = 50 } = {}) {
  const accounts = [
    meta(OWNER, true), meta(SOURCE, false, true), meta(DESTINATION, false, true),
    meta(INPUT), meta(OUTPUT), meta(TOKEN), meta(TOKEN), meta(JUPITER), meta(EVENT), meta(JUPITER),
    ...(feeAccount ? [meta(feeAccount, false, true)] : []),
  ];
  return {
    inputMint: INPUT, outputMint: OUTPUT, inAmount: QUOTE.amount,
    outAmount: '10000', otherAmountThreshold: '9950', slippageBps: 50,
    swapMode: 'ExactIn', priceImpactPct: '0.001', routePlan: [{ swapInfo: { label: 'Raydium' } }],
    transactionVersion: 0,
    computeBudgetInstructions: [{ programId: 'ComputeBudget111111111111111111111111111111', accounts: [], data: 'A2QAAAAAAAAA' }],
    setupInstructions: [createAta(INPUT, SOURCE), nativeTransfer(), ix(TOKEN, [meta(SOURCE, false, true)], 'EQ=='), createAta(OUTPUT, DESTINATION)],
    swapInstruction: ix(JUPITER, accounts, exactInData({ fee })),
    cleanupInstruction: ix(TOKEN, [meta(SOURCE, false, true), meta(OWNER, false, true), meta(OWNER, true)], 'CQ=='),
    otherInstructions: [],
    tipInstruction: null,
    addressesByLookupTableAddress: { [ALT]: [INPUT] },
    ...overrides,
  };
}

test('capture uses the fixed Jupiter Build endpoint with 50 bps treasury fee and keeps the accepted route server-side', async () => {
  assert.equal(PLATFORM_FEE_BPS, 50);
  const providerRoute = route();
  const calls = [];
  const builds = [];
  const capture = createCaptureService({
    now: () => 10_000,
    apiKey: 'fixture-key',
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return Response.json(providerRoute);
    },
    prepareTransaction: async (args) => {
      builds.push(args);
      return PREPARATION;
    },
  });

  const quote = await capture.quote({ ...QUOTE, slippageBps: '50', destinationTokenAccount: OTHER_OWNER });
  assert.deepEqual(quote, {
    quoteId: quote.quoteId, expiresAt: 40_000, inputMint: INPUT, outputMint: OUTPUT,
    inAmount: QUOTE.amount, outAmount: '10000', minOutAmount: '9950', slippageBps: 50, priceImpactPct: '0.1', provider: 'Jupiter',
    platformFeeBps: 50, platformFeeMint: OUTPUT, platformFeeAmount: '50', platformFeeDestination: TREASURY_USDC,
  });
  assert.equal(calls[0].url.origin + calls[0].url.pathname, 'https://api.jup.ag/swap/v2/build');
  assert.deepEqual(Object.fromEntries(calls[0].url.searchParams), {
    taker: OWNER, inputMint: INPUT, outputMint: OUTPUT, amount: QUOTE.amount,
    slippageBps: '50', platformFeeBps: '50', feeAccount: TREASURY_USDC,
    transactionVersion: '0', maxBytes: '1120', wrapAndUnwrapSol: 'true',
  });
  assert.equal(calls[0].options.redirect, 'error');
  assert.equal(calls[0].options.headers['x-api-key'], 'fixture-key');
  assert.equal(builds.length, 0);

  const request = { owner: OWNER, quoteId: quote.quoteId, instructions: [], transaction: 'CAFE' };
  assert.deepEqual(await Promise.all([capture.build(request), capture.build(request)]), [PREPARATION, PREPARATION]);
  assert.equal(calls.length, 1);
  assert.deepEqual(builds, [{
    owner: OWNER, product: 'capture', lookupTables: [ALT],
    instructions: [...providerRoute.computeBudgetInstructions, ...providerRoute.setupInstructions,
      providerRoute.swapInstruction, providerRoute.cleanupInstruction],
  }]);
});

test('build refuses another owner and an expired quote', async () => {
  let time = 0;
  const capture = createCaptureService({
    now: () => time,
    fetchImpl: async () => Response.json(route()),
    prepareTransaction: () => assert.fail('invalid quotes must never reach the compiler'),
  });
  const { quoteId, expiresAt } = await capture.quote(QUOTE);
  await assert.rejects(capture.build({ owner: OTHER_OWNER, quoteId }), { status: 410 });
  time = expiresAt;
  await assert.rejects(capture.build({ owner: OWNER, quoteId }), { status: 410 });
});

test('a transient preparation failure can be retried within the quote lifetime', async () => {
  let calls = 0;
  const capture = createCaptureService({
    fetchImpl: async () => Response.json(route()),
    prepareTransaction: async () => {
      if (++calls === 1) throw Object.assign(new Error('RPC unavailable'), { status: 503 });
      return PREPARATION;
    },
  });
  const { quoteId } = await capture.quote(QUOTE);
  await assert.rejects(capture.build({ owner: OWNER, quoteId }), { status: 503 });
  assert.deepEqual(await capture.build({ owner: OWNER, quoteId }), PREPARATION);
});

test('capture validates keys, amounts, and slippage before requesting an upstream route', async () => {
  const capture = createCaptureService({ fetchImpl: () => assert.fail('invalid requests must never reach Jupiter') });
  for (const changes of [
    { owner: 'not-a-key' }, { owner: 'BQ72nSv9f3PRyRKCBnHLVrerrv37CYTHm5h3s9VSGQDV' },
    { outputMint: '1'.repeat(33) }, { outputMint: INPUT },
    { amount: 1 }, { amount: '0' }, { amount: '1.2' }, { amount: '18446744073709551616' },
    { slippageBps: 0 }, { slippageBps: 1501 }, { slippageBps: '1.5' },
  ]) {
    await assert.rejects(capture.quote({ ...QUOTE, ...changes }), { status: 400 });
  }
});

test('provider failures keep the Jupiter handoff and a specific reason', async () => {
  const fallbackUrl = 'https://jup.ag/swap';
  for (const [response, status, message] of [
    [Response.json({ error: 'No routes found' }, { status: 400 }), 422, /no swap route/],
    [Response.json({}, { status: 429 }), 503, /busy/],
    [Response.json({}, { status: 401 }), 503, /declined access/],
    [new Response('provider debug info', { status: 502 }), 502, /could not quote/],
  ]) {
    const capture = createCaptureService({ fetchImpl: async () => response });
    await assert.rejects(capture.quote(QUOTE), { status, message, fallbackUrl });
  }
});

test('capture rejects provider routes that change the request or require another signer', async () => {
  const foreignInstruction = {
    ...route().swapInstruction, accounts: [{ pubkey: OTHER_OWNER, isSigner: true, isWritable: true }],
  };
  for (const changes of [
    { inAmount: '9007199254740992' }, { otherAmountThreshold: '9900' }, { swapInstruction: foreignInstruction },
    { transactionVersion: 1 }, { tipInstruction: foreignInstruction },
  ]) {
    const capture = createCaptureService({ fetchImpl: async () => Response.json(route(changes)) });
    await assert.rejects(capture.quote(QUOTE), { status: 502, message: /unusable swap route/ });
  }
});

test('capture permits both directions between SOL or USDC and Zoo mints', async () => {
  const calls = [];
  const capture = createCaptureService({
    isCaptureMint: async (mint) => mint === BONK,
    fetchImpl: async (url) => {
      calls.push(url);
      return Response.json({ error: 'No routes found' }, { status: 400 });
    },
  });
  for (const [inputMint, outputMint] of [[INPUT, BONK], [BONK, OUTPUT], [INPUT, OUTPUT], [OUTPUT, INPUT]]) {
    await assert.rejects(capture.quote({ ...QUOTE, inputMint, outputMint }), /no swap route/);
  }
  for (const [inputMint, outputMint] of [[BONK, ALT], [INPUT, ALT], [ALT, OUTPUT]]) {
    await assert.rejects(capture.quote({ ...QUOTE, inputMint, outputMint }), /Swap a supported token with SOL or USDC/);
  }
  assert.equal(calls.length, 4);
});

test('capture accepts the verified shared V2 layout with treasury fee and rejects altered execution terms', async () => {
  const regular = route();
  const authority = addressOf(['authority', Uint8Array.of(0)], JUPITER);
  const shared = ix(JUPITER, [meta(authority), ...regular.swapInstruction.accounts.slice(0, 2),
    meta(ata(authority, INPUT), false, true), meta(ata(authority, OUTPUT), false, true),
    ...regular.swapInstruction.accounts.slice(2, 7), meta(EVENT), meta(JUPITER),
    meta(TREASURY_USDC, false, true)], exactInData({ shared: true }));
  const capture = createCaptureService({ fetchImpl: async () => Response.json(route({ swapInstruction: shared })) });
  assert.equal((await capture.quote(QUOTE)).minOutAmount, '9950');

  const direct = regular.swapInstruction;
  for (const changes of [
    { swapInstruction: { ...direct, data: exactInData({ amount: '9007199254740994' }) } },
    { swapInstruction: { ...direct, data: exactInData({ output: 10001 }) } },
    { swapInstruction: { ...direct, data: exactInData({ slippage: 51 }) } },
    { swapInstruction: { ...direct, data: exactInData({ fee: 0 }) } },
    { swapInstruction: { ...direct, data: exactInData({ fee: 51 }) } },
    { swapInstruction: { ...direct, accounts: [...direct.accounts.slice(0, 10), meta(OTHER_OWNER, false, true)] } },
    { swapInstruction: { ...direct, accounts: [...direct.accounts.slice(0, 10), meta(TREASURY_USDC, false, false)] } },
    { swapInstruction: { ...direct, accounts: [...direct.accounts.slice(0, 2), meta(ata(OTHER_OWNER, OUTPUT), false, true), ...direct.accounts.slice(3)] } },
    { swapInstruction: { ...direct, accounts: [...direct.accounts.slice(0, 7), meta(OTHER_OWNER, false, true), ...direct.accounts.slice(8)] } },
    { otherAmountThreshold: '10000' },
    { otherInstructions: [nativeTransfer()] },
    { setupInstructions: [nativeTransfer(OTHER_OWNER), ...regular.setupInstructions.slice(2)] },
    { setupInstructions: [nativeTransfer(SOURCE, '9007199254740994'), ...regular.setupInstructions.slice(2)] },
    { setupInstructions: [nativeTransfer(), ...regular.setupInstructions] },
    { cleanupInstruction: { ...regular.cleanupInstruction, accounts: [meta(SOURCE, false, true), meta(OTHER_OWNER, false, true), meta(OWNER, true)] } },
  ]) {
    const invalid = createCaptureService({ fetchImpl: async () => Response.json(route(changes)) });
    await assert.rejects(invalid.quote(QUOTE), { status: 502, message: /unusable swap route/ });
  }
});

test('SOL-only swaps collect 50 bps native SOL to the protocol treasury vault on both buy and sell', async () => {
  const bonkAta = ata(OWNER, BONK);
  const calls = [];
  const builds = [];
  const capture = createCaptureService({
    isCaptureMint: async (mint) => mint === BONK,
    fetchImpl: async (url) => {
      calls.push(url);
      const inputMint = url.searchParams.get('inputMint');
      const outputMint = url.searchParams.get('outputMint');
      const inAmount = url.searchParams.get('amount');
      const isBuy = inputMint === INPUT;
      const src = isBuy ? SOURCE : bonkAta;
      const dst = isBuy ? bonkAta : SOURCE;
      const outAmount = isBuy ? '500000' : '1000000';
      const minOut = isBuy ? '497500' : '995000';
      return Response.json({
        inputMint, outputMint, inAmount, outAmount, otherAmountThreshold: minOut,
        slippageBps: 50, swapMode: 'ExactIn', priceImpactPct: '0.002',
        routePlan: [{ swapInfo: { label: 'Raydium' } }], transactionVersion: 0,
        computeBudgetInstructions: [],
        setupInstructions: isBuy
          ? [createAta(INPUT, SOURCE), nativeTransfer(SOURCE, inAmount), ix(TOKEN, [meta(SOURCE, false, true)], 'EQ=='), createAta(BONK, bonkAta)]
          : [createAta(INPUT, SOURCE)],
        swapInstruction: ix(JUPITER, [meta(OWNER, true), meta(src, false, true), meta(dst, false, true),
          meta(inputMint), meta(outputMint), meta(TOKEN), meta(TOKEN), meta(JUPITER), meta(EVENT), meta(JUPITER)],
          exactInData({ amount: inAmount, output: Number(outAmount), slippage: 50, fee: 0 })),
        cleanupInstruction: ix(TOKEN, [meta(SOURCE, false, true), meta(OWNER, false, true), meta(OWNER, true)], 'CQ=='),
        otherInstructions: [], tipInstruction: null, addressesByLookupTableAddress: {},
      });
    },
    prepareTransaction: async (args) => { builds.push(args); return PREPARATION; },
  });

  // Buy: user pays 1_000_000 lamports total -> 5_000 fee + 995_000 swapped via Jupiter
  const buy = await capture.quote({ owner: OWNER, inputMint: INPUT, outputMint: BONK, amount: '1000000', slippageBps: 50 });
  assert.equal(calls[0].searchParams.get('amount'), '995000');
  assert.equal(calls[0].searchParams.get('platformFeeBps'), null);
  assert.equal(calls[0].searchParams.get('feeAccount'), null);
  assert.equal(calls[0].searchParams.get('maxBytes'), '1080');
  assert.equal(buy.inAmount, '1000000');
  assert.equal(buy.outAmount, '500000');
  assert.equal(buy.minOutAmount, '497500');
  assert.equal(buy.platformFeeBps, 50);
  assert.equal(buy.platformFeeMint, INPUT);
  assert.equal(buy.platformFeeAmount, '5000');
  assert.equal(buy.platformFeeDestination, TREASURY_VAULT);
  await capture.build({ owner: OWNER, quoteId: buy.quoteId });
  assert.deepEqual(builds[0].instructions.at(-1), nativeTransfer(TREASURY_VAULT, '5000'));

  // Sell: BONK -> SOL receives 1_000_000 gross / 995_000 min -> fee = floor(995_000 * 50 / 10_000) = 4_975 lamports
  const sell = await capture.quote({ owner: OWNER, inputMint: BONK, outputMint: INPUT, amount: '250000', slippageBps: 50 });
  assert.equal(calls[1].searchParams.get('amount'), '250000');
  assert.equal(sell.inAmount, '250000');
  assert.equal(sell.outAmount, '995025');
  assert.equal(sell.minOutAmount, '990025');
  assert.equal(sell.platformFeeBps, 50);
  assert.equal(sell.platformFeeMint, INPUT);
  assert.equal(sell.platformFeeAmount, '4975');
  assert.equal(sell.platformFeeDestination, TREASURY_VAULT);
  await capture.build({ owner: OWNER, quoteId: sell.quoteId });
  assert.deepEqual(builds[1].instructions.at(-1), nativeTransfer(TREASURY_VAULT, '4975'));

  // Dust SOL buy where 50 bps rounds to 0 lamports appends no zero-lamport transfer
  const dust = await capture.quote({ owner: OWNER, inputMint: INPUT, outputMint: BONK, amount: '100', slippageBps: 50 });
  assert.equal(dust.platformFeeAmount, '0');
  await capture.build({ owner: OWNER, quoteId: dust.quoteId });
  assert.notEqual(builds[2].instructions.at(-1).programId, SYSTEM);
});
