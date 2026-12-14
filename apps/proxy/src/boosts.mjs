import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { base58Decode, base58Encode } from '../../../packages/core/src/tx.js';
import { fixtureIdForMint } from './discoveries.mjs';
import {
  TREASURY_USDC_ACCOUNT,
  USDC_MINT,
  buildUsdcTreasuryTransfer,
  readAtomicJson,
  readMainnetTransaction,
  verifyMainnetUsdcReceipt,
  writeAtomicJson,
} from './treasury-payment.mjs';
import { parseWalletOwner, prepareWalletTransaction } from './wallet-transaction.mjs';

const DEFAULT_DIRECTORY = fileURLToPath(new URL('../../../target/park-discoveries/', import.meta.url));
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const ORDER_TTL_MS = DAY;
const MAX_ORDERS = 512;
const MAX_TAGLINE_LENGTH = 100;
const INVALID_BASE58 = /[^1-9A-HJ-NP-Za-km-z]/;
const URL_LIKE = /(?:https?:\/\/|www\.|\b[a-z0-9-]+\.(?:com|io|xyz|org|net|gg|fun|app|fi|so|dev|link|me|co)\b)/i;

export const BOOST_TIERS = Object.freeze({
  spotlight: Object.freeze({ id: 'spotlight', name: 'Spotlight', amountUsdc: '15', amountRaw: '15000000', durationHours: 24, durationMs: DAY, weight: 1 }),
  featured: Object.freeze({ id: 'featured', name: 'Featured', amountUsdc: '75', amountRaw: '75000000', durationHours: 168, durationMs: 7 * DAY, weight: 3 }),
  crown: Object.freeze({ id: 'crown', name: 'Park Crown', amountUsdc: '250', amountRaw: '250000000', durationHours: 720, durationMs: 30 * DAY, weight: 10 }),
});

const PUBLIC_TIERS = Object.values(BOOST_TIERS).map(({ id, name, amountUsdc, amountRaw, durationHours, weight }) => ({
  id, name, amountUsdc, amountRaw, durationHours, weight,
}));

const fail = (status, message) => Object.assign(new Error(message), { status });

function isCanonical(value, bytes, maxLength) {
  if (typeof value !== 'string' || value.length < bytes || value.length > maxLength || INVALID_BASE58.test(value)) return false;
  const decoded = base58Decode(value);
  return decoded.length === bytes && base58Encode(decoded) === value;
}

function sanitizeTagline(value) {
  if (value === undefined || value === null || value === '') return '';
  if (typeof value !== 'string') throw fail(400, 'Tagline must be text.');
  const clean = value.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (clean.length > MAX_TAGLINE_LENGTH) throw fail(400, `Tagline must be ${MAX_TAGLINE_LENGTH} characters or fewer.`);
  if (URL_LIKE.test(clean)) throw fail(400, 'Taglines cannot contain links or web addresses.');
  return clean;
}

export function createBoostService({
  directory = process.env.ZOO_DISCOVERY_DIR || DEFAULT_DIRECTORY,
  now = Date.now,
  isSupportedMint = (mint) => Boolean(fixtureIdForMint(mint)),
  prepareTransaction = prepareWalletTransaction,
  readTransaction = readMainnetTransaction,
} = {}) {
  const filePath = join(directory, 'boosts.json');
  const orders = new Map();
  let state = { active: {}, redeemed: {} };
  let writeChain = Promise.resolve();

  const ready = readAtomicJson(filePath, null).then((saved) => {
    if (saved && typeof saved === 'object') {
      if (saved.active && typeof saved.active === 'object') state.active = saved.active;
      if (saved.redeemed && typeof saved.redeemed === 'object') state.redeemed = saved.redeemed;
      if (saved.pending && typeof saved.pending === 'object') {
        const time = now();
        for (const [id, entry] of Object.entries(saved.pending)) {
          if (entry && entry.expiresAt > time) orders.set(id, entry);
        }
      }
    }
  }).catch(() => {});

  function persist() {
    const time = now();
    const pending = {};
    for (const [id, entry] of orders) {
      if (entry && entry.status !== 'confirmed' && entry.expiresAt > time) pending[id] = entry;
    }
    const snapshot = { active: state.active, redeemed: state.redeemed, pending };
    writeChain = writeChain.then(() => writeAtomicJson(directory, 'boosts.json', snapshot));
    return writeChain;
  }

  function pruneExpired(time) {
    let changed = false;
    for (const [mint, boost] of Object.entries(state.active)) {
      if (!boost || boost.expiresAt <= time) {
        delete state.active[mint];
        changed = true;
      }
    }
    return changed;
  }

  function list() {
    const time = now();
    const active = Object.values(state.active)
      .filter((boost) => boost && boost.expiresAt > time)
      .sort((a, b) => b.weight - a.weight || b.expiresAt - a.expiresAt)
      .map(({ mint, assetId, tier, weight, tagline, expiresAt, updatedAt }) => ({
        mint, assetId, tier, weight, tagline, expiresAt, updatedAt,
      }));
    return { tiers: PUBLIC_TIERS, active, usdcMint: USDC_MINT, destination: TREASURY_USDC_ACCOUNT };
  }

  async function build({ owner, mint, tier, tagline } = {}) {
    await ready;
    parseWalletOwner(owner);
    if (!isCanonical(mint, 32, 44)) throw fail(400, 'mint must be a canonical Solana address.');
    const spec = Object.hasOwn(BOOST_TIERS, tier) ? BOOST_TIERS[tier] : null;
    if (!spec) throw fail(400, 'Choose spotlight, featured, or crown boost tier.');
    const cleanTagline = sanitizeTagline(tagline);
    if (!await isSupportedMint(mint)) throw fail(422, 'Only supported Pawkaroo tokens can be boosted.');

    const orderId = randomBytes(12).toString('hex');
    const transferIx = buildUsdcTreasuryTransfer({ owner, amountRaw: spec.amountRaw });
    const prepared = await prepareTransaction({
      owner,
      instructions: [transferIx],
      product: 'boost',
      memoRef: orderId,
    });

    const issuedAt = now();
    for (const [id, entry] of orders) {
      if (entry.expiresAt > issuedAt) break;
      orders.delete(id);
    }
    if (orders.size >= MAX_ORDERS) orders.delete(orders.keys().next().value);
    const memo = prepared.memo ?? `mk1:zoofolio:boost:${orderId}`;
    orders.set(orderId, {
      orderId, owner, mint, assetId: fixtureIdForMint(mint) ?? mint,
      tier: spec.id, weight: spec.weight, durationMs: spec.durationMs,
      amountRaw: spec.amountRaw, amountUsdc: spec.amountUsdc,
      tagline: cleanTagline, memo, issuedAt, expiresAt: issuedAt + ORDER_TTL_MS,
      status: 'pending', signature: null, boost: null,
    });
    await persist();
    return {
      orderId, memo, tier: spec.id, weight: spec.weight, durationHours: spec.durationHours,
      amountRaw: spec.amountRaw, amountUsdc: spec.amountUsdc, usdcMint: USDC_MINT,
      destination: TREASURY_USDC_ACCOUNT,
      transaction: prepared.transaction,
      networkFeeLamports: prepared.networkFeeLamports,
      lastValidBlockHeight: prepared.lastValidBlockHeight,
    };
  }

  async function confirm({ owner, orderId, signature } = {}) {
    await ready;
    parseWalletOwner(owner);
    if (typeof orderId !== 'string' || !/^[a-f0-9]{24}$/.test(orderId)) throw fail(400, 'Invalid boost orderId.');
    if (!isCanonical(signature, 64, 88)) throw fail(400, 'Expected a canonical Solana signature.');
    const order = orders.get(orderId);
    if (!order || order.owner !== owner) throw fail(404, 'Boost order not found or expired.');
    if (order.status === 'confirmed' && order.signature === signature) {
      return { status: 'confirmed', boost: order.boost };
    }
    if (state.redeemed[signature] && state.redeemed[signature] !== orderId) {
      throw fail(409, 'This transaction signature has already been used.');
    }
    if (order.expiresAt <= now()) throw fail(410, 'Boost order expired. Prepare a new boost.');

    const tx = await readTransaction(signature);
    if (!tx) return { status: 'pending' };
    const check = verifyMainnetUsdcReceipt({ tx, expectedAmountRaw: order.amountRaw, expectedMemo: order.memo });
    if (!check.ok) throw fail(422, check.reason);

    const time = now();
    pruneExpired(time);
    const existing = state.active[order.mint];
    const baseExpiry = existing && existing.expiresAt > time ? existing.expiresAt : time;
    const boost = {
      mint: order.mint,
      assetId: order.assetId,
      tier: order.tier,
      weight: (existing?.expiresAt > time ? existing.weight : 0) + order.weight,
      tagline: order.tagline || existing?.tagline || '',
      expiresAt: baseExpiry + order.durationMs,
      updatedAt: new Date(time).toISOString(),
      signatures: [...(existing?.signatures ?? []).slice(-9), signature],
    };
    state.active[order.mint] = boost;
    state.redeemed[signature] = orderId;
    order.status = 'confirmed';
    order.signature = signature;
    order.boost = boost;
    await persist();
    return { status: 'confirmed', boost };
  }

  return { ready, list, build, confirm };
}
