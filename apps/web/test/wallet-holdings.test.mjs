import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { fetchWalletMints, HOME_WALLET } from '../collector/wallet-holdings.js';

const SPL_TOKEN = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const TOKEN_2022 = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
const WRAPPED_SOL = 'So11111111111111111111111111111111111111112';
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const BONK = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const SKR = 'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3';
const CLOSED_MINT = '11111111111111111111111111111113';
const INVALID_MINT = 'z'.repeat(44);

function parsedAccount(program, mint, amount, decimals, { owner = HOME_WALLET, type = 'account', uiAmount = null } = {}) {
  return { account: { owner: program, data: { parsed: { type, info: {
    owner, mint, tokenAmount: { amount, decimals, uiAmount },
  } } } } };
}

function result(id, value) {
  return Response.json({ jsonrpc: '2.0', id, result: { context: { slot: 1 }, value } });
}

test('reads native SOL and deduplicates positive raw balances across both token programs', async () => {
  const endpoint = 'https://rpc.example.test';
  const requests = [];
  const fetchImpl = async (target, options) => {
    assert.equal(target, endpoint);
    assert.equal(options.method, 'POST');
    const request = JSON.parse(options.body);
    requests.push(request);
    if (request.method === 'getBalance') return result(request.id, 0);
    if (request.method === 'getMultipleAccounts') return result(request.id, [null, null]);
    if (request.params[1].programId === SPL_TOKEN) {
      return result(request.id, [
        parsedAccount(SPL_TOKEN, WRAPPED_SOL, '1', 9, { uiAmount: 0 }),
        parsedAccount(SPL_TOKEN, WRAPPED_SOL, '1', 9, { uiAmount: 0 }),
        parsedAccount(SPL_TOKEN, USDC, '0', 6, { uiAmount: 1 }),
      ]);
    }
    return result(request.id, [parsedAccount(TOKEN_2022, BONK, '18446744073709551615', 5)]);
  };

  const wallet = await fetchWalletMints(HOME_WALLET, { endpoint, fetchImpl });
  assert.deepEqual(requests.map(({ method, params }) => [method, ...params]), [
    ['getBalance', HOME_WALLET, { commitment: 'finalized' }],
    ['getTokenAccountsByOwner', HOME_WALLET, { programId: SPL_TOKEN }, { commitment: 'finalized', encoding: 'jsonParsed' }],
    ['getTokenAccountsByOwner', HOME_WALLET, { programId: TOKEN_2022 }, { commitment: 'finalized', encoding: 'jsonParsed' }],
    ['getMultipleAccounts', [WRAPPED_SOL, BONK], {
      commitment: 'finalized', encoding: 'base64', dataSlice: { offset: 0, length: 166 },
    }],
  ]);
  assert.equal(wallet.nativeSol, false);
  assert.deepEqual(wallet.mints, [BONK, WRAPPED_SOL]);
  assert.deepEqual(wallet.zeroMints, [USDC]);
  assert.deepEqual(wallet.holdings, {
    [WRAPPED_SOL]: { amountRaw: '2', decimals: 9 },
    [BONK]: { amountRaw: '18446744073709551615', decimals: 5 },
  });
  assert.equal(new Date(wallet.checkedAt).toISOString(), wallet.checkedAt);
});

test('direct RPC distinguishes confirmed zero, raw dust, and absent or invalid accounts', async () => {
  const supplyRequests = [];
  const rows = new Map([
    [SPL_TOKEN, [
      parsedAccount(SPL_TOKEN, BONK, '0', 255),
      parsedAccount(SPL_TOKEN, BONK, '1', 255),
      parsedAccount(SPL_TOKEN, SKR, '0', 6),
      parsedAccount(SPL_TOKEN, WRAPPED_SOL, '0', 9),
      parsedAccount(SPL_TOKEN, WRAPPED_SOL, '0', 9, { owner: CLOSED_MINT }),
      parsedAccount(SPL_TOKEN, INVALID_MINT, '0', 6),
    ]],
    [TOKEN_2022, [parsedAccount(TOKEN_2022, USDC, '0', 6)]],
  ]);
  const fetchImpl = async (_endpoint, { body }) => {
    const { method, id, params } = JSON.parse(body);
    if (method === 'getBalance') return result(id, 0);
    if (method === 'getMultipleAccounts') {
      supplyRequests.push(params[0]);
      return result(id, [null]);
    }
    return result(id, rows.get(params[1].programId));
  };
  const wallet = await fetchWalletMints(HOME_WALLET, { fetchImpl });
  assert.equal(wallet.nativeSol, false);
  assert.deepEqual(wallet.mints, [BONK]);
  assert.deepEqual(wallet.zeroMints, [USDC]);
  assert.deepEqual(wallet.unverifiedMints, [WRAPPED_SOL]);
  assert.deepEqual(wallet.holdings, { [BONK]: { amountRaw: '1', decimals: 255 } });
  assert.deepEqual(supplyRequests, [[BONK]]);
});

test('direct RPC requires the wallet owner, token program, parsed type and decimals to confirm zero', async () => {
  const fetchImpl = async (_endpoint, { body }) => {
    const { method, id, params } = JSON.parse(body);
    if (method === 'getBalance') return result(id, 0);
    return result(id, params[1].programId === SPL_TOKEN ? [
      parsedAccount(TOKEN_2022, WRAPPED_SOL, '0', 9),
      parsedAccount(SPL_TOKEN, USDC, '0', 6, { type: 'mint' }),
      parsedAccount(SPL_TOKEN, BONK, '0', 256),
      parsedAccount(SPL_TOKEN, BONK, '0', 5),
    ] : []);
  };
  const wallet = await fetchWalletMints(HOME_WALLET, { fetchImpl });
  assert.deepEqual(wallet.zeroMints, []);
  assert.deepEqual(wallet.unverifiedMints, [WRAPPED_SOL, USDC, BONK].sort());
});

test('positive native SOL works with no token accounts', async () => {
  const fetchImpl = async (_endpoint, { body }) => {
    const { method, id } = JSON.parse(body);
    return result(id, method === 'getBalance' ? 1 : []);
  };
  const wallet = await fetchWalletMints(HOME_WALLET, { fetchImpl });
  assert.equal(wallet.nativeSol, true);
  assert.deepEqual(wallet.mints, []);
  assert.deepEqual(wallet.zeroMints, []);
  assert.equal(wallet.unverifiedMints, undefined);
  assert.deepEqual(wallet.holdings, { solana: { amountRaw: '1', decimals: 9 } });
});

test('direct RPC does not report positive mints from unverified accounts or inconsistent aggregates', async () => {
  const methods = [];
  const fetchImpl = async (_endpoint, { body }) => {
    const { method, id, params } = JSON.parse(body);
    methods.push(method);
    if (method === 'getBalance') return result(id, 0);
    if (method === 'getMultipleAccounts') return result(id, []);
    return result(id, params[1].programId === SPL_TOKEN ? [
      parsedAccount(SPL_TOKEN, WRAPPED_SOL, '1', 9, { owner: CLOSED_MINT }),
      parsedAccount(SPL_TOKEN, USDC, '2', 6, { type: 'mint' }),
      parsedAccount(SPL_TOKEN, BONK, '3', 5),
      parsedAccount(SPL_TOKEN, BONK, '4', 6),
      parsedAccount(SPL_TOKEN, SKR, '5', 6, { owner: CLOSED_MINT }),
      parsedAccount(TOKEN_2022, CLOSED_MINT, '6', 5),
      parsedAccount(SPL_TOKEN, INVALID_MINT, '7', 5),
    ] : []);
  };
  const wallet = await fetchWalletMints(HOME_WALLET, { fetchImpl });
  assert.deepEqual(wallet.mints, []);
  assert.deepEqual(wallet.zeroMints, []);
  assert.deepEqual(wallet.unverifiedMints, [WRAPPED_SOL, USDC, BONK, CLOSED_MINT].sort());
  assert.deepEqual(wallet.holdings, {});
  assert.deepEqual(methods, ['getBalance', 'getTokenAccountsByOwner', 'getTokenAccountsByOwner']);
});

test('direct RPC enriches exact holdings and leaves SKR amount unknown', async () => {
  const mintAccount = (owner, size, decimals, amount) => {
    const bytes = Buffer.alloc(size);
    bytes.writeBigUInt64LE(amount, 36);
    bytes[44] = decimals;
    bytes[45] = 1;
    if (size === 166) bytes[165] = 1;
    return { owner, executable: false, data: [bytes.toString('base64'), 'base64'] };
  };
  const fetchImpl = async (_endpoint, { body }) => {
    const { method, id, params } = JSON.parse(body);
    if (method === 'getBalance') return result(id, 27);
    if (method === 'getSupply') {
      assert.deepEqual(params, [{ commitment: 'finalized', excludeNonCirculatingAccountsList: true }]);
      return new Response(`{"jsonrpc":"2.0","id":${id},"result":{"value":{"total":605000000000000123}}}`);
    }
    if (method === 'getMultipleAccounts') {
      assert.deepEqual(params, [[BONK, USDC], { commitment: 'finalized', encoding: 'base64', dataSlice: { offset: 0, length: 166 } }]);
      return result(id, [mintAccount(SPL_TOKEN, 82, 5, 80000000000000001n), mintAccount(TOKEN_2022, 166, 6, 20n)]);
    }
    return result(id, params[1].programId === SPL_TOKEN ? [
      parsedAccount(SPL_TOKEN, BONK, '9007199254740993', 5), parsedAccount(SPL_TOKEN, BONK, '10', 5),
      parsedAccount(SPL_TOKEN, SKR, '1', 6),
    ] : [parsedAccount(TOKEN_2022, USDC, '2', 6)]);
  };
  const wallet = await fetchWalletMints(HOME_WALLET, { fetchImpl });
  assert.deepEqual(wallet.mints, [BONK, USDC, SKR].sort());
  assert.deepEqual(wallet.holdings, {
    solana: { amountRaw: '27', decimals: 9, totalSupplyRaw: '605000000000000123' },
    [BONK]: { amountRaw: '9007199254741003', decimals: 5, totalSupplyRaw: '80000000000000001' },
    [USDC]: { amountRaw: '2', decimals: 6, totalSupplyRaw: '20' },
  });
});

test('supply timeouts still return direct wallet quantities and abort pending enrichment', async () => {
  let supplySignal;
  const fetchImpl = async (_endpoint, { body, signal }) => {
    const { method, id } = JSON.parse(body);
    if (method === 'getSupply') {
      supplySignal = signal;
      return new Promise(() => {});
    }
    return result(id, method === 'getBalance' ? 4 : []);
  };
  const wallet = await fetchWalletMints(HOME_WALLET, { fetchImpl, timeoutMs: 20 });
  assert.deepEqual(wallet.holdings, { solana: { amountRaw: '4', decimals: 9 } });
  assert.equal(supplySignal.aborted, true);
});

test('fails the whole lookup when a token program call fails or returns unparsed data', async (t) => {
  const cases = [
    ['HTTP error', () => new Response('', { status: 429 }), /HTTP 429/],
    ['RPC error', (id) => Response.json({ jsonrpc: '2.0', id, error: { code: -32601 } }), /RPC error/],
    ['wrong response ID', (id) => result(id - 1, []), /invalid RPC result/],
    ['invalid JSON', () => new Response(''), /invalid JSON/],
    ['invalid list', (id) => result(id, {}), /invalid token account list/],
    ['unparsed data', (id) => result(id, [{ account: { data: ['aBc', 'base64'] } }]), /invalid token account/],
  ];
  for (const [label, failure, error] of cases) {
    await t.test(label, async () => {
      const fetchImpl = async (_endpoint, { body }) => {
        const { method, id, params } = JSON.parse(body);
        if (params[1].programId === TOKEN_2022) return failure(id);
        return result(id, method === 'getBalance' ? 1 : [parsedAccount(SPL_TOKEN, USDC, '2', 6)]);
      };
      await assert.rejects(fetchWalletMints(HOME_WALLET, { fetchImpl }), error);
    });
  }
});

test('the deadline aborts every request even when fetch does not settle', async () => {
  const signals = [];
  const fetchImpl = (_endpoint, { signal }) => {
    signals.push(signal);
    return new Promise(() => {});
  };
  await assert.rejects(fetchWalletMints(HOME_WALLET, { fetchImpl, timeoutMs: 5 }), /timed out/);
  assert.equal(signals.length, 3);
  assert.ok(signals.every((signal) => signal.aborted));
});
