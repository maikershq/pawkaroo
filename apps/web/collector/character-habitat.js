import { biomeOfAsset, biomesOfClass } from '../vendor/core/habitat.js';
import { hashString } from '../vendor/core/traits.js';
import { sha256Hex } from '../vendor/core/sha256.js';
import { CHARACTER_HABITATS } from '../vendor/baked/character-habitats.js';
import { PLAN_OF_KIND } from '../vendor/baked/pet-sheets.js';
import { crestOf } from './crests.js';
import { isDiscoveryMint } from './discovery.js';
import { identityHabitat } from './discovery-animals.js';

export const SWIM_BIOMES = Object.freeze(['sea', 'reef', 'tidepool']);
const MEDIUMS = new Set(['land', 'either', 'water', 'air']);
const WOODLAND = new Set(['bear', 'firefly', 'fox', 'monkey', 'mushroom', 'owl', 'plant', 'rabbit', 'raccoon']);
const GEMSTONES = new Set(['diamond', 'emerald', 'gem', 'tanzanite']);

function themedBiomes(identity) {
  if (identity?.source !== 'curated' && identity?.source !== 'verified-metadata') return null;
  if (identity.source === 'curated' && GEMSTONES.has(identity.motif)) return ['geode'];
  if (identity.species === 'robot') return ['forge', 'foundry', 'steamworks'];
  if (WOODLAND.has(identity.species)) return ['garden', 'canopy', 'mushroom'];
  return null;
}

function pickBiome(biomes, key) {
  const hash = hashString(key);
  return biomes[Math.floor((hash / 4294967296) * biomes.length)];
}

function characterProfile(asset, mint, identity) {
  if (Object.hasOwn(CHARACTER_HABITATS, asset.id)) return CHARACTER_HABITATS[asset.id];
  if (asset.catalogued !== true && isDiscoveryMint(mint)
      && (asset.id === mint || !asset.id || asset.source === 'discovered')) {
    const seed = Number.parseInt(sha256Hex(`park-familiar:${mint}`).slice(0, 8), 16);
    return identityHabitat(mint, seed, identity);
  }
  const kind = crestOf(asset).costume?.kind;
  return { plan: (PLAN_OF_KIND[kind] ?? PLAN_OF_KIND.default).plan, medium: 'land' };
}

/** Match the habitat and movement to the anatomy used to draw the animal. */
export function resolveCharacterHabitat(value, { sheet, identity } = {}) {
  const asset = value?.snapshot ?? value?.asset ?? value ?? {};
  const mint = asset.mint ?? asset.id;
  const anatomy = sheet ?? value?.sheet ?? asset.sheet ?? characterProfile(asset, mint, identity ?? asset.identity);
  const { plan } = anatomy;
  const medium = plan === 'swimmer' ? 'water' : MEDIUMS.has(anatomy.medium) ? anatomy.medium : 'land';
  const motion = medium === 'water' ? 'swim' : medium === 'air' ? 'hover' : 'walk';
  let biome = biomeOfAsset(asset.assetClass, asset.id);
  const aquatic = SWIM_BIOMES.includes(biome);
  const themed = medium === 'water' ? null : themedBiomes(anatomy.visualIdentity);
  if (medium === 'water' && !aquatic) {
    biome = pickBiome(SWIM_BIOMES, `${mint}:water-biome`);
  } else if (themed) {
    if (!themed.includes(biome)) biome = pickBiome(themed, `${mint}:themed-biome`);
  } else if (medium === 'land' && aquatic) {
    // The dry edges of aquatic stages may be too narrow for a land animal.
    const dryBiomes = biomesOfClass(asset.assetClass).filter((place) => !SWIM_BIOMES.includes(place));
    biome = pickBiome(dryBiomes, `${mint}:land-biome`);
  }
  return { biome, medium, plan, motion };
}
