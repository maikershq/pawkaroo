// Where a hash goes. Pure, so the redirects are tested rather than hoped for:
// the old `#/` root must land on the park, and an unknown hash must not leave a
// blank screen (owner, 2026-12-12: the shelf moved to Wildlife and Home is new).

import { BIOME_ORDER } from './model.js';

/** The two roots, as hashes, so a link and a redirect cannot disagree. */
export const HOME = '#/home';
export const WILDLIFE = '#/wildlife';
export const PARK_MENU = '#/home/menu';
export const ARENA = '#/arena';

/**
 * `#/home` and `#/wildlife[/<biome>]` are roots; `#/f/<id>` a familiar and
 * `#/b/<a>/<b>` an offspring. Everything else — including the old `#/` — is the
 * park, because a wrong hash should cost a screen, not the app.
 */
export function parseRoute(hash) {
  let parts;
  try {
    parts = String(hash ?? '').replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  } catch {
    return { name: 'home', biome: null };
  }
  if (parts[0] === 'settings' && parts.length === 1) return { name: 'settings' };
  if (parts[0] === 'arena' && parts.length === 1) return { name: 'arena' };
  if (parts[0] === 'f' && parts[1]) return { name: 'familiar', id: parts[1] };
  if (parts[0] === 'b' && parts[1] && parts[2]) return { name: 'offspring', id: parts[1], mate: parts[2] };
  if (parts[0] === 'home' && parts[1] === 'menu' && parts.length === 2) return { name: 'home', biome: null, menu: true };
  if (parts[0] === 'home' && parts[1] === 'guide' && parts.length === 2) return { name: 'home', biome: null, guide: true };
  if (parts[0] === 'home' && parts[1] === 'history' && parts.length === 2) return { name: 'home', biome: null, history: true };
  if (parts[0] === 'home' && parts[1] === 'residents' && parts.length === 2) return { name: 'home', biome: null, residents: true };
  if (parts[0] === 'wildlife' && parts[1] === 'search' && parts.length === 2) return { name: 'wildlife', biome: null, search: true };
  if (parts[0] === 'home' && parts[1] === 'photos' && parts.length === 2) return { name: 'home', biome: null, photos: true };
  if (parts[0] === 'home') return { name: 'home', biome: BIOME_ORDER.includes(parts[1]) ? parts[1] : null };
  if (parts[0] === 'wildlife') return { name: 'wildlife', biome: BIOME_ORDER.includes(parts[1]) ? parts[1] : null };
  return { name: 'home', biome: null };
}

/** Where the back arrow goes when this phone has nothing to go back to. */
export function backTo(route) {
  if (route.name === 'offspring') return `#/f/${encodeURIComponent(route.id)}`;
  if (route.name === 'familiar') return WILDLIFE;
  return HOME;
}

// Browser Back revisits the same entry. Keep its original parent through
// nested routes such as Home → Menu → Guide → Settings and page reloads.
export function rememberParkParent(route, previous, history) {
  if (history.state?.parkParent) return;
  if ((route.menu && previous === HOME) || ((route.guide || route.residents) && [HOME, PARK_MENU].includes(previous))) {
    history.replaceState({ ...history.state, parkParent: previous }, '');
  }
}

export function leaveParkOverlay(history, location) {
  if ([HOME, PARK_MENU].includes(history.state?.parkParent)) history.back();
  else location.replace(HOME);
}
