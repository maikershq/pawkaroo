import { base58Decode, base58Encode } from '../vendor/core/tx.js';

export const HOME_WALLET = '7ytz8nC61oANn6mtJG7ZaQZEieP4ZkqeeB6A7XzcNS1r';
const SKR_MINT = 'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3';

const MAINNET_RPC = 'https://docs-demo.solana-mainnet.quiknode.pro/';
const TOKEN_PROGRAMS = [
  'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
  'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb',
];
const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const COMMITMENT = 'finalized';
const U64_MAX = (1n << 64n) - 1n;
export const MINT_SLICE = { offset: 0, length: 166 };
export const MAX_SUPPLY_MINTS = 64;
export const SUPPLY_TIMEOUT_MS = 1250;
const SUPPLY_RESPONSE_LIMIT = 48 * 1024;

async function rpcValue(endpoint, fetchImpl, signal, method, params, id, decode = (response) => response.json()) {
  let response;
  try {
    response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
      signal,
    });
  } catch {
    throw new Error(`${method} request failed`);
  }
  if (!response.ok) throw new Error(`${method} returned HTTP ${response.status}`);

  let payload;
  try {
    payload = await decode(response);
  } catch {
    throw new Error(`${method} returned invalid JSON`);
  }
  if (payload?.jsonrpc !== '2.0' || payload.id !== id) {
    throw new Error(`${method} returned an invalid RPC result`);
  }
  if ('error' in payload) throw new Error(`${method} returned an RPC error`);
  if (payload.result?.value === undefined) throw new Error(`${method} returned an invalid RPC result`);
  return payload.result.value;
}

function parseU64(value) {
  if (typeof value !== 'string' || !/^\d{1,20}$/.test(value)) return null;
  const raw = BigInt(value);
  return raw <= U64_MAX ? raw : null;
}

export function addTokenBalance(balances, mint, program, decimals, amount) {
  const current = balances.get(mint);
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 255 || current === null ||
      (current && (current.decimals !== decimals || current.program !== program))) {
    balances.set(mint, null);
    return;
  }
  balances.set(mint, { program, decimals, amount: (current?.amount ?? 0n) + amount });
}

export function mintSupplyRaw(account, bytes, balance) {
  if (account?.executable !== false || account.owner?.toString() !== balance.program || !(bytes instanceof Uint8Array)) return undefined;
  if (account.space !== undefined && (!Number.isSafeInteger(account.space) || account.space === 355 ||
      (bytes.length === 82 ? account.space !== 82 : account.space < MINT_SLICE.length))) return undefined;
  if (bytes.length !== 82 && (balance.program !== TOKEN_PROGRAMS[1] || bytes.length !== MINT_SLICE.length ||
      bytes[165] !== 1 || bytes.subarray(82, 165).some((byte) => byte !== 0))) return undefined;
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes[45] !== 1 || bytes[44] !== balance.decimals || data.getUint32(0, true) > 1 || data.getUint32(46, true) > 1) return undefined;
  const supply = data.getBigUint64(36, true);
  return supply >= balance.amount && supply > 0n ? String(supply) : undefined;
}

export function formatHoldings(lamports, balances, supplies, nativeSupply) {
  const holdings = {};
  if (Number.isSafeInteger(lamports) && lamports > 0) holdings.solana = { amountRaw: String(lamports), decimals: 9 };
  if (holdings.solana && nativeSupply && BigInt(nativeSupply) >= BigInt(lamports)) holdings.solana.totalSupplyRaw = nativeSupply;
  for (const [mint, balance] of balances) {
    if (!balance || balance.amount <= 0n) continue;
    const holding = { amountRaw: String(balance.amount), decimals: balance.decimals };
    const supply = supplies.get(mint);
    if (supply) holding.totalSupplyRaw = supply;
    holdings[mint] = holding;
  }
  return holdings;
}

export function positiveBalanceMints(balances) {
  const mints = new Set();
  for (const [mint, balance] of balances) {
    if (balance?.amount > 0n) mints.add(mint);
  }
  return mints;
}

export function tokenBalanceEvidence(balances, positiveMints) {
  const zeroMints = [];
  const unverifiedMints = [];
  for (const [mint, balance] of balances) {
    if (positiveMints.has(mint)) continue;
    if (balance === null) unverifiedMints.push(mint);
    else if (balance.amount === 0n) zeroMints.push(mint);
  }
  return {
    zeroMints: zeroMints.sort(),
    ...(unverifiedMints.length ? { unverifiedMints: unverifiedMints.sort() } : {}),
  };
}

async function decodeSupplyResponse(response, reviver) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let length = 0;
  let body = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return JSON.parse(body + decoder.decode(), reviver);
      length += value.byteLength;
      if (length > SUPPLY_RESPONSE_LIMIT) throw new Error('Invalid supply response');
      body += decoder.decode(value, { stream: true });
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
}

export async function fetchNativeSupply(endpoint, fetchImpl, signal, commitment) {
  // JSON numeric values above the safe integer range need their original digits.
  const value = await rpcValue(endpoint, fetchImpl, signal, 'getSupply', [
    { commitment, excludeNonCirculatingAccountsList: true },
  ], 4, (response) => decodeSupplyResponse(response, (key, value, context) => {
    if (key !== 'total' || typeof value !== 'number') return value;
    return context?.source ?? (Number.isSafeInteger(value) ? String(value) : null);
  }));
  const total = parseU64(value?.total);
  return total > 0n ? String(total) : undefined;
}

async function fetchMintSupplies(endpoint, fetchImpl, signal, balances) {
  const entries = [...balances.entries()].filter(([, balance]) => balance?.amount > 0n).slice(0, MAX_SUPPLY_MINTS);
  const supplies = new Map();
  if (!entries.length) return supplies;
  const accounts = await rpcValue(endpoint, fetchImpl, signal, 'getMultipleAccounts', [
    entries.map(([mint]) => mint), { commitment: COMMITMENT, encoding: 'base64', dataSlice: MINT_SLICE },
  ], 5, decodeSupplyResponse);
  if (!Array.isArray(accounts) || accounts.length !== entries.length) return supplies;
  for (const [index, account] of accounts.entries()) {
    const [mint, balance] = entries[index];
    if (!Array.isArray(account?.data)) continue;
    const [encoded, encoding] = account.data;
    if (encoding !== 'base64' || typeof encoded !== 'string' || encoded.length > 4 * Math.ceil(MINT_SLICE.length / 3)) continue;
    try {
      const bytes = Uint8Array.from(atob(encoded), (byte) => byte.charCodeAt(0));
      const supply = mintSupplyRaw(account, bytes, balance);
      if (supply) supplies.set(mint, supply);
    } catch {
      // An invalid mint account does not invalidate the wallet read.
    }
  }
  return supplies;
}

function scanWalletTokens(replies, owner) {
  const balances = new Map();
  for (const [index, accounts] of replies.entries()) {
    if (!Array.isArray(accounts)) throw new Error('RPC returned an invalid token account list');
    const program = TOKEN_PROGRAMS[index];
    for (const { account } of accounts) {
      const parsed = account?.data?.parsed;
      const info = parsed?.info;
      const mint = info?.mint;
      const amount = parseU64(info?.tokenAmount?.amount);
      if (typeof mint !== 'string' || !ADDRESS.test(mint) || amount === null) throw new Error('RPC returned an invalid token account');
      if (!balances.has(mint)) {
        const key = base58Decode(mint);
        if (key.length !== 32 || base58Encode(key) !== mint) continue;
      }
      const { decimals } = info.tokenAmount;
      const validated = account.owner === program && parsed.type === 'account' && info.owner === owner &&
        (mint !== SKR_MINT || (program === TOKEN_PROGRAMS[0] && decimals === 6));
      addTokenBalance(balances, mint, program, validated ? decimals : undefined, amount);
    }
  }
  const mints = positiveBalanceMints(balances);
  // The direct RPC path verifies liquid SKR presence but cannot read delegated stake.
  balances.delete(SKR_MINT);
  return { mints: [...mints].sort(), ...tokenBalanceEvidence(balances, mints), balances };
}

/** Read the native balance, positive balances and observed zero balances from Solana mainnet. */
export async function fetchWalletMints(owner, options = {}) {
  if (typeof owner !== 'string' || !ADDRESS.test(owner)) throw new Error('Invalid Solana wallet address');
  const { endpoint = MAINNET_RPC, fetchImpl = globalThis.fetch, timeoutMs = 7000 } = options;
  const controller = new AbortController();
  const call = (method, params, id) => rpcValue(endpoint, fetchImpl, controller.signal, method, params, id);
  let timer;
  let supplyTimer;
  const timedOut = new Promise((resolve) => {
    timer = setTimeout(() => resolve(null), timeoutMs);
  });

  try {
    const primary = await Promise.race([
      timedOut,
      Promise.all([
        call('getBalance', [owner, { commitment: COMMITMENT }], 1),
        ...TOKEN_PROGRAMS.map((programId, index) => call(
          'getTokenAccountsByOwner',
          [owner, { programId }, { commitment: COMMITMENT, encoding: 'jsonParsed' }],
          index + 2,
        )),
      ]),
    ]);
    if (!primary) throw new Error('Solana wallet lookup timed out');
    const [lamports, ...tokenAccounts] = primary;
    if (!Number.isInteger(lamports) || lamports < 0) throw new Error('RPC returned an invalid SOL balance');
    const { balances, ...evidence } = scanWalletTokens(tokenAccounts, owner);
    const supplyDeadline = new Promise((resolve) => {
      supplyTimer = setTimeout(() => resolve(null), SUPPLY_TIMEOUT_MS);
    });
    let supplies = new Map();
    let nativeSupply;
    await Promise.race([timedOut, supplyDeadline, Promise.all([
      Number.isSafeInteger(lamports) && lamports > 0 && fetchNativeSupply(endpoint, fetchImpl, controller.signal, COMMITMENT)
        .then((supply) => { nativeSupply = supply; }).catch(() => {}),
      fetchMintSupplies(endpoint, fetchImpl, controller.signal, balances)
        .then((mintSupplies) => { supplies = mintSupplies; }).catch(() => {}),
    ])]);
    return {
      nativeSol: lamports > 0,
      ...evidence,
      checkedAt: new Date().toISOString(),
      holdings: formatHoldings(lamports, balances, supplies, nativeSupply),
    };
  } finally {
    clearTimeout(timer);
    clearTimeout(supplyTimer);
    controller.abort();
  }
}
