/**
 * The maths behind the sealed-offspring pack: how far a swipe has torn it, how
 * the pack leans, and where the confetti and sparkles go. Everything is seeded
 * from the offspring's genome, so one child always opens the same way. No DOM
 * here; booster.js turns these numbers into motion.
 */

/** Past this share of the strip, letting go finishes the tear. */
export const TEAR_COMMIT = 0.45;

/** A swipe of this share of the pack width tears the whole strip. */
const FULL_SWIPE = 0.8;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const round = (value, step = 1) => Math.round(value / step) * step;

/** Horizontal finger travel to tear progress (0..1) and side (1 = left to right). */
export function tearProgress(dx, width) {
  if (!(width > 0) || !Number.isFinite(dx)) return { progress: 0, dir: 1 };
  return { progress: round(clamp(Math.abs(dx) / (width * FULL_SWIPE), 0, 1), 0.001), dir: dx < 0 ? -1 : 1 };
}

/**
 * Pointer or phone position, 0..1 on each axis with 0.5 at rest, to the pack's
 * lean in degrees and the holo sheen offset in percent.
 */
export function tiltFrom({ x = 0.5, y = 0.5 } = {}) {
  const px = clamp(Number.isFinite(x) ? x : 0.5, 0, 1);
  const py = clamp(Number.isFinite(y) ? y : 0.5, 0, 1);
  return {
    rx: round((0.5 - py) * 16, 0.01) + 0,
    ry: round((px - 0.5) * 20, 0.01) + 0,
    sheen: round(px * 100, 0.1),
  };
}

function seedOf(genome, salt) {
  const hex = String(genome ?? '').replace(/[^0-9a-f]/gi, '');
  let seed = 0x9e3779b9 ^ salt;
  for (let i = 0; i < hex.length; i += 8) seed = Math.imul(seed ^ parseInt(hex.slice(i, i + 8), 16), 0x85ebca6b) >>> 0;
  return seed >>> 0;
}

/** mulberry32: small, fast and the same everywhere. */
function random(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = (rand, list) => list[Math.floor(rand() * list.length)];

/**
 * Pixel bits thrown up from the tear line. x is percent across the pack;
 * dx/dy are the peak offset in px; colour indexes the caller's palette of six.
 */
export function confettiPlan(genome, count = 28) {
  const rand = random(seedOf(genome, 0x51));
  return Array.from({ length: count }, () => ({
    x: round(4 + rand() * 92),
    dx: round((rand() - 0.5) * 300),
    dy: -round(120 + rand() * 130),
    w: pick(rand, [2, 3, 4, 6]),
    h: pick(rand, [2, 3, 4]),
    rot: round((rand() - 0.5) * 720),
    delay: round(rand() * 160),
    duration: round(900 + rand() * 500),
    colour: Math.floor(rand() * 6),
  }));
}

/** Four-point stars over the stage, in percent of the hero, that twinkle once. */
export function sparklePlan(genome, count = 14, salt = 0x5b) {
  const rand = random(seedOf(genome, salt));
  return Array.from({ length: count }, () => ({
    x: round(8 + rand() * 84),
    y: round(10 + rand() * 70),
    delay: round(rand() * 1400),
    scale: pick(rand, [2, 3]),
  }));
}
