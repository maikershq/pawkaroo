import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';
import { HOME_WALLET } from '../../web/collector/wallet-holdings.js';
import { addressOf, base58Decode, base58Encode } from '../../../packages/core/src/tx.js';
import { createApp } from '../src/server.mjs';
import { SKR_MINT } from '../src/skr-staking.mjs';
import { createParkWalletReader, readParkHoldings } from '../src/wallet-routes.mjs';

const OWNER = '11111111111111111111111111111112';
const SECOND_OWNER = '11111111111111111111111111111113';
const SOL = 'So11111111111111111111111111111111111111112';
const BONK = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const TOKEN = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const TOKEN_2022 = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
const MOBILE = 'https://localhost';
const PRODUCTION = 'https://zoofolio.maikers.com';
const BRAND = 'https://app.pawkaroo.com';
const CHECKED_AT = '2026-12-12T08:00:00Z';

function parsedToken(owner, mint, { pubkey = SECOND_OWNER, program = TOKEN, amount = '1', decimals = 6 } = {}) {
  return {
    pubkey,
    account: {
      executable: false, lamports: 2_039_280, rentEpoch: 0, owner: program,
      data: { program: 'spl-token', space: 165, parsed: { type: 'account', info: {
        owner, mint, tokenAmount: { amount, decimals },
      } } },
    },
  };
}

async function start(t, options = {}) {
  const server = createApp(options);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const origin = `http://127.0.0.1:${server.address().port}`;
  return Object.assign((path, options) => fetch(`${origin}${path}`, options), { origin, server });
}

function post(payload, origin = MOBILE) {
  return { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(payload) };
}

test('park owners use isolated snapshots and observe only validated mainnet mints', async (t) => {
  const seen = [];
  const reads = [];
  const request = await start(t, {
    readHoldings: async (owner) => {
      reads.push(owner);
      return {
        nativeSol: owner === HOME_WALLET, checkedAt: CHECKED_AT,
        mints: owner === OWNER ? [BONK, 'z'.repeat(44)] : [USDC],
        ...(owner === OWNER ? {
          zeroMints: [SOL, SOL, BONK, HOME_WALLET, 'z'.repeat(44)],
          unverifiedMints: [HOME_WALLET, HOME_WALLET, BONK, SKR_MINT, 'z'.repeat(44)],
        } : {}),
      };
    },
    discoveries: {
      async observe(mints, time) { seen.push([mints, time]); },
      metadata: (mints) => mints.includes(BONK) ? { [BONK]: { name: 'Bonk' } } : {},
      async get() { return null; },
      close() {},
    },
  });
  for (const query of ['owner=', `owner=${OWNER}%0A`, `owner=${'z'.repeat(44)}`, `owner=${OWNER}&owner=${SECOND_OWNER}`]) {
    assert.equal((await request(`/api/park-wallet?${query}`)).status, 400);
  }
  assert.equal(reads.length, 0);

  const [first, repeated, home, second] = await Promise.all([
    request(`/api/park-wallet?owner=${OWNER}`, { headers: { origin: MOBILE } }),
    request(`/api/park-wallet?owner=${OWNER}`),
    request('/api/park-wallet'),
    request(`/api/park-wallet?owner=${SECOND_OWNER}`),
  ]);
  assert.deepEqual([first.status, repeated.status, home.status, second.status], [200, 200, 200, 200]);
  assert.equal(first.headers.get('access-control-allow-origin'), MOBILE);
  assert.deepEqual(await first.json(), {
    owner: OWNER, nativeSol: false, mints: [BONK], zeroMints: [SOL], unverifiedMints: [HOME_WALLET],
    checkedAt: CHECKED_AT, metadata: { [BONK]: { name: 'Bonk' } },
  });
  assert.equal((await repeated.json()).owner, OWNER);
  assert.equal((await home.json()).owner, HOME_WALLET);
  assert.equal((await second.json()).owner, SECOND_OWNER);
  assert.deepEqual(reads.sort(), [OWNER, SECOND_OWNER, HOME_WALLET].sort());
  assert.ok(seen.some(([mints, time]) => mints.length === 1 && mints[0] === BONK && time === CHECKED_AT));
  assert.ok(seen.every(([mints]) => !mints.includes(SOL) && !mints.includes(HOME_WALLET)));
});

test('default Home and connected scans verify mainnet before reading and registering holdings', async (t) => {
  let genesis = 'different-cluster';
  const methods = [];
  const rpc = createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const call = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    methods.push(call.method);
    const [owner, filter] = call.params ?? [];
    const value = call.method === 'getBalance' ? 1000 : call.method === 'getSupply' ? { total: '605000000000000123' }
      : filter?.programId === TOKEN ? [parsedToken(owner, BONK, { decimals: 5 })] : [];
    const result = call.method === 'getGenesisHash' ? genesis : { context: { slot: 1 }, value };
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ jsonrpc: '2.0', id: call.id, result }));
  });
  await new Promise((resolve) => rpc.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => rpc.close(resolve)));
  const previous = process.env.ZOO_MAINNET_RPC_URL;
  process.env.ZOO_MAINNET_RPC_URL = `http://127.0.0.1:${rpc.address().port}`;
  t.after(() => {
    if (previous === undefined) delete process.env.ZOO_MAINNET_RPC_URL;
    else process.env.ZOO_MAINNET_RPC_URL = previous;
  });
  const request = await start(t);
  const path = `/api/park-wallet?owner=${OWNER}`;
  assert.equal((await request('/api/park-wallet')).status, 503);
  assert.equal((await request(path)).status, 503);
  assert.deepEqual(methods, ['getGenesisHash', 'getGenesisHash']);
  genesis = '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d';
  const [home, connected] = await Promise.all([request('/api/park-wallet'), request(path)]);
  assert.deepEqual([home.status, connected.status], [200, 200]);
  assert.equal((await home.json()).owner, HOME_WALLET);
  const live = await connected.json();
  assert.equal(live.nativeSol, true);
  assert.deepEqual(live.mints, [BONK]);
  assert.equal(live.stakingStatus, 'unavailable');
  assert.deepEqual(live.holdings, {
    solana: { amountRaw: '1000', decimals: 9, totalSupplyRaw: '605000000000000123' },
    [BONK]: { amountRaw: '1', decimals: 5 },
  });
  assert.deepEqual(methods.slice(2).sort(), [
    'getBalance', 'getBalance', 'getGenesisHash', ...Array(2).fill('getMultipleAccounts'),
    'getProgramAccounts', 'getSupply', 'getSupply', ...Array(4).fill('getTokenAccountsByOwner'),
  ]);
});

test('park discovers one SKR mint for liquid, active, cooling, or withdrawable principal', async (t) => {
  const empty = { walletRaw: '0', activeRaw: '0', coolingRaw: '0', withdrawableRaw: '0' };
  let position = empty;
  let positionReads = 0;
  let liquidMints = [];
  const connection = {
    getBalance: async () => 0,
    getParsedTokenAccountsByOwner: async (owner, { programId }) => ({
      value: programId === TOKEN ? liquidMints.map((mint) => parsedToken(owner, mint)) : [],
    }),
  };
  const request = await start(t, {
    readHoldings: (owner, flags) => readParkHoldings(owner, flags, {
      loadRpc: async () => ({ connection, publicKey: (value) => value }),
      readSkr: async (input) => {
        assert.deepEqual(input, { owner: OWNER, connection });
        positionReads++;
        if (!position) throw new Error('RPC position unavailable.');
        return position;
      },
    }),
  });
  const read = async () => {
    const response = await request(`/api/park-wallet?owner=${OWNER}&fresh=1`);
    assert.equal(response.status, 200);
    return response.json();
  };
  for (const phase of Object.keys(empty)) {
    position = { ...empty, [phase]: '1' };
    const holdings = await read();
    assert.deepEqual(holdings.mints, [SKR_MINT]);
    assert.deepEqual(holdings.zeroMints, []);
    assert.equal(holdings.nativeSol, false);
    assert.equal(holdings.stakingStatus, 'complete');
    assert.deepEqual(holdings.holdings[SKR_MINT], { amountRaw: '1', decimals: 6 });
  }
  position = empty;
  liquidMints = [SKR_MINT, SKR_MINT];
  const liquid = await read();
  assert.deepEqual(liquid.mints, [SKR_MINT]);
  assert.deepEqual(liquid.holdings[SKR_MINT], { amountRaw: '2', decimals: 6 });
  assert.equal(positionReads, 5);
  liquidMints = [BONK, SKR_MINT];
  position = null;
  const partial = await read();
  assert.deepEqual(partial.mints, [BONK, SKR_MINT]);
  assert.deepEqual(partial.zeroMints, []);
  assert.equal(partial.stakingStatus, 'unavailable');
  assert.deepEqual(partial.holdings, { [BONK]: { amountRaw: '1', decimals: 6 } });
  liquidMints = [];
  position = empty;
  const confirmedEmpty = await read();
  assert.deepEqual(confirmedEmpty.mints, []);
  assert.deepEqual(confirmedEmpty.zeroMints, []);
  assert.equal(confirmedEmpty.stakingStatus, 'complete');
});

test('park confirms observed zero across both programs and excludes absent, malformed and positive balances', async () => {
  const supplyRequests = [];
  const rows = new Map([
    [TOKEN, [
      parsedToken(OWNER, BONK, { amount: '0', decimals: 255 }),
      parsedToken(OWNER, BONK, { amount: '1', decimals: 255 }),
      parsedToken(OWNER, SOL, { amount: '0', decimals: 9 }),
      parsedToken(OWNER, SECOND_OWNER, { amount: '1', decimals: 5 }),
      parsedToken(OWNER, SECOND_OWNER, { amount: '2', decimals: 6 }),
    ]],
    [TOKEN_2022, [parsedToken(OWNER, USDC, { program: TOKEN_2022, amount: '0' })]],
  ]);
  const connection = {
    getBalance: async () => 0,
    getParsedTokenAccountsByOwner: async (_, { programId }) => ({ value: rows.get(programId) }),
    getMultipleAccountsInfo: async (keys) => {
      supplyRequests.push(keys);
      return [null];
    },
  };
  const read = () => readParkHoldings(OWNER, { fresh: true }, {
    loadRpc: async () => ({ connection, publicKey: (value) => value }),
    readSkr: async () => { throw new Error('stake lookup unavailable'); },
  });
  const wallet = await read();
  assert.equal(wallet.nativeSol, false);
  assert.deepEqual(wallet.mints, [BONK]);
  assert.deepEqual(wallet.zeroMints, [USDC, SOL].sort());
  assert.deepEqual(wallet.unverifiedMints, [SECOND_OWNER]);
  assert.deepEqual(wallet.holdings, { [BONK]: { amountRaw: '1', decimals: 255 } });
  assert.deepEqual(supplyRequests, [[BONK]]);
  rows.get(TOKEN_2022).push(parsedToken(SECOND_OWNER, USDC, { program: TOKEN_2022, amount: '1' }));
  await assert.rejects(read(), /Invalid RPC token account/);
});

test('park zero for SKR requires an observed account and a complete liquid and staking reconciliation', async () => {
  const associatedTokenProgram = 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL';
  const skrAta = addressOf([base58Decode(OWNER), base58Decode(TOKEN), base58Decode(SKR_MINT)], associatedTokenProgram);
  const empty = { walletRaw: '0', activeRaw: '0', coolingRaw: '0', withdrawableRaw: '0' };
  let position = empty;
  let rows = [parsedToken(OWNER, SKR_MINT, { pubkey: skrAta, amount: '0' })];
  const connection = {
    getBalance: async () => 0,
    getParsedTokenAccountsByOwner: async (_, { programId }) => ({ value: programId === TOKEN ? rows : [] }),
  };
  const read = () => readParkHoldings(OWNER, { fresh: true }, {
    loadRpc: async () => ({ connection, publicKey: (value) => value }), readSkr: async () => position,
  });
  const confirmed = await read();
  assert.deepEqual(confirmed.mints, []);
  assert.deepEqual(confirmed.zeroMints, [SKR_MINT]);
  assert.deepEqual(confirmed.holdings, {});
  position = { ...empty, activeRaw: '1' };
  const staked = await read();
  assert.deepEqual(staked.mints, [SKR_MINT]);
  assert.deepEqual(staked.zeroMints, []);
  assert.deepEqual(staked.holdings[SKR_MINT], { amountRaw: '1', decimals: 6 });
  position = null;
  const unknown = await read();
  assert.deepEqual(unknown.mints, []);
  assert.deepEqual(unknown.zeroMints, []);
  assert.equal(unknown.stakingStatus, 'unavailable');
  position = empty;
  rows = [parsedToken(OWNER, SKR_MINT, { pubkey: skrAta, amount: '1', decimals: 7 })];
  const ambiguous = await read();
  assert.deepEqual(ambiguous.mints, []);
  assert.deepEqual(ambiguous.zeroMints, []);
  assert.equal(ambiguous.unverifiedMints, undefined);
  assert.equal(ambiguous.stakingStatus, 'unavailable');
  rows = [parsedToken(OWNER, SKR_MINT, { pubkey: skrAta, amount: '1' })];
  const inconsistent = await read();
  assert.deepEqual(inconsistent.mints, [SKR_MINT]);
  assert.deepEqual(inconsistent.zeroMints, []);
  rows = [];
  const closed = await read();
  assert.deepEqual(closed.mints, []);
  assert.deepEqual(closed.zeroMints, []);
});

test('park sums large raw amounts, replaces SKR ATA balance, and validates sliced SPL and Token-2022 supply', async () => {
  const associatedTokenProgram = 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL';
  const skrAta = addressOf([base58Decode(OWNER), base58Decode(TOKEN), base58Decode(SKR_MINT)], associatedTokenProgram);
  const rows = new Map([
    [TOKEN, [parsedToken(OWNER, BONK, { amount: '9007199254740993', decimals: 5 }),
      parsedToken(OWNER, BONK, { amount: '31', decimals: 5 }), parsedToken(OWNER, SOL, { amount: '2', decimals: 9 }),
      parsedToken(OWNER, SKR_MINT, { amount: '800', pubkey: skrAta }), parsedToken(OWNER, SKR_MINT, { amount: '70' })]],
    [TOKEN_2022, [parsedToken(OWNER, USDC, { program: TOKEN_2022, amount: '2', decimals: 6 })]],
  ]);
  let mintReads = 0;
  const mintAccount = (program, decimals, supply, size = 82) => {
    const data = Buffer.alloc(size);
    data.writeBigUInt64LE(supply, 36);
    data[44] = decimals;
    data[45] = 1;
    if (size === 166) data[165] = 1;
    return { executable: false, owner: program, data };
  };
  const connection = {
    getBalance: async () => 37,
    getParsedTokenAccountsByOwner: async (_, { programId }) => ({ value: rows.get(programId) }),
    async getMultipleAccountsInfo(mints, config) {
      mintReads++;
      if (mintReads > 1) throw new Error('supply RPC unavailable');
      assert.deepEqual(config, { commitment: 'confirmed', dataSlice: { offset: 0, length: 166 } });
      assert.deepEqual([...mints].sort(), [BONK, SKR_MINT, SOL, USDC].sort());
      return mints.map((mint) => ({
        [BONK]: mintAccount(TOKEN, 5, 18446744073709551615n),
        [USDC]: mintAccount(TOKEN_2022, 6, 40n, 166),
        [SKR_MINT]: mintAccount(TOKEN_2022, 6, 1000n, 166),
        [SOL]: mintAccount(TOKEN, 9, 0n),
      })[mint]);
    },
  };
  const read = () => readParkHoldings(OWNER, { fresh: true }, {
    loadRpc: async () => ({ connection, publicKey: (value) => value }),
    readSkr: async () => ({ walletRaw: '90', activeRaw: '5', coolingRaw: '13', withdrawableRaw: '22' }),
  });
  const first = await read();
  assert.deepEqual(first.holdings, {
    solana: { amountRaw: '37', decimals: 9 },
    [BONK]: { amountRaw: '9007199254741024', decimals: 5, totalSupplyRaw: '18446744073709551615' },
    [SKR_MINT]: { amountRaw: '200', decimals: 6 },
    [SOL]: { amountRaw: '2', decimals: 9 },
    [USDC]: { amountRaw: '2', decimals: 6, totalSupplyRaw: '40' },
  });
  const unavailable = await read();
  assert.equal(unavailable.holdings[BONK].amountRaw, first.holdings[BONK].amountRaw);
  assert.equal(unavailable.holdings[BONK].totalSupplyRaw, undefined);
  assert.deepEqual(unavailable.mints, first.mints);
});

test('park caps supply lookups without dropping exact amounts for the rest of the wallet', async () => {
  const mints = Array.from({ length: 80 }, (_, index) => base58Encode(Uint8Array.from({ length: 32 }, () => index + 1)));
  let lookedUp = [];
  const connection = {
    getBalance: async () => 0,
    getParsedTokenAccountsByOwner: async (_, { programId }) => ({
      value: programId === TOKEN ? mints.map((mint) => parsedToken(OWNER, mint)) : [],
    }),
    getMultipleAccountsInfo: async (keys) => {
      lookedUp = keys;
      return keys.map(() => null);
    },
  };
  const wallet = await readParkHoldings(OWNER, { fresh: true }, {
    loadRpc: async () => ({ connection, publicKey: (value) => value }),
    readSkr: async () => { throw new Error('staking unavailable'); },
  });
  assert.equal(lookedUp.length, 64);
  assert.equal(Object.keys(wallet.holdings).length, mints.length);
  assert.equal(wallet.holdings[mints.at(-1)].amountRaw, '1');
});

test('partial staking data retries quickly and keeps only recently confirmed SKR during an outage', async () => {
  let now = 0;
  let reads = 0;
  let current = { mints: [SKR_MINT], zeroMints: [], stakingStatus: 'complete' };
  const readWallet = createParkWalletReader({
    now: () => now,
    readHoldings: async () => {
      reads++;
      return { ...current, nativeSol: false, checkedAt: CHECKED_AT };
    },
    discoveries: { observe: async () => {} },
  });
  const confirmed = await readWallet(OWNER);
  assert.deepEqual(confirmed.mints, [SKR_MINT]);
  assert.equal(confirmed.carriedMints, undefined);
  current = { mints: [], zeroMints: [SKR_MINT], stakingStatus: 'unavailable' };
  now += 5001;
  const partial = await readWallet(OWNER);
  assert.deepEqual(partial.mints, [SKR_MINT]);
  assert.deepEqual(partial.zeroMints, []);
  assert.deepEqual(partial.carriedMints, [SKR_MINT]);
  assert.equal(partial.stakingStatus, 'unavailable');
  assert.equal(await readWallet(OWNER), partial);
  assert.equal(reads, 2);
  now += 1000;
  current = { ...current, mints: [SKR_MINT], zeroMints: [] };
  const liquid = await readWallet(OWNER);
  assert.deepEqual(liquid.mints, [SKR_MINT]);
  assert.equal(liquid.carriedMints, undefined);
  assert.equal(reads, 3);
  now = 60_001;
  current = { ...current, mints: [] };
  const unknown = await readWallet(OWNER);
  assert.deepEqual(unknown.mints, []);
  assert.deepEqual(unknown.zeroMints, []);
  assert.equal(unknown.carriedMints, undefined);
  assert.equal(unknown.stakingStatus, 'unavailable');
});

test('SKR routes enforce origin, wallet budget and action-specific inputs before providers', async (t) => {
  const position = { mint: SKR_MINT, walletRaw: '1000', activeRaw: '1', coolingRaw: '0', withdrawableRaw: '0' };
  const calls = [];
  const request = await start(t, { wallet: {
    perClient: 6,
    readSkr: async (input) => { calls.push(input); return position; },
    buildSkr: async (input) => { calls.push(input); return { transaction: 'unsigned', action: input.action }; },
  } });
  const read = `/api/wallet/skr/position?owner=${OWNER}`;
  const build = '/api/wallet/skr/build';
  assert.equal((await request(read, { headers: { origin: 'https://example.test' } })).status, 403);
  const positionReply = await request(read, { headers: { origin: PRODUCTION } });
  assert.equal(positionReply.headers.get('access-control-allow-origin'), PRODUCTION);
  assert.deepEqual(await positionReply.json(), position);
  assert.equal((await request(`${read}&owner=${OWNER}`)).status, 400);
  assert.equal((await request(build, post({ owner: OWNER, guardian: SECOND_OWNER, action: 'withdraw', amountRaw: '1' }))).status, 400);
  assert.equal((await request(build, post({ owner: OWNER, guardian: SECOND_OWNER, action: 'stake', amountRaw: '18446744073709551616' }))).status, 400);
  const staked = { owner: OWNER, guardian: SECOND_OWNER, action: 'stake', amountRaw: '100' };
  assert.deepEqual(await (await request(build, post(staked))).json(), { transaction: 'unsigned', action: 'stake' });
  const cancelled = { owner: OWNER, guardian: SECOND_OWNER, action: 'cancel' };
  assert.deepEqual(await (await request(build, post(cancelled))).json(), { transaction: 'unsigned', action: 'cancel' });
  assert.deepEqual(calls, [{ owner: OWNER }, staked, cancelled]);
  assert.equal((await request(read)).status, 429);
});

test('explicit wallet refresh bypasses cache, coalesces reads, and has a per-owner limit', async (t) => {
  const reads = new Map();
  let releaseRefresh;
  const refreshing = new Promise((resolve) => { releaseRefresh = resolve; });
  const request = await start(t, {
    readHoldings: async (owner) => {
      const count = (reads.get(owner) ?? 0) + 1;
      reads.set(owner, count);
      if (count === 2) await refreshing;
      return { nativeSol: true, mints: [], checkedAt: new Date(count * 1000).toISOString() };
    },
  });
  const path = '/api/park-wallet';
  const original = await (await request(path)).json();
  assert.deepEqual(await (await request(path)).json(), original);
  const fresh = `${path}?fresh=1`;
  let refreshRequests = 0;
  request.server.on('request', (incoming) => {
    if (incoming.url === fresh && ++refreshRequests === 2) releaseRefresh();
  });
  const [first, repeated] = await Promise.all([request(fresh), request(fresh)]);
  assert.equal(first.status, 200);
  const snapshot = await first.json();
  assert.notEqual(snapshot.checkedAt, original.checkedAt);
  assert.deepEqual(await repeated.json(), snapshot);
  assert.deepEqual(await (await request(path)).json(), snapshot);
  assert.equal(reads.get(HOME_WALLET), 2);

  for (let index = 0; index < 10; index++) assert.equal((await request(fresh)).status, 200);
  const limited = await request(`${fresh}&owner=${HOME_WALLET}`);
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get('retry-after')) > 0);
  assert.equal((await request(`${fresh}&owner=${OWNER}`)).status, 200);
  assert.equal((await request(`${fresh}&fresh=0`)).status, 400);
});

test('wallet POST accepts native, production, brand, and its own loopback origin', async (t) => {
  const request = await start(t, { wallet: { loadCapture: async () => ({ quote: async () => ({ quoteId: 'one' }) }) } });
  const path = '/api/wallet/capture/quote';
  for (const origin of [MOBILE, PRODUCTION, BRAND, request.origin]) {
    const response = await request(path, post({ owner: OWNER }, origin));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('access-control-allow-origin'), origin);
  }
  for (const origin of [
    'https://zoofolio.maikers.com.example.com', 'http://zoofolio.maikers.com',
    'https://app.pawkaroo.com.example.com', 'http://app.pawkaroo.com',
    request.origin.replace('127.0.0.1', 'localhost'), 'http://127.0.0.1:1',
  ]) {
    const options = post({ owner: OWNER }, origin);
    options.headers['x-forwarded-host'] = new URL(origin).host;
    const response = await request(path, options);
    assert.equal(response.status, 403);
    assert.equal(response.headers.get('access-control-allow-origin'), null);
  }
});

test('capture eligibility includes known fixtures and recorded discoveries', async (t) => {
  const reads = [];
  const request = await start(t, {
    readHoldings: async () => assert.fail('Capture eligibility must not start a wallet scan.'),
    discoveries: {
      async get(mint, options) {
        assert.deepEqual(options, { enrich: false });
        reads.push(mint);
        return mint === SECOND_OWNER ? { snapshot: { mint } } : null;
      },
      close() {},
    },
    wallet: {
      loadCapture: async ({ isCaptureMint }) => ({
        quote: async ({ outputMint }) => ({ eligible: await isCaptureMint(outputMint) }),
      }),
    },
  });
  for (const [outputMint, eligible] of [[BONK, true], [SECOND_OWNER, true], [OWNER, false]]) {
    const response = await request('/api/wallet/capture/quote', post({ owner: OWNER, outputMint }));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { eligible });
  }
  assert.deepEqual(reads, [SECOND_OWNER, OWNER]);
});

test('wallet routes enforce native CORS, known methods and bounded JSON', async (t) => {
  const calls = [];
  const quote = async (payload) => {
    calls.push(payload);
    if (payload.fail) throw Object.assign(new Error('No route'), { status: 422, fallbackUrl: 'https://jup.ag/swap' });
    return { quoteId: 'example' };
  };
  const request = await start(t, {
    wallet: {
      loadCapture: async () => ({ quote, build: async () => ({ transaction: 'unsigned' }) }),
      loadPools: async () => ({
        list: async (input) => ({ pools: [input] }),
        quote: async (input) => ({ quoteId: input.owner }),
        build: async () => ({ transaction: 'pool-unsigned' }),
      }),
    },
  });
  const path = '/api/wallet/capture/quote';
  const preflight = await request(path, {
    method: 'OPTIONS',
    headers: { origin: MOBILE, 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type' },
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), MOBILE);
  assert.match(preflight.headers.get('access-control-allow-methods'), /\bPOST\b/);
  assert.equal((await request(path, post({ owner: OWNER }, 'https://example.com'))).status, 403);
  assert.equal((await request(path)).status, 405);
  assert.equal((await request(path, post([OWNER]))).status, 400);
  assert.equal((await request(path, post({ owner: OWNER, pad: 'x'.repeat(8192) }))).status, 413);
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(3000));
      controller.enqueue(new Uint8Array(3000));
      controller.close();
    },
  });
  assert.equal((await request(path, { ...post({ owner: OWNER }), body: stream, duplex: 'half' })).status, 413);
  assert.equal((await request(path, {
    method: 'POST', headers: { origin: MOBILE, 'content-type': 'text/plain' }, body: '{}',
  })).status, 415);
  assert.equal((await request('/api/wallet/submit', post({ owner: OWNER }))).status, 404);
  assert.deepEqual(calls, []);

  const accepted = await request(path, post({ owner: OWNER, action: 'buy' }));
  assert.equal(accepted.status, 200);
  assert.equal(accepted.headers.get('access-control-allow-origin'), MOBILE);
  assert.deepEqual(await accepted.json(), { quoteId: 'example' });
  const failure = await request(path, post({ owner: OWNER, fail: true }));
  assert.equal(failure.status, 422);
  assert.deepEqual(await failure.json(), { error: 'No route', fallbackUrl: 'https://jup.ag/swap' });
  assert.deepEqual(await (await request('/api/wallet/capture/build', post({ owner: OWNER }))).json(), { transaction: 'unsigned' });
  assert.deepEqual(await (await request(`/api/wallet/pools?mint=${BONK}&owner=${OWNER}`)).json(), {
    pools: [{ mint: BONK, owner: OWNER }],
  });
  assert.deepEqual(await (await request('/api/wallet/pool/quote', post({ owner: OWNER }))).json(), { quoteId: OWNER });
  assert.deepEqual(await (await request('/api/wallet/pool/build', post({ owner: OWNER }))).json(), { transaction: 'pool-unsigned' });
});

test('balances aggregate exact SPL and Token-2022 amounts and look up decimals for zero balances', async (t) => {
  const mint = (owner, decimals) => ({ owner, data: { parsed: { type: 'mint', info: { decimals } } } });
  const token = (program, mint, amount, decimals) => ({
    account: { owner: program, data: { parsed: { type: 'account', info: {
      owner: OWNER, mint, tokenAmount: { amount, decimals },
    } } } },
  });
  let unavailable = false;
  const connection = {
    async getBalance(owner) {
      assert.equal(owner, OWNER);
      if (unavailable) throw new Error('RPC key should never appear in HTTP');
      return 750_000_000;
    },
    async getMultipleParsedAccounts(mints) {
      return { value: mints.map((address) => ({ [BONK]: mint(TOKEN, 5), [USDC]: mint(TOKEN_2022, 6), [SECOND_OWNER]: mint(TOKEN_2022, 9) })[address] ?? null) };
    },
    async getParsedTokenAccountsByOwner(owner, { programId }) {
      assert.equal(owner, OWNER);
      return { value: programId === TOKEN
        ? [token(TOKEN, BONK, '9007199254740993', 5), token(TOKEN, BONK, '10', 5)]
        : [token(TOKEN_2022, SECOND_OWNER, '6', 9)] };
    },
  };
  const request = await start(t, { wallet: { loadRpc: async () => ({ connection, publicKey: (value) => value }) } });
  const path = `/api/wallet/balances?owner=${OWNER}&mints=${[SOL, BONK, USDC, SECOND_OWNER].join(',')}`;
  const balances = await request(path);
  assert.equal(balances.status, 200);
  assert.deepEqual(await balances.json(), { balances: [
    { mint: SOL, amount: '750000000', decimals: 9 },
    { mint: BONK, amount: '9007199254741003', decimals: 5 },
    { mint: USDC, amount: '0', decimals: 6 },
    { mint: SECOND_OWNER, amount: '6', decimals: 9 },
  ] });
  assert.equal((await request(`/api/wallet/balances?owner=${OWNER}&mints=${HOME_WALLET}`)).status, 422);
  unavailable = true;
  const offline = await request(path);
  assert.equal(offline.status, 502);
  assert.doesNotMatch((await offline.json()).error, /RPC key/);
});

test('confirmation identifies pending, confirmed, finalized and failed without an RPC for malformed signatures', async (t) => {
  const signature = base58Encode(new Uint8Array(64).fill(17));
  let result = null;
  let reads = 0;
  const connection = {
    async getSignatureStatuses(input, options) {
      reads++;
      assert.deepEqual(input, [signature]);
      assert.deepEqual(options, { searchTransactionHistory: true });
      return { value: [result] };
    },
  };
  const request = await start(t, { wallet: { loadRpc: async () => ({ connection }) } });
  assert.equal((await request(`/api/wallet/confirmation?signature=${'z'.repeat(88)}`)).status, 400);
  assert.equal(reads, 0);
  for (const [status, details] of [
    ['pending', null],
    ['pending', { confirmationStatus: 'processed', err: null }],
    ['pending', { confirmationStatus: 'processed', err: { InstructionError: [0, 'Example'] } }],
    ['confirmed', { confirmationStatus: 'confirmed', err: null }],
    ['finalized', { confirmationStatus: 'finalized', err: null }],
    ['failed', { confirmationStatus: 'confirmed', err: { InstructionError: [0, 'Example'] } }],
  ]) {
    result = details;
    const response = await request(`/api/wallet/confirmation?signature=${signature}`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status });
  }
});

test('expiry needs finalized height and an independent negative historical lookup', async (t) => {
  const signature = base58Encode(new Uint8Array(64).fill(17));
  let height = 100;
  let transaction = null;
  let lookupError = false;
  let historicalReads = 0;
  const connection = {
    async getSignatureStatuses() { return { value: [null] }; },
    async getBlockHeight(commitment) {
      assert.equal(commitment, 'finalized');
      return height;
    },
    async getTransaction(address, config) {
      historicalReads++;
      assert.equal(address, signature);
      assert.deepEqual(config, { commitment: 'finalized', maxSupportedTransactionVersion: 0 });
      if (lookupError) throw new Error('RPC history offline');
      return transaction;
    },
  };
  const request = await start(t, { wallet: { loadRpc: async () => ({ connection }) } });
  const path = `/api/wallet/confirmation?signature=${signature}&lastValidBlockHeight=`;
  assert.equal((await request(`${path}1e2`)).status, 400);
  assert.deepEqual(await (await request(`${path}100`)).json(), { status: 'pending' });
  assert.equal(historicalReads, 0);

  height = 101;
  assert.deepEqual(await (await request(`${path}100`)).json(), { status: 'expired' });
  assert.equal(historicalReads, 1);
  transaction = { meta: { err: null } };
  assert.deepEqual(await (await request(`${path}100`)).json(), { status: 'finalized' });
  lookupError = true;
  assert.equal((await request(`${path}100`)).status, 502);
  height = 1000;
  lookupError = false;
  transaction = null;
  assert.deepEqual(await (await request(`${path}100`)).json(), { status: 'pending' });
});

test('wallet rate and in-flight limits reject extra work before accessing providers', async (t) => {
  let entered;
  let releaseProvider;
  let calls = 0;
  const started = new Promise((resolve) => { entered = resolve; });
  const blocking = new Promise((resolve) => { releaseProvider = resolve; });
  let now = 0;
  const request = await start(t, { wallet: {
    now: () => now, maxActive: 1, perClient: 2,
    loadCapture: async () => ({
      quote: async () => {
        calls++;
        entered();
        await blocking;
        return { quoteId: 'one' };
      },
    }),
  } });
  const path = '/api/wallet/capture/quote';
  const first = request(path, post({ owner: OWNER }));
  await started;
  try {
    assert.equal((await request(path, post({ owner: SECOND_OWNER }))).status, 429);
  } finally {
    releaseProvider();
  }
  assert.equal((await first).status, 200);
  assert.equal((await request(path, post({ owner: SECOND_OWNER }))).status, 200);
  assert.equal((await request(path, post({ owner: SECOND_OWNER }))).status, 429);
  assert.equal(calls, 2);
  now += 60_000;
  assert.equal((await request(path, post({ owner: OWNER }))).status, 200);
  assert.equal(calls, 3);
});
