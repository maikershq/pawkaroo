import { sha256Hex } from './sha256.js';

/** Stable serialisation: sorted keys, no whitespace, so a hash means something. */
export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`;
}

/**
 * A genome is the trait set bound to the asset and the moment it was read.
 * Same snapshot and same asset give the same hash, byte for byte; a refreshed
 * snapshot gives a new one, which is why a familiar cannot be rerolled without
 * changing the data it was born from.
 */
export function buildGenome(snapshot, traits) {
  if (!snapshot?.id) throw new Error('snapshot.id is required');
  if (!traits?.species) throw new Error('traits are required');

  const genes = Object.freeze({
    species: traits.species,
    body: traits.body,
    temperament: traits.temperament,
    size: traits.size,
    opacity: traits.opacity,
    wisdom: traits.wisdom,
    health: traits.health,
    hue: traits.hue,
    patternSeed: traits.patternSeed,
  });

  const payload = Object.freeze({
    assetId: snapshot.id,
    assetClass: snapshot.assetClass,
    capturedAt: snapshot.capturedAt,
    genes,
  });

  const genomeHash = sha256Hex(canonicalJson(payload));
  return Object.freeze({ genes, payload, genomeHash });
}
