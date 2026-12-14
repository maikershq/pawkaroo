// A fighter is the card half of the arena: the official creature plus the four
// attack attributes and the style that shapes them.
//
// It lives beside the fight engine rather than inside it so the generation rules
// can be read without the turn loop. Everything here is pure: an asset in, a
// frozen card out. The same asset always returns the same card.

import { normaliseSnapshot } from './snapshot.js';
import { deriveTraits } from './traits.js';
import { buildGenome } from './genome.js';
import { buildCreatureSvg } from './creature.js';
import { deriveHabitat, habitatFamily, habitatName } from './habitat.js';

export const COMBAT_RULES = Object.freeze({
  rounds: 6,
  pointBudget: 100,
  minDamage: 1,
  critMultiplier: 1.6,
  styleBonus: 0.06,
  variance: 0.15,
  signatureEvery: 3,
});

/**
 * Three orders, each a trade. Rush buys pressure with guard, Guard buys guard
 * with pressure, and Read buys accuracy and a little defence piercing with raw
 * attack. No order is meant to win a fight on its own; the style cycle and the
 * attack roll decide that.
 */
export const STANCES = Object.freeze({
  rush: Object.freeze({
    id: 'rush',
    label: 'Rush',
    blurb: 'Hit harder and faster. You will take more of what comes back.',
    attack: 1.15,
    defense: 0.88,
    speed: 1.05,
    accuracy: 0,
    crit: 0.04,
    pierce: 0,
  }),
  guard: Object.freeze({
    id: 'guard',
    label: 'Guard',
    blurb: 'Give up a little force. The next exchange should cost you less.',
    attack: 0.9,
    defense: 1.28,
    speed: 0.95,
    accuracy: 0.02,
    crit: 0,
    pierce: 0,
  }),
  read: Object.freeze({
    id: 'read',
    label: 'Read',
    blurb: 'A measured exchange: better accuracy, and some defence is ignored.',
    attack: 0.97,
    defense: 0.96,
    speed: 1.08,
    accuracy: 0.07,
    crit: 0.01,
    pierce: 0.18,
  }),
});

export const STANCE_ORDER = Object.freeze(['rush', 'guard', 'read']);

/**
 * The six habitat families as a cycle: quarry → courtyard → garden → forge →
 * shrine → sea → quarry. A fighter whose family is the defender's predecessor
 * deals a little more; the reverse deals a little less. It is readable in one
 * sentence and independent of the stat budget.
 */
export const STYLE_ORDER = Object.freeze(['quarry', 'courtyard', 'garden', 'forge', 'shrine', 'sea']);

const CLASS_WEIGHTS = Object.freeze({
  coin: Object.freeze({ attack: 1.08, defense: 1.0, speed: 1.0, health: 0.92 }),
  'onchain-token': Object.freeze({ attack: 1.15, defense: 0.86, speed: 1.15, health: 0.84 }),
  stablecoin: Object.freeze({ attack: 0.78, defense: 1.28, speed: 0.76, health: 1.18 }),
  'tokenized-stock': Object.freeze({ attack: 1.02, defense: 1.1, speed: 0.9, health: 0.98 }),
  commodity: Object.freeze({ attack: 1.06, defense: 1.14, speed: 0.8, health: 1.0 }),
  rwa: Object.freeze({ attack: 0.9, defense: 1.2, speed: 0.86, health: 1.04 }),
});

/** The signature attack is the habitat speaking: one sentence of what it does. */
export const SIGNATURES = Object.freeze({
  quarry: Object.freeze({ name: 'Rockfall', power: 1.24, accuracy: 0.82, effect: 'stagger', amount: 0.24, text: 'the stone comes down' }),
  sea: Object.freeze({ name: 'Undertow', power: 1.08, accuracy: 0.92, effect: 'slow', amount: 0.22, text: 'the water pulls the feet out' }),
  garden: Object.freeze({ name: 'Bloom', power: 0.92, accuracy: 0.96, effect: 'heal', amount: 0.12, text: 'something green takes hold' }),
  forge: Object.freeze({ name: 'Anvil', power: 1.18, accuracy: 0.86, effect: 'pierce', amount: 0.25, text: 'the blow goes through the guard' }),
  shrine: Object.freeze({ name: 'Ward', power: 0.9, accuracy: 0.94, effect: 'shield', amount: 0.15, text: 'a ward closes around it' }),
  courtyard: Object.freeze({ name: 'Riposte', power: 1.0, accuracy: 0.92, effect: 'counter', amount: 0.3, text: 'the answer is already waiting' }),
});

const clamp01 = (value) => Math.min(1, Math.max(0, value));
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

/** The cycle as a signed number: +1 means the attacker has the style edge. */
export function styleEdge(attackerFamily, defenderFamily) {
  const attacker = STYLE_ORDER.indexOf(attackerFamily);
  const defender = STYLE_ORDER.indexOf(defenderFamily);
  if (attacker < 0 || defender < 0 || attacker === defender) return 0;
  if ((attacker + 1) % STYLE_ORDER.length === defender) return 1;
  if ((defender + 1) % STYLE_ORDER.length === attacker) return -1;
  return 0;
}

function classWeights(assetClass) {
  const source = CLASS_WEIGHTS[assetClass] ?? CLASS_WEIGHTS['onchain-token'];
  const total = source.attack + source.defense + source.speed + source.health;
  return {
    attack: (source.attack / total) * 4,
    defense: (source.defense / total) * 4,
    speed: (source.speed / total) * 4,
    health: (source.health / total) * 4,
  };
}

/**
 * The four scores before the class style is applied. Each is a bounded reading
 * of the token, not a guess: volatility feeds attack and speed, depth feeds
 * guard and health, turnover feeds attack, and a quiet 24 hours steadies the
 * guard. A missing history has already been replaced by the snapshot's neutral
 * value and is listed in `missing`, so the fighter never invents a reading.
 */
function rawScores(snapshot, traits) {
  const feral = clamp01(traits.feral ?? 0);
  const depth = clamp01(traits.depth ?? 0);
  const size = clamp01(((traits.size ?? 1) - 0.7) / 1.6);
  const age = clamp01(((traits.wisdom ?? 1) - 1) / 4);
  const turnover = snapshot.volumeUsd > 0
    ? clamp01(snapshot.volumeUsd / Math.max(1, snapshot.marketCapUsd || snapshot.liquidityUsd || snapshot.volumeUsd) / 2)
    : 0.5;
  const swing = clamp01(Math.abs(snapshot.change24hPct ?? 0) / 12);
  const calm = clamp01(1 - Math.abs(snapshot.change24hPct ?? 0) / 8);
  return {
    attack: 0.22 + 0.5 * feral + 0.18 * turnover + 0.1 * swing,
    defense: 0.25 + 0.48 * depth + 0.17 * calm + 0.1 * size,
    speed: 0.18 + 0.5 * feral + 0.2 * swing + 0.12 * age,
    health: 0.28 + 0.45 * depth + 0.2 * calm + 0.07 * size,
  };
}

/**
 * Distribute one fixed budget across the four stats, then map each share into
 * its fighting range. Because the four points always sum to 100, no asset class
 * can buy a bigger total: the class only decides where the points sit.
 */
export function pointShares(raw, assetClass) {
  const weights = classWeights(assetClass);
  const weighted = {};
  let total = 0;
  for (const key of ['attack', 'defense', 'speed', 'health']) {
    weighted[key] = Math.max(0.01, (raw?.[key] ?? 0.25) * weights[key]);
    total += weighted[key];
  }
  const shares = {};
  for (const key of Object.keys(weighted)) shares[key] = (weighted[key] / total) * COMBAT_RULES.pointBudget;
  return shares;
}

export function statsFromShares(shares) {
  // The ranges are deliberately wider than the point shares: a keeper should
  // see a 25-attack token and a 63-attack token as different animals, while the
  // shares themselves stay a closed 100-point budget.
  const share = (key) => (shares?.[key] ?? 0) / COMBAT_RULES.pointBudget;
  return Object.freeze({
    attack: Math.round(clamp(16 + share('attack') * 150, 24, 96)),
    defense: Math.round(clamp(8 + share('defense') * 110, 12, 54)),
    speed: Math.round(clamp(3 + share('speed') * 70, 6, 30)),
    health: Math.round(clamp(60 + share('health') * 300, 70, 190)),
  });
}

function ratingOf(stats) {
  return Math.round(stats.attack + stats.defense * 0.7 + stats.speed * 1.4 + stats.health * 0.45);
}

/**
 * Turn an asset into the fighter the arena shows. The official pipeline is used
 * unchanged: snapshot → traits → genome → creature. A roster entry that has no
 * bespoke character sheet still gets its own generated creature, drawn by the
 * same core renderer the app uses when WebGL is absent.
 */
export function buildFighter(asset, { requirePrice = true, draw = true } = {}) {
  if (!asset || typeof asset !== 'object') throw new TypeError('a fighter needs an asset');
  if (requirePrice && !(asset.priceUsd > 0)) throw new Error('a fighter needs a positive price');
  const snapshot = normaliseSnapshot(asset);
  const traits = deriveTraits(snapshot);
  const genome = buildGenome(snapshot, traits);
  const habitat = deriveHabitat(traits);
  const family = habitatFamily(habitat.biome);
  const shares = pointShares(rawScores({ ...snapshot, marketCapUsd: asset.marketCapUsd ?? 0 }, traits), snapshot.assetClass);
  const stats = statsFromShares(shares);
  const signature = SIGNATURES[family] ?? SIGNATURES.courtyard;
  return Object.freeze({
    id: snapshot.id,
    name: snapshot.name,
    symbol: snapshot.symbol,
    assetClass: snapshot.assetClass,
    verifiedBy: typeof asset.verifiedBy === 'string' ? asset.verifiedBy : 'curated',
    image: snapshot.image,
    palette: Array.isArray(asset.palette) ? asset.palette : [],
    priceUsd: snapshot.priceUsd,
    change24hPct: snapshot.change24hPct,
    marketCapUsd: Number.isFinite(asset.marketCapUsd) ? asset.marketCapUsd : null,
    volumeUsd: snapshot.volumeUsd,
    missing: snapshot.missing,
    capturedAt: snapshot.capturedAt,
    genomeHash: genome.genomeHash,
    traits,
    biome: habitat.biome,
    biomeLabel: habitatName(habitat.biome),
    family,
    stats,
    shares,
    points: Object.values(shares).reduce((total, value) => total + value, 0),
    rating: ratingOf(stats),
    crit: Number((0.05 + clamp01(traits.feral ?? 0) * 0.12).toFixed(4)),
    accuracy: Number((0.9 + ((traits.wisdom ?? 1) - 1) * 0.012 - clamp01(traits.feral ?? 0) * 0.02).toFixed(4)),
    signature,
    // `draw: false` builds the fighting data without the SVG. The arena uses it
    // for a roster of ten thousand and draws the handful of cards on screen.
    svg: draw ? buildCreatureSvg(traits, snapshot) : null,
  });
}

/** The stats after an order is chosen; the card keeps its base numbers. */
export function effectiveStats(fighter, stanceId = 'read') {
  const stance = STANCES[stanceId] ?? STANCES.read;
  return {
    stance,
    attack: fighter.stats.attack * stance.attack,
    defense: fighter.stats.defense * stance.defense,
    speed: fighter.stats.speed * stance.speed,
    accuracy: clamp(fighter.accuracy + stance.accuracy, 0.55, 0.98),
    crit: clamp01(fighter.crit + stance.crit),
    pierce: stance.pierce,
  };
}
