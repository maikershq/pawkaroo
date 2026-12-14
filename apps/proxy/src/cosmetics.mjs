import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { base58Decode, base58Encode } from '../../../packages/core/src/tx.js';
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
const ORDER_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_ORDERS = 512;
const INVALID_BASE58 = /[^1-9A-HJ-NP-Za-km-z]/;

export const COSMETIC_CATALOG = Object.freeze({
  'card-gold-foil': Object.freeze({
    id: 'card-gold-foil',
    name: 'Gold Prism card finish',
    description: '24k gilded foil finish and clean JPEG export for every Collector Card.',
    amountUsdc: '5',
    amountRaw: '5000000',
    grants: Object.freeze(['card-gold-foil']),
  }),
  'card-obsidian-holo': Object.freeze({
    id: 'card-obsidian-holo',
    name: 'Obsidian Holo card finish',
    description: 'Dark iridescent holo prism finish and clean JPEG export for every Collector Card.',
    amountUsdc: '5',
    amountRaw: '5000000',
    grants: Object.freeze(['card-obsidian-holo']),
  }),
  'park-crown-charm': Object.freeze({
    id: 'park-crown-charm',
    name: 'Supporter Crown charm',
    description: 'Toggleable golden crown ornament above your park familiars. Pure visual flair.',
    amountUsdc: '10',
    amountRaw: '10000000',
    grants: Object.freeze(['park-crown-charm']),
  }),
  'collector-bundle': Object.freeze({
    id: 'collector-bundle',
    name: 'Collector Bundle (All 3)',
    description: 'Gold Prism card, Obsidian Holo card, and Supporter Crown charm (save 5 USDC).',
    amountUsdc: '15',
    amountRaw: '15000000',
    grants: Object.freeze(['card-gold-foil', 'card-obsidian-holo', 'park-crown-charm']),
  }),
});

const PUBLIC_ITEMS = Object.values(COSMETIC_CATALOG).map((item) => ({ ...item, grants: [...item.grants] }));
const fail = (status, message) => Object.assign(new Error(message), { status });

function isCanonical(value, bytes, maxLength) {
  if (typeof value !== 'string' || value.length < bytes || value.length > maxLength || INVALID_BASE58.test(value)) return false;
  const decoded = base58Decode(value);
  return decoded.length === bytes && base58Encode(decoded) === value;
}

export function createCosmeticService({
  directory = process.env.ZOO_DISCOVERY_DIR || DEFAULT_DIRECTORY,
  now = Date.now,
  prepareTransaction = prepareWalletTransaction,
  readTransaction = readMainnetTransaction,
} = {}) {
  const filePath = join(directory, 'cosmetics.json');
  const orders = new Map();
  let state = { entitlements: {}, redeemed: {} };
  let writeChain = Promise.resolve();

  const ready = readAtomicJson(filePath, null).then((saved) => {
    if (saved && typeof saved === 'object') {
      if (saved.entitlements && typeof saved.entitlements === 'object') state.entitlements = saved.entitlements;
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
    const snapshot = { entitlements: state.entitlements, redeemed: state.redeemed, pending };
    writeChain = writeChain.then(() => writeAtomicJson(directory, 'cosmetics.json', snapshot));
    return writeChain;
  }

  function catalog() {
    return { items: PUBLIC_ITEMS, usdcMint: USDC_MINT, destination: TREASURY_USDC_ACCOUNT };
  }

  function unlockedSet(owner) {
    const list = Array.isArray(state.entitlements[owner]) ? state.entitlements[owner] : [];
    return new Set(list.filter((id) => Object.hasOwn(COSMETIC_CATALOG, id)));
  }

  function entitlementsFor(owner) {
    return { owner, unlocked: [...unlockedSet(owner)].sort(), items: PUBLIC_ITEMS };
  }

  async function build({ owner, itemId } = {}) {
    await ready;
    parseWalletOwner(owner);
    const item = Object.hasOwn(COSMETIC_CATALOG, itemId) ? COSMETIC_CATALOG[itemId] : null;
    if (!item) throw fail(400, 'Choose a valid cosmetic item.');
    const owned = unlockedSet(owner);
    if (item.grants.every((grant) => owned.has(grant))) {
      throw fail(409, 'This cosmetic is already unlocked for this wallet.');
    }

    const orderId = randomBytes(12).toString('hex');
    const transferIx = buildUsdcTreasuryTransfer({ owner, amountRaw: item.amountRaw });
    const prepared = await prepareTransaction({
      owner,
      instructions: [transferIx],
      product: 'cosmetic',
      memoRef: orderId,
    });

    const issuedAt = now();
    for (const [id, entry] of orders) {
      if (entry.expiresAt > issuedAt) break;
      orders.delete(id);
    }
    if (orders.size >= MAX_ORDERS) orders.delete(orders.keys().next().value);
    const memo = prepared.memo ?? `mk1:zoofolio:cosmetic:${orderId}`;
    orders.set(orderId, {
      orderId, owner, itemId: item.id, grants: [...item.grants],
      amountRaw: item.amountRaw, amountUsdc: item.amountUsdc,
      memo, issuedAt, expiresAt: issuedAt + ORDER_TTL_MS,
      status: 'pending', signature: null,
    });
    await persist();
    return {
      orderId, memo, itemId: item.id, name: item.name,
      amountRaw: item.amountRaw, amountUsdc: item.amountUsdc,
      usdcMint: USDC_MINT, destination: TREASURY_USDC_ACCOUNT,
      transaction: prepared.transaction,
      networkFeeLamports: prepared.networkFeeLamports,
      lastValidBlockHeight: prepared.lastValidBlockHeight,
    };
  }

  async function confirm({ owner, orderId, signature } = {}) {
    await ready;
    parseWalletOwner(owner);
    if (typeof orderId !== 'string' || !/^[a-f0-9]{24}$/.test(orderId)) throw fail(400, 'Invalid cosmetic orderId.');
    if (!isCanonical(signature, 64, 88)) throw fail(400, 'Expected a canonical Solana signature.');
    const order = orders.get(orderId);
    if (!order || order.owner !== owner) throw fail(404, 'Cosmetic order not found or expired.');
    if (order.status === 'confirmed' && order.signature === signature) {
      return { status: 'confirmed', unlocked: [...unlockedSet(owner)].sort() };
    }
    if (state.redeemed[signature] && state.redeemed[signature] !== orderId) {
      throw fail(409, 'This transaction signature has already been used.');
    }
    if (order.expiresAt <= now()) throw fail(410, 'Cosmetic order expired. Start checkout again.');

    const tx = await readTransaction(signature);
    if (!tx) return { status: 'pending' };
    const check = verifyMainnetUsdcReceipt({ tx, expectedAmountRaw: order.amountRaw, expectedMemo: order.memo });
    if (!check.ok) throw fail(422, check.reason);

    const owned = unlockedSet(owner);
    for (const grant of order.grants) owned.add(grant);
    const unlocked = [...owned].sort();
    state.entitlements[owner] = unlocked;
    state.redeemed[signature] = orderId;
    order.status = 'confirmed';
    order.signature = signature;
    await persist();
    return { status: 'confirmed', unlocked };
  }

  return { ready, catalog, entitlementsFor, build, confirm };
}
