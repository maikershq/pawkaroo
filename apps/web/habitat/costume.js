// Brand costumes for the 3D pet. The species body stays (it says what kind of
// asset this is) and so does the motion the data gives it; the costume says
// which asset: the brand's colours on the body, its mark on the head, and at
// most one moving part. Everything is merged per frame of reference, so a
// costume costs two draw calls at most, the merged eyes already pay one back.
//
// Coordinates are in units of the body radius `r`, centred on the body. The
// head frame faces the camera's corner (+z), the way the eyes do.

import { BoxGeometry, Color, ConeGeometry, IcosahedronGeometry, Quaternion, TorusGeometry, Vector3 } from '../lib/three.js';
import { MeshBuilder } from './kit.js';

export const COSTUME_KINDS = Object.freeze(['shiba', 'bars', 'arcs', 'chip', 'ingot']);

/** Where the eyes sit, in the head frame; marks on the face are placed around them. */
export const EYE_Z = 0.92;

// Half extents of each species body in units of r: top, bottom, the sides,
// and `front`, how far its surface is along the head's forward direction (a
// block's corner faces the camera, so its front is the corner).
const EXTENT = {
  orb: { top: 1, bottom: -1, x: 0.95, z: 0.95, front: 0.95 },
  spike: { top: 1, bottom: -1, x: 0.95, z: 0.95, front: 0.95 },
  block: { top: 0.85, bottom: -0.85, x: 0.85, z: 0.85, front: 1.2 },
  pillar: { top: 1.22, bottom: -1.22, x: 0.62, z: 0.62, front: 0.64 },
  hex: { top: 0.75, bottom: -0.75, x: 0.82, z: 0.95, front: 0.85 },
  arch: { top: 1, bottom: -1, x: 1, z: 0.55, front: 0.78 },
};
export const extentOf = (body) => EXTENT[body] ?? EXTENT.orb;

const Y = new Vector3(0, 1, 0);
const Z = new Vector3(0, 0, 1);
const turn = (axis, angle) => new Quaternion().setFromAxisAngle(axis, angle);
const scaled = (r, [x, y, z]) => [x * r, y * r, z * r];

/**
 * The species body, painted in the brand's colours. `flat` is one colour,
 * `gradient` runs bottom to top through dark to trim (Solana's purple to
 * green), `top` brightens toward trim above 60 % of the height (gold).
 */
export function dressBody(geometry, costume, r, body) {
  const { top, bottom } = extentOf(body);
  const main = new Color(costume.body);
  const trim = new Color(costume.trim);
  const dark = new Color(costume.dark);
  const colourAt = (vertex) => {
    const t = Math.min(1, Math.max(0, (vertex.y / r - bottom) / (top - bottom)));
    if (costume.shade === 'gradient') return t < 0.5 ? main.clone().lerp(dark, t * 2) : dark.clone().lerp(trim, (t - 0.5) * 2);
    if (costume.shade === 'top') return t <= 0.6 ? main : main.clone().lerp(trim, ((t - 0.6) / 0.4) * 0.8);
    return main;
  };
  return new MeshBuilder().add(geometry, { colourAt }).build();
}

const HEAD = {
  // Pointed ears with cream insides, a cream muzzle and a dark nose.
  shiba(builder, r, extent, c) {
    for (const side of [-1, 1]) {
      const tilt = turn(Z, -side * 0.38);
      const ear = [side * 0.52, extent.top + 0.2, 0.02];
      builder.add(new ConeGeometry(r * 0.36, r * 0.78, 4), { position: scaled(r, ear), rotation: tilt, colour: c.body });
      builder.add(new ConeGeometry(r * 0.2, r * 0.5, 4), { position: scaled(r, [ear[0], ear[1] - 0.08, 0.17]), rotation: tilt, colour: c.trim });
    }
    builder.add(new IcosahedronGeometry(r * 0.42, 0), { position: scaled(r, [0, -0.24, EYE_Z - 0.14]), scale: [1.15, 0.72, 0.8], colour: c.trim });
    builder.add(new BoxGeometry(r * 0.18, r * 0.12, r * 0.12), { position: scaled(r, [0, -0.13, EYE_Z + 0.2]), colour: c.dark });
  },
  // A white dollar sign on the chest: an S of three bars and two joins, and a stroke through it.
  arcs(builder, r, extent, c) {
    const z = extent.front + 0.03;
    for (const [x, y, w, h] of [[0, -0.12, 0.32, 0.07], [0, -0.3, 0.32, 0.07], [0, -0.48, 0.32, 0.07], [-0.13, -0.21, 0.07, 0.16], [0.13, -0.39, 0.07, 0.16], [0, -0.3, 0.06, 0.52]]) {
      builder.add(new BoxGeometry(r * w, r * h, r * 0.08), { position: scaled(r, [x, y, z]), colour: c.trim });
    }
  },
  // The NVIDIA eye: a white lens behind the pet's own eyes.
  chip(builder, r, extent, c) {
    builder.add(new IcosahedronGeometry(r * 0.5, 0), { position: scaled(r, [0, 0.18, EYE_Z - 0.08]), scale: [1.5, 0.56, 0.22], colour: c.trim });
  },
  // A pale T on the chest, the coin's letter.
  ingot(builder, r, extent, c) {
    const z = extent.front + 0.03;
    builder.add(new BoxGeometry(r * 0.56, r * 0.13, r * 0.1), { position: scaled(r, [0, -0.14, z]), colour: c.trim });
    builder.add(new BoxGeometry(r * 0.13, r * 0.42, r * 0.1), { position: scaled(r, [0, -0.36, z]), colour: c.trim });
  },
};

const MOVING = {
  // A curled tail over the back, pivoting where it meets the body.
  shiba(builder, r, extent, c) {
    builder.add(new TorusGeometry(r * 0.3, r * 0.1, 3, 8, Math.PI * 1.3), { position: scaled(r, [0, 0.3, 0]), rotation: turn(Y, Math.PI / 2), colour: c.body });
    builder.add(new IcosahedronGeometry(r * 0.12, 0), { position: scaled(r, [0, 0.62, 0]), colour: c.trim });
    return { anchor: [0, 0.35, -extent.z * 0.9] };
  },
  // The logo's three bars as speed lines trailing off the pet's left side.
  bars(builder, r, extent, c) {
    [[0.32, 0.12, c.trim], [0, -0.12, c.dark], [-0.32, 0.12, c.body]].forEach(([y, shift, colour]) => {
      builder.add(new BoxGeometry(r * 0.8, r * 0.17, r * 0.17), { position: scaled(r, [-0.5 + shift, y, 0]), colour });
    });
    return { anchor: [-extent.x - 0.18, 0, 0] };
  },
  // USDC's two arcs, either side of the body like the logo's brackets.
  arcs(builder, r, extent, c) {
    const sweep = Math.PI * 0.62;
    for (const start of [-sweep / 2, Math.PI - sweep / 2]) {
      builder.add(new TorusGeometry(r * 1.3, r * 0.08, 3, 14, sweep), { rotation: turn(Z, start), colour: c.trim });
    }
    return { anchor: [0, 0, 0] };
  },
  // Chip pins: three short legs on each side of the base.
  chip(builder, r, extent, c) {
    for (const offset of [-0.45, 0, 0.45]) {
      for (const [x, z, long] of [[extent.x, offset * extent.z, 'x'], [-extent.x, offset * extent.z, 'x'], [offset * extent.x, extent.z, 'z'], [offset * extent.x, -extent.z, 'z']]) {
        const size = long === 'x' ? [0.24, 0.1, 0.12] : [0.12, 0.1, 0.24];
        builder.add(new BoxGeometry(...scaled(r, size)), { position: scaled(r, [x, -0.32, z]), colour: c.dark });
      }
    }
    return { anchor: [0, 0, 0] };
  },
};

/** The marks on the head for every brand worn, each in its own colours, merged; null when none has one. */
export function headGeometry(costume, r, body) {
  const builder = new MeshBuilder();
  for (const mark of costume.marks) HEAD[mark.kind]?.(builder, r, extentOf(body), mark);
  return builder.triangles ? builder.build() : null;
}

/**
 * The one moving part: the first mark worn that has one. Returns its geometry
 * (built around its pivot), where the pivot sits on the body, and the kind.
 */
export function movingPart(costume, r, body) {
  const mark = costume.marks.find(({ kind }) => MOVING[kind]);
  if (!mark) return null;
  const builder = new MeshBuilder();
  const { anchor } = MOVING[mark.kind](builder, r, extentOf(body), mark);
  return { kind: mark.kind, geometry: builder.build(), anchor: scaled(r, anchor) };
}

/**
 * Brand motion on top of the data's own: the dog wags, the bars stretch out
 * in a dash, the arcs breathe, the chip's eyes flicker as it boots, gold gleams.
 * `parts` holds the moving mesh, the eyes and the body; any may be missing.
 */
export function animateCostume(costume, parts, time) {
  const { moving, eyes, body } = parts;
  if (moving) {
    if (moving.userData.kind === 'shiba') moving.rotation.z = Math.sin(time * (costume.mood === 'bounce' ? 9 : 4)) * 0.35;
    if (moving.userData.kind === 'bars') {
      const dash = Math.max(0, Math.sin(time * 2.6)) ** 6;
      moving.scale.set(1 + dash * 0.6, 1, 1);
    }
    if (moving.userData.kind === 'arcs') moving.scale.setScalar(1 + Math.sin(time * 1.3) * 0.035);
  }
  if (costume.mood === 'boot' && eyes) {
    const phase = time % 4.5;
    eyes.visible = !(phase < 0.08 || (phase > 0.16 && phase < 0.24));
  }
  if (costume.mood === 'gleam' && body?.material.emissive) {
    const phase = (time % 3.2) / 3.2;
    body.material.emissiveIntensity = 1 + Math.max(0, 1 - Math.abs(phase - 0.8) * 10) * 3;
  }
}
