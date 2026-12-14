// Props shared by the six biomes. Each one writes into the builders it is given:
// `solid` (lit, casts shadows), `leaves` (lit, sways in the wind) and `glow`
// (unlit, brightens at night). A prop never owns a mesh, so adding a lantern
// costs triangles, not a draw call.

import {
  BoxGeometry,
  ConeGeometry,
  CylinderGeometry,
  IcosahedronGeometry,
  Quaternion,
  Vector3,
} from '../lib/three.js';
import { tint } from './kit.js';

const UP = new Vector3(0, 1, 0);
const turn = (angle) => new Quaternion().setFromAxisAngle(UP, angle);
const tilt = (axis, angle) => new Quaternion().setFromAxisAngle(axis, angle);

/** A crooked rock: an icosahedron squashed and turned by the seed. */
export function rock(solid, rng, [x, y, z], radius, colour) {
  const geometry = new IcosahedronGeometry(1, 0);
  const position = geometry.getAttribute('position');
  for (let index = 0; index < position.count; index += 1) {
    position.setXYZ(
      index,
      position.getX(index) * (0.85 + rng() * 0.3),
      position.getY(index) * (0.85 + rng() * 0.3),
      position.getZ(index) * (0.85 + rng() * 0.3),
    );
  }
  solid.add(geometry, {
    position: [x, y + radius * 0.35, z],
    rotation: turn(rng() * Math.PI * 2),
    scale: [radius * (1 + rng() * 0.4), radius * (0.6 + rng() * 0.3), radius * (1 + rng() * 0.3)],
    colourAt: (vertex) => tint(colour, vertex.y > y + radius * 0.4 ? 1.08 : 0.82),
  });
}

/**
 * A tree whose crown follows health: a thriving asset grows a full crown, a
 * failing one keeps a few straw-coloured clumps on bare branches.
 */
export function tree({ solid, leaves }, rng, [x, y, z], { height, crown, trunk = 0x5a4632, lushness = 1, spread = 1 }) {
  solid.add(new CylinderGeometry(0.045 * height, 0.075 * height, height, 5), {
    position: [x, y + height / 2, z],
    rotation: tilt(new Vector3(1, 0, 1).normalize(), (rng() - 0.5) * 0.18),
    colourAt: (vertex) => tint(trunk, vertex.y > y + height * 0.6 ? 1.1 : 0.75),
  });
  const branches = 3 + Math.round(rng() * 2);
  for (let index = 0; index < branches; index += 1) {
    const angle = (index / branches) * Math.PI * 2 + rng();
    const reach = 0.22 * height * spread;
    solid.add(new BoxGeometry(0.04, 0.04, reach), {
      position: [x + Math.cos(angle) * reach * 0.45, y + height * (0.7 + rng() * 0.2), z + Math.sin(angle) * reach * 0.45],
      rotation: turn(-angle + Math.PI / 2).multiply(tilt(new Vector3(1, 0, 0), -0.5)),
      colour: tint(trunk, 0.9),
    });
  }
  const clumps = Math.max(1, Math.round((5 + rng() * 3) * lushness));
  const dry = tint(0xb59a5a);
  for (let index = 0; index < clumps; index += 1) {
    const angle = rng() * Math.PI * 2;
    const distance = rng() * 0.3 * height * spread;
    const radius = (0.16 + rng() * 0.12) * height * (0.6 + lushness * 0.4);
    const colour = tint(crown).lerp(dry, (1 - lushness) * 0.85).multiplyScalar(0.9 + rng() * 0.2);
    leaves.add(new IcosahedronGeometry(1, 1), {
      position: [x + Math.cos(angle) * distance, y + height * (0.92 + rng() * 0.3), z + Math.sin(angle) * distance],
      scale: [radius * 1.15, radius * 0.85, radius * 1.15],
      colourAt: (vertex) => tint(colour, vertex.y > y + height * 1.05 ? 1.15 : 0.78),
      sway: 0.6,
    });
  }
}

/** Grass tufts: three thin blades each, a few hundred triangles for a lawn. */
export function tufts(leaves, rng, spots, colour, lushness) {
  const dry = tint(0xc2a866);
  for (const [x, y, z] of spots) {
    if (rng() > 0.25 + lushness * 0.75) continue;
    const shade = tint(colour).lerp(dry, (1 - lushness) * 0.9).multiplyScalar(0.85 + rng() * 0.3);
    for (let blade = 0; blade < 3; blade += 1) {
      leaves.add(new ConeGeometry(0.022, 0.09 + rng() * 0.08, 3), {
        position: [x + (rng() - 0.5) * 0.08, y + 0.05, z + (rng() - 0.5) * 0.08],
        rotation: tilt(new Vector3(rng() - 0.5, 0, rng() - 0.5).normalize(), (rng() - 0.5) * 0.5),
        colour: shade,
        sway: 3,
      });
    }
  }
}

/** A stone lantern: the light box is glow, so it lights up after dusk. */
export function stoneLantern({ solid, glow }, [x, y, z], scale = 1, light = 0xffc46b) {
  const stone = tint(0x8f8b80);
  solid.box([x - 0.08 * scale, y, z - 0.08 * scale], [x + 0.08 * scale, y + 0.05 * scale, z + 0.08 * scale], stone);
  solid.box([x - 0.03 * scale, y, z - 0.03 * scale], [x + 0.03 * scale, y + 0.22 * scale, z + 0.03 * scale], stone);
  solid.box([x - 0.07 * scale, y + 0.22 * scale, z - 0.07 * scale], [x + 0.07 * scale, y + 0.25 * scale, z + 0.07 * scale], stone);
  glow.box([x - 0.05 * scale, y + 0.25 * scale, z - 0.05 * scale], [x + 0.05 * scale, y + 0.34 * scale, z + 0.05 * scale], tint(light), { bottomShade: 1 });
  solid.add(new ConeGeometry(0.11 * scale, 0.1 * scale, 4), {
    position: [x, y + 0.39 * scale, z],
    rotation: turn(Math.PI / 4),
    colour: tint(stone, 0.9),
  });
  return { position: [x, y + 0.3 * scale, z], ground: y, radius: 0.45 * scale, colour: light };
}

/** A post with a small lamp, in the familiar's accent colour. */
export function lampPost({ solid, glow }, [x, y, z], light) {
  solid.box([x - 0.015, y, z - 0.015], [x + 0.015, y + 0.32, z + 0.015], tint(0x3a3430));
  glow.box([x - 0.035, y + 0.32, z - 0.035], [x + 0.035, y + 0.39, z + 0.035], light, { bottomShade: 1 });
  return { position: [x, y + 0.36, z], ground: y, radius: 0.35, colour: light };
}

export function torii(solid, [x, y, z], angle, colour = 0xc23b22) {
  const red = tint(colour);
  const dark = tint(0x2a2220);
  const q = turn(angle);
  const local = (dx, dy, dz) => new Vector3(dx, dy, dz).applyQuaternion(q).add(new Vector3(x, y, z)).toArray();
  for (const side of [-1, 1]) {
    solid.add(new CylinderGeometry(0.03, 0.035, 0.5, 6), { position: local(side * 0.2, 0.25, 0), colour: red });
  }
  solid.add(new BoxGeometry(0.56, 0.035, 0.06), { position: local(0, 0.52, 0), rotation: q, colour: dark });
  solid.add(new BoxGeometry(0.5, 0.03, 0.045), { position: local(0, 0.48, 0), rotation: q, colour: red });
  solid.add(new BoxGeometry(0.44, 0.025, 0.035), { position: local(0, 0.38, 0), rotation: q, colour: red });
}

/** A house: walls, a pitched roof, lit windows. Returns its light spots. */
export function cottage({ solid, glow }, [x, y, z], { width = 0.4, depth = 0.32, height = 0.26, wall = 0xd9cdb4, roof = 0x7a3b2c, chimney = false, light = 0xffb45a }) {
  solid.box([x - width / 2, y, z - depth / 2], [x + width / 2, y + height, z + depth / 2], tint(wall), { faces: ['x', 'z', '-x', '-z'], bottomShade: 0.8 });
  solid.add(new CylinderGeometry(depth * 0.62, depth * 0.62, width + 0.06, 3), {
    position: [x, y + height + depth * 0.3, z],
    rotation: tilt(new Vector3(0, 0, 1), Math.PI / 2).multiply(turn(Math.PI / 2)),
    scale: [1, 1, 0.92],
    colourAt: (vertex) => tint(roof, vertex.y > y + height + depth * 0.4 ? 1.05 : 0.8),
  });
  if (chimney) solid.box([x + width * 0.2, y + height, z - 0.04], [x + width * 0.32, y + height + depth * 0.75, z + 0.06], tint(0x4a4440));
  const pane = tint(light);
  const windows = [];
  for (const offset of [-0.25, 0.25]) {
    const wx = x + offset * width;
    glow.box([wx - 0.035, y + height * 0.45, z + depth / 2], [wx + 0.035, y + height * 0.75, z + depth / 2 + 0.004], pane, { faces: ['z'], bottomShade: 1 });
    windows.push({ position: [wx, y + height * 0.5, z + depth / 2 + 0.1], ground: y, radius: 0.3, colour: light });
  }
  glow.box([x + width / 2, y + height * 0.4, z - 0.04], [x + width / 2 + 0.004, y + height * 0.72, z + 0.04], pane, { faces: ['x'], bottomShade: 1 });
  windows.push({ position: [x + width / 2 + 0.1, y + height * 0.5, z], ground: y, radius: 0.28, colour: light });
  return windows;
}

/**
 * The lighthouse from the storm still: striped tower, gallery, lamp room.
 * Returns where the beam starts so the scene can sweep it.
 */
export function lighthouse({ solid, glow }, [x, y, z], height = 1.1) {
  const bands = 5;
  for (let band = 0; band < bands; band += 1) {
    const r0 = 0.13 - (band / bands) * 0.035;
    const r1 = 0.13 - ((band + 1) / bands) * 0.035;
    solid.add(new CylinderGeometry(r1, r0, height / bands, 8), {
      position: [x, y + (band + 0.5) * (height / bands), z],
      colour: band % 2 ? tint(0xb8342c) : tint(0xece6da),
    });
  }
  solid.add(new CylinderGeometry(0.13, 0.13, 0.03, 8), { position: [x, y + height + 0.015, z], colour: tint(0x2c2a2a) });
  glow.add(new CylinderGeometry(0.07, 0.07, 0.12, 8), { position: [x, y + height + 0.09, z], colour: tint(0xfff1b8) });
  solid.add(new ConeGeometry(0.1, 0.1, 8), { position: [x, y + height + 0.2, z], colour: tint(0x2c2a2a) });
  return [x, y + height + 0.09, z];
}

/** A low wall with a tiled cap, the back edge of the zen garden still. */
export function tiledWall(solid, from, to, { height = 0.55, plaster = 0xb3532f, tiles = 0x4a4f55 }) {
  const [x0, y, z0] = from;
  const [x1, , z1] = to;
  solid.box([Math.min(x0, x1), y, Math.min(z0, z1)], [Math.max(x0, x1), y + height, Math.max(z0, z1)], tint(plaster), { bottomShade: 0.65 });
  const length = Math.hypot(x1 - x0, z1 - z0);
  const along = Math.abs(x1 - x0) > Math.abs(z1 - z0);
  solid.add(new CylinderGeometry(0.11, 0.11, length + 0.08, 3), {
    position: [(x0 + x1) / 2, y + height + 0.035, (z0 + z1) / 2],
    rotation: along ? tilt(new Vector3(0, 0, 1), Math.PI / 2).multiply(turn(Math.PI / 2)) : tilt(new Vector3(1, 0, 0), Math.PI / 2).multiply(turn(Math.PI)),
    scale: [1, 1, 0.55],
    colourAt: (vertex) => tint(tiles, vertex.y > y + height + 0.06 ? 1.1 : 0.75),
  });
}
