// The three biomes built around water: the quarry pool (coins), the lighthouse
// sea (onchain tokens) and the floating shrine (real-world assets). Each returns
// its column rule and a `decorate` step that places props on the finished
// columns, so a lantern always stands on the stone that is really there.

import { strata, tint } from './kit.js';
import { cottage, lampPost, lighthouse, rock, stoneLantern, torii, tree, tufts } from './props.js';

const BOTTOM = -1.3;
const quantise = (value, step) => Math.round(value / step) * step;

/** Still 1: a pool cut into a quarry, stone walls on the two back sides. */
export function quarry({ habitat, rng, noise, grass }) {
  const n = 24;
  const stone = tint(0x9c958a);
  const floor = tint(0x4f7a70);
  const deck = tint(0xc79f6a);
  const poolEdge = -0.9;
  const cell = (i, j, x, z) => {
    if (x < poolEdge || z < poolEdge) {
      const blocky = noise(Math.floor(i / 2) * 1.7, Math.floor(j / 2) * 1.7);
      const top = 1.1 + quantise(blocky * 0.6, 0.15) - (x > 1.2 || z > 1.2 ? 0.45 : 0);
      return { top, bottom: BOTTOM, colour: grass.clone().lerp(stone, 0.25 + rng() * 0.2), wall: stone.clone().multiplyScalar(0.92 + rng() * 0.16), side: stone, lip: 0.06 };
    }
    if (x > 1.0 && z < 0.2) return { top: 0.04, bottom: BOTTOM, colour: deck, wall: deck, side: stone };
    if (x > 0.3 && x <= 1.0 && z < 0.2) {
      const stepIndex = Math.floor((1.0 - x) / (4 / n));
      return { top: -0.12 - stepIndex * 0.2, bottom: BOTTOM, colour: stone.clone().multiplyScalar(1.05), side: stone };
    }
    return { top: -1.0 + noise(i * 0.6, j * 0.6) * 0.08, bottom: BOTTOM, colour: floor.clone().multiplyScalar(0.9 + rng() * 0.15), side: stone };
  };
  return {
    n,
    cell,
    strata: strata([-0.12, 0x6b5641], [-0.55, 0x8d867a], [-0.95, 0x777064], [-99, 0x5e5850]),
    decorate({ builders, topAt, spots, accent }) {
      const lights = [];
      tree(builders, rng, [-1.5, topAt(-1.5, -1.5), -1.5], { height: 1.0 + habitat.age * 0.14, crown: 0x5d8f3a, lushness: habitat.lushness, spread: 1.3 });
      tufts(builders.leaves, rng, spots((column) => column.top > 0.5, 0.35), 0x6f9e3c, habitat.lushness);
      for (let index = 0; index < habitat.age; index += 1) {
        const z = -0.6 + index * 0.55;
        lights.push(lampPost(builders, [-1.3, topAt(-1.3, z), z], accent));
      }
      rock(builders.solid, rng, [0.2, topAt(0.2, 1.2), 1.2], 0.14, 0x8a8478);
      return {
        lights,
        perch: [1.45, 0.04, -0.5],
        water: { kind: 'water', x0: poolEdge, x1: 2, z0: poolEdge, z1: 2, floor: -1.0, top: -0.85 + habitat.water, deep: 0x08575c, shallow: 0x2ccfbd },
        motes: { kind: 'fireflies', colour: 0xfff0a0 },
      };
    },
  };
}

/** Still 2: a rock in open water, a lighthouse, a keeper's cottage. */
export function sea({ habitat, rng, noise, grass }) {
  const n = 24;
  const basalt = tint(0x58554f);
  const seabed = tint(0x6e6a57);
  const waterTop = -0.55 + habitat.water * 0.6;
  // The main rock carries the lighthouse; the small one is where the familiar sits.
  const islands = [[-0.6, -0.6, 1.05, 0.55], [0.85, 0.75, 0.42, 0.3]];
  const cell = (i, j, x, z) => {
    const wobble = (noise(i * 0.4, j * 0.4) - 0.5) * 0.7;
    const hit = islands.find(([cx, cz, size]) => Math.hypot(x - cx, z - cz) < size + wobble * size);
    if (hit) {
      const [cx, cz, size, height] = hit;
      const rise = 1 - Math.hypot(x - cx, z - cz) / (size + wobble * size);
      const top = quantise(waterTop + 0.08 + rise * height + noise(i * 0.9, j * 0.9) * 0.22, 0.08);
      const green = top > 0.3 && rng() < habitat.lushness;
      return { top, bottom: BOTTOM, colour: green ? grass.clone() : basalt.clone().multiplyScalar(0.9 + rng() * 0.25), wall: basalt, side: basalt, lip: green ? 0.04 : 0 };
    }
    return { top: -1.05 + noise(i * 0.5, j * 0.5) * 0.2, bottom: BOTTOM, colour: seabed.clone().multiplyScalar(0.85 + rng() * 0.2), side: seabed };
  };
  return {
    n,
    cell,
    strata: strata([-0.9, 0x6e6a57], [-99, 0x4a4740]),
    decorate({ builders, topAt, spots }) {
      const top = topAt(-0.8, -0.8);
      const beam = lighthouse(builders, [-0.8, top, -0.8], 1.15 + habitat.age * 0.08);
      const lights = cottage(builders, [-0.2, topAt(-0.2, -1.1), -1.1], { width: 0.42, depth: 0.3, wall: 0xe4dccb, roof: 0x8a2f25 });
      // The familiar takes the highest dry column of the small rock.
      const dry = spots((column, x, z) => column.top > waterTop + 0.05 && Math.hypot(x - 0.85, z - 0.75) < 0.6);
      const perch = dry.sort((a, b) => b[1] - a[1])[0] ?? [0.85, waterTop + 0.1, 0.75];
      return {
        lights,
        beam,
        perch,
        water: { kind: 'water', x0: -2, x1: 2, z0: -2, z1: 2, floor: -1.05, top: waterTop, deep: 0x0b2f3d, shallow: 0x2b7f8a },
        motes: null,
      };
    },
  };
}

/** The Niwa shrine: a floating island, two tiers, a pond that spills over. */
export function shrine({ habitat, rng, noise, grass }) {
  const n = 24;
  const stone = tint(0x7d7a73);
  const path = tint(0xb7ae9b);
  const radius = 1.85;
  const inside = (x, z, i, j) => (Math.abs(x) ** 4 + Math.abs(z) ** 4) ** 0.25 < radius - noise(i * 0.5, j * 0.5) * 0.35;
  const pond = (x, z) => x > 0.5 && x < 1.2 && z > 0.25;
  const cell = (i, j, x, z) => {
    if (!inside(x, z, i, j)) return null;
    const r = Math.hypot(x, z) / radius;
    const bottom = quantise(-0.35 - (1 - Math.min(1, r)) ** 0.7 * 1.25 - noise(i * 0.8, j * 0.8) * 0.3, 0.1);
    const back = x + z < -0.7;
    const onPath = Math.abs(x - z) < 0.22 && !back;
    if (pond(x, z)) return { top: -0.14, bottom, colour: stone.clone().multiplyScalar(0.8), side: stone };
    const top = back ? 0.5 + quantise(noise(i, j) * 0.12, 0.06) : 0.12;
    const colour = onPath ? path.clone().multiplyScalar(0.92 + rng() * 0.12) : grass.clone().multiplyScalar(0.88 + rng() * 0.2);
    return { top, bottom, colour, wall: stone, side: stone, lip: 0.05 };
  };
  return {
    n,
    cell,
    bottom: -1.9,
    strata: strata([-0.15, 0x6b5641], [-0.7, 0x948f85], [-99, 0x7a756c]),
    decorate({ builders, topAt, spots, field, accent }) {
      const lights = [];
      tree(builders, rng, [-1.0, topAt(-1.0, -0.9), -0.9], { height: 1.0 + habitat.age * 0.12, crown: 0xf0b5c4, lushness: habitat.lushness, spread: 1.4 });
      tree(builders, rng, [-0.2, topAt(-0.2, -1.3), -1.3], { height: 0.8 + habitat.age * 0.1, crown: 0x4f8a3a, lushness: habitat.lushness });
      lights.push(...cottage(builders, [-1.25, topAt(-1.25, 0.2), 0.2], { width: 0.36, depth: 0.3, wall: 0x6b4c3a, roof: 0x2f3540, light: 0xffc46b }));
      torii(builders.solid, [0.15, 0.12, 0.15], Math.PI / 4);
      torii(builders.solid, [0.75, 0.12, 0.75], Math.PI / 4, 0xb8321f);
      for (let index = 0; index < habitat.age; index += 1) {
        const t = -0.5 + index * 0.45;
        lights.push(stoneLantern(builders, [t + 0.32, 0.12, t - 0.12], 0.8, 0xffc46b));
      }
      tufts(builders.leaves, rng, spots((column) => column.lip && column.top > 0, 0.25), 0x6f9e3c, habitat.lushness);
      // Find where the island ends in front of the pond, so the fall hangs off the real edge.
      // The pond's front edge is the shortest island edge across its columns.
      let edge = Infinity;
      for (let i = Math.ceil((0.5 + field.half) / field.step); i < Math.floor((1.2 + field.half) / field.step); i += 1) {
        let last = 0;
        for (let j = 0; j < 24; j += 1) if (field.at(i, j)) last = -field.half + (j + 1) * field.step;
        edge = Math.min(edge, last);
      }
      return {
        lights,
        perch: [-0.25, 0.12, 0.55],
        water: {
          kind: 'water', x0: 0.5, x1: 7 / 6, z0: 1 / 3, z1: edge, floor: -0.14, top: -0.1 + habitat.water * 0.12, deep: 0x13615f, shallow: 0x46d1bd,
          falls: [{ x0: 0.68, x1: 1.0, z: edge + 0.006, bottom: -2.1 }],
        },
        motes: { kind: 'petals', colour: 0xf6c3d0 },
      };
    },
  };
}
