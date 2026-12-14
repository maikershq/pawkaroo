import assert from 'node:assert/strict';
import test from 'node:test';
import { PublicKey } from '@solana/web3.js';
import { HOME_WALLET } from '../collector/wallet-holdings.js';
import { recoverSkr } from '../collector/skr-recovery.js';

const owner = new PublicKey(HOME_WALLET);
const program = new PublicKey('SKRskrmtL83pcL4YqLWt6iPefDqwXQWHSw9S9vz94BZ');
const mint = new PublicKey('SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3');
const token = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
const other = new PublicKey('11111111111111111111111111111113');
const key = mint.toBase58();
const pda = (seed, ...keys) => PublicKey.findProgramAddressSync([Buffer.from(seed), ...keys.map(k => k.toBuffer())], program);
const [config, bump] = pda('stake_config');
const [vault] = pda('stake_vault');
const [ata] = PublicKey.findProgramAddressSync([owner, token, mint].map(k => k.toBuffer()),
  new PublicKey('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL'));
const partial = { owner: HOME_WALLET, mints: [key], stakingStatus: 'unavailable', carriedMints: [key],
  zeroMints: [], holdings: { solana: { amountRaw: '9', decimals: 9 } } };

function rpc({ behind = false, missing = false, wrongOwner = false, empty = false, liquid = true, extraPools = 0, split = false } = {}) {
  const calls = [];
  const accounts = new Map();
  const guardians = [];
  const tokens = [];
  function account(address, length, discriminator, authority = program) {
    const data = Buffer.alloc(length);
    if (discriminator) Buffer.from(discriminator, 'hex').copy(data);
    accounts.set(address.toBase58(), () => ({ executable: false, owner: authority.toBase58(), data: [data.toString('base64'), 'base64'] }));
    return data;
  }
  const settings = account(config, 193, 'ee972b030b973fb0');
  settings[8] = bump;
  mint.toBuffer().copy(settings, 41);
  vault.toBuffer().copy(settings, 73);
  settings.writeBigUInt64LE(60n, 113);
  settings.writeBigUInt64LE(1_500_000_000n, 137);
  const mintData = account(mint, 82, null, token);
  mintData[44] = 6;
  mintData[45] = 1;
  mintData.writeBigUInt64LE(12345678901234567n, 36);
  const extra = Array.from({ length: extraPools }, (_, i) => [new PublicKey(100 + i), true]);
  for (const [operator, active] of [[token, true], [other, false], ...extra]) {
    const [pool, poolBump] = pda('guardian_pool', config, operator);
    guardians.push({ pubkey: pool.toBase58() });
    const data = account(pool, 188, '85eeffd6d70bbd17');
    config.toBuffer().copy(data, 8);
    operator.toBuffer().copy(data, 40);
    data[170] = poolBump;
    data[171] = Number(active);
    data.writeBigUInt64LE(2_000_000_000n, 172);
    if (empty) continue;
    const [stake, stakeBump] = pda('user_stake', config, owner, pool);
    const position = account(stake, 169, '6635a36b098a5799');
    position[8] = stakeBump;
    config.toBuffer().copy(position, 9);
    (wrongOwner ? other : owner).toBuffer().copy(position, 41);
    pool.toBuffer().copy(position, 73);
    position.writeBigUInt64LE(active ? 1000003n : 11n, 105);
    position.writeBigUInt64LE(7n, 153);
    position.writeBigInt64LE(1800000000n, 161);
  }
  if (liquid) for (const [address, value] of [[ata, 100n], [other, 20n]]) {
    const data = account(address, 165, null, token);
    mint.toBuffer().copy(data);
    owner.toBuffer().copy(data, 32);
    data.writeBigUInt64LE(value, 64);
    data[108] = 1;
    tokens.push({ pubkey: address.toBase58() });
  }
  const fetchImpl = async (_, { body }) => {
    const { method, params, id } = JSON.parse(body);
    calls.push(method);
    const reply = result => Response.json({ jsonrpc: '2.0', id, result });
    const rows = value => reply({ context: { slot: split && calls.filter(n => n === 'getMultipleAccounts').length > 1 ? 121 : 120 }, value });
    if (method === 'getGenesisHash') return reply('5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d');
    if (method === 'getProgramAccounts') return rows(guardians);
    if (method === 'getTokenAccountsByOwner') return rows(tokens);
    assert.equal(method, 'getMultipleAccounts');
    assert.ok(params[0].length <= 100);
    assert.equal(params[1].minContextSlot, 120);
    if (behind && calls.filter(name => name === method).length === 1) return Response.json({ jsonrpc: '2.0', id, error: { code: -32016 } });
    return rows(params[0].map(address => accounts.get(address)?.() ?? null).slice(0, missing ? -1 : undefined));
  };
  return { calls, fetchImpl };
}

test('recovery verifies liquid and delegated SKR together, including pending and frozen guardian prices', async () => {
  const source = rpc({ behind: true });
  const result = await recoverSkr(partial, source);
  assert.equal(result.stakingStatus, 'complete');
  assert.deepEqual(result.holdings[key], { amountRaw: '1500160', decimals: 6, totalSupplyRaw: '12345678901234567' });
  assert.equal(result.holdings.solana.amountRaw, '9');
  assert.deepEqual(result.mints, [key]);
  assert.equal(result.carriedMints, undefined);
  assert.equal(source.calls.filter(n => n === 'getMultipleAccounts').length, 2);
});

test('direct fallback finds stake-only wallets, verified absence and no-op complete scans', async () => {
  const direct = { ...partial, mints: [], stakingStatus: undefined, carriedMints: undefined };
  const stake = await recoverSkr(direct, rpc({ liquid: false }));
  assert.deepEqual(stake.mints, [key]);
  assert.equal(stake.holdings[key].amountRaw, '1500040');
  const absent = await recoverSkr(partial, rpc({ empty: true, liquid: false }));
  assert.equal(absent.stakingStatus, 'complete');
  assert.deepEqual(absent.mints, []);
  assert.equal(absent.holdings[key], undefined);
  const verified = rpc();
  assert.equal(await recoverSkr(stake, verified), stake);
  assert.equal(verified.calls.length, 0);
});

test('a short rate limit after the normal wallet scan retries once', async () => {
  const source = rpc();
  let limited = true;
  const result = await recoverSkr(partial, { fetchImpl: async (...args) => {
    if (!limited) return source.fetchImpl(...args);
    limited = false;
    return new Response(null, { status: 429, headers: { 'Retry-After': '1' } });
  } });
  assert.equal(result.stakingStatus, 'complete');
  assert.equal(result.holdings[key].amountRaw, '1500160');
});

test('large guardian sets use bounded batches at one slot or stay unverified', async () => {
  const source = rpc({ extraPools: 47 });
  const result = await recoverSkr(partial, source);
  assert.equal(result.holdings[key].amountRaw, String(1500160 + 47 * 1500011));
  assert.equal(source.calls.filter(n => n === 'getMultipleAccounts').length, 2);
  assert.equal(await recoverSkr(partial, rpc({ extraPools: 47, split: true })), partial);
});

test('an incomplete proxy scan retries on the same host without disclosing the wallet to another RPC', async t => {
  const { parkWallet } = await import('../engine.js');
  const calls = [];
  t.mock.method(globalThis, 'fetch', async path => {
    calls.push(path);
    if (path === '/api/meta') return Response.json({});
    return Response.json({ ...partial, checkedAt: '2026-12-13T10:00:00Z',
      stakingStatus: calls.length > 2 ? 'complete' : 'unavailable' });
  });
  const result = await parkWallet();
  assert.deepEqual(calls, ['/api/meta', '/api/park-wallet', '/api/park-wallet']);
  assert.equal(result.stakingStatus, 'complete');
});

test('identity mismatch, rate limit or incomplete account data never becomes a zero stake', async () => {
  for (const source of [rpc({ wrongOwner: true }), rpc({ missing: true }), { fetchImpl: async () => new Response(null, { status: 429 }) }]) {
    assert.equal(await recoverSkr(partial, source), partial);
  }
});
