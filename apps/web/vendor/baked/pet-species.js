// Each known token's familiar is its own small creature: its shape from the
// token's logo, its gait and habits from the project and its community. The
// rules and the table behind these numbers are in
// docs/specs/01a261853e6f7976-familiar-species-from-token.md. Every design is
// original: the genre of pocket creatures, never a copy of one.
//
// A species is plain data: how its body is pushed out of round, the parts it
// wears (anchored on the body by direction, so they fit any body), how it walks.
// Directions are in the creature's frame: x to its side, y up, z forward.

import { Group, IcosahedronGeometry, Matrix4, Mesh, Quaternion, Vector3 } from '../../lib/three.js';
import { bulge, FACING, SIDE, UP } from './pet-face.js';
import { ball, bezier, capped, tilted, tube } from './pet-parts.js';
import { SQUASH } from './pet-shaders.js';

const EPS = 1e-4;

/** A figure-frame vector in the creature's frame (x side, y up, z forward), and back. */
export const toCreature = (v) => new Vector3(v.dot(SIDE), v.dot(UP), v.dot(FACING));
export const fromCreature = (c) => new Vector3().addScaledVector(SIDE, c.x).addScaledVector(UP, c.y).addScaledVector(FACING, c.z);
/** Turns the creature's frame into the figure's: every part's anchor wears it. */
export const CREATURE = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(SIDE, UP, FACING));

let sphere = null;
const unitSphere = () => (sphere ??= new IcosahedronGeometry(1, 24));

/**
 * A body as a map from a unit direction (figure frame) to its surface point.
 * No spec: the plain river-stone body, exactly as pet-face.js draws it.
 * spec: scale [x, y, z], pear (wider low), taper [thin, point] (toward the back),
 * under (flatter underneath), box (a rounded cube's exponent), bumps (a muzzle),
 * lumps (how much of the stone's lumpiness stays). Kept left-right symmetric.
 */
export class BodyShape {
  constructor(spec = null) {
    this.spec = spec;
    this.low = null;
  }

  point(dir) {
    if (!this.spec) {
      const b = bulge(dir.x, dir.y, dir.z);
      return new Vector3(dir.x * b, dir.y * b * SQUASH, dir.z * b);
    }
    return fromCreature(this.local(toCreature(dir)));
  }

  /** The outward normal: analytic for the plain body, from the surface itself for a species. */
  normal(dir) {
    if (!this.spec) return new Vector3(dir.x, dir.y / SQUASH, dir.z).normalize();
    const d = dir.clone().normalize();
    const t1 = new Vector3().crossVectors(Math.abs(d.y) < 0.9 ? UP : SIDE, d).normalize();
    const t2 = new Vector3().crossVectors(d, t1);
    const at = (t, k) => this.point(d.clone().addScaledVector(t, k).normalize());
    return at(t1, EPS).sub(at(t1, -EPS)).cross(at(t2, EPS).sub(at(t2, -EPS))).normalize();
  }

  /** The surface point for a unit direction in the creature's frame. */
  local(d) {
    const s = this.spec;
    // The stone's lumps, averaged with their mirror image so both sides match.
    const a = fromCreature(d);
    const b = fromCreature(new Vector3(-d.x, d.y, d.z));
    let r = 1 + ((bulge(a.x, a.y, a.z) + bulge(b.x, b.y, b.z)) / 2 - 1) * (s.lumps ?? 1);
    if (s.box) r /= (Math.abs(d.x) ** s.box + Math.abs(d.y) ** s.box + Math.abs(d.z) ** s.box) ** (1 / s.box);
    for (const bump of s.bumps ?? []) {
      const angle = Math.acos(Math.min(1, Math.max(-1, d.dot(new Vector3(...bump.at).normalize()))));
      r *= 1 + bump.height * Math.exp(-((angle / bump.width) ** 2));
    }
    let [x, y, z] = [d.x * r, d.y * r, d.z * r];
    if (s.pear) {
      x *= 1 - s.pear * d.y;
      z *= 1 - s.pear * d.y;
    }
    if (s.taper && d.z < 0) {
      const k = d.z * d.z;
      x *= 1 - s.taper[0] * k;
      y *= 1 - s.taper[0] * k;
      z *= 1 + s.taper[1] * k;
    }
    if (s.under && d.y < 0) {
      const u = Math.min(1, -d.y / 0.45);
      y *= 1 - s.under * u * u * (3 - 2 * u);
    }
    const [sx, sy, sz] = s.scale ?? [1, 1, 1];
    return new Vector3(x * sx, y * sy * SQUASH, z * sz);
  }

  /** The body's lowest point, over the same directions the body mesh is built from. */
  lowest() {
    if (this.low === null) {
      const position = unitSphere().getAttribute('position');
      const dir = new Vector3();
      let low = Infinity;
      for (let index = 0; index < position.count; index += 1) low = Math.min(low, this.point(dir.fromBufferAttribute(position, index)).y);
      this.low = low;
    }
    return this.low;
  }
}

const ballPiece = (size, extra = {}) => ({ ball: size, ...extra });
const tubePiece = (points, radius, extra = {}) => ({ tube: points, radius, ...extra });

/** The leaf every familiar with no brand wears, on top of whatever body it has. */
const LEAF = {
  slot: 'leaf', at: [0, 1, 0], sink: 0.04, anim: 'sway', pieces: [
    tubePiece([[0, 0, 0], [0, 0.08, 0], [0.02, 0.15, 0.01]], [0.03, 0.025], { colour: 'skin-dark' }),
    ballPiece([0.17, 0.028, 0.08], { offset: [0.1, 0.17, 0.02], tilt: [0, 0.4, 0.5], colour: 'skin' }),
  ],
};

/** Costume kind (KNOWN_CRESTS in apps/web/collector/crests.js) to species. */
export const FORM_OF_KIND = { shiba: 'pup', bars: 'streak', arcs: 'shell', chip: 'chip', ingot: 'pangolin' };

/**
 * A token with no crest is not a ball either: it gets the body its asset class
 * implies. The key is the class core traits already names (packages/core), and
 * the shape is the body word that class prints on the card (orb, spike, block,
 * pillar, hex, arch). Nothing here invents a brand: the class body keeps the
 * sprout's leaf, which is what marks a familiar as one nobody knows.
 */
export const FORM_OF_CLASS = {
  coin: 'disc',
  'onchain-token': 'spike',
  stablecoin: 'drum',
  'tokenized-stock': 'column',
  commodity: 'brick',
  rwa: 'bridge',
};

/** Walker gait multipliers (pet-motion.js RULES): hop length, hop time, rest after a hop, hop height, pause between walks. */
const GAIT = { hop: 1, seconds: 1, rest: 1, arc: 1, pause: 1 };

// Where a species can live. 'water' keeps the familiar in the pond: it starts in
// the water, paths through water only, and a tap on the deck brings it as close
// as the water allows instead of stranding a fish on dry stone. 'either' is for
// the ones that genuinely do both, like the coin turtle.
const MEDIUM = { streak: 'water', shell: 'either' };
export const mediumOf = (form) => MEDIUM[form] ?? 'land';

/**
 * The walk-grid filter for a medium: a swimmer keeps to water cells, a walker to
 * stone ones, and 'either' takes the whole grid. Null means no filter, which is
 * also what the walker falls back to when its own element is missing entirely
 * (a lagoon with no floor cells, a garden with no pond).
 */
export const allowOf = (medium) => (medium === 'either' ? null : (cell) => (medium === 'water' ? cell.kind === 'water' : cell.kind !== 'water'));

export const SPECIES = {
  // BONK: a shiba puppy. Logo: the dog's orange face, cream muzzle. Community: a playful dog meme.
  pup: {
    signature: 'ears',
    body: { scale: [1, 0.94, 1], pear: 0.2, lumps: 0.6, bumps: [{ at: [0, 0.02, 1], width: 0.44, height: 0.26 }] },
    patches: [{ at: [0, -0.06, 1], size: 0.6 }, { at: [0, -0.72, 0.7], size: 0.62 }],
    patchColour: 'trim',
    gait: { hop: 1, seconds: 0.85, rest: 0.6, arc: 1.6, pause: 0.6 },
    parts: [
      { slot: 'ears', at: [0.5, 0.8, 0.05], mirror: true, sink: 0.08, anim: 'flop', pieces: [
        tubePiece([[0, 0, 0], [0.1, 0.3, 0], [0.2, 0.52, -0.02]], [0.24, 0.02], { aspect: [1, 0.42], colour: 'body' }),
        tubePiece([[0, 0.02, 0.055], [0.09, 0.28, 0.06], [0.17, 0.44, 0.04]], [0.15, 0.015], { aspect: [1, 0.25], colour: 'trim' }),
      ] },
      { slot: 'nose', at: [0, 0.22, 1], sink: 0.03, pieces: [ballPiece([0.075, 0.055, 0.06], { colour: 'dark' })] },
      { slot: 'brows', at: [0.3, 0.62, 0.73], mirror: true, sink: 0.02, pieces: [ballPiece([0.06, 0.04, 0.03], { colour: 'trim' })] },
      { slot: 'tail', at: [0, 0.45, -0.9], sink: 0.06, anim: 'wag', pieces: [
        tubePiece([[0, 0, 0], [0, 0.3, -0.3], [0, 0.62, -0.05], [0, 0.45, 0.18]], [0.13, 0.08], { colour: 'body' }),
        ballPiece([0.085, 0.085, 0.085], { offset: [0, 0.45, 0.18], colour: 'trim' }),
      ] },
      { slot: 'paws', at: [0.38, -0.9, 0.38], mirror: true, sink: 0.07, pieces: [ballPiece([0.15, 0.09, 0.18], { offset: [0, -0.02, 0.03], colour: 'trim' })] },
      { slot: 'paws', at: [0.45, -0.85, -0.38], mirror: true, sink: 0.07, pieces: [ballPiece([0.15, 0.09, 0.17], { colour: 'trim' })] },
    ],
  },
  // SOL: a sleek runner. Logo: three slanted bars, teal to purple to green. Project: built for speed.
  streak: {
    signature: 'fins',
    body: { scale: [0.88, 0.96, 1.06], taper: [0.42, 0.32], lumps: 0.5 },
    gait: { hop: 1.45, seconds: 0.72, rest: 0.4, arc: 0.8, pause: 0.7 },
    lean: 0.22,
    parts: [
      { slot: 'fins', at: [0, 0.97, 0.22], sink: 0.05, anim: 'flick', pieces: [tubePiece([[0, 0, 0], [0, 0.2, -0.12], [0, 0.34, -0.3]], [0.16, 0.03], { aspect: [0.3, 1], colour: 'trim' })] },
      { slot: 'fins', at: [0, 0.84, -0.42], sink: 0.05, anim: 'flick', pieces: [tubePiece([[0, 0, 0], [0, 0.18, -0.12], [0, 0.3, -0.28]], [0.15, 0.03], { aspect: [0.3, 1], colour: 'body' })] },
      { slot: 'fins', at: [0, 0.5, -0.86], sink: 0.05, anim: 'flick', pieces: [tubePiece([[0, 0, 0], [0, 0.15, -0.12], [0, 0.25, -0.26]], [0.13, 0.03], { aspect: [0.3, 1], colour: 'dark' })] },
      { slot: 'ears', at: [0.45, 0.72, 0.25], mirror: true, sink: 0.06, anim: 'flop', pieces: [tubePiece([[0, 0, 0], [0.1, 0.18, -0.14], [0.16, 0.26, -0.36]], [0.12, 0.02], { aspect: [1, 0.4], colour: 'body' })] },
      { slot: 'tail', at: [0, 0.05, -1], sink: 0.05, anim: 'trail', pieces: [tubePiece([[0, 0, 0], [0, 0.08, -0.3], [0, -0.06, -0.55], [0, 0.04, -0.8]], [0.07, 0.02], { colour: 'trim' })] },
    ],
  },
  // USDC: a coin turtle. Logo: a blue coin, a white ring, two white arcs. Project: a calm, steady dollar.
  shell: {
    signature: 'arcs',
    body: { scale: [1.14, 0.8, 1.08], under: 0.3, lumps: 0.4, bumps: [{ at: [0, 0.02, 1], width: 0.3, height: 0.34 }] },
    gait: { hop: 0.6, seconds: 1.35, rest: 1.6, arc: 0.45, pause: 1.4 },
    parts: [
      { slot: 'rim', band: { height: -0.12, from: -180, to: 180, radius: 0.075, closed: true }, sink: 0, pieces: [{ colour: 'trim' }] },
      { slot: 'arcs', band: { height: 0.62, from: 28, to: 152, radius: 0.055, lift: 0.01 }, mirror: true, sink: 0, pieces: [{ colour: 'trim' }] },
      { slot: 'legs', at: [0.5, -0.7, 0.45], mirror: true, sink: 0.08, anim: 'tuck', pieces: [tubePiece([[0, 0, 0], [0.04, -0.12, 0.02], [0.06, -0.24, 0.04]], [0.13, 0.11], { colour: 'dark' })] },
      { slot: 'legs', at: [0.5, -0.7, -0.45], mirror: true, sink: 0.08, anim: 'tuck', pieces: [tubePiece([[0, 0, 0], [0.04, -0.12, -0.02], [0.06, -0.24, -0.04]], [0.13, 0.11], { colour: 'dark' })] },
      { slot: 'tail', at: [0, -0.2, -1], sink: 0.04, anim: 'tuck', pieces: [tubePiece([[0, 0, 0], [0, -0.03, -0.1], [0, -0.08, -0.18]], [0.07, 0.02], { colour: 'dark' })] },
    ],
  },
  // NVDAx: a little chip robot. Logo: NVIDIA green and its eye swirl. Project: a share of a chip maker.
  chip: {
    signature: 'antenna',
    body: { box: 4.4, scale: [0.84, 0.88, 0.82], lumps: 0.1 },
    gait: { hop: 0.9, seconds: 0.95, rest: 1.1, arc: 0.6, pause: 1 },
    parts: [
      { slot: 'antenna', at: [0, 1, -0.05], sink: 0.05, anim: 'pulse', pieces: [
        tubePiece([[0, 0, 0], [0, 0.2, 0.02], [0, 0.36, 0.06]], [0.035, 0.03], { colour: 'dark' }),
        ballPiece([0.085, 0.085, 0.085], { offset: [0, 0.4, 0.07], colour: 'trim', glow: 0.5, lit: true }),
      ] },
      { slot: 'pins', at: [1, 0.3, 0], mirror: true, sink: 0.04, pieces: [tubePiece([[0, 0, 0], [0.07, 0, 0], [0.13, 0, 0]], [0.045, 0.045], { aspect: [1, 0.55], colour: 'trim' })] },
      { slot: 'pins', at: [1, -0.05, 0], mirror: true, sink: 0.04, pieces: [tubePiece([[0, 0, 0], [0.07, 0, 0], [0.13, 0, 0]], [0.045, 0.045], { aspect: [1, 0.55], colour: 'trim' })] },
      { slot: 'pins', at: [1, -0.4, 0], mirror: true, sink: 0.04, pieces: [tubePiece([[0, 0, 0], [0.07, 0, 0], [0.13, 0, 0]], [0.045, 0.045], { aspect: [1, 0.55], colour: 'trim' })] },
      { slot: 'swirl', band: { height: 0.62, from: -55, to: 55, radius: 0.035, lift: 0.005 }, sink: 0, pieces: [{ colour: 'trim', glow: 0.35 }] },
      { slot: 'feet', at: [0.38, -0.92, 0.12], mirror: true, sink: 0.06, pieces: [ballPiece([0.15, 0.08, 0.19], { colour: 'dark' })] },
    ],
  },
  // XAUT: a gold-plated pangolin. Logo: a gold coin, gold bars. Project: tokenized gold, heavy and slow.
  pangolin: {
    signature: 'plates',
    body: { scale: [0.9, 0.76, 1.32], taper: [0.26, 0.3], under: 0.16, lumps: 0.5 },
    gait: { hop: 0.72, seconds: 1.2, rest: 1.2, arc: 0.5, pause: 1.3 },
    parts: [
      { slot: 'plates', at: [0, 0.97, 0.22], sink: 0.05, anim: 'gleam', pieces: [ballPiece([0.46, 0.085, 0.26], { offset: [0, 0.03, 0], tilt: [0.1, 0, 0], colour: 'dark', lit: true })] },
      { slot: 'plates', at: [0, 0.92, -0.2], sink: 0.05, anim: 'gleam', pieces: [ballPiece([0.45, 0.085, 0.26], { offset: [0, 0.03, 0], tilt: [-0.25, 0, 0], colour: 'body', lit: true })] },
      { slot: 'plates', at: [0, 0.72, -0.62], sink: 0.05, anim: 'gleam', pieces: [ballPiece([0.42, 0.085, 0.25], { offset: [0, 0.03, 0], tilt: [-0.65, 0, 0], colour: 'dark', lit: true })] },
      { slot: 'plates', at: [0, 0.4, -0.9], sink: 0.05, anim: 'gleam', pieces: [ballPiece([0.36, 0.08, 0.22], { offset: [0, 0.03, 0], tilt: [-1.05, 0, 0], colour: 'body', lit: true })] },
      { slot: 'ears', at: [0.48, 0.66, 0.45], mirror: true, sink: 0.03, pieces: [ballPiece([0.09, 0.09, 0.05], { colour: 'dark' })] },
      { slot: 'tail', at: [0, 0.1, -1], sink: 0.06, anim: 'curl', pieces: [tubePiece([[0, 0, 0], [0, -0.02, -0.3], [0, -0.25, -0.5]], [0.17, 0.05], { colour: 'dark' })] },
      { slot: 'feet', at: [0.45, -0.82, 0.45], mirror: true, sink: 0.06, pieces: [ballPiece([0.12, 0.08, 0.14], { colour: 'dark' })] },
      { slot: 'feet', at: [0.45, -0.82, -0.4], mirror: true, sink: 0.06, pieces: [ballPiece([0.12, 0.08, 0.14], { colour: 'dark' })] },
    ],
  },
  // The class bodies: no brand, so no logo to copy. Each one is the solid its
  // asset class is about, and every one keeps the sprout's leaf.
  // coin (orb): a coin on edge, round to the camera and thin through it.
  disc: { signature: 'leaf', body: { scale: [1.18, 1.18, 0.42] }, parts: [LEAF] },
  // onchain-token (spike): a fresh mint, a teardrop standing on its wide base.
  spike: { signature: 'leaf', body: { scale: [0.86, 1.1, 0.86], pear: 0.9 }, parts: [LEAF] },
  // stablecoin (block): a weight: wide, squat, flat on top and underneath.
  drum: { signature: 'leaf', body: { box: 3, scale: [1.3, 0.64, 1.3] }, parts: [LEAF] },
  // tokenized-stock (pillar): a column, tall and narrow, as a share is a slice.
  column: { signature: 'leaf', body: { box: 6, scale: [0.62, 1.25, 0.62] }, parts: [LEAF] },
  // commodity (hex): a bar of metal, longer than it is wide, sharp-cornered.
  brick: { signature: 'leaf', body: { box: 6, scale: [1.25, 0.6, 0.85] }, parts: [LEAF] },
  // rwa (arch): a bridge: broad over a cut-away underside, like a vault's arch.
  bridge: { signature: 'leaf', body: { scale: [1.15, 1.02, 0.72], under: 0.3, lumps: 0.3 }, parts: [
    LEAF,
    // The arch stands on two piers, which is what makes it read as an arch.
    { slot: 'legs', at: [0.62, -0.62, 0.1], mirror: true, sink: 0.06, pieces: [tubePiece([[0, 0, 0], [0.02, -0.16, 0], [0.03, -0.3, 0]], [0.16, 0.13], { colour: 'skin-dark' })] },
  ] },
  // Nothing known at all: the plain familiar with one leaf in its own colour.
  sprout: { signature: 'leaf', body: null, parts: [LEAF] },
};

const NEUTRAL = { body: '#8fd3b6', trim: '#f4f6f8', dark: '#2a3b44' };
const coloursOf = ({ body, trim, dark }) => ({ body, trim, dark });

/** A piece's colour: a brand colour by key, a literal hex, or null for the familiar's own skin. */
export const resolveColour = (key, colours) => (key?.startsWith('#') ? key : key?.startsWith('skin') ? null : colours[key] ?? null);

/**
 * What to build for a costume (petCostume in crests.js): one parent's species,
 * body, colours and gait; an offspring also wears the other parent's signature
 * part in that parent's colours, in place of its own part in that slot.
 * force picks a species outright (tests, and the lab's switcher).
 */
export function recipeFor(costume = null, force = null, classKey = null) {
  const marks = costume?.marks ?? [];
  const pick = marks.at(-1) ?? null;
  const form = force ?? FORM_OF_KIND[pick?.kind] ?? FORM_OF_CLASS[classKey] ?? 'sprout';
  const species = SPECIES[form];
  const own = pick && FORM_OF_KIND[pick.kind] === form ? coloursOf(costume) : NEUTRAL;
  const donors = marks.slice(0, -1)
    .map((mark) => ({ form: FORM_OF_KIND[mark.kind], colours: coloursOf(mark) }))
    .filter((donor) => donor.form && donor.form !== form);
  const taken = new Set(donors.map((donor) => SPECIES[donor.form].signature));
  const partOf = (spec, from, colours) => ({ slot: spec.slot, from, spec, colours, baseColour: resolveColour(spec.pieces[0].colour, colours) });
  return {
    form,
    medium: mediumOf(form),
    body: species.body,
    gait: { ...GAIT, ...species.gait },
    lean: species.lean ?? 0,
    patches: species.patches ?? [],
    patchColour: species.patchColour ? resolveColour(species.patchColour, own) : null,
    parts: [
      ...species.parts.filter((spec) => !taken.has(spec.slot)).map((spec) => partOf(spec, form, own)),
      ...donors.flatMap((donor) => SPECIES[donor.form].parts
        .filter((spec) => spec.slot === SPECIES[donor.form].signature)
        .map((spec) => partOf(spec, donor.form, donor.colours))),
    ],
  };
}

const unit = ([x, y, z], flip) => new Vector3(x * flip, y, z).normalize();

/** A band's direction at fraction s of its sweep: height up the body, azimuth from the front (degrees). */
function bandDir({ height, from, to }, flip, s) {
  const [a, b] = flip < 0 ? [-to, -from] : [from, to];
  const phi = ((a + (b - a) * s) * Math.PI) / 180;
  const ring = Math.sqrt(1 - height * height);
  return new Vector3(ring * Math.sin(phi), height, ring * Math.cos(phi));
}

/** One piece's mesh shape, in the creature's frame around its part's anchor. */
function pieceGeometry(piece, part, flip, shape, anchor) {
  const mirror = (p) => [p[0] * flip, p[1], p[2]];
  if (part.band) {
    const { radius, lift = 0, closed = false } = part.band;
    const path = (s) => {
      const dir = fromCreature(bandDir(part.band, flip, s));
      return toCreature(shape.point(dir)).addScaledVector(toCreature(shape.normal(dir)), lift + radius * 0.35).sub(anchor);
    };
    return tube({ path, radius: closed ? () => radius : (s) => radius * capped(s, 0.08), segments: [closed ? 64 : 28, 10], closed });
  }
  if (piece.ball) {
    const geometry = tilted(ball(piece.ball), [piece.tilt?.[0] ?? 0, (piece.tilt?.[1] ?? 0) * flip, (piece.tilt?.[2] ?? 0) * flip]);
    return geometry.translate(...mirror(piece.offset ?? [0, 0, 0]));
  }
  const points = piece.tube.map(mirror);
  const [r0, r1] = piece.radius;
  return tube({ path: (s) => bezier(points, s), radius: (s) => (r0 + (r1 - r0) * s) * capped(s), aspect: piece.aspect ?? [1, 1], segments: piece.segments ?? [20, 10] });
}

/**
 * Build a recipe's parts on a body shape. material(look) makes each piece's
 * material from { colour (hex, or null for the skin), skin, glow, lit }. Returns
 * the group (figure frame, unit body), each part's anchor (pivot) and the
 * creature's lowest point, body and parts together.
 */
export function buildParts(recipe, shape, material) {
  const group = new Group();
  const parts = [];
  for (const part of recipe.parts) {
    const { spec } = part;
    const twins = spec.mirror ? [1, -1] : [1];
    twins.forEach((flip, twin) => {
      const dir = fromCreature(spec.band ? bandDir(spec.band, flip, 0.5) : unit(spec.at, flip));
      const pivot = new Group();
      pivot.position.copy(shape.point(dir));
      pivot.quaternion.copy(CREATURE);
      const anchor = toCreature(pivot.position);
      const inward = toCreature(shape.normal(dir)).multiplyScalar(-(spec.sink ?? 0));
      for (const piece of spec.pieces) {
        const geometry = pieceGeometry(piece, spec, flip, shape, anchor).translate(inward.x, inward.y, inward.z);
        const look = { colour: resolveColour(piece.colour, part.colours), skin: piece.colour?.startsWith('skin') ? piece.colour : null, glow: piece.glow ?? 0, lit: Boolean(piece.lit) };
        const mesh = new Mesh(geometry, material(look));
        mesh.userData.look = look;
        pivot.add(mesh);
      }
      group.add(pivot);
      const index = parts.filter((other) => other.slot === spec.slot && other.mirrored === (twin === 1)).length;
      parts.push({ slot: spec.slot, from: part.from, spec, mirrored: twin === 1, pivot, dir, anim: spec.anim ?? null, index });
    });
  }
  group.updateMatrixWorld(true);
  let bottom = shape.lowest();
  const v = new Vector3();
  group.traverse((node) => {
    const position = node.geometry?.getAttribute('position');
    if (!position) return;
    for (let index = 0; index < position.count; index += 1) bottom = Math.min(bottom, v.fromBufferAttribute(position, index).applyMatrix4(node.matrixWorld).y);
  });
  return { group, parts, bottom };
}

const shapes = new Map();
/** One BodyShape per body spec, kept: its lowest point and body mesh are worth computing once. */
export function shapeFor(spec) {
  const key = JSON.stringify(spec);
  if (!shapes.has(key)) shapes.set(key, new BodyShape(spec));
  return shapes.get(key);
}
