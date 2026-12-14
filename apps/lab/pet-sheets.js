// A familiar for a token with no authored sheet: the long tail of the catalogue.
//
// The rule is the one written in docs/specs/01a2643448457557-familiar-characters.md,
// "The long tail": the asset class picks the plan, the costume picks the paints,
// a stable seed shakes the proportions, and nothing is authored per token. A
// token whose brand has a sheet (pet-character.js, SHEETS) keeps it; everything
// else is built here, so no asset falls back to the plain stone.
//
// A sheet is the same declarative data an authored one is, so it goes through the
// same mesher, the same face and the same validation (validateSheet).

/**
 * Plans by crest kind (apps/web/collector/crests.js). Each is a set of
 * multipliers over the one walker template: how tall its legs are, how wide its
 * body sits, how large its head reads. A stock is a tall wader, a commodity a low
 * hauler, and anything unknown walks in the middle.
 */
export const PLAN_OF_KIND = Object.freeze({
  chip: Object.freeze({ plan: 'wader', legs: 1.22, stride: 1.06, head: 0.92, girth: 0.96, tail: 0.9, ears: [0.09, 0.22, 0.065], gait: { hop: 0.5, seconds: 1.25, rest: 1.1, arc: 0.55, pause: 1.0 } }),
  ingot: Object.freeze({ plan: 'hauler', legs: 0.82, stride: 0.94, head: 1.06, girth: 1.12, tail: 0.8, ears: [0.14, 0.1, 0.075], gait: { hop: 0.45, seconds: 1.5, rest: 1.5, arc: 0.4, pause: 1.3 } }),
  default: Object.freeze({ plan: 'walker', legs: 1, stride: 1, head: 1, girth: 1, tail: 1, ears: [0.11, 0.155, 0.065], gait: { hop: 0.7, seconds: 1.1, rest: 0.9, arc: 0.85, pause: 0.8 } }),
});

/**
 * The lore a derived familiar is born with. A derived character is still a
 * character, so it is introduced like one: an epithet by class, and a line that
 * reads as a life rather than an apology for a missing sheet.
 */
export const LORE = Object.freeze({
  chip: Object.freeze({
    epithet: 'the ledger drifter',
    lines: Object.freeze([
      'Hatched from a mark of its own colours, it walks the edge of the ledger and counts the coins nobody has claimed.',
      'It reads the chain the way a dog reads a pavement: one scent at a time, and every one of them interesting.',
      'Small, quick and nosy, it follows the flow of value around the pool and reports back to no one in particular.',
    ]),
  }),
  ingot: Object.freeze({
    epithet: 'the vault keeper',
    lines: Object.freeze([
      'It sits on the edge of the vault, heavy and content, and turns every gust into one small, careful hop.',
      'Slow to move and impossible to rush, it has outlasted every chart drawn above its head.',
      'It measures a day by what got stacked, not by what got said, and it is very good at stacking.',
    ]),
  }),
  default: Object.freeze({
    epithet: 'the uncrested',
    lines: Object.freeze([
      'No crest is written for it yet, so it keeps its own company and paints itself from its mark.',
      'It arrived without a legend and made one out of weather, patience and the colour of its own token.',
      'It has no herald and needs none: the pool knows its shape, and the stones know its step.',
    ]),
  }),
});

const HEX = /^#[0-9a-f]{6}$/i;
const clamp255 = (value) => Math.max(0, Math.min(255, Math.round(value)));
const channel = (hex, at) => parseInt(hex.slice(at, at + 2), 16);
const toHex = (rgb) => `#${rgb.map((value) => clamp255(value).toString(16).padStart(2, '0')).join('').toUpperCase()}`;

/** A colour moved toward white (share > 0) or toward black (share < 0). */
function toward(hex, share) {
  if (!HEX.test(hex ?? '')) return null;
  const mix = (at) => (share >= 0 ? channel(hex, at) + (255 - channel(hex, at)) * share : channel(hex, at) * (1 + share));
  return toHex([mix(1), mix(3), mix(5)]);
}

/** A stable 32-bit seed from the token's own colours and kind: same asset, same animal. */
function seedOf(costume) {
  const text = `${costume?.kind ?? '?'}:${costume?.body ?? ''}:${costume?.trim ?? ''}`;
  let hash = 2166136261;
  for (let at = 0; at < text.length; at += 1) {
    hash ^= text.charCodeAt(at);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** mulberry32: a tiny deterministic generator, so a rebuild never reshuffles the animal. */
function randomOf(seed) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The sheet for a costume with no authored one, or null when there is no costume
 * to read a colour from. Four paints at most, besides the ink, as a sheet allows.
 */
export function generatedSheet(costume) {
  if (!costume || !HEX.test(costume.body ?? '')) return null;
  // The kind is on the costume's last mark, not on the costume itself
  // (petCostume() in collector/crests.js splits it out); reading it from the
  // wrong place silently gives every asset the default plan.
  const kind = costume.marks?.at(-1)?.kind ?? costume.kind ?? 'unknown';
  const plan = PLAN_OF_KIND[kind] ?? PLAN_OF_KIND.default;
  const random = randomOf(seedOf(costume));
  const shake = (spread) => 1 + (random() * 2 - 1) * spread;
  const trim = HEX.test(costume.trim ?? '') ? costume.trim : toward(costume.body, 0.72);
  const body = costume.body;
  const ink = HEX.test(costume.dark ?? '') ? toward(costume.dark, -0.25) : toward(body, -0.82);
  const legs = plan.legs * shake(0.08);
  const girth = plan.girth * shake(0.06);
  const head = plan.head * shake(0.05);
  const tail = plan.tail * shake(0.12);
  const stride = plan.stride * shake(0.07);
  const hip = 0.34 * legs;
  const headY = 0.55 + 0.28 * legs;
  return {
    // The id keys the built mesh (live-pet characterFor): it has to name the
    // paints as well as the plan, or a second generated token of the same class
    // inherits the first one's mesh and wears someone else's colour.
    id: `tail-${kind}-${body.replace('#', '').toLowerCase()}`,
    name: `${kind} familiar`,
    about: 'A familiar derived from its asset class and its costume: no brand sheet exists for this token.',
    epithet: LORE[kind]?.epithet ?? LORE.default.epithet,
    lore: (LORE[kind] ?? LORE.default).lines[Math.floor(random() * (LORE[kind] ?? LORE.default).lines.length)],
    plan: plan.plan,
    medium: 'land',
    gait: plan.gait,
    palette: {
      body,
      light: toward(body, 0.42) ?? trim,
      white: trim,
      ink,
    },
    groups: {
      body: { blend: { voxel: 0.012, melt: 16 } },
      head: { pivot: [0, headY - 0.11, 0.19], idleTilt: 7 },
      ears: { pivot: 'head' },
    },
    face: {
      on: 'head',
      eyes: { lateral: 0.43, vertical: 0.07, scale: 1.34, ratio: 1.18 },
      blush: { lateral: 0.65, vertical: -0.16 },
      mouth: { vertical: -0.39, width: 1.4 },
      nose: { vertical: -0.17, size: [0.035, 0.022, 0.02], paint: 'ink' },
    },
    signature: ['tail', 'ear'],
    notes: [
      'Generated: the class picks the plan, the costume the paints, the seed the proportions.',
      'It has to pass validateSheet like an authored sheet, and it does: its head and torso are shaped, not bare ellipsoids.',
    ],
    forms: [
      {
        name: 'torso', role: 'torso', group: 'body', kind: 'blob', paint: 'body',
        at: [0, 0.18 + hip, -0.04 * girth], scale: [0.46 * girth, 0.42 * girth, 0.52 * girth],
        bumps: [{ at: [0, -1, 0], width: 1.2, height: -0.26 }],
        regions: [{ at: [0, -0.16, 0.36], radii: [0.29 * girth, 0.25 * girth, 0.25 * girth], paint: 'light' }],
      },
      { name: 'leg.front', role: 'leg', group: 'body', kind: 'tube', mirror: true, points: [[0.26 * girth, 0.03, 0.18 * stride], [0.26 * girth, 0.3 * legs, 0.16 * stride]], radius: [0.085, 0.1], paint: 'light' },
      { name: 'leg.back', role: 'leg', group: 'body', kind: 'tube', mirror: true, points: [[0.28 * girth, 0.03, -0.3 * stride], [0.28 * girth, 0.28 * legs, -0.28 * stride]], radius: [0.09, 0.105], paint: 'light' },
      { name: 'paw.front', role: 'paw', group: 'body', kind: 'blob', mirror: true, at: [0.27 * girth, 0.05, 0.22 * stride], scale: [0.114 * girth, 0.062, 0.143], paint: 'light' },
      { name: 'paw.back', role: 'paw', group: 'body', kind: 'blob', mirror: true, at: [0.29 * girth, 0.05, -0.34 * stride], scale: [0.11 * girth, 0.062, 0.13], paint: 'light' },
      {
        name: 'head', role: 'head', group: 'head', kind: 'blob', paint: 'body',
        at: [0, headY, 0.29], scale: [0.35 * head, 0.31 * head, 0.31 * head],
        bumps: [{ at: [0.72, -0.42, 0.55], width: 0.72, height: 0.16, mirror: true }],
        regions: [{ at: [0, -0.21, 0.28], radii: [0.23 * head, 0.14 * head, 0.14 * head], paint: 'light' }],
      },
      {
        name: 'ear', role: 'ear', group: 'ears', kind: 'blob', mirror: true,
        at: [0.21 * head, headY + 0.21 * head, 0.21], scale: [...plan.ears], paint: 'body',
        regions: [{ at: [0.012, 0.025, 0.049], radii: [plan.ears[0] * 0.65, plan.ears[1] * 0.63, 0.035], paint: 'light' }],
      },
      { name: 'tail', role: 'tail', group: 'body', kind: 'tube', points: [[0, 0.2 + hip, -0.44 * girth], [0, 0.26 + hip, -0.61 * girth], [0.08, 0.36 + hip, (-0.44 - 0.37 * tail) * girth]], radius: [0.068, 0.037], paint: 'light' },
    ],
  };
}
