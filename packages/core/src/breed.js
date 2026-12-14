import { sha256Hex } from './sha256.js';
import { canonicalJson, buildGenome } from './genome.js';
import { deriveTraits } from './traits.js';
import { buildCreatureSvg } from './creature.js';

const mean = (left, right) => (left + right) / 2;

const strip = (value) => String(value).replace(/[^a-z0-9]/gi, '');

/**
 * Naming is commutative: parents are ordered by symbol before the head of one
 * meets the tail of the other, so the same pair always yields the same name
 * whichever parent the person tapped first. Both chunks are cut on vowels, so
 * the result is pronounceable instead of being a fixed-width slice.
 */
const letters = (value) => String(value).toLowerCase().replace(/[^a-z]/g, '');

function headChunk(word) {
  const word_ = letters(word);
  const boundary = word_.search(/[aeiou][^aeiou]/);
  if (boundary === -1) return word_.slice(0, 3);
  return word_.slice(0, Math.min(word_.length, Math.max(3, boundary + 1)));
}

function tailChunk(word) {
  const word_ = letters(word);
  const lastVowel = Math.max(...['a', 'e', 'i', 'o', 'u'].map((vowel) => word_.lastIndexOf(vowel)));
  return word_.slice(lastVowel === -1 ? Math.max(0, word_.length - 3) : lastVowel);
}

export function blendName(left, right) {
  const [head, tail] = [left, right].sort((a, b) => a.symbol.localeCompare(b.symbol));
  const first = headChunk(head.name);
  const second = tailChunk(tail.name);
  const seam = first.at(-1) === second[0] ? second.slice(1) : second;
  const raw = `${first}${seam}`;
  const name = raw.charAt(0).toUpperCase() + raw.slice(1);
  return name.length >= 3 ? name : `${name}ling`;
}

/** The ticker is read off the name, so a hybrid never inherits a parent's. */
export function blendSymbol(left, right) {
  return blendName(left, right).slice(0, 4).toUpperCase();
}

/** The dominant class is the one with deeper liquidity; a tie breaks by name. */
function dominantClass(left, right) {
  if (left.liquidityUsd === right.liquidityUsd) {
    return [left.assetClass, right.assetClass].sort()[0];
  }
  return left.liquidityUsd > right.liquidityUsd ? left.assetClass : right.assetClass;
}

/**
 * A hybrid has no market price of its own: it is a creature, not a listing.
 * Rather than invent a number, the price fields are declared missing so the
 * client can hide them and the reply layer can refuse to quote them.
 */
function hybridSnapshot(left, right) {
  const [first, second] = [left, right].sort((a, b) => a.id.localeCompare(b.id));
  const capturedAt = [first.capturedAt, second.capturedAt].filter(Boolean).sort().at(-1) ?? null;
  return Object.freeze({
    id: `hybrid:${first.id}+${second.id}`,
    symbol: blendSymbol(first, second),
    name: blendName(first, second),
    assetClass: dominantClass(first, second),
    priceUsd: 0,
    change24hPct: 0,
    volatilityPct: mean(first.volatilityPct, second.volatilityPct),
    drawdownPct: Math.max(first.drawdownPct, second.drawdownPct),
    volumeUsd: Math.round(mean(first.volumeUsd, second.volumeUsd)),
    liquidityUsd: Math.round(mean(first.liquidityUsd, second.liquidityUsd)),
    ageDays: Math.round(mean(first.ageDays, second.ageDays)),
    securityScore: Math.min(first.securityScore, second.securityScore),
    capturedAt,
    source: first.source === 'live' && second.source === 'live' ? 'live' : 'fixture',
    missing: Object.freeze(['priceUsd', 'change24hPct']),
  });
}

/**
 * Breed two familiars into one. The rules are deliberately asymmetric where
 * biology is: volatility averages, the worst drawdown wins, health is capped by
 * the weaker parent, and lineage is half of each. Deterministic in both
 * argument orders.
 */
export function breedFamiliars(left, right) {
  if (!left?.snapshot || !right?.snapshot) throw new TypeError('both parents need a snapshot');
  if (left.snapshot.id === right.snapshot.id) {
    throw new Error('a familiar cannot breed with itself');
  }

  const snapshot = hybridSnapshot(left.snapshot, right.snapshot);
  const traits = deriveTraits(snapshot);
  const genome = buildGenome(snapshot, traits);
  const svg = buildCreatureSvg(traits, snapshot);

  const parents = [left, right]
    .map((parent) => ({
      id: parent.snapshot.id,
      symbol: parent.snapshot.symbol,
      name: parent.snapshot.name,
      genomeHash: parent.genome.genomeHash,
      temperament: parent.traits.temperament,
    }))
    .sort((a, b) => a.genomeHash.localeCompare(b.genomeHash));

  const lineageHash = sha256Hex(
    canonicalJson({ child: genome.genomeHash, parents: parents.map((parent) => parent.genomeHash) }),
  );

  return Object.freeze({
    snapshot,
    traits,
    genome: Object.freeze({ genomeHash: genome.genomeHash, genes: genome.genes }),
    svg,
    lineage: Object.freeze({
      generation: 2,
      parents: Object.freeze(parents.map((parent) => Object.freeze(parent))),
      lineageHash,
    }),
    topics: Object.freeze(['lineage', 'health', 'origin']),
  });
}

/**
 * The lineage reply quotes both parents and the inherited numbers, and its
 * citations point at the endpoints those parent numbers came from.
 */
export function lineageReply(child, left, right) {
  const parents = [left, right].sort((a, b) => a.snapshot.symbol.localeCompare(b.snapshot.symbol));
  const text = [
    `I am ${child.snapshot.name}, born of ${parents[0].snapshot.symbol} and ${parents[1].snapshot.symbol}.`,
    `${parents[0].traits.temperament} met ${parents[1].traits.temperament}, so I read ${child.traits.temperament}.`,
    `The weaker security score (${child.snapshot.securityScore} of 100) sets my health, and the worst drawdown (${child.snapshot.drawdownPct.toFixed(1)}%) is the one I inherit.`,
  ].join(' ');

  return {
    topic: 'lineage',
    text,
    citations: [
      { label: `${parents[0].snapshot.symbol} metadata`, endpoint: `/coins/${parents[0].snapshot.id}?localization=false&tickers=false` },
      { label: `${parents[1].snapshot.symbol} metadata`, endpoint: `/coins/${parents[1].snapshot.id}?localization=false&tickers=false` },
      { label: 'inherited genes', endpoint: `pawkaroo://genome/${child.lineage.lineageHash}` },
    ],
    generatedFrom: {
      parents: child.lineage.parents.map((parent) => parent.symbol),
      securityScore: child.snapshot.securityScore,
      drawdownPct: child.snapshot.drawdownPct,
      temperament: child.traits.temperament,
    },
  };
}
