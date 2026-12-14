// One habitat spec in, one static world out. The biome files only describe
// shapes and colours; this file owns the shared context (seeded random, noise,
// the three builders) and the order of work, so every biome is laid out the same
// way: columns first, then props placed on the columns that ended up there.

import { habitatFamily, seededRandom } from '../vendor/core/habitat.js';
import { MeshBuilder, buildTerrain, hsl, noise2, tint } from './kit.js';
import { quarry, sea, shrine } from './world-water.js';
import { courtyard, forge, garden } from './world-land.js';

export const SIZE = 4;

const BIOMES = { quarry, sea, shrine, garden, courtyard, forge };

/** Green to straw: the one colour rule every biome uses for plants. */
export const grassFor = (lushness, lush = 0x6f9e3c) => tint(lush).lerp(tint(0xb39c5c), (1 - lushness) * 0.9);

export function buildWorld(habitat) {
  const rng = seededRandom(habitat.seed);
  const noise = noise2(seededRandom(habitat.seed ^ 0x5bd1e995));
  const builders = {
    solid: new MeshBuilder(),
    leaves: new MeshBuilder({ sway: true }),
    glow: new MeshBuilder(),
  };
  const accent = hsl(habitat.accent, 0.75, 0.62);
  const ctx = { habitat, rng, noise, builders, accent, size: SIZE, grass: grassFor(habitat.lushness) };

  const biome = BIOMES[habitatFamily(habitat.biome)](ctx);
  const field = buildTerrain(builders.solid, {
    n: biome.n,
    size: SIZE,
    cell: biome.cell,
    strata: biome.strata,
    rng,
  });

  const topAt = (x, z) => {
    const i = Math.min(biome.n - 1, Math.max(0, Math.floor((x + field.half) / field.step)));
    const j = Math.min(biome.n - 1, Math.max(0, Math.floor((z + field.half) / field.step)));
    return field.at(i, j)?.top ?? null;
  };
  /** Cell centres matching a test, for scattering tufts and stones. */
  const spots = (test, density = 1) => {
    const found = [];
    for (let i = 0; i < biome.n; i += 1) {
      for (let j = 0; j < biome.n; j += 1) {
        const column = field.at(i, j);
        const x = -field.half + (i + 0.5) * field.step;
        const z = -field.half + (j + 0.5) * field.step;
        if (column && test(column, x, z) && rng() < density) found.push([x, column.top, z]);
      }
    }
    return found;
  };

  const decorated = biome.decorate({ ...ctx, topAt, spots, field });
  return {
    builders,
    bottom: biome.bottom ?? -1.3,
    lights: decorated.lights ?? [],
    perch: decorated.perch,
    water: decorated.water ?? null,
    beam: decorated.beam ?? null,
    motes: decorated.motes ?? null,
    accent,
  };
}
