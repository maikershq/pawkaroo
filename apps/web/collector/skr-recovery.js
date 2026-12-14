// Read-only recovery when the proxy cannot verify SKR. Match the deployed
// account layouts in apps/proxy/src/skr-staking.mjs. Never use these totals
// to construct, authorize or simulate a transaction.
import { base58Decode, base58Encode, findProgramAddress } from '../vendor/core/tx.js';

const PROGRAM = 'SKRskrmtL83pcL4YqLWt6iPefDqwXQWHSw9S9vz94BZ';
const SKR = 'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3';
const TOKEN = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const ATA = 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL';
const GENESIS = '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d';
const MAINNET = 'https://docs-demo.solana-mainnet.quiknode.pro/';
const CONFIG = findProgramAddress(['stake_config'], PROGRAM);
const VAULT = base58Encode(findProgramAddress(['stake_vault'], PROGRAM).address);
const CONFIG_KEY = base58Encode(CONFIG.address);
const TAG = { config: 'ee972b030b973fb0', guardian: '85eeffd6d70bbd17', stake: '6635a36b098a5799' };

function check(condition) {
  if (!condition) throw new Error('Incomplete SKR position');
}

function keyBytes(key) {
  check(typeof key === 'string' && key.length >= 32 && key.length <= 44);
  const bytes = base58Decode(key);
  check(bytes.length === 32 && base58Encode(bytes) === key);
  return bytes;
}

function account(row, owner, size, tag) {
  check(row?.owner === owner && row.executable === false && row.data?.[1] === 'base64');
  const encoded = row.data[0];
  check(typeof encoded === 'string' && encoded.length <= 4096);
  const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
  check(bytes.length >= size);
  const data = new DataView(bytes.buffer);
  if (tag) check(data.getBigUint64(0) === BigInt('0x' + tag));
  return data;
}

const keyAt = (data, offset) => base58Encode(new Uint8Array(data.buffer, offset, 32));
const u64 = (data, offset) => data.getBigUint64(offset, true);
const u128 = (data, offset) => u64(data, offset) + (u64(data, offset + 8) << 64n);

function delegated(owner, pool, stake, row, position, sharePrice) {
  const guardian = account(row, PROGRAM, 188, TAG.guardian);
  const derived = findProgramAddress(['guardian_pool', CONFIG.address, new Uint8Array(guardian.buffer, 40, 32)], PROGRAM);
  check(base58Encode(derived.address) === pool && guardian.getUint8(170) === derived.bump &&
    keyAt(guardian, 8) === CONFIG_KEY && guardian.getUint16(168, true) <= 10000 && guardian.getUint8(171) <= 1);
  const price = guardian.getUint8(171) ? sharePrice : u128(guardian, 172);
  check(price > 0n);
  if (position === null) return 0n;
  const data = account(position, PROGRAM, 169, TAG.stake);
  check(data.getUint8(8) === stake.bump && keyAt(data, 9) === CONFIG_KEY &&
    keyAt(data, 41) === owner && keyAt(data, 73) === pool);
  const pending = u64(data, 153);
  check(!pending || data.getBigInt64(161, true) > 0n);
  // Both cooling and withdrawable SKR still belong to the owner.
  return u128(data, 105) * price / 1_000_000_000n + pending;
}

async function balance(owner, fetchImpl) {
  const signal = AbortSignal.timeout(5500);
  let next = 0;
  async function rpc(method, params, retryBehind = false, retryRate = true) {
    const id = ++next;
    const response = await fetchImpl(MAINNET, {
      method: 'POST', headers: { 'content-type': 'application/json' }, signal, redirect: 'error',
      body: JSON.stringify({ jsonrpc: '2.0', method, id, params }),
    });
    // The full token scan can consume the provider's short burst budget.
    // Respect longer backoffs by leaving the read incomplete for this visit.
    if (response.status === 429 && retryRate) {
      const after = response.headers.get('retry-after');
      const wait = after && !/^\d+$/.test(after) ? Date.parse(after) - Date.now() : Number(after) * 1000;
      check(Number.isFinite(wait) && wait <= 2500);
      await new Promise(resolve => setTimeout(resolve, Math.max(1100, wait)));
      return rpc(method, params, retryBehind, false);
    }
    check(response.ok);
    const reply = await response.json();
    check(reply?.jsonrpc === '2.0' && reply.id === id);
    if (retryBehind && reply.error?.code === -32016) {
      await new Promise(resolve => setTimeout(resolve, 450));
      return rpc(method, params, false, retryRate);
    }
    check(!reply.error);
    return reply.result;
  }

  const ownerBytes = keyBytes(owner);
  check(await rpc('getGenesisHash', []) === GENESIS);
  // Discover addresses only. Re-read all amounts at one slot so a withdrawal
  // cannot appear in both a token account and a pending position.
  const scan = { commitment: 'finalized', encoding: 'base64', dataSlice: { offset: 0, length: 0 } };
  const [registry, tokens] = await Promise.all([
    rpc('getProgramAccounts', [PROGRAM, { ...scan, withContext: true, filters: [
      { memcmp: { offset: 0, bytes: 'he7/1tcLvRc=', encoding: 'base64' } },
      { memcmp: { offset: 8, bytes: CONFIG_KEY } },
    ] }]),
    rpc('getTokenAccountsByOwner', [owner, { mint: SKR }, scan]),
  ]);
  for (const result of [registry, tokens]) {
    check(Number.isSafeInteger(result?.context?.slot) && result.context.slot > 0 &&
      Array.isArray(result.value) && result.value.length <= 100);
  }
  const pools = registry.value.map(row => row.pubkey);
  const liquid = tokens.value.map(row => row.pubkey);
  check(pools.length && new Set(pools).size === pools.length && new Set(liquid).size === liquid.length);
  const ata = base58Encode(findProgramAddress([ownerBytes, base58Decode(TOKEN), base58Decode(SKR)], ATA).address);
  if (!liquid.includes(ata)) liquid.push(ata);
  liquid.forEach(keyBytes);
  const stakes = pools.map(pool => findProgramAddress(['user_stake', CONFIG.address, ownerBytes, keyBytes(pool)], PROGRAM));
  const keys = [CONFIG_KEY, SKR, ...liquid, ...pools, ...stakes.map(stake => base58Encode(stake.address))];
  check(new Set(keys).size === keys.length);
  const minContextSlot = Math.max(registry.context.slot, tokens.context.slot);
  const batches = [];
  for (let i = 0; i < keys.length; i += 100) {
    const addresses = keys.slice(i, i + 100);
    batches.push(rpc('getMultipleAccounts', [addresses,
      { commitment: 'confirmed', encoding: 'base64', minContextSlot }], true).then(result => {
      check(Number.isSafeInteger(result?.context?.slot) && result.context.slot >= minContextSlot &&
        Array.isArray(result.value) && result.value.length === addresses.length);
      return result;
    }));
  }
  const snapshots = await Promise.all(batches);
  check(snapshots.every(item => item.context.slot === snapshots[0].context.slot));
  const rows = snapshots.flatMap(item => item.value);
  const config = account(rows[0], PROGRAM, 193, TAG.config);
  const mint = account(rows[1], TOKEN, 82);
  const price = u128(config, 137);
  check(config.getUint8(8) === CONFIG.bump && keyAt(config, 41) === SKR && keyAt(config, 73) === VAULT &&
    price > 0n && u64(config, 113) > 0n && mint.getUint8(44) === 6 && mint.getUint8(45) === 1);
  let amount = 0n;
  for (const [index, address] of liquid.entries()) {
    const row = rows[2 + index];
    if (row === null && address === ata && !tokens.value.some(item => item.pubkey === ata)) continue;
    const data = account(row, TOKEN, 165);
    check(keyAt(data, 0) === SKR && keyAt(data, 32) === owner && [1, 2].includes(data.getUint8(108)));
    amount += u64(data, 64);
  }
  const offset = 2 + liquid.length;
  for (const [i, pool] of pools.entries()) {
    amount += delegated(owner, pool, stakes[i], rows[offset + i], rows[offset + pools.length + i], price);
  }
  const supply = u64(mint, 36);
  check(supply > 0n && amount <= supply);
  return { amount, supply, hasAccount: tokens.value.length > 0 };
}

export async function recoverSkr(snapshot, { fetchImpl = globalThis.fetch } = {}) {
  if (snapshot.stakingStatus === 'complete') return snapshot;
  try {
    const { amount, supply, hasAccount } = await balance(snapshot.owner, fetchImpl);
    const mints = new Set(snapshot.mints);
    const holdings = { ...snapshot.holdings };
    const result = { ...snapshot, holdings, stakingStatus: 'complete' };
    for (const field of ['carriedMints', 'unverifiedMints', 'zeroMints']) {
      if (!snapshot[field]) continue;
      result[field] = snapshot[field].filter(mint => mint !== SKR);
      if (field !== 'zeroMints' && !result[field].length) delete result[field];
    }
    if (amount > 0n) {
      mints.add(SKR);
      holdings[SKR] = { amountRaw: String(amount), decimals: 6, totalSupplyRaw: String(supply) };
    } else {
      // Conflicting live observations must not retire an existing resident.
      check(!mints.has(SKR) || snapshot.carriedMints?.includes(SKR));
      mints.delete(SKR);
      delete holdings[SKR];
      if (hasAccount && result.zeroMints) result.zeroMints.push(SKR);
    }
    result.mints = [...mints].sort();
    return result;
  } catch {
    return snapshot;
  }
}
