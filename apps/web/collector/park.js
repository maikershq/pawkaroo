// Local captures belong to Wildlife. Home residents come from the mainnet wallet.
import { resolveCharacterHabitat } from './character-habitat.js';
import { base58Decode } from '../vendor/core/tx.js';

export const CAPTURED_KEY = 'zoofolio:captured';
/** The single-creature key this replaced. Read once, then left alone. */
export const KEPT_KEY = 'zoofolio:kept';

/** The ids captured so far, in the order they were caught. */
export function capturedFrom(storage) {
  const raw = storage.getItem(CAPTURED_KEY);
  if (raw === null) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id) => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

function save(storage, ids) {
  storage.setItem(CAPTURED_KEY, JSON.stringify(ids));
  return ids;
}

/** The set, seeded from the one-creature key the old screen used. */
export function migrateCaptured(storage) {
  if (storage.getItem(CAPTURED_KEY) !== null) return capturedFrom(storage);
  const legacy = storage.getItem(KEPT_KEY);
  return legacy ? save(storage, [legacy]) : [];
}

/** Catching a creature already in the park lets it go. */
export function toggleCapture(storage, id) {
  const ids = migrateCaptured(storage);
  return save(storage, ids.includes(id) ? ids.filter((entry) => entry !== id) : [...ids, id]);
}

/** Each held mint occupies exactly one room, including mints outside Wildlife. */
export function occupiedHabitats(residents, identityByMint = {}) {
  return residents.map((resident) => ({
    ...resolveCharacterHabitat(resident, { identity: identityByMint[resident.mint] }),
    resident,
  }));
}

/** Reject snapshots for other wallets or incomplete reads before replacing the map. */
export function isWalletSnapshot(value, owner) {
  if (!(value?.owner === owner && typeof value.nativeSol === 'boolean'
    && Array.isArray(value.mints) && value.mints.every((mint) => typeof mint === 'string' && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(mint))
    && typeof value.checkedAt === 'string' && Number.isFinite(Date.parse(value.checkedAt)))) return false;
  const validKeys = keys => Array.isArray(keys) && keys.every(key => typeof key === 'string'
    && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(key) && base58Decode(key).length === 32);
  if (value.zeroMints === undefined) return true;
  return validKeys(value.mints) && validKeys(value.zeroMints)
    && (value.unverifiedMints === undefined || validKeys(value.unverifiedMints))
    && (value.carriedMints === undefined || validKeys(value.carriedMints));
}
