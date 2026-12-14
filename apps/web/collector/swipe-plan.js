/**
 * The maths behind swiping between habitats: is this pointer travel a page turn
 * or a tap on the pet, how far has the strip moved, and where does it land.
 *
 * No DOM here; app.js turns these numbers into pixels. The hard part is not the
 * turn, it is living beside the tap: the plate calls the familiar to the spot
 * you touched, so a gesture that ends as a tap must stay a tap, and a gesture
 * that becomes a swipe must never also move the pet.
 */

/** Travel, in CSS pixels, that a pointer must cover sideways to count as a swipe. */
export const SWIPE_PX = 48;

/** Sideways travel has to beat vertical travel by this much, or it is a scroll. */
export const SWIPE_SLOPE = 1.4;

/** How far the strip follows the finger, as a share of the stage width. */
const DRAG_FULL = 0.55;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/**
 * What a pointer movement means. `slop` has to be crossed before anything is
 * called a swipe, so a tap with a shaky thumb still calls the pet.
 */
export function gestureOf({ dx = 0, dy = 0, slop = SWIPE_PX, slope = SWIPE_SLOPE } = {}) {
  const across = Number.isFinite(dx) ? dx : 0;
  const down = Number.isFinite(dy) ? dy : 0;
  if (Math.abs(across) < slop || Math.abs(across) < Math.abs(down) * slope) return 'tap';
  return across < 0 ? 'next' : 'prev';
}

/**
 * Index of the asset a swipe lands on, wrapping at both ends so the shelf loops.
 * `steps` is +1 for the next asset and -1 for the previous one.
 */
export function stepIndex(index, steps, count) {
  if (!(count > 0)) return 0;
  const from = Number.isFinite(index) ? Math.trunc(index) : 0;
  return (((from + (Number.isFinite(steps) ? Math.trunc(steps) : 0)) % count) + count) % count;
}

/**
 * Where a swipe lands, or null when the shelf has nowhere to turn: an empty
 * shelf, an asset that is not on it, or a loop of one — a search that matches a
 * single asset (owner, 2026-12-11: "sliding when no more asset break the ui").
 * The caller must do nothing in that case; the plate has already faded out.
 */
export function swipeLanding({ order = [], id = null, steps = 1 } = {}) {
  const shelf = Array.isArray(order) ? order : [];
  const at = shelf.indexOf(id);
  if (at < 0 || shelf.length < 2) return null;
  const next = shelf[stepIndex(at, steps, shelf.length)];
  return next === id ? null : next;
}

/**
 * How far the strip sits while a finger holds it, as a share of the stage width,
 * and whether letting go here turns the page. Negative is the next asset.
 *
 * The shelf loops, so there is no end to push against: one threshold, the same
 * 48 px the gesture itself needed, decides the turn.
 */
export function dragOf({ dx = 0, width = 0, slop = SWIPE_PX } = {}) {
  const stage = Number.isFinite(width) && width > 0 ? width : 1;
  const travel = Number.isFinite(dx) ? dx : 0;
  return { offset: clamp(travel / (stage * DRAG_FULL), -1, 1), release: Math.abs(travel) >= slop };
}
