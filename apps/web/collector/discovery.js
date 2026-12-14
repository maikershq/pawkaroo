import { buildCreatureSvg } from '../vendor/core/creature.js';
import { buildGenome } from '../vendor/core/genome.js';
import { ATTRIBUTION } from '../vendor/core/reply.js';
import { sha256Hex } from '../vendor/core/sha256.js';
import { hashString } from '../vendor/core/traits.js';
import { discoveryAnimalSheet } from './discovery-animals.js';

const MINT = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const UNSAFE_LABEL = /[\p{Cc}\p{Bidi_Control}<>]/u;
const ONCHAIN_ATTRIBUTION = 'Observed in the park wallet on Solana mainnet';
const MISSING = ['priceUsd', 'change24hPct', 'marketCapUsd', 'volatilityPct', 'drawdownPct', 'volumeUsd', 'liquidityUsd', 'ageDays', 'securityScore'];

export const isDiscoveryMint = (mint) => typeof mint === 'string' && MINT.test(mint);
export const discoverySeed = (mint) => Number.parseInt(sha256Hex(`park-familiar:${mint}`).slice(0, 8), 16);

export function discoveryLabel(value, limit) {
  if (typeof value !== 'string' || value.length > limit || UNSAFE_LABEL.test(value)) return null;
  return value.trim().replace(/\s+/gu, ' ') || null;
}

/** Use the same mint to hatch the same familiar online and in the embedded app. */
export function buildDiscoveredFamiliar(resident, { token = null, discoveredAt = null, metadataStatus = token ? 'verified' : 'unavailable', sheet = null } = {}) {
  const mint = resident.mint ?? resident.id;
  if (!isDiscoveryMint(mint)) throw new TypeError('Expected a Solana mint for this familiar');
  const seed = discoverySeed(mint);
  const shortMint = `${mint.slice(0, 5)}…${mint.slice(-5)}`;
  const matchesMint = token?.mint === undefined || token.mint === mint;
  const metadata = matchesMint ? token : null;
  const source = metadata ? metadata.source ?? 'coingecko' : null;
  const status = metadataStatus === 'verified' && !metadata ? 'unavailable' : metadataStatus;
  const tokenName = discoveryLabel(metadata?.name, 64);
  const tokenSymbol = discoveryLabel(metadata?.symbol, 16)?.toUpperCase();
  const name = tokenName ?? discoveryLabel(resident.name, 64) ?? shortMint;
  const symbol = tokenSymbol ?? discoveryLabel(resident.symbol, 16) ?? shortMint;
  const identity = status === 'verified' && metadata?.mint === mint
    ? { mint, name: tokenName, symbol: tokenSymbol, coingeckoId: metadata.coingeckoId, verified: true }
    : undefined;
  const snapshot = {
    id: mint, name, symbol, assetClass: 'onchain-token', mint, source: 'discovered',
    capturedAt: null,
    image: metadata?.image ?? null,
    missing: [...MISSING],
    proxies: [],
    ...Object.fromEntries(MISSING.map((field) => [field, null])),
  };
  const traits = {
    species: snapshot.assetClass,
    speciesLabel: 'park familiar',
    body: 'orb',
    hue: seed % 360,
    patternSeed: seed % 997,
    biomeSeed: hashString(`${mint}:biome`),
    size: 1.05,
    opacity: 1,
    depth: 0,
    feral: 0,
    temperament: null,
    wisdom: null,
    health: null,
    securityScore: null,
    metrics: {},
  };
  const { genomeHash, genes } = buildGenome(snapshot, traits);
  return {
    snapshot, traits, genome: { genomeHash, genes }, svg: buildCreatureSvg(traits, snapshot),
    sheet: sheet ?? discoveryAnimalSheet(mint, seed, identity),
    attribution: source === 'coingecko' ? `${ONCHAIN_ATTRIBUTION}. ${ATTRIBUTION}` : ONCHAIN_ATTRIBUTION,
    provenance: {
      chain: 'solana-mainnet', mint, discoveredAt, metadataStatus: status,
      metadataSource: source,
      coingeckoId: source === 'coingecko' ? metadata.coingeckoId ?? null : null,
      metadataCheckedAt: metadata?.checkedAt ?? null,
    },
  };
}
