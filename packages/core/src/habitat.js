// The habitat a familiar lives in, as data.
//
// Traits go in, a small frozen description of a diorama comes out: which place,
// which weather, how green, how old, how full of water. The renderer in
// apps/web/habitat turns it into a scene; nothing here knows about a GPU, so the
// mapping is tested in Node like every other rule in the core. The hour of day
// is deliberately absent: the same familiar is the same habitat at noon and at
// midnight, only lit differently, and its genome never depends on the clock.

import { hashString } from './traits.js';

/**
 * Asset class to the places it can be found in, its signature place first.
 *
 * One place per class was the first rule, and with a catalogue that is 68 %
 * onchain-token it put two thirds of the shelf on the same coastline (owner,
 * 2026-12-11: "habitat not diverse enough"). A kind of asset is found in a kind
 * of country; which one of them this asset was found in is decided below, from
 * the asset itself.
 */
const RANGES_BY_CLASS = Object.freeze({
  coin: Object.freeze(['quarry', 'courtyard', 'shrine']),
  'onchain-token': Object.freeze(['sea', 'forge', 'shrine']),
  stablecoin: Object.freeze(['garden', 'courtyard']),
  'tokenized-stock': Object.freeze(['courtyard', 'quarry']),
  commodity: Object.freeze(['forge', 'quarry']),
  rwa: Object.freeze(['shrine', 'garden']),
});

const rangeOf = (assetClass) => Object.hasOwn(RANGES_BY_CLASS, assetClass) ? RANGES_BY_CLASS[assetClass] : RANGES_BY_CLASS.coin;

const PLACES = {
  quarry: { quarry: 'Quarry', geode: 'Geode Cavern', mesa: 'Sunstone Mesa' },
  sea: { sea: 'Sea', reef: 'Coral Reef', tidepool: 'Moonlit Tidepool' },
  garden: { garden: 'Garden', canopy: 'Canopy Grove', mushroom: 'Mushroom Hollow' },
  courtyard: { courtyard: 'Courtyard', observatory: 'Star Observatory', sanctuary: 'Lotus Sanctuary' },
  forge: { forge: 'Forge', foundry: 'Copper Foundry', steamworks: 'Steamworks' },
  shrine: { shrine: 'Shrine', lantern: 'Lantern Steps', glacier: 'Glacier Shrine' },
};
const families = new Map(Object.entries(PLACES).flatMap(([family, places]) =>
  Object.keys(places).map((id) => [id, family])));
const variants = new Map(Object.entries(PLACES).map(([family, places]) => [family, Object.keys(places)]));
export const habitatFamily = (id) => families.get(id) ?? 'quarry';
export const habitatName = (id) => PLACES[habitatFamily(id)][id] ?? 'Quarry';
// Preserve the original showcase familiars' homes across the map expansion.
const originalHomes = new Set(['solana', 'usd-coin', 'zerb-new-token', 'tether-gold', 'nvidia-xstock', 'bonk']
  .map((id) => hashString(`${id}:biome`)));

const WEATHER_BY_TEMPERAMENT = Object.freeze({
  placid: 'clear',
  steady: 'breeze',
  restless: 'overcast',
  wild: 'rain',
  feral: 'storm',
});

const LUSHNESS_BY_HEALTH = Object.freeze({
  thriving: 1,
  healthy: 0.8,
  strained: 0.55,
  sickly: 0.3,
  failing: 0.1,
});

export const BIOMES = Object.freeze([...Object.keys(PLACES), ...[...families.keys()].filter((id) => id !== habitatFamily(id))]);

/** Every place a class can be found in, its signature place first. */
export const biomesOfClass = (assetClass) => rangeOf(assetClass).flatMap((family) => variants.get(family));

/**
 * The signature place of an asset class, for a caller that holds nothing but a
 * class. An unknown class is drawn as a coin's orb by deriveTraits, so it lives
 * where coins live.
 */
export const biomeOfClass = (assetClass) => rangeOf(assetClass)[0];

/**
 * Which of its class's places an asset was found in: the whole 32-bit hash scaled
 * into the range, not taken modulo. Short ids share their low bits, and a modulo
 * is what stacked 42 of 62 assets on one coastline.
 */
export function biomeOfAsset(assetClass, id) {
  return biomeOfSeed(assetClass, hashString(`${id ?? ''}:biome`));
}

function biomeOfSeed(assetClass, seed) {
  const range = rangeOf(assetClass);
  const value = Number.isFinite(seed) ? seed >>> 0 : 0;
  const family = range[Math.floor((value / 4294967296) * range.length)];
  if (!value || originalHomes.has(value)) return family;
  const places = variants.get(family);
  return places[Math.floor(seededRandom(value)() * places.length)];
}
export const WEATHERS = Object.freeze(Object.values(WEATHER_BY_TEMPERAMENT));

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const round = (value, places = 3) => Number(value.toFixed(places));

/**
 * mulberry32: small, fast and good enough to scatter rocks. Every placement in
 * a habitat comes from one of these, so a familiar's world is laid out the same
 * way on every phone.
 */
export function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = state;
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Map traits onto a habitat. Bounded like deriveTraits: an extreme asset moves
 * the weather to its worst, never past it, and a trait the snapshot declared
 * missing has already been replaced by its neutral value upstream.
 */
export function deriveHabitat(traits) {
  const size = Number.isFinite(traits.size) ? traits.size : 1;
  const depth = clamp(Number(traits.depth) || 0, 0, 1);
  const feral = clamp(Number(traits.feral) || 0, 0, 1);
  // An odd multiplier is a bijection on 32 bits, so two pattern seeds can never
  // collapse onto the same layout for the same hue.
  const seed = (Math.imul((traits.patternSeed ?? 0) + 1, 0x9e3779b1) ^ Math.imul(traits.hue ?? 0, 0x85ebca6b)) >>> 0;

  return Object.freeze({
    biome: biomeOfSeed(traits.species, traits.biomeSeed),
    weather: WEATHER_BY_TEMPERAMENT[traits.temperament] ?? 'clear',
    wave: feral,
    lushness: LUSHNESS_BY_HEALTH[traits.health] ?? LUSHNESS_BY_HEALTH.strained,
    age: clamp(Math.round(traits.wisdom ?? 1), 1, 5),
    water: round(0.35 + depth * 0.5),
    accent: ((traits.hue ?? 0) + 180) % 360,
    seed,
    familiar: Object.freeze({
      body: traits.body ?? 'orb',
      hue: traits.hue ?? 0,
      feral,
      opacity: traits.opacity ?? 1,
      scale: round(0.45 + clamp((size - 0.7) / 1.6, 0, 1) * 0.7),
    }),
  });
}
