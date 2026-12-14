import { BIOMES } from '../vendor/core/habitat.js';

// Update alongside park-theme.css when replacing the terrain. Use one key
// for the plate and all geometry maps, so a client cannot mix generations.
export const TERRAIN_REV = 'ce31a8d2';

// Same across/depth axes as pawkaroo_shapes.pos. Each ellipse fits inside a
// measured patch of flat ground with clearance for feet or fins. Convexity
// keeps a straight hop, a turn and the interpolated points of a swim inside.
function walkArea(across, depth, width, reach, slope = 0, height = .075, water = false) {
  function world(u, v) {
    return { x: (u - v) * Math.SQRT1_2, z: -(u + v) * Math.SQRT1_2 };
  }
  return {
    height,
    clearance: water ? .34 : height > .1 ? .38 : .47,
    point(u, v) {
      return world(across + u * width, depth + v * reach + u * width * slope);
    },
    contains(x, z) {
      const u = (x - z) * Math.SQRT1_2 - across;
      const v = -(x + z) * Math.SQRT1_2 - depth - slope * u;
      return (u / width) ** 2 + (v / reach) ** 2 <= 1;
    },
    accepts(spot) {
      return spot.kind === (water ? 'water' : 'stone') && Math.abs(spot.height - height) < .018;
    },
  };
}

// Project the authored perch onto the square plate. Keep the saved position,
// static portrait, walking strip and live walker in the same coordinate system.
const PITCH = Math.atan2(15.2, Math.SQRT2 * 16);
export function plateContact({ x, z }, height) {
  return [.5 + (x - z) * Math.SQRT1_2 / 6.76,
    .5 + ((x + z) * Math.SQRT1_2 * Math.sin(PITCH) - (height - .56) * Math.cos(PITCH)) / 6.76];
}

function scene(traits, area, u = -.36, v = -1.05) {
  const spawn = { x: (u - v) * Math.SQRT1_2, z: -(u + v) * Math.SQRT1_2 };
  return { ...traits, spawn, anchor: plateContact(spawn, area.height), walk: { ...area, spawn } };
}

// The cart, stepping stones and shell require different clearings from the
// shared quarry, shrine and garden. Match by asset AND biome.
const SIGNATURES = {
  solana: scene({ signature: true, biome: 'quarry', scale: 2.38, portrait: .53 },
    walkArea(-.32, -1.17, .82, .32, -.17), -.22, -1.35),
  bonk: scene({ signature: true, biome: 'shrine', scale: 2.53, portrait: .52 },
    walkArea(-.65, -1.02, .64, .34), -.74, -1.05),
  'usd-coin': scene({ signature: true, biome: 'garden', scale: 2.04, portrait: .48 },
    walkArea(-.49, -1.06, .76, .32, -.06), -.48, -1.06),
};

const land = { scale: 2.23, portrait: .49, maxWalkRadius: 1.36 };
const LAND = scene(land, walkArea(-.16, -1.03, 1.08, .38));
const GARDEN = scene(land, walkArea(-.33, -1.06, 1, .30, -.14));
const FOUNDRY = scene(land, walkArea(-.32, -1.13, .97, .30, -.13));
const SHRINE = scene(land, walkArea(-.26, -1.06, 1.03, .32, -.10));
const ISLAND = scene({ scale: 2.08, portrait: .46, maxWalkRadius: .60 },
  walkArea(-.27, -1.23, .84, .25, 0, .182));
const LAGOONS = new Map([['sea', .097], ['reef', .075], ['tidepool', .095]].map(([biome, height]) =>
  [biome, scene({ scale: 1.94, portrait: .41, maxWalkRadius: .83 },
    walkArea(-.34, .28, .59, .32, -.10, height, true), -.41, .527)]));

export function pocketHabitat(id, biome, swimming = false) {
  const signature = Object.hasOwn(SIGNATURES, id) && SIGNATURES[id];
  if (signature && signature.biome === biome) return signature;
  if (LAGOONS.has(biome)) return swimming ? LAGOONS.get(biome) : ISLAND;
  if (biome === 'garden' || biome === 'mushroom') return GARDEN;
  if (biome === 'foundry') return FOUNDRY;
  if (biome === 'shrine') return SHRINE;
  return BIOMES.includes(biome) ? LAND : null;
}

// Align the feet or waterline before the live canvas takes over. The same
// percentages work in a square Wildlife thumbnail and in a fitted stage.
export function portraitPlacement(scene, swimming) {
  const { anchor: [x, y], portrait } = scene;
  return {
    size: portrait * 100,
    left: (x - portrait / 2) * 100,
    bottom: (1 - y - portrait * (swimming ? .26 : .125)) * 100,
  };
}

export function habitatDirectory(id, biome) {
  const scene = pocketHabitat(id, biome);
  return scene?.signature ? `pawkaroo/${id}` : `habitats/${scene ? biome : 'quarry'}`;
}

export function plateUrl(id, biome) {
  return new URL(`./${habitatDirectory(id, biome)}/plate.webp?v=${TERRAIN_REV}`, import.meta.url).href;
}
