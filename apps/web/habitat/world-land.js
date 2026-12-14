// The three dry biomes: the raked zen garden (stablecoins), the ginkgo courtyard
// (tokenized stocks) and the lava forge (commodities). Same contract as
// world-water.js: a column rule, strata, and a decorate step.

import { strata, tint } from './kit.js';
import { cottage, lampPost, rock, stoneLantern, tiledWall, tree, tufts } from './props.js';

const BOTTOM = -1.3;
const quantise = (value, step) => Math.round(value / step) * step;

/** Still 3, left: raked gravel around a rock group, moss, a maple, a wall. */
export function garden({ habitat, rng, noise, grass }) {
  const n = 28;
  const gravel = tint(0xd9d3c3);
  const moss = grass.clone().multiplyScalar(0.85);
  const rocks = [0.45, 0.35];
  const cell = (i, j, x, z) => {
    const mossy = x < -1.0 || (x < -0.4 && z < -0.9) || Math.hypot(x - rocks[0], z - rocks[1]) < 0.3;
    if (mossy) return { top: 0.13 + quantise(noise(i * 0.7, j * 0.7) * 0.06, 0.03), bottom: BOTTOM, colour: moss.clone().multiplyScalar(0.85 + rng() * 0.3), side: tint(0x5b4a3a), lip: 0.05 };
    // Rake lines: rings around the rocks, straight rows elsewhere.
    const distance = Math.hypot(x - rocks[0], z - rocks[1]);
    const stripe = distance < 0.95 ? Math.floor(distance / (4 / n)) % 2 : j % 2;
    return { top: 0.06, bottom: BOTTOM, colour: gravel.clone().multiplyScalar(stripe ? 1.05 : 0.8), side: tint(0x8a7a64), lip: 0.03 };
  };
  return {
    n,
    cell,
    strata: strata([-0.1, 0x5b4a3a], [-0.6, 0x7a6650], [-99, 0x4e4034]),
    decorate({ builders, topAt, spots }) {
      const lights = [];
      tiledWall(builders.solid, [-1.98, 0.13, -1.98], [-1.86, 0, 1.6], { height: 0.6 });
      tiledWall(builders.solid, [-1.86, 0.13, -1.98], [1.6, 0, -1.86], { height: 0.6 });
      tree(builders, rng, [-1.35, topAt(-1.35, -1.3), -1.3], { height: 1.05 + habitat.age * 0.13, crown: 0xc0392b, lushness: habitat.lushness, spread: 1.5 });
      rock(builders.solid, rng, [rocks[0], 0.13, rocks[1]], 0.28, 0x7d7a70);
      rock(builders.solid, rng, [rocks[0] + 0.26, 0.13, rocks[1] - 0.16], 0.17, 0x85827a);
      rock(builders.solid, rng, [-1.4, topAt(-1.4, 1.2), 1.2], 0.16, 0x7a776e);
      tufts(builders.leaves, rng, spots((column) => column.top > 0.1, 0.18), 0x6a9a3a, habitat.lushness);
      for (let index = 0; index < Math.min(3, habitat.age); index += 1) {
        const z = 0.9 - index * 0.75;
        lights.push(stoneLantern(builders, [-1.45, topAt(-1.45, z), z], 1, 0xffc46b));
      }
      return {
        lights,
        perch: [0.95, 0.06, 1.0],
        motes: { kind: 'leaves', colour: 0xc8402e },
      };
    },
  };
}

/** Still 3, right: a stone court, a ginkgo, a big lantern, a cream kerb. */
export function courtyard({ habitat, rng, grass }) {
  const n = 24;
  const tile = tint(0x9b978d);
  const kerb = tint(0xe3d8c0);
  const leaf = tint(0xe3a21a);
  const cell = (i, j) => {
    if (i === n - 1 || j === n - 1) return { top: 0.2, bottom: BOTTOM, colour: kerb.clone().multiplyScalar(0.95 + rng() * 0.08), wall: kerb, side: kerb };
    if (i < 3 || j < 3) return { top: 0.14, bottom: BOTTOM, colour: grass.clone().multiplyScalar(0.8 + rng() * 0.2), side: tint(0x4a4038), lip: 0.04 };
    const checker = (Math.floor(i / 2) + Math.floor(j / 2)) % 2 ? 1 : 0.9;
    const fallen = rng() < 0.08 + habitat.age * 0.03;
    return { top: 0.08, bottom: BOTTOM, colour: fallen ? leaf.clone().multiplyScalar(0.85 + rng() * 0.3) : tile.clone().multiplyScalar(checker * (0.93 + rng() * 0.1)), side: tile };
  };
  return {
    n,
    cell,
    strata: strata([-0.05, 0xd6cab0], [-0.5, 0x3f3a35], [-99, 0x2e2a26]),
    decorate({ builders, accent }) {
      const lights = [];
      tiledWall(builders.solid, [-1.98, 0.14, -1.98], [-1.84, 0, 1.75], { height: 1.05, plaster: 0x2f2a27, tiles: 0x24272c });
      tiledWall(builders.solid, [-1.84, 0.14, -1.98], [1.75, 0, -1.84], { height: 1.05, plaster: 0x2f2a27, tiles: 0x24272c });
      tree(builders, rng, [-1.05, 0.14, -1.05], { height: 1.5 + habitat.age * 0.14, crown: 0xe8a81c, trunk: 0x4a3a2c, lushness: habitat.lushness, spread: 2.1 });
      lights.push(stoneLantern(builders, [-1.1, 0.08, 0.75], 1.9, 0xffd27a));
      for (let index = 0; index < Math.max(0, habitat.age - 2); index += 1) {
        lights.push(lampPost(builders, [0.4 + index * 0.5, 0.08, -1.45], accent));
      }
      return {
        lights,
        perch: [0.55, 0.08, 0.55],
        motes: { kind: 'leaves', colour: 0xf0b428 },
      };
    },
  };
}

/** The ember forge: dark rock split by a lava channel, a hut with its fire lit. */
export function forge({ habitat, rng, noise }) {
  const n = 24;
  const basalt = tint(0x5d5652);
  const ash = tint(0x8f857c);
  const heat = tint(0xd8642a);
  const channel = (x) => 0.55 * Math.sin(x * 1.25 + 0.4) + 0.15;
  const cell = (i, j, x, z) => {
    const away = Math.abs(z - channel(x));
    if (away < 0.3) return { top: -0.32, bottom: BOTTOM, colour: basalt.clone().multiplyScalar(0.6), side: basalt };
    // Rock is lower and hotter next to the lava, so the channel reads from above.
    const top = 0.08 + quantise(noise(i * 0.4, j * 0.4) * 0.5 * Math.min(1, away), 0.1) + (x + z < -1.8 ? 0.2 : 0);
    const glow = Math.max(0, 1 - (away - 0.3) / 0.35) * 0.55;
    return { top, bottom: BOTTOM, colour: ash.clone().multiplyScalar(0.85 + rng() * 0.25).lerp(heat, glow), wall: basalt, side: basalt.clone().lerp(heat, glow * 0.6), lip: 0.03 };
  };
  return {
    n,
    cell,
    strata: strata([-0.4, 0x5d5652], [-0.8, 0x5e4038], [-99, 0x3e3632]),
    decorate({ builders, topAt, spots }) {
      const lights = cottage(builders, [-1.25, topAt(-1.25, -1.2), -1.2], { width: 0.46, depth: 0.34, height: 0.28, wall: 0x6b5f56, roof: 0x3a3534, chimney: true, light: 0xff8a3a });
      tufts(builders.leaves, rng, spots((column) => column.top > 0.2, 0.08), 0x7a8a3a, habitat.lushness * 0.6);
      for (let index = 0; index < 4; index += 1) {
        const x = rng() * 3 - 1.5;
        const z = rng() * 3 - 1.5;
        if (Math.abs(z - channel(x)) > 0.4) rock(builders.solid, rng, [x, topAt(x, z), z], 0.1 + rng() * 0.08, 0x2e2b2a);
      }
      // Lava lights the rock around it after dark.
      for (let x = -1.6; x <= 1.6; x += 0.8) lights.push({ position: [x, -0.1, channel(x)], ground: 0.14, radius: 0.7, colour: 0xff6a1a });
      const perchX = 1.0;
      const perchZ = channel(perchX) - 0.6;
      return {
        lights,
        perch: [perchX, topAt(perchX, perchZ), perchZ],
        water: { kind: 'lava', x0: -2, x1: 2, z0: -2, z1: 2, floor: -0.32, top: -0.16, deep: 0x5a0f05, shallow: 0xff7a1a },
        motes: { kind: 'embers', colour: 0xff9a3a },
      };
    },
  };
}
