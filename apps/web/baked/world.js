// What the app remembers about a familiar while nobody is looking at it.
//
// Home is a place, not a screenshot: a familiar that stands at its spawn in `rest`
// every time the screen is opened reads as a restart button, and the owner asked
// for the opposite (2026-12-12: "Animation of character in habitat should not
// restart it should continue even when user not looking"). So the app keeps the
// moment each familiar was last on screen and the spot it stood on, and the walker
// is put back on that spot and asked to walk through the gap since (baked/index.js,
// live-pet.js resume()).
//
// Two numbers do the work. AWAY_CAP is what makes the solution optimized: the cost
// of coming back is the cap, never the size of the absence. AWAY_STEP is the walker's
// own step (pet-motion.js STEP_MAX), because walking the gap in one jump would be one
// 50 ms frame of motion and a familiar standing still for the rest of it.
//
// The record is a log, not a state: one timestamp and one spot per asset, in the app's
// own storage, so it survives a relaunch and a phone that was simply put down. It is
// pruned, so a long life of hopping between habitats does not grow it. Its key is its
// own: the wildlife tracker already keeps `zoofolio:seen` (collector/model.js), and
// two features writing one key left each of them reading the other's shape.

import { AWAY_CAP, STEP_MAX } from '../vendor/baked/pet-motion.js';

export { AWAY_CAP };
export const AWAY_STEP = STEP_MAX;
export const WALK_KEY = 'zoofolio:walk';
/** How many familiars the record keeps: the newest first, the rest forgotten. */
export const WALK_LIMIT = 64;

/** Seconds of walk between a last-seen stamp and now, capped; 0 when there is no usable stamp. */
export function awayBetween(lastSeen, now, cap = AWAY_CAP) {
  // A stamp in the future is a clock that moved, not time that passed: no walk.
  if (!Number.isFinite(lastSeen) || !Number.isFinite(now)) return 0;
  return Math.max(0, Math.min(cap, (now - lastSeen) / 1000));
}

/** The app's storage, or null: a private window and a locked-down WebView both throw on the way in. */
function store(storage) {
  try {
    return storage ?? globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/** Every record, or none: a broken store is a store the app does without, not a crash on Home. */
function records(storage) {
  try {
    const parsed = JSON.parse(storage?.getItem(WALK_KEY) ?? 'null');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * Where this familiar was and when, as `{ at, x, z }` — or null when it was never on
 * screen. The spot matters as much as the moment: a familiar that was resting when
 * the screen closed would walk on from the spawn rather than from where it stood, and
 * standing still is exactly when a restart is visible.
 */
export function readWalk(key, storage = store()) {
  if (!key) return null;
  const record = records(storage)[key];
  const at = record?.at;
  if (!Number.isFinite(at)) return null;
  return { at, x: Number.isFinite(record.x) ? record.x : null, z: Number.isFinite(record.z) ? record.z : null };
}

/** Note where this familiar is and when; returns what was kept, or null when the store refused. */
export function writeWalk(key, moment, storage = store()) {
  const at = moment?.at;
  if (!key || !Number.isFinite(at)) return null;
  const all = records(storage);
  all[key] = Number.isFinite(moment.x) && Number.isFinite(moment.z) ? { at, x: moment.x, z: moment.z } : { at };
  const kept = Object.fromEntries(
    Object.entries(all)
      .filter(([, record]) => Number.isFinite(record?.at))
      .sort((a, b) => b[1].at - a[1].at)
      .slice(0, WALK_LIMIT),
  );
  try {
    storage?.setItem(WALK_KEY, JSON.stringify(kept));
    return kept;
  } catch {
    return null;
  }
}
