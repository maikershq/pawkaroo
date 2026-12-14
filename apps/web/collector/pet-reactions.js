/**
 * What a finger on the familiar means.
 *
 * One gesture vocabulary, three rungs, no buttons: a tap calls the familiar to
 * the spot you touched, a second tap inside the combo window makes it hop, a
 * third makes it spin and splash. Holding still instead of tapping is a sit, and
 * it stays sitting until it is tapped again. A sideways drag is never a tap: the
 * plate turns to the next habitat instead (swipe-plan.js owns that maths).
 *
 * No DOM here; baked/index.js turns these answers into pixels.
 */

/** Taps this close together climb the ladder; a longer pause starts again at the top. */
export const COMBO_MS = 700;

/** A finger held this long is a sit, not a tap. */
export const HOLD_MS = 450;

/** The rungs: what the first, second and third tap in a row each ask for. */
export const TAPS = Object.freeze(['come', 'hop', 'delight']);

/** The one line of guidance, shown until the first tap. */
export const HINT = 'Tap to call · tap again to play · hold to sit';

/**
 * The rung a tap lands on, plus the state the following tap needs. The ladder
 * wraps: a fourth quick tap calls the familiar again rather than doing nothing.
 */
export function tapStep({ streak = 0, at = 0, last = -Infinity, window = COMBO_MS } = {}) {
  const climbed = at - last <= window ? streak + 1 : 1;
  const rung = Math.min(Number.isFinite(climbed) ? climbed : 1, TAPS.length);
  return { kind: TAPS[rung - 1], streak: rung === TAPS.length ? 0 : rung, last: at };
}

/** What a press turned out to be: a drag, a long hold, or a tap. */
export function pressKind({ held = 0, moved = false, hold = HOLD_MS } = {}) {
  if (moved) return 'swipe';
  return held >= hold ? 'sit' : 'tap';
}

/** Water answers with a dive: the familiar swims to the tap rather than walking. */
export const tapKind = (kind, { water = false } = {}) => (kind === 'come' && water ? 'dive' : kind);
