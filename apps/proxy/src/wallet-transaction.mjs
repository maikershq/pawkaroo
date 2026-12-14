import { randomBytes } from 'node:crypto';
import {
  ComputeBudgetProgram,
  Connection,
  PACKET_DATA_SIZE,
  PublicKey,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from '@solana/web3.js';
import { MEMO_PROGRAM_ID, revenueMemo } from './treasury-registry.ts';

const MAINNET_RPC = 'https://api.mainnet-beta.solana.com';
const MAINNET_GENESIS_HASH = '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d';
const COMMITMENT = 'confirmed';
const RPC_TIMEOUT_MS = 7_000;
const GENESIS_TTL_MS = 30_000;
const MAX_COMPUTE_UNITS = 1_400_000;
const DEFAULT_COMPUTE_PRICE = 1_000;
const MAX_COMPUTE_PRICE = 10_000n;
const MIN_BLOCKS_REMAINING = 10;
const genesisByConnection = new WeakMap();
let configuredRpc;

function failure(status, message) {
  return Object.assign(new Error(message), { status });
}

function publicKey(value, label, status) {
  if (typeof value === 'string' && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value)) {
    try {
      const key = new PublicKey(value);
      if (key.toBase58() === value) return key;
    } catch {
      // The alphabet matched, but the key still needs to decode to 32 bytes.
    }
  }
  throw failure(status, `Invalid Solana ${label} address.`);
}

export function parseWalletOwner(owner) {
  const key = publicKey(owner, 'wallet', 400);
  if (!PublicKey.isOnCurve(key.toBytes())) throw failure(400, 'Invalid Solana wallet address for signing.');
  return key;
}

function expired() {
  return failure(409, 'The transaction blockhash has expired or is about to expire. Prepare it again.');
}

async function rpcRead(operation) {
  try {
    return await operation();
  } catch (error) {
    const message = error?.message ?? '';
    if (/\b429\b|too many requests|rate[- ]limit/i.test(message)) {
      throw failure(429, 'Solana mainnet RPC rate limit reached. Try again shortly.');
    }
    if (/blockhash not found|blockhash expired|invalid blockhash/i.test(message)) throw expired();
    if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
      throw failure(503, 'Solana mainnet RPC request timed out. Try again shortly.');
    }
    throw failure(503, 'Solana mainnet RPC is unavailable. Try again shortly.');
  }
}

function configuredMainnetRpc() {
  const endpoint = process.env.ZOO_MAINNET_RPC_URL || MAINNET_RPC;
  if (configuredRpc?.endpoint === endpoint) return configuredRpc.connection;
  configuredRpc = undefined;
  const connection = new Connection(endpoint, {
    commitment: COMMITMENT,
    disableRetryOnRateLimit: true,
    fetch: (url, init) => {
      const deadline = AbortSignal.timeout(RPC_TIMEOUT_MS);
      const signal = init?.signal ? AbortSignal.any([init.signal, deadline]) : deadline;
      return globalThis.fetch(url, { ...init, signal });
    },
  });
  configuredRpc = { endpoint, connection };
  return connection;
}

export async function getMainnetConnection({ connection } = {}) {
  const rpc = connection ?? await rpcRead(configuredMainnetRpc);
  const current = genesisByConnection.get(rpc);
  if (current && (current.expiresAt === undefined || current.expiresAt > Date.now())) return current.verified;
  const entry = {
    verified: rpcRead(() => rpc.getGenesisHash()).then((genesis) => {
      if (genesis !== MAINNET_GENESIS_HASH) throw failure(503, 'RPC is not connected to Solana mainnet.');
      entry.expiresAt = Date.now() + GENESIS_TTL_MS;
      return rpc;
    }).catch((error) => {
      genesisByConnection.delete(rpc);
      throw error;
    }),
  };
  genesisByConnection.set(rpc, entry);
  return entry.verified;
}

function tooLarge() {
  return failure(422, 'The Solana transaction is too large. Try a simpler route.');
}

function decodeInstruction(raw, owner) {
  if (!Array.isArray(raw?.accounts) || typeof raw.data !== 'string') {
    throw failure(502, 'The transaction provider returned an invalid instruction.');
  }
  if (raw.data.length > 4 * Math.ceil(PACKET_DATA_SIZE / 3)) throw tooLarge();
  const data = Buffer.from(raw.data, 'base64');
  if (data.toString('base64') !== raw.data) {
    throw failure(502, 'The transaction provider returned invalid base64 instruction data.');
  }
  const keys = raw.accounts.map((account) => {
    if (typeof account?.isSigner !== 'boolean' || typeof account.isWritable !== 'boolean') {
      throw failure(502, 'The transaction provider returned invalid account flags.');
    }
    const pubkey = publicKey(account.pubkey, 'instruction account', 502);
    if (account.isSigner && !pubkey.equals(owner)) {
      throw failure(422, 'The transaction requires another signer.');
    }
    return { pubkey, isSigner: account.isSigner, isWritable: account.isWritable };
  });
  return new TransactionInstruction({ programId: publicKey(raw.programId, 'program', 502), keys, data });
}

function planInstructions(instructions, owner, product) {
  if (!Array.isArray(instructions) || !instructions.length) {
    throw failure(502, 'The transaction provider returned no instructions.');
  }
  const actions = [];
  let suggestedPrice;
  for (const raw of instructions) {
    const instruction = decodeInstruction(raw, owner);
    if (!instruction.programId.equals(ComputeBudgetProgram.programId)) {
      actions.push(instruction);
    } else {
      const { data, keys } = instruction;
      // The capture provider can suggest SetComputeUnitPrice (u8 tag, u64 value).
      if (product !== 'capture' || suggestedPrice !== undefined || keys.length || data.length !== 9 || data[0] !== 3) {
        throw failure(502, 'The transaction provider returned an unexpected compute budget instruction.');
      }
      suggestedPrice = data.readBigUInt64LE(1);
    }
  }
  if (!actions.length) throw failure(502, 'The transaction provider returned no action instructions.');
  const price = suggestedPrice === undefined
    ? DEFAULT_COMPUTE_PRICE
    : Number(suggestedPrice > MAX_COMPUTE_PRICE ? MAX_COMPUTE_PRICE : suggestedPrice);
  return { actions, price };
}

async function readLookupTable(rpc, key) {
  const result = await rpcRead(() => rpc.getAddressLookupTable(key, { commitment: COMMITMENT }));
  if (!result.value?.isActive() || !result.value.key.equals(key)) {
    throw failure(422, 'A Solana address lookup table is unavailable. Prepare the transaction again.');
  }
  return result;
}

function compile(owner, blockhash, instructions, tables, units, price) {
  const budget = [
    ComputeBudgetProgram.setComputeUnitLimit({ units }),
    ComputeBudgetProgram.setComputeUnitPrice({ microLamports: price }),
  ];
  try {
    const message = new TransactionMessage({
      payerKey: owner,
      recentBlockhash: blockhash,
      instructions: [...budget, ...instructions],
    }).compileToV0Message(tables);
    const transaction = new VersionedTransaction(message);
    const bytes = transaction.serialize();
    if (bytes.length > PACKET_DATA_SIZE) throw tooLarge();
    return { transaction, bytes };
  } catch (error) {
    if (error?.status) throw error;
    if (error instanceof RangeError || /overflow|too many account keys|overrun/i.test(error?.message ?? '')) {
      throw tooLarge();
    }
    throw failure(422, 'Solana could not compile this transaction.');
  }
}

async function simulate(rpc, transaction, minContextSlot, accounts) {
  const config = { commitment: COMMITMENT, minContextSlot, sigVerify: false, replaceRecentBlockhash: false };
  if (accounts) config.accounts = { encoding: 'base64', addresses: accounts };
  const result = await rpcRead(() => rpc.simulateTransaction(transaction, config));
  const { err, logs, unitsConsumed } = result.value;
  if (err === 'BlockhashNotFound') throw expired();
  if (err) {
    if (
      err === 'AccountNotFound' || err === 'InsufficientFundsForFee' || err === 'InsufficientFundsForRent'
      || (typeof err === 'object' && 'InsufficientFundsForRent' in err)
    ) {
      throw failure(422, 'Insufficient SOL for the transaction fees or new accounts.');
    }
    if (logs?.some((log) => /insufficient funds|insufficient lamports/i.test(log))) {
      throw failure(422, 'Insufficient balance for this transaction.');
    }
    throw failure(422, 'Solana simulation rejected the transaction. Refresh balances or prepare a new route.');
  }
  if (!Number.isSafeInteger(unitsConsumed) || unitsConsumed <= 0 || unitsConsumed > MAX_COMPUTE_UNITS) {
    throw failure(503, 'Solana mainnet RPC returned an invalid compute estimate.');
  }
  if (accounts && (!Array.isArray(result.value.accounts) || result.value.accounts.length !== accounts.length)) {
    throw failure(503, 'Solana mainnet RPC returned incomplete simulation accounts.');
  }
  return result;
}

/**
 * Compile only instructions produced by server-side providers. The owner
 * supplies the only signature after reviewing the prepared transaction.
 */
export async function prepareWalletTransaction({
  owner, instructions, lookupTables = [], product, memoRef, simulationAccounts, minContextSlot = 0,
}, options) {
  if (!['capture', 'breed', 'skr', 'boost', 'cosmetic'].includes(product)) throw failure(400, 'Invalid wallet transaction product.');
  if (!Number.isSafeInteger(minContextSlot) || minContextSlot < 0) throw failure(500, 'Invalid minimum transaction context slot.');
  const ownerKey = parseWalletOwner(owner);
  const { actions, price } = planInstructions(instructions, ownerKey, product);
  if (!Array.isArray(lookupTables)) throw failure(502, 'The transaction provider returned invalid lookup tables.');
  const tableKeys = [...new Set(lookupTables)].map((key) => publicKey(key, 'lookup table', 502));
  if (simulationAccounts !== undefined) {
    if (!Array.isArray(simulationAccounts) || !simulationAccounts.length) {
      throw failure(500, 'Invalid simulation account list.');
    }
    simulationAccounts = simulationAccounts.map((key) => publicKey(key, 'simulation account', 500).toBase58());
  }
  const ref = memoRef ?? randomBytes(16).toString('hex');
  const memoText = revenueMemo('zoofolio', product, ref);
  const memo = new TransactionInstruction({
    programId: new PublicKey(MEMO_PROGRAM_ID),
    keys: [],
    data: Buffer.from(memoText, 'utf8'),
  });
  const rpc = await getMainnetConnection(options);
  const lookups = await Promise.all(tableKeys.map((key) => readLookupTable(rpc, key)));
  const tables = lookups.map(({ value }) => value);
  const lookupSlot = Math.max(minContextSlot, ...lookups.map(({ context }) => context.slot));
  const { value, context } = await rpcRead(() => rpc.getLatestBlockhashAndContext({
    commitment: COMMITMENT, minContextSlot: lookupSlot,
  }));
  const { blockhash, lastValidBlockHeight } = value;
  publicKey(blockhash, 'blockhash', 503);
  if (!Number.isSafeInteger(lastValidBlockHeight) || lastValidBlockHeight <= 0) {
    throw failure(503, 'Solana mainnet RPC returned an invalid blockhash expiration.');
  }
  const operations = [...actions, memo];
  const first = compile(ownerKey, blockhash, operations, tables, MAX_COMPUTE_UNITS, 0);
  const blockhashSlot = Math.max(lookupSlot, context.slot);
  const initialSimulation = await simulate(rpc, first.transaction, blockhashSlot);
  const computeUnitLimit = Math.min(MAX_COMPUTE_UNITS, Math.ceil(initialSimulation.value.unitsConsumed * 11 / 10));
  const final = compile(ownerKey, blockhash, operations, tables, computeUnitLimit, price);
  const simulationSlot = Math.max(blockhashSlot, initialSimulation.context.slot);
  const simulation = await simulate(rpc, final.transaction, simulationSlot, simulationAccounts);
  const fee = await rpcRead(() => rpc.getFeeForMessage(final.transaction.message, COMMITMENT));
  if (fee.value === null) throw expired();
  if (!Number.isSafeInteger(fee.value) || fee.value < 0) {
    throw failure(503, 'Solana mainnet RPC returned an invalid network fee.');
  }
  const height = await rpcRead(() => rpc.getBlockHeight({
    commitment: COMMITMENT, minContextSlot: Math.max(simulationSlot, simulation.context.slot, fee.context.slot),
  }));
  if (!Number.isSafeInteger(height) || height < 0) throw failure(503, 'Solana mainnet RPC returned an invalid block height.');
  if (lastValidBlockHeight - height < MIN_BLOCKS_REMAINING) throw expired();
  return {
    transaction: Buffer.from(final.bytes).toString('base64'),
    networkFeeLamports: String(fee.value),
    blockhash,
    lastValidBlockHeight,
    computeUnitLimit,
    computeUnitPriceMicroLamports: price,
    memo: memoText,
    ...(simulationAccounts ? {
      simulationAccounts: simulation.value.accounts,
      simulationContextSlot: simulation.context.slot,
    } : {}),
  };
}
