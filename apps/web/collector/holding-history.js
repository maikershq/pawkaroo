import { base58Decode } from '../vendor/core/tx.js';
import { catalogueIdForMint } from './asset-mints.js';

const NATIVE = 'solana';
const SKR = 'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3';
const MINT = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const STATUSES = new Set(['present', 'zero', 'closed', 'zeroOnly']);
const UNSAFE_LABEL = /[\p{Cc}\p{Cs}\p{Bidi_Control}<>]/u;

function mintAddress(value) {
  return typeof value === 'string' && MINT.test(value) && base58Decode(value).length === 32;
}

function mintList(value) {
  return Array.isArray(value) && value.every(mintAddress);
}

function timestamp(value) {
  return typeof value === 'string' ? Date.parse(value) : NaN;
}

function safeLabel(value, maxLength) {
  if (typeof value !== 'string' || value.length > maxLength || UNSAFE_LABEL.test(value)) return '';
  return value.trim().replace(/\s+/gu, ' ');
}

function identity(key, earlier, resident, metadata) {
  if (key === NATIVE) return { key, id: NATIVE, name: 'Solana', symbol: 'SOL' };
  const abbreviated = `${key.slice(0, 5)}…${key.slice(-5)}`;
  const residentId = safeLabel(resident?.id, 80);
  const label = (field, limit) => {
    const known = safeLabel(resident?.[field], limit);
    const tokenLabel = safeLabel(metadata?.[field], limit);
    return (known !== abbreviated && known) || (tokenLabel !== abbreviated && tokenLabel) ||
      safeLabel(earlier?.[field], limit) || abbreviated;
  };
  return {
    key,
    id: (residentId !== key && residentId) || catalogueIdForMint(key) || safeLabel(earlier?.id, 80) || key,
    name: label('name', 64),
    symbol: label('symbol', 16),
  };
}

function load(store, key, owner) {
  try {
    const saved = JSON.parse(store?.getItem(key));
    if (saved?.owner !== owner || !Array.isArray(saved.records) || !Number.isFinite(timestamp(saved.checkedAt))) return null;
    const records = new Map();
    for (const row of saved.records) {
      if (!row || (row.key !== NATIVE && !mintAddress(row.key)) || !STATUSES.has(row.status) ||
        !Number.isFinite(timestamp(row.since))) continue;
      const { status, since, everHeld, lastHeldAt, lastDepartedAt, lastReturnedAt } = row;
      const valid = everHeld === true ? status !== 'zeroOnly' && Number.isFinite(timestamp(lastHeldAt)) :
        everHeld === false && (status === 'zeroOnly' || status === 'closed');
      if (!valid) continue;
      records.set(row.key, {
        ...identity(row.key, null, row),
        status, since, everHeld,
        ...(everHeld ? { lastHeldAt } : {}),
        ...(everHeld && Number.isFinite(timestamp(lastDepartedAt)) ? { lastDepartedAt } : {}),
        ...(everHeld && Number.isFinite(timestamp(lastReturnedAt)) ? { lastReturnedAt } : {}),
      });
    }
    const scannedAt = timestamp(saved.scannedAt) <= timestamp(saved.checkedAt) ? saved.scannedAt : null;
    return { checkedAt: saved.checkedAt, scannedAt, records };
  } catch {
    return null;
  }
}

/** Record wallet observations on this device. Source significance is explicit at the call site. */
export function createHoldingHistory(store, owner) {
  const storageKey = `zoofolio:holding-history:v1:${owner}`;
  const saved = load(store, storageKey, owner);
  let records = saved?.records ?? new Map();
  let checkedAt = saved?.checkedAt ?? null;
  let scannedAt = saved?.scannedAt ?? null;
  const copyEntries = () => [...records.values()].map((record) => ({ ...record }));

  function syncFromStorage() {
    const latest = load(store, storageKey, owner);
    if (!latest) return;
    const savedTime = timestamp(latest.checkedAt);
    const currentTime = timestamp(checkedAt);
    if (!checkedAt || savedTime > currentTime || (savedTime === currentTime && latest.scannedAt === latest.checkedAt && scannedAt !== checkedAt)) {
      ({ records, checkedAt, scannedAt } = latest);
    }
  }

  function observe(snapshot, residents = [], { live = false, metadata = snapshot?.metadata } = {}) {
    syncFromStorage();
    const time = timestamp(snapshot?.checkedAt);
    if (snapshot?.owner !== owner || typeof snapshot?.nativeSol !== 'boolean' || !Number.isFinite(time)) return copyEntries();
    const { mints, carriedMints = [], unverifiedMints = [] } = snapshot;
    if (!mintList(mints) || !mintList(carriedMints) || !mintList(unverifiedMints)) return copyEntries();
    const authoritative = live === true && mintList(snapshot.zeroMints);
    const currentTime = timestamp(checkedAt);
    if (time < currentTime || (time === currentTime && (!authoritative || time === timestamp(scannedAt)))) return copyEntries();

    checkedAt = new Date(time).toISOString();
    if (authoritative) scannedAt = checkedAt;
    const positives = new Set(snapshot.nativeSol ? [NATIVE, ...mints] : mints);
    const zeroMints = new Set(authoritative ? snapshot.zeroMints : []);
    const uncertainMints = new Set([...carriedMints, ...unverifiedMints]);
    const known = new Map(residents.map((resident) => [resident.mint ?? (resident.id === NATIVE ? NATIVE : resident.id), resident]));
    const stakingComplete = snapshot.stakingStatus === 'complete';

    for (const key of positives) {
      const earlier = records.get(key);
      if (uncertainMints.has(key) || (earlier && !authoritative)) continue;
      const returning = earlier?.everHeld && earlier.status !== 'present';
      records.set(key, {
        ...earlier,
        ...identity(key, earlier, known.get(key), metadata?.[key]),
        status: 'present',
        since: earlier?.status === 'present' ? earlier.since : checkedAt,
        everHeld: true,
        lastHeldAt: checkedAt,
        ...(returning ? { lastReturnedAt: checkedAt } : {}),
      });
    }

    for (const key of new Set([...records.keys(), ...zeroMints])) {
      if (!authoritative || positives.has(key) || uncertainMints.has(key) || (key === SKR && !stakingComplete)) continue;
      const earlier = records.get(key);
      const zero = key === NATIVE || zeroMints.has(key);
      const status = zero ? (earlier?.everHeld ? 'zero' : 'zeroOnly') : 'closed';
      if (!earlier) {
        records.set(key, { ...identity(key, earlier, known.get(key), metadata?.[key]), status, since: checkedAt, everHeld: false });
      } else if (earlier.status === 'present') {
        records.set(key, { ...earlier, status, since: checkedAt, lastDepartedAt: checkedAt });
      } else if (earlier.status !== status) {
        records.set(key, { ...earlier, status, since: earlier.everHeld ? earlier.since : checkedAt });
      }
    }

    try { store?.setItem(storageKey, JSON.stringify({ owner, checkedAt, scannedAt, records: [...records.values()] })); }
    catch { /* Keep this session's observations if storage is unavailable. */ }
    return copyEntries();
  }

  return {
    observe,
    entries() {
      syncFromStorage();
      return copyEntries();
    },
    lastScanAt() {
      syncFromStorage();
      return scannedAt;
    },
  };
}
