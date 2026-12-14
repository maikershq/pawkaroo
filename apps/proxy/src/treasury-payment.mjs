import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { addressOf, base58Decode } from '../../../packages/core/src/tx.js';
import {
  MEMO_PROGRAM_ID,
  TREASURY_REGISTRY,
  TREASURY_VAULT,
  assertTreasuryDestination,
  treasuryTokenAccount,
} from './treasury-registry.ts';
import { getMainnetConnection } from './wallet-transaction.mjs';

export const USDC_MINT = TREASURY_REGISTRY.mints.USDC;
export const USDC_DECIMALS = 6;
export const TREASURY_USDC_ACCOUNT = treasuryTokenAccount('USDC');
const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const ASSOCIATED_TOKEN_PROGRAM = 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL';
const TRANSFER_CHECKED_OPCODE = 12;

export function usdcAtaFor(owner) {
  return addressOf([owner, TOKEN_PROGRAM, USDC_MINT].map(base58Decode), ASSOCIATED_TOKEN_PROGRAM);
}

/** Build an SPL Token TransferChecked instruction paying USDC to the Maikers treasury ATA. */
export function buildUsdcTreasuryTransfer({ owner, amountRaw }) {
  const amount = typeof amountRaw === 'bigint' ? amountRaw : BigInt(amountRaw);
  if (amount <= 0n) throw Object.assign(new Error('Payment amount must be positive.'), { status: 400 });
  assertTreasuryDestination(TREASURY_USDC_ACCOUNT);
  const data = Buffer.alloc(10);
  data.writeUInt8(TRANSFER_CHECKED_OPCODE, 0);
  data.writeBigUInt64LE(amount, 1);
  data.writeUInt8(USDC_DECIMALS, 9);
  return {
    programId: TOKEN_PROGRAM,
    accounts: [
      { pubkey: usdcAtaFor(owner), isSigner: false, isWritable: true },
      { pubkey: USDC_MINT, isSigner: false, isWritable: false },
      { pubkey: TREASURY_USDC_ACCOUNT, isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: true, isWritable: false },
    ],
    data: data.toString('base64'),
  };
}

export async function readAtomicJson(path, fallback) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return fallback;
    throw error;
  }
}

export async function writeAtomicJson(directory, filename, value) {
  await mkdir(directory, { recursive: true });
  const target = join(directory, filename);
  const temp = `${target}.${randomUUID()}.tmp`;
  try {
    await writeFile(temp, `${JSON.stringify(value, null, 2)}\n`, { flag: 'wx' });
    await rename(temp, target);
  } finally {
    await rm(temp, { force: true });
  }
}

function keyString(key) {
  return typeof key === 'string' ? key : key?.toBase58?.() ?? key?.toString?.() ?? '';
}

function allAccountKeys(tx) {
  const message = tx?.transaction?.message;
  const staticKeys = (message?.staticAccountKeys ?? message?.accountKeys ?? []).map(keyString);
  const loadedWritable = (tx?.meta?.loadedAddresses?.writable ?? []).map(keyString);
  const loadedReadonly = (tx?.meta?.loadedAddresses?.readonly ?? []).map(keyString);
  return [...staticKeys, ...loadedWritable, ...loadedReadonly];
}

function instructionMemoStrings(tx, keys) {
  const message = tx?.transaction?.message;
  const compiled = message?.compiledInstructions ?? message?.instructions ?? [];
  const memos = [];
  for (const ix of compiled) {
    const program = keys[ix.programIdIndex];
    if (program !== MEMO_PROGRAM_ID) continue;
    let raw;
    if (typeof ix.data === 'string') {
      try { raw = Buffer.from(base58Decode(ix.data)); } catch { raw = Buffer.from(ix.data, 'utf8'); }
    } else if (ix.data instanceof Uint8Array || Buffer.isBuffer(ix.data)) {
      raw = Buffer.from(ix.data);
    } else if (Array.isArray(ix.data)) {
      raw = Buffer.from(ix.data);
    }
    if (raw) memos.push(raw.toString('utf8'));
  }
  return memos;
}

function balanceOf(list, index) {
  const entry = (list ?? []).find((item) => item?.accountIndex === index);
  if (!entry) return 0n;
  if (entry.mint !== USDC_MINT || entry.owner !== TREASURY_VAULT) return null;
  const amount = entry.uiTokenAmount?.amount;
  return typeof amount === 'string' && /^\d+$/.test(amount) ? BigInt(amount) : null;
}

/**
 * Independently verify that a confirmed mainnet transaction actually credited
 * at least expectedAmountRaw USDC to the Maikers treasury USDC ATA and carried
 * the exact order memo. A memo alone is never accepted as proof of payment.
 */
export function verifyMainnetUsdcReceipt({ tx, expectedAmountRaw, expectedMemo }) {
  assertTreasuryDestination(TREASURY_USDC_ACCOUNT);
  if (!tx?.meta || tx.meta.err != null) {
    return { ok: false, reason: 'Solana transaction did not succeed.' };
  }
  const keys = allAccountKeys(tx);
  const treasuryIndex = keys.indexOf(TREASURY_USDC_ACCOUNT);
  if (treasuryIndex < 0) {
    return { ok: false, reason: 'Transaction did not credit the Maikers treasury USDC account.' };
  }
  const pre = balanceOf(tx.meta.preTokenBalances, treasuryIndex);
  const post = balanceOf(tx.meta.postTokenBalances, treasuryIndex);
  if (pre === null || post === null) {
    return { ok: false, reason: 'Treasury USDC token balance could not be verified.' };
  }
  const delta = post - pre;
  const required = typeof expectedAmountRaw === 'bigint' ? expectedAmountRaw : BigInt(expectedAmountRaw);
  if (delta < required) {
    return { ok: false, reason: 'Treasury USDC credit is smaller than the order amount.' };
  }
  const memos = instructionMemoStrings(tx, keys);
  const revenueMemos = memos.filter((memo) => memo.startsWith(`${TREASURY_REGISTRY.memo.prefix}:`));
  if (revenueMemos.length !== 1 || revenueMemos[0] !== expectedMemo) {
    return {
      ok: false,
      reason: revenueMemos.length > 1
        ? 'Transaction contains multiple revenue memos and cannot be redeemed.'
        : 'Transaction memo does not match this order.',
    };
  }
  return { ok: true, amountRaw: delta.toString() };
}

export async function readMainnetTransaction(signature) {
  const connection = await getMainnetConnection();
  return connection.getTransaction(signature, {
    commitment: 'confirmed',
    maxSupportedTransactionVersion: 0,
  });
}
