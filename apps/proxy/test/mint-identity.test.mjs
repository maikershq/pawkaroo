import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { base58Decode } from '../../../packages/core/src/tx.js';
import { readMintIdentity } from '../src/mint-identity.mjs';

const MINT = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const OTHER_MINT = 'So11111111111111111111111111111111111111112';
const METADATA_PDA = 'FDZZbyY9XGpL3CNKUZxLk3wFTTQYL3TkDiDzqxrizcPN';
const METAPLEX = 'metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s';
const TOKEN = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const TOKEN_2022 = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
const MAINNET = '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d';
const RPC = 'https://trusted-rpc.example.test/';

const account = (owner, bytes, extra = {}) => ({ owner, executable: false, data: [bytes.toString('base64'), 'base64'], ...extra });

function mintData(size = 82) {
  const bytes = Buffer.alloc(size);
  bytes[45] = 1;
  if (size > 165) bytes[165] = 1;
  return bytes;
}

function field(value) {
  const bytes = Buffer.from(value);
  const length = Buffer.alloc(4);
  length.writeUInt32LE(bytes.length);
  return Buffer.concat([length, bytes]);
}

function extension(type, value) {
  const header = Buffer.alloc(4);
  header.writeUInt16LE(type);
  header.writeUInt16LE(value.length, 2);
  return Buffer.concat([header, value]);
}

function metaplex({ mint = MINT, name = ' River Float\0\0', symbol = 'RF\0\0' } = {}) {
  return Buffer.concat([
    Buffer.of(4), Buffer.alloc(32), base58Decode(mint), field(name), field(symbol),
    field('https://untrusted.example.test/metadata'), Buffer.alloc(5),
  ]);
}

function inline({ mint = MINT, pointer = MINT, name = ' Cloud   Moss ', symbol = 'CLD' } = {}) {
  const destination = Buffer.concat([Buffer.alloc(32), base58Decode(pointer)]);
  const metadata = Buffer.concat([
    Buffer.alloc(32), base58Decode(mint), field(name), field(symbol),
    field('https://untrusted.example.test/metadata'), Buffer.alloc(4),
  ]);
  return Buffer.concat([mintData(166), extension(3, Buffer.alloc(32)), extension(19, metadata), extension(18, destination)]);
}

function mockRpc({ genesis = MAINNET, result = {}, fail, calls = [] } = {}) {
  return async (url, options) => {
    assert.equal(String(url), RPC);
    assert.equal(options.redirect, 'error');
    assert.ok(options.signal instanceof AbortSignal);
    assert.equal(options.method, 'POST');
    const request = JSON.parse(options.body);
    calls.push(request);
    const value = request.method === 'getGenesisHash' ? genesis : result;
    return fail ? fail(request) : Response.json({ jsonrpc: '2.0', id: request.id, result: value });
  };
}

const read = (accounts, mint = MINT) => readMintIdentity(mint, { rpcUrl: RPC, fetchImpl: mockRpc({ result: { value: accounts } }) });

test('reads owned Token-2022 mint metadata with a matching self-pointer', async () => {
  const calls = [];
  const fetchImpl = mockRpc({ result: { value: [account(TOKEN_2022, inline()), account(METAPLEX, metaplex())] }, calls });
  assert.deepEqual(await readMintIdentity(MINT, { rpcUrl: RPC, fetchImpl }), {
    mint: MINT, name: 'Cloud Moss', symbol: 'CLD', source: 'spl-token-metadata',
  });
  assert.deepEqual(calls.map(({ method }) => method), ['getGenesisHash', 'getMultipleAccounts']);
  assert.deepEqual(calls[1].params, [[MINT, METADATA_PDA], {
    commitment: 'finalized', encoding: 'base64', dataSlice: { offset: 0, length: 16_384 },
  }]);
});

test('reads a matching Metaplex PDA and ignores the trailing URI bytes', async () => {
  const expected = { mint: MINT, name: 'River Float', symbol: 'RF', source: 'metaplex' };
  const metadata = account(METAPLEX, metaplex());
  assert.deepEqual(await read([account(TOKEN, mintData()), metadata]), expected);
  assert.deepEqual(await read([account(TOKEN_2022, inline({ pointer: OTHER_MINT })), metadata]), expected);
});

test('rejects metadata with mismatched owner, mint, pointer, or unsafe label', async () => {
  const classic = account(TOKEN, mintData());
  const validMeta = account(METAPLEX, metaplex());
  for (const pair of [
    [account(METAPLEX, mintData()), validMeta],
    [account(TOKEN, Buffer.alloc(82)), validMeta],
    [classic, account(TOKEN, metaplex())],
    [classic, account(METAPLEX, metaplex({ mint: OTHER_MINT }))],
    [classic, account(METAPLEX, metaplex({ symbol: 'x'.repeat(11) }))],
    [classic, account(METAPLEX, metaplex({ symbol: Buffer.of(255) }))],
    [classic, account(METAPLEX, metaplex().subarray(0, -6))],
    [classic, account(METAPLEX, metaplex(), { executable: true })],
    [account(TOKEN_2022, inline({ mint: OTHER_MINT })), null],
    [account(TOKEN_2022, inline({ pointer: OTHER_MINT })), null],
    [account(TOKEN_2022, inline({ name: 'Wrong\u202eorder' })), null],
    [account(TOKEN_2022, inline({ symbol: 'x'.repeat(17) })), null],
  ]) assert.equal(await read(pair), null);
});

test('stops before fetching metadata for malformed mint, HTTP endpoint, or wrong genesis', async () => {
  const calls = [];
  const fetchImpl = mockRpc({ genesis: 'wrong-network', calls });
  assert.equal(await readMintIdentity('1'.repeat(33), { rpcUrl: RPC, fetchImpl }), null);
  assert.equal(await readMintIdentity(MINT, { rpcUrl: 'http://rpc.example.test/', fetchImpl }), null);
  assert.equal(await readMintIdentity(MINT, { rpcUrl: RPC, fetchImpl }), null);
  assert.deepEqual(calls.map(({ method }) => method), ['getGenesisHash']);
});

test('missing accounts, expired requests, and unavailable or oversized RPC responses fail softly', async () => {
  assert.equal(await read([null, null]), null);
  const calls = [];
  const fetchImpl = mockRpc({ fail: () => new Response(null, { status: 429 }), calls });
  assert.equal(await readMintIdentity(MINT, { rpcUrl: RPC, fetchImpl, signal: AbortSignal.abort() }), null);
  assert.equal(calls.length, 0);
  assert.equal(await readMintIdentity(MINT, { rpcUrl: RPC, fetchImpl }), null);
  assert.equal(await readMintIdentity(MINT, {
    rpcUrl: RPC, fetchImpl: mockRpc({ fail: () => new Response(' '.repeat(48 * 1024 + 1)) }),
  }), null);
  assert.equal(await readMintIdentity(MINT, {
    rpcUrl: RPC, fetchImpl: async () => { throw new Error('RPC disconnected'); },
  }), null);
});
