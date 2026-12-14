import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {
  AddressLookupTableAccount,
  ComputeBudgetInstruction,
  ComputeBudgetProgram,
  PublicKey,
  TransactionMessage,
  VersionedTransaction,
} from '@solana/web3.js';
import { getMainnetConnection, prepareWalletTransaction } from '../src/wallet-transaction.mjs';
import { MEMO_PROGRAM_ID } from '../src/treasury-registry.ts';

const owner = '7ytz8nC61oANn6mtJG7ZaQZEieP4ZkqeeB6A7XzcNS1r';
const address = (byte) => new PublicKey(new Uint8Array(32).fill(byte));
const blockhash = address(2).toBase58();
const programId = address(3).toBase58();
const writable = address(4);
const table = new AddressLookupTableAccount({
  key: address(5),
  state: {
    deactivationSlot: 2n ** 64n - 1n,
    lastExtendedSlot: 1,
    lastExtendedSlotStartIndex: 0,
    addresses: [writable],
  },
});
const instruction = {
  programId,
  accounts: [
    { pubkey: owner, isSigner: true, isWritable: true },
    { pubkey: writable.toBase58(), isSigner: false, isWritable: true },
  ],
  data: 'AQI=',
};
const input = { owner, product: 'capture', instructions: [instruction], lookupTables: [table.key.toBase58()] };

function fakeConnection() {
  const simulations = [];
  const connection = {
    getGenesisHash: async () => '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d',
    getLatestBlockhashAndContext: async () => ({
      context: { slot: 30 }, value: { blockhash, lastValidBlockHeight: 200 },
    }),
    getAddressLookupTable: async (key) => ({ context: { slot: 29 }, value: key.equals(table.key) ? table : null }),
    simulateTransaction: async (transaction, config) => {
      simulations.push({ transaction, config });
      return {
        context: { slot: 31 },
        value: { err: null, unitsConsumed: 100_000, accounts: config.accounts && [null] },
      };
    },
    getFeeForMessage: async (message) => {
      assert.equal(message, simulations.at(-1).transaction.message);
      return { context: { slot: 32 }, value: 5_110 };
    },
    getBlockHeight: async () => 60,
  };
  return { connection, simulations };
}

function decode(transaction) {
  return TransactionMessage.decompile(transaction.message, { addressLookupTableAccounts: [table] });
}

test('prepares an unsigned v0 transaction, simulates the final message, and returns its fee and expiry', async () => {
  const { connection, simulations } = fakeConnection();
  const result = await prepareWalletTransaction(input, { connection });
  const transaction = VersionedTransaction.deserialize(Buffer.from(result.transaction, 'base64'));
  const [limit, price, action, memo] = decode(transaction).instructions;

  assert.equal(transaction.version, 0);
  assert.equal(transaction.message.staticAccountKeys[0].toBase58(), owner);
  assert.equal(transaction.message.addressTableLookups.length, 1);
  assert.deepEqual(transaction.signatures, [new Uint8Array(64)]);
  assert.equal(transaction.message.recentBlockhash, blockhash);
  assert.equal(result.lastValidBlockHeight, 200);
  assert.equal(result.networkFeeLamports, '5110');
  assert.equal(ComputeBudgetInstruction.decodeSetComputeUnitLimit(limit).units, 110_000);
  assert.equal(ComputeBudgetInstruction.decodeSetComputeUnitPrice(price).microLamports, 1_000n);
  assert.equal(action.programId.toBase58(), programId);
  assert.deepEqual(action.data, Buffer.from([1, 2]));
  assert.equal(memo.programId.toBase58(), MEMO_PROGRAM_ID);
  assert.match(memo.data.toString('utf8'), /^mk1:zoofolio:capture:[a-f0-9]{32}$/);
  assert.equal(simulations.length, 2);
  assert.equal(ComputeBudgetInstruction.decodeSetComputeUnitLimit(
    decode(simulations[0].transaction).instructions[0],
  ).units, 1_400_000);
  assert.equal(simulations[1].config.sigVerify, false);
  assert.equal(simulations[1].config.replaceRecentBlockhash, false);
  assert.deepEqual(simulations[1].transaction.serialize(), transaction.serialize());
});

test('caps the capture provider compute-unit price and reads requested accounts only in final simulation', async () => {
  const { connection, simulations } = fakeConnection();
  const suggestion = ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 100_000n });
  const price = { programId: suggestion.programId.toBase58(), accounts: [], data: suggestion.data.toString('base64') };
  const simulationAccounts = [writable.toBase58()];
  const result = await prepareWalletTransaction(
    { ...input, instructions: [price, instruction], simulationAccounts },
    { connection },
  );
  assert.equal(result.computeUnitPriceMicroLamports, 10_000);
  assert.deepEqual(simulations[1].config.accounts, { addresses: simulationAccounts, encoding: 'base64' });
  assert.deepEqual(result.simulationAccounts, [null]);
  assert.equal(result.simulationContextSlot, 31);
  assert.equal(simulations[0].config.accounts, undefined);
  assert.equal(decode(simulations[1].transaction).instructions.length, 4);
  await assert.rejects(
    prepareWalletTransaction({ ...input, product: 'breed', instructions: [price, instruction] }, { connection }),
    /compute budget/i,
  );
});

test('uses the SKR memo and fences transaction reads at the staking snapshot slot', async () => {
  const { connection, simulations } = fakeConnection();
  const reads = [];
  const blockhash = connection.getLatestBlockhashAndContext;
  connection.getLatestBlockhashAndContext = async (config) => {
    reads.push(config.minContextSlot);
    return blockhash();
  };
  connection.getBlockHeight = async (config) => {
    reads.push(config.minContextSlot);
    return 60;
  };
  const result = await prepareWalletTransaction({ ...input, product: 'skr', minContextSlot: 40 }, { connection });
  const transaction = VersionedTransaction.deserialize(Buffer.from(result.transaction, 'base64'));
  const memo = decode(transaction).instructions.at(-1);
  assert.equal(memo.programId.toBase58(), MEMO_PROGRAM_ID);
  assert.match(memo.data.toString('utf8'), /^mk1:zoofolio:skr:[a-f0-9]{32}$/);
  assert.deepEqual(reads, [40, 40]);
  assert.ok(simulations.every(({ config }) => config.minContextSlot === 40));
  await assert.rejects(prepareWalletTransaction({ ...input, product: 'skr', minContextSlot: -1 }, { connection }), /context slot/i);
});

test('rejects malformed or oversized instructions and foreign signers before simulation', async () => {
  const { connection, simulations } = fakeConnection();
  const prepare = (fields) => prepareWalletTransaction({ ...input, ...fields }, { connection });
  await assert.rejects(prepare({ owner: ` ${owner}` }), /wallet address/i);
  await assert.rejects(prepare({ instructions: [{ ...instruction, data: 'AQI' }] }), /base64/i);
  await assert.rejects(prepare({ instructions: [{
    ...instruction,
    accounts: [{ pubkey: writable.toBase58(), isSigner: true, isWritable: true }],
  }] }), /another signer/i);
  await assert.rejects(
    prepare({ instructions: [{ ...instruction, data: Buffer.alloc(1_100).toString('base64') }] }),
    /transaction is too large/i,
  );
  assert.equal(simulations.length, 0);
});

test('checks mainnet and fails clearly when an address lookup table is unavailable', async () => {
  const { connection } = fakeConnection();
  connection.getGenesisHash = async () => 'devnet';
  await assert.rejects(getMainnetConnection({ connection }), /RPC is not connected to Solana mainnet/i);
  await assert.rejects(prepareWalletTransaction(input, { connection }), /not connected/i);
  const { connection: mainnet } = fakeConnection();
  await assert.rejects(
    prepareWalletTransaction({ ...input, lookupTables: [address(6).toBase58()] }, { connection: mainnet }),
    /lookup table is unavailable/i,
  );
});

test('shares the configured RPC, rechecks on expiry or URL change and retries failed verification', async (t) => {
  const previous = process.env.ZOO_MAINNET_RPC_URL;
  let endpoint = 'https://rpc.example.test/wallet';
  process.env.ZOO_MAINNET_RPC_URL = endpoint;
  t.after(() => {
    if (previous === undefined) delete process.env.ZOO_MAINNET_RPC_URL;
    else process.env.ZOO_MAINNET_RPC_URL = previous;
  });
  let now = 0;
  t.mock.method(Date, 'now', () => now);
  let upstreamStatus = 200;
  const request = t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, endpoint);
    assert.ok(init.signal instanceof AbortSignal);
    assert.equal(init.signal.aborted, false);
    const { id, method } = JSON.parse(init.body);
    assert.equal(method, 'getGenesisHash');
    return new Response(JSON.stringify({
      jsonrpc: '2.0', id, result: '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d',
    }), { status: upstreamStatus });
  });
  const [first, concurrent] = await Promise.all([getMainnetConnection(), getMainnetConnection()]);
  assert.equal(first.rpcEndpoint, endpoint);
  assert.equal(concurrent, first);
  now += 29_999;
  assert.equal(await getMainnetConnection({ connection: first }), first);
  assert.equal(request.mock.callCount(), 1);
  now += 1;
  upstreamStatus = 503;
  await assert.rejects(getMainnetConnection(), {
    status: 503,
    message: 'Solana mainnet RPC is unavailable. Try again shortly.',
  });
  upstreamStatus = 429;
  await assert.rejects(getMainnetConnection(), { status: 429, message: /rate limit/i });
  assert.equal(request.mock.callCount(), 3);
  upstreamStatus = 200;
  assert.equal(await getMainnetConnection(), first);
  endpoint = 'https://other.example.test/wallet';
  process.env.ZOO_MAINNET_RPC_URL = endpoint;
  const rotated = await getMainnetConnection();
  assert.equal(rotated.rpcEndpoint, endpoint);
  assert.notEqual(rotated, first);
  assert.equal(request.mock.callCount(), 5);
});

test('coalesces injected genesis checks and rejects a different cluster after expiry', async (t) => {
  const { connection } = fakeConnection();
  let now = 0;
  t.mock.method(Date, 'now', () => now);
  const genesis = t.mock.method(connection, 'getGenesisHash');
  await Promise.all([getMainnetConnection({ connection }), getMainnetConnection({ connection })]);
  assert.equal(genesis.mock.callCount(), 1);
  now += 30_000;
  genesis.mock.mockImplementation(async () => 'devnet');
  await assert.rejects(getMainnetConnection({ connection }), /not connected to Solana mainnet/i);
  await assert.rejects(getMainnetConnection({ connection }), /not connected to Solana mainnet/i);
  assert.equal(genesis.mock.callCount(), 3);
});

test('rejects simulation errors, rate limits, and blockhashes too near expiry', async () => {
  const { connection, simulations } = fakeConnection();
  const simulate = connection.simulateTransaction;
  connection.simulateTransaction = async (tx, config) => {
    const result = await simulate(tx, config);
    if (simulations.length === 2) result.value.err = 'InsufficientFundsForFee';
    return result;
  };
  await assert.rejects(prepareWalletTransaction(input, { connection }), { status: 422, message: /insufficient SOL/i });

  connection.simulateTransaction = simulate;
  connection.getBlockHeight = async () => 198;
  await assert.rejects(prepareWalletTransaction(input, { connection }), { status: 409, message: /expired/i });

  const { connection: limited } = fakeConnection();
  limited.getGenesisHash = async () => { throw new Error('RPC returned HTTP 429'); };
  await assert.rejects(prepareWalletTransaction(input, { connection: limited }), { status: 429, message: /rate limit/i });
});
