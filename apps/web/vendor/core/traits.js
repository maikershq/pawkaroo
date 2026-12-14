const SPECIES = {
  coin: { key: 'coin', label: 'orb', body: 'orb' },
  'onchain-token': { key: 'onchain-token', label: 'sprat', body: 'spike' },
  stablecoin: { key: 'stablecoin', label: 'anvil', body: 'block' },
  'tokenized-stock': { key: 'tokenized-stock', label: 'ledgerbeast', body: 'pillar' },
  commodity: { key: 'commodity', label: 'ingot', body: 'hex' },
  rwa: { key: 'rwa', label: 'vaultling', body: 'arch' },
};

const clamp01 = (value) => Math.min(1, Math.max(0, value));

/** FNV-1a, so the same asset always lands on the same hue and pattern. */
export function hashString(input) {
  let hash = 0x811c9dc5;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

function temperamentFor(feral) {
  if (feral < 0.2) return 'placid';
  if (feral < 0.4) return 'steady';
  if (feral < 0.6) return 'restless';
  if (feral < 0.8) return 'wild';
  return 'feral';
}

function healthFor(score) {
  if (score >= 90) return 'thriving';
  if (score >= 75) return 'healthy';
  if (score >= 55) return 'strained';
  if (score >= 35) return 'sickly';
  return 'failing';
}

function wisdomFor(ageDays) {
  if (ageDays >= 1500) return 5;
  if (ageDays >= 500) return 4;
  if (ageDays >= 120) return 3;
  if (ageDays >= 21) return 2;
  return 1;
}

/**
 * Map a normalised snapshot onto the five trait groups the spec defines.
 * Deterministic and bounded: volatile assets cannot push the body past the
 * limits, and a missing metric has already been replaced by its neutral value.
 */
export function deriveTraits(snapshot) {
  const volatility = clamp01((snapshot.volatilityPct - 8) / 120);
  const drawdown = clamp01(snapshot.drawdownPct / 80);
  const feral = Number((0.65 * volatility + 0.35 * drawdown).toFixed(4));

  const depth = clamp01(Math.log10(1 + snapshot.liquidityUsd) / 9);
  const size = Number((0.7 + depth * 1.6).toFixed(2));
  const opacity = Number((0.55 + depth * 0.45).toFixed(2));

  const wisdom = wisdomFor(snapshot.ageDays);
  const health = healthFor(snapshot.securityScore);
  const species = SPECIES[snapshot.assetClass] ?? SPECIES.coin;

  return Object.freeze({
    feral,
    temperament: temperamentFor(feral),
    size,
    opacity,
    depth: Number(depth.toFixed(3)),
    wisdom,
    health,
    securityScore: snapshot.securityScore,
    species: species.key,
    speciesLabel: species.label,
    body: species.body,
    hue: hashString(snapshot.id) % 360,
    patternSeed: hashString(`${snapshot.id}:${snapshot.capturedAt ?? ''}`) % 997,
    // The place an asset lives in is a fact about the asset, not about the moment
    // it was read, so this seed is salted from the id alone: a price refresh moves
    // the rocks, never the habitat. Kept out of the genome on purpose.
    biomeSeed: hashString(`${snapshot.id}:biome`),
    metrics: Object.freeze({
      volatilityPct: snapshot.volatilityPct,
      drawdownPct: snapshot.drawdownPct,
      liquidityUsd: snapshot.liquidityUsd,
      ageDays: snapshot.ageDays,
      securityScore: snapshot.securityScore,
    }),
  });
}
