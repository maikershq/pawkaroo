// Where an asset's bespoke anatomy comes from.
//
// Every asset has its own sheet (apps/lab/characters/<id>.character.json), drawn
// for that project rather than derived from its asset class: the owner's ruling
// on 2026-12-12 was "bespoke anatomy for every asset", because a character
// generated from the class alone made a chip look like every other chip.
//
// The sheet is *data*, fetched by id, never a module import. Two reasons: the
// phone has no bundler to rewrite a graph, and a JSON import attribute inside
// the renderer's module graph turns one missing file into a dead habitat. A
// sheet that cannot be fetched costs the asset its anatomy and nothing else —
// the caller falls back to the arithmetic familiar it already knows how to draw.
//
// Order: the proxy builds and serves it (`GET /api/pet/:id`, spec
// 01a2643448457557), and the app's own vendored copy answers when no proxy is
// reachable, which is the Android build and a page opened from disk.

import { generatedSheet } from './vendor/baked/pet-sheets.js';

const VENDOR = new URL('./vendor/baked/characters/', import.meta.url);

/** Asset ids reach a filesystem path, so only the shapes the catalogue uses. */
const SAFE_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;

const cache = new Map();

const apiBase = () => {
  try {
    return localStorage.getItem('zoofolio:api') ?? '';
  } catch {
    return '';
  }
};

/** The urls that may carry an anatomy, most authoritative first. */
export function petSheetSources(id, base = apiBase()) {
  const name = String(id ?? '');
  if (!SAFE_ID.test(name)) return [];
  return [`${String(base).replace(/\/+$/, '')}/api/pet/${encodeURIComponent(name)}`, new URL(`${name}.character.json`, VENDOR).href];
}

/**
 * Read the shipped sheet first so a slow proxy cannot block the creature.
 * The caller can still supply an explicit source order. Cached per id: a
 * screen that shows the same asset twice, or a swipe back to it, meshes once.
 */
export function petSheet(id, { sources = petSheetSources(id).reverse(), fetch: call = globalThis.fetch } = {}) {
  if (!sources.length || typeof call !== 'function') return Promise.resolve(null);
  if (!cache.has(id)) {
    cache.set(id, (async () => {
      for (const url of sources) {
        try {
          const response = await call(url, { cache: 'no-cache', headers: { accept: 'application/json' } });
          if (!response.ok) continue;
          const sheet = await response.json();
          // A source can answer 200 with the page itself (a static host's
          // fallback); a sheet always names itself and its paints.
          if (sheet && typeof sheet.id === 'string' && sheet.palette && Array.isArray(sheet.forms)) return sheet;
        } catch {
          // A source that is not there is not an error: try the next.
        }
      }
      return null;
    })());
  }
  return cache.get(id);
}

/**
 * What the familiar wears: the anatomy drawn for this asset, or one derived from
 * its own class and colours. Never null for an asset that has a colour, because
 * a stand-in is not a state we show — the owner's ruling was that every asset
 * gets a character, and a derived one is a character: its class sets the plan,
 * its logo's colours paint it, and its id picks the proportions. An authored
 * sheet replaces it for that one asset, and only that one.
 */
export async function anatomyFor(id, costume = null, options) {
  const authored = await petSheet(id, options);
  if (authored) return authored;
  return generatedSheet(costume);
}

/** Forget what was fetched, for a test or after the proxy is repointed. */
export function forgetPetSheets() {
  cache.clear();
}
