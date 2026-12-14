// The parts a species wears (ears, tails, fins, legs, rims) and how they move.
//
// Every part is a smooth tube or ball built on a PlaneGeometry grid, so it is
// indexed and smooth-shaded like the body (no facets: the look is never low
// poly), with normals taken from the surface itself. Shapes are given in the
// creature's own frame: x to its side, y up, z forward (pet-species.js turns
// that frame into the figure's). See docs/specs/01a261853e6f7976-familiar-species-from-token.md.

import { PlaneGeometry, Quaternion, Vector3 } from '../../lib/three.js';

const EPS = 1e-4;
const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const Z = new Vector3(0, 0, 1);

/** Normal of map at (u, v): the cross of the two grid directions, which is also the side a triangle faces. */
function normalAt(map, u, v, clampU) {
  const du = map(clampU(u + EPS), v).sub(map(clampU(u - EPS), v));
  const dv = map(u, v + EPS).sub(map(u, v - EPS));
  return du.cross(dv);
}

/** A smooth surface from map(u, v) over a segU x segV grid; u wraps round when closed. */
export function surface(map, segU, segV, closed = false, normalFloor = 1e-16) {
  const geometry = new PlaneGeometry(1, 1, segU, segV);
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  const uv = geometry.getAttribute('uv');
  const clampU = closed ? (u) => ((u % 1) + 1) % 1 : (u) => Math.min(1, Math.max(0, u));
  for (let index = 0; index < position.count; index += 1) {
    const u = uv.getX(index);
    const v = uv.getY(index);
    const p = map(u, v);
    position.setXYZ(index, p.x, p.y, p.z);
    let n = normalAt(map, u, v, clampU);
    // At a closed end the ring has shrunk to a point: take the normal just inside it.
    if (n.lengthSq() < normalFloor) n = normalAt(map, u < 0.5 ? 0.004 : 0.996, v, clampU);
    n.normalize();
    normal.setXYZ(index, n.x, n.y, n.z);
  }
  geometry.computeBoundingSphere();
  return geometry;
}

/** A point along a Bezier curve through the control points (any count). */
export function bezier(points, t) {
  let row = points.map((p) => new Vector3(...p));
  while (row.length > 1) row = row.slice(1).map((p, index) => row[index].clone().lerp(p, t));
  return row[0];
}

/**
 * A tube along path(s), s in 0..1: radius(s) across, aspect [w, d] squashes the
 * cross-section (w along the side reference, d across it). Open tubes close
 * both ends in round caps; a closed one loops.
 */
export function tube({ path, radius, aspect = [1, 1], segments = [24, 12], closed = false, side = X, ends = true, normalFloor }) {
  // Open tubes take more rings near the ends, where the caps curve fastest.
  const along = closed || !ends ? (u) => u : (u) => 0.5 - 0.5 * Math.cos(Math.PI * u);
  const frame = (s) => {
    const tangent = path(Math.min(1, s + EPS)).sub(path(Math.max(0, s - EPS))).normalize();
    const reference = Math.abs(tangent.dot(side)) > 0.95 ? (side === X ? Y : X) : side;
    const w = reference.clone().addScaledVector(tangent, -reference.dot(tangent)).normalize();
    return { w, d: new Vector3().crossVectors(tangent, w) };
  };
  const map = (u, v) => {
    const s = along(closed ? ((u % 1) + 1) % 1 : u);
    const { w, d } = frame(s);
    const r = radius(s);
    const angle = Math.PI * 2 * v;
    return path(s).addScaledVector(w, r * aspect[0] * Math.cos(angle)).addScaledVector(d, -r * aspect[1] * Math.sin(angle));
  };
  return surface(map, segments[0], segments[1], closed, normalFloor);
}

/** A round cap profile: 0 at the ends, 1 once a fraction `cap` in. */
export const capped = (s, cap = 0.12) => {
  const end = (x) => Math.sqrt(Math.max(0, 1 - (1 - Math.min(1, x / cap)) ** 2));
  return end(s) * end(1 - s);
};

/** An ellipsoid with radii [x, y, z], centred on the origin. */
export function ball([rx, ry, rz], segments = [16, 14]) {
  return tube({
    path: (s) => new Vector3(0, -ry * Math.cos(Math.PI * s), 0),
    radius: (s) => Math.sin(Math.PI * s),
    aspect: [rx, rz],
    segments,
    ends: false,
  });
}

/** Turn a piece by Euler angles [x, y, z] (radians, creature frame). */
export function tilted(geometry, [x = 0, y = 0, z = 0] = []) {
  if (x || y || z) {
    const q = new Quaternion().setFromAxisAngle(Z, z).multiply(new Quaternion().setFromAxisAngle(Y, y)).multiply(new Quaternion().setFromAxisAngle(X, x));
    geometry.applyQuaternion(q);
  }
  return geometry;
}

const wave = (t, rate, phase = 0) => Math.sin(t * rate + phase);

/**
 * How a part moves this frame: a turn [x, y, z] in the creature's frame about
 * its anchor, a scale, and how bright its glow is. state carries the clock (t),
 * moving (0..1, eased), landed (seconds since the last landing) and react (0..1,
 * eased, after a tap). A part on the right mirrors the turn of its left twin.
 */
export function partMotion(anim, state, { mirrored = false, index = 0 } = {}) {
  const { t, moving, landed, react } = state;
  const flip = mirrored ? -1 : 1;
  const out = { turn: [0, 0, 0], scale: 1, glow: null };
  switch (anim) {
    case 'wag': // a dog's tail: always going, faster when it runs or is happy
      out.turn[1] = 0.45 * wave(t, 11 + 7 * moving + 10 * react);
      break;
    case 'flop': // ears that bounce when it lands
      out.turn[2] = flip * (0.06 * wave(t, 3.1, index) - 0.32 * Math.exp(-landed * 7) * (landed < 1 ? 1 : 0));
      break;
    case 'flick': // fins fold back as it runs
      out.turn[0] = -0.45 * moving + 0.05 * wave(t, 4, index);
      break;
    case 'trail': // a streamer that swings behind
      out.turn[1] = (0.12 + 0.25 * moving) * wave(t, 5.2);
      out.turn[0] = 0.08 * wave(t, 3.3);
      break;
    case 'sway': // a leaf or an antenna stalk in a light breeze
      out.turn[2] = flip * 0.1 * wave(t, 2.2, index);
      out.turn[0] = 0.07 * wave(t, 1.7, index);
      break;
    case 'pulse': // a light that blinks while it rests, stays lit as it moves and flashes on a tap
      out.turn[2] = 0.08 * wave(t, 2.2);
      out.glow = Math.min(2.2, 0.25 + 0.45 * (0.5 + 0.5 * wave(t, 3.4)) * (1 - moving) + 0.7 * moving + 1.4 * react);
      break;
    case 'tuck': // legs pulled in on a tap
      out.scale = 1 - 0.7 * react;
      break;
    case 'curl': // a tail tucked under on a tap
      out.turn[0] = 1.2 * react;
      break;
    case 'gleam': // light sliding across plates, one after another
      out.glow = 0.5 * Math.max(0, wave(t, 1.4, -index * 0.7)) ** 10;
      break;
    default:
      break;
  }
  return out;
}
