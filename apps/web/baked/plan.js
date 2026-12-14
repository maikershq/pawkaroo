// Which baked habitat state and which familiar traits show an asset.
//
// The habitat numbers come from deriveHabitat() (packages/core): age 1 to 5,
// lushness from health, water from depth. Only three states are baked so far
// (scripts/blender/quarry.py), so the nearest one stands in until the library
// has the rest. The familiar's own numbers pass through unchanged, and its mood
// is the asset's health: a thriving asset has a good day, a sickly or failing
// one a bad day. Nothing here is guessed: with no health the mood stays calm.

/** The baked states, in the numbers quarry.py was given for each. */
export const STATES = Object.freeze({
  young: Object.freeze({ age: 1, lushness: 0.3, water: 0.4 }),
  grown: Object.freeze({ age: 3, lushness: 0.8, water: 0.6 }),
  old: Object.freeze({ age: 5, lushness: 1.0, water: 0.8 }),
});

const finite = (value, fallback) => (Number.isFinite(value) ? value : fallback);

/** The baked state closest to a habitat: age counts most, then lushness, then water. */
export function nearestState(habitat) {
  const age = (finite(habitat.age, 3) - 1) / 4;
  const lushness = finite(habitat.lushness, 0.8);
  const water = finite(habitat.water, 0.6);
  let best = 'grown';
  let bestDistance = Infinity;
  for (const [name, state] of Object.entries(STATES)) {
    const distance = 4 * ((state.age - 1) / 4 - age) ** 2 + (state.lushness - lushness) ** 2 + 0.5 * (state.water - water) ** 2;
    if (distance < bestDistance) {
      best = name;
      bestDistance = distance;
    }
  }
  return best;
}

/** Health, as lushness carries it (1 thriving ... 0.1 failing), to the face's mood. */
export function moodOf(lushness) {
  if (!Number.isFinite(lushness)) return 'calm';
  if (lushness >= 0.95) return 'good';
  if (lushness <= 0.3) return 'bad';
  return 'calm';
}

/** The hue of a #rrggbb colour, for a brand costume's body colour. */
export function hueOf(hex) {
  const match = /^#?([0-9a-f]{6})$/i.exec(String(hex ?? ''));
  if (!match) return null;
  const [r, g, b] = [0, 2, 4].map((at) => parseInt(match[1].slice(at, at + 2), 16) / 255);
  const high = Math.max(r, g, b);
  const low = Math.min(r, g, b);
  if (high - low < 0.04) return null;
  const span = high - low;
  const hue = high === r ? ((g - b) / span) % 6 : high === g ? (b - r) / span + 2 : (r - g) / span + 4;
  return Math.round((hue * 60 + 360) % 360);
}

/**
 * The state to load and the traits to give the live familiar. A brand costume
 * picks the familiar's species (apps/lab/pet-species.js) and lends its colour;
 * with no costume, the asset class picks the body instead.
 */
export function bakedPlan(habitat, { costume = null, species = null, sheet = null } = {}) {
  const familiar = habitat.familiar ?? {};
  return {
    state: nearestState(habitat),
    traits: {
      hue: hueOf(costume?.body) ?? finite(familiar.hue, 160),
      feral: finite(familiar.feral, 0.2),
      scale: finite(familiar.scale, 0.8),
      opacity: finite(familiar.opacity, 1),
      seed: (habitat.seed ?? 0) % 1_000_000,
      mood: moodOf(habitat.lushness),
      species: species ?? null,
      costume: costume?.marks ? { marks: costume.marks, body: costume.body, trim: costume.trim, dark: costume.dark } : null,
      // Its own anatomy, when the asset has one (apps/web/pets.js). Without it
      // the familiar falls back to the shape its class and costume imply.
      sheet: sheet ?? null,
    },
  };
}
