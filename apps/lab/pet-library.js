// The authored anatomies, and which one a costume wears.
//
// Split out of pet-character.js on purpose: the mesher has to run on the device,
// and the device's WebView refuses the JSON import attributes this file uses to
// read the sheets. The mesher therefore carries no data, and this module — which
// only the lab and the server build import — carries all of it.

import BONK from './characters/bonk.character.json' with { type: 'json' };
import BONK_TOON from './characters/bonk.toon.json' with { type: 'json' };
import SOLANA from './characters/solana.character.json' with { type: 'json' };
import SOLANA_TOON from './characters/solana.toon.json' with { type: 'json' };
import USD_COIN from './characters/usd-coin.character.json' with { type: 'json' };
import USD_COIN_TOON from './characters/usd-coin.toon.json' with { type: 'json' };
import { mergeSheet } from './pet-character.js';
import { generatedSheet } from './pet-sheets.js';

export const SHEETS = Object.freeze({ bonk: BONK, solana: SOLANA, 'usd-coin': USD_COIN });
export const OVERLAYS = Object.freeze({ bonk: BONK_TOON, solana: SOLANA_TOON, 'usd-coin': USD_COIN_TOON });
/** A crest's costume kind (apps/web/collector/crests.js) to the sheet it wears. */
export const SHEET_OF_KIND = Object.freeze({ shiba: 'bonk', bars: 'solana', arcs: 'usd-coin' });

/**
 * The sheet a costume wears: its brand's when one is authored, and otherwise one
 * derived from the costume by pet-sheets.js. Null only when there is no costume
 * colour to paint with, which is what leaves the plain stone in place.
 *
 * The authored sheet wins on the costume's last mark, so a token that copies a
 * known brand's kind wears that brand's character — the look-alike limit the
 * character spec accepts, and why an unknown token is painted, never traced.
 */
export function sheetFor(costume, style = 'toon') {
  const id = SHEET_OF_KIND[costume?.marks?.at(-1)?.kind ?? null];
  if (!id) return generatedSheet(costume);
  return style === 'toon' ? mergeSheet(SHEETS[id], OVERLAYS[id]) : structuredClone(SHEETS[id]);
}
