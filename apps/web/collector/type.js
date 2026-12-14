// Display type and icons for the collector screens, drawn smooth.
//
// The owner asked for no pixel art anywhere, UI included, so names and numbers
// are real text in a rounded face (the system's own: the APK fetches no fonts)
// and icons are line drawings on a 24 grid with round caps, the same stroke as
// the brand wordmark. `scale` keeps the old sizing: about 7 CSS px of cap height
// per unit, so a call site's layout does not move.

import { BIOMES, habitatFamily } from '../vendor/core/habitat.js';

export const escapeHtml = (text) => String(text ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');

/** Icon bodies on a 24×24 grid, stroked in currentColor unless they say otherwise. */
export const ICONS = Object.freeze({
  quarry: '<rect x="3" y="13" width="8" height="7" rx="1.6"/><rect x="11" y="13" width="10" height="7" rx="1.6"/><rect x="6.5" y="6" width="9" height="7" rx="1.6"/>',
  sea: '<path d="M2.5 9.5c2.4-2.2 4.8-2.2 7.2 0s4.8 2.2 7.2 0 3.2-1.8 4.6 0M2.5 15.5c2.4-2.2 4.8-2.2 7.2 0s4.8 2.2 7.2 0 3.2-1.8 4.6 0"/>',
  garden: '<path d="M12 21v-8.5"/><path d="M12 12.5c0-4.6 3.1-7.5 8-7.5 0 5-3.2 7.9-8 7.5z"/><path d="M12 15c0-3.2-2.6-5.6-7-5.6 0 3.8 2.6 6 7 5.6z"/>',
  courtyard: '<path d="M3.5 20.5h17M4.5 8.5h15M12 3.5 4.5 8.5M12 3.5l7.5 5M7 8.5v12M12 8.5v12M17 8.5v12"/>',
  forge: '<path d="M12 21c3.9 0 6.8-2.6 6.8-6.3 0-3.9-3.3-5.9-3.9-10.2-2.4 1.9-3.1 4.3-3.1 6.4-1-.9-1.9-2.3-2-3.9-2.4 2.4-4.6 4.8-4.6 7.7 0 3.7 2.9 6.3 6.8 6.3z"/>',
  shrine: '<path d="M3 5.5c6 1.6 12 1.6 18 0M5 9.5h14M7.5 7v14M16.5 7v14"/>',
  clear: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
  breeze: '<path d="M3 8.5h10.5a3 3 0 1 0-3-3M3 12.5h14.5a3 3 0 1 1-3 3M3 16.5h6"/>',
  overcast: '<path d="M7 18.5h10a4 4 0 0 0 .4-8 6 6 0 0 0-11.5-.9A4.5 4.5 0 0 0 7 18.5z"/>',
  rain: '<path d="M7 14.5h10a4 4 0 0 0 .4-8 6 6 0 0 0-11.5-.9A4.5 4.5 0 0 0 7 14.5z"/><path d="M8.5 18l-1 3M12.5 18l-1 3M16.5 18l-1 3"/>',
  storm: '<path d="M13.5 2.5 5.5 13.5h6l-1 8 8-11h-6l1-8z"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  breed: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10.5" rx="2.6"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>',
  up: '<path d="M6 15l6-6 6 6"/>',
  down: '<path d="M6 9l6 6 6-6"/>',
  spark: '<path d="M12 3c.6 4.4 2.6 6.4 7 7-4.4.6-6.4 2.6-7 7-.6-4.4-2.6-6.4-7-7 4.4-.6 6.4-2.6 7-7z" fill="currentColor" stroke="none"/>',
});

/** A name or number in the display face; real text, so screen readers and copy work as is. */
export function displayText(text, { scale = 2, className = '' } = {}) {
  return `<span class="dt ${className}" style="--s:${Number(scale) || 2}">${escapeHtml(text)}</span>`;
}

/** An icon, decorative: the label next to it says what it means. */
export function icon(name, { scale = 2, className = '' } = {}) {
  const body = ICONS[BIOMES.includes(name) ? habitatFamily(name) : name];
  if (!body) return '';
  const size = Math.round((Number(scale) || 2) * 7);
  return `<svg class="ic ${className}" aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
}
