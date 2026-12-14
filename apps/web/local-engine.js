// The same product loop, computed inside the app.
//
// Every function here mirrors its counterpart in apps/proxy/src/store.js, using
// the vendored core and the vendored fixtures. It exists so the shell works with
// no server: the Android build and a judge opening the page from disk both get
// the full familiar, traits, drawing and cited replies.

import { normaliseSnapshot } from './vendor/core/snapshot.js';
import { deriveTraits } from './vendor/core/traits.js';
import { buildGenome } from './vendor/core/genome.js';
import { buildCreatureSvg } from './vendor/core/creature.js';
import { replyFor, ATTRIBUTION, FIXTURE_ATTRIBUTION } from './vendor/core/reply.js';
import { breedFamiliars, lineageReply } from './vendor/core/breed.js';
import { buildDiscoveredFamiliar } from './collector/discovery.js';

let cached = null;
let cachedArena = null;
const discoveries = new Map();

export function clearResidents() {
  discoveries.clear();
}

export function registerResidents(residents, snapshot) {
  for (const resident of residents) {
    if (resident.catalogued || !resident.mint) continue;
    const token = snapshot.metadata?.[resident.mint];
    discoveries.set(resident.id, { resident, token: token?.mint === resident.mint || token?.coingeckoId ? token : null });
  }
}

export function fixtures() {
  if (!cached) {
    // Fetched once, relative to the page, so the same code works over http and
    // inside a packaged webview.
    cached = fetch('./vendor/fixtures.json').then((response) => {
      if (!response.ok) throw new Error(`fixtures ${response.status}`);
      return response.json();
    });
  }
  return cached;
}

export async function assets(query = '') {
  const needle = String(query).trim().toLowerCase();
  const items = (await fixtures())
    .filter((asset) => !needle || `${asset.id} ${asset.symbol} ${asset.name} ${asset.assetClass}`.toLowerCase().includes(needle))
    .map((asset) => ({
      id: asset.id,
      symbol: asset.symbol,
      name: asset.name,
      assetClass: asset.assetClass,
      priceUsd: asset.priceUsd,
      change24hPct: asset.change24hPct,
      marketCapUsd: asset.marketCapUsd ?? null,
      // The twin of the proxy's projection: an asset list that says why each asset
      // is here, and agrees field for field with the server's.
      verifiedBy: asset.verifiedBy ?? 'curated',
      palette: Array.isArray(asset.palette) ? asset.palette : null,
      image: asset.image ?? null,
    }));
  return items.sort((left, right) => left.symbol.localeCompare(right.symbol));
}

/**
 * The bundled arena roster. It is a separate file from `fixtures.json` because
 * the park shelf and the arena have different membership rules: the shelf waits
 * for a bespoke character, the arena needs the whole verified, high-volume set.
 */
export function arena() {
  if (!cachedArena) {
    cachedArena = fetch('./vendor/arena.json')
      .then((response) => {
        if (!response.ok) throw new Error(`arena ${response.status}`);
        return response.json();
      })
      .catch(() => ({ version: 1, count: 0, assets: [], capturedAt: null }));
  }
  return cachedArena;
}

function familiarFrom(asset) {
  const snapshot = normaliseSnapshot({ ...asset, capturedAt: asset.capturedAt });
  const traits = deriveTraits(snapshot);
  const genome = buildGenome(snapshot, traits);
  return {
    snapshot,
    traits,
    genome: { genomeHash: genome.genomeHash, genes: genome.genes },
    svg: buildCreatureSvg(traits, snapshot),
    attribution: FIXTURE_ATTRIBUTION,
  };
}

export async function familiar(id) {
  const found = discoveries.get(id);
  if (found) {
    const built = buildDiscoveredFamiliar(found.resident, { token: found.token });
    return { ...built, meta: { mode: 'discovered', cachedAt: null, origin: 'embedded' } };
  }
  const asset = (await fixtures()).find((item) => item.id === id);
  if (!asset) throw new Error(`unknown asset: ${id}`);
  const built = familiarFrom(asset);
  return { ...built, meta: { mode: 'fixture', cachedAt: null, origin: 'embedded' } };
}

export async function reply(id, topic) {
  if (discoveries.has(id)) {
    const built = await familiar(id);
    return {
      topic, text: topic === 'origin' ? `My mint was found in the park wallet on Solana mainnet. ${built.sheet.lore}`
        : 'See Token information for available market data. A security score is unavailable for this mint.',
      citations: built.provenance.metadataSource === 'coingecko' ? [{ label: 'CoinGecko token metadata', endpoint: `/coins/solana/contract/${id}` }] : [],
      attribution: built.attribution,
    };
  }
  const asset = (await fixtures()).find((item) => item.id === id);
  if (!asset) throw new Error(`unknown asset: ${id}`);
  const built = familiarFrom(asset);
  return { ...replyFor(built.snapshot, built.traits, topic), attribution: FIXTURE_ATTRIBUTION };
}

export async function breed(idA, idB) {
  if (idA === idB) throw new Error('a familiar cannot breed with itself');
  const all = await fixtures();
  const left = all.find((item) => item.id === idA);
  const right = all.find((item) => item.id === idB);
  if (!left) throw new Error(`unknown asset: ${idA}`);
  if (!right) throw new Error(`unknown asset: ${idB}`);
  const parentA = familiarFrom(left);
  const parentB = familiarFrom(right);
  const child = breedFamiliars(parentA, parentB);
  return {
    ...child,
    replies: {
      lineage: lineageReply(child, parentA, parentB),
      health: replyFor(child.snapshot, child.traits, 'health'),
      origin: replyFor(child.snapshot, child.traits, 'origin'),
    },
    attribution: FIXTURE_ATTRIBUTION,
    meta: { mode: 'fixture', cachedAt: null, origin: 'embedded' },
  };
}

export const meta = () => ({ app: 'pawkaroo', version: '0.1.0', mode: 'fixture', attribution: FIXTURE_ATTRIBUTION, origin: 'embedded' });

export { ATTRIBUTION, FIXTURE_ATTRIBUTION };
