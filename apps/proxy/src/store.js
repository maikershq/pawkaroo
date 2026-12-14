import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { normaliseSnapshot } from '../../../packages/core/src/snapshot.js';
import { deriveTraits } from '../../../packages/core/src/traits.js';
import { buildGenome } from '../../../packages/core/src/genome.js';
import { buildCreatureSvg } from '../../../packages/core/src/creature.js';
import { replyFor, ATTRIBUTION, FIXTURE_ATTRIBUTION } from '../../../packages/core/src/reply.js';
import { breedFamiliars, lineageReply } from '../../../packages/core/src/breed.js';
import { mergeAssets } from '../../../packages/core/src/sources.js';

const here = dirname(fileURLToPath(import.meta.url));
const fixturesPath = join(here, '..', 'fixtures', 'assets.json');
const importedPath = join(here, '..', 'fixtures', 'imported.json');
const arenaPath = join(here, '..', 'fixtures', 'arena.json');

let cachedFixtures = null;
let cachedArena = null;

/**
 * The catalogue is two files: the six records a person wrote down, and whatever the
 * last import generated. Merging here rather than in the import keeps one rule —
 * curation wins an id collision — and means a checkout without a generated file
 * still serves the curated set.
 */
export function fixtures() {
  if (!cachedFixtures) {
    const hand = JSON.parse(readFileSync(fixturesPath, 'utf8'));
    let imported = [];
    try {
      imported = JSON.parse(readFileSync(importedPath, 'utf8'));
    } catch {
      imported = [];
    }
    cachedFixtures = mergeAssets(hand, imported);
  }
  return cachedFixtures;
}

/**
 * The arena roster is a separate file on purpose. The park shelf is gated by
 * bespoke character art; the arena is every verified token above the volume
 * floor. Merging the two here would let a market refresh change who lives in
 * the park, which is exactly the failure the shelf rule prevents.
 */
export function arenaRoster() {
  if (!cachedArena) {
    try {
      cachedArena = JSON.parse(readFileSync(arenaPath, 'utf8'));
    } catch {
      cachedArena = { version: 1, count: 0, assets: [], policy: null, capturedAt: null };
    }
  }
  return cachedArena;
}

export function listAssets(query = '') {
  const needle = String(query).trim().toLowerCase();
  const items = fixtures()
    .filter((asset) => !needle || `${asset.id} ${asset.symbol} ${asset.name} ${asset.assetClass}`.toLowerCase().includes(needle))
    .map((asset) => ({
      id: asset.id,
      symbol: asset.symbol,
      name: asset.name,
      assetClass: asset.assetClass,
      priceUsd: asset.priceUsd,
      change24hPct: asset.change24hPct,
      marketCapUsd: asset.marketCapUsd ?? null,
      // Why this asset is in the catalogue: a person wrote it down, or a source
      // verified it. The client shows the difference rather than flattening it.
      verifiedBy: asset.verifiedBy ?? 'curated',
      // The colours read from the asset's own mark, so the pet can be painted in
      // them. Absent when no palette could be read, which is not an error.
      palette: Array.isArray(asset.palette) ? asset.palette : null,
      image: asset.image ?? null,
    }));
  return items.sort((left, right) => left.symbol.localeCompare(right.symbol));
}

export function findFixture(id) {
  return fixtures().find((asset) => asset.id === id) ?? null;
}

/** The whole pipeline in one place: snapshot, traits, genome, picture. */
export function buildFamiliar(rawAsset, { capturedAt } = {}) {
  const snapshot = normaliseSnapshot({ ...rawAsset, capturedAt: capturedAt ?? rawAsset.capturedAt });
  const traits = deriveTraits(snapshot);
  const genome = buildGenome(snapshot, traits);
  const svg = buildCreatureSvg(traits, snapshot);
  return {
    snapshot,
    traits,
    genome: { genomeHash: genome.genomeHash, genes: genome.genes },
    svg,
    attribution: snapshot.source === 'live' ? ATTRIBUTION : FIXTURE_ATTRIBUTION,
  };
}

/**
 * A hybrid carries its own replies, because the lineage sentence needs both
 * parents and cannot be recovered from the child snapshot alone.
 */
export function buildHybrid(idA, idB) {
  const [assetA, assetB] = [findFixture(idA), findFixture(idB)];
  if (!assetA) throw Object.assign(new Error(`unknown asset: ${idA}`), { status: 404 });
  if (!assetB) throw Object.assign(new Error(`unknown asset: ${idB}`), { status: 404 });
  const left = buildFamiliar(assetA);
  const right = buildFamiliar(assetB);
  const child = breedFamiliars(left, right);
  return {
    ...child,
    replies: {
      lineage: lineageReply(child, left, right),
      health: replyFor(child.snapshot, child.traits, 'health'),
      origin: replyFor(child.snapshot, child.traits, 'origin'),
    },
    attribution: child.snapshot.source === 'live' ? ATTRIBUTION : FIXTURE_ATTRIBUTION,
  };
}

/**
 * Replies must quote the snapshot the screen is showing. Building them from the
 * raw fixture instead is how a live familiar ended up saying fixture prices.
 */
export function replyForFamiliar(familiar, topic) {
  return replyFor(familiar.snapshot, familiar.traits, topic);
}

export function buildReply(rawAsset, topic) {
  const familiar = buildFamiliar(rawAsset);
  return replyFor(familiar.snapshot, familiar.traits, topic);
}

export { ATTRIBUTION, FIXTURE_ATTRIBUTION };
