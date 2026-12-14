// What each weather does to the picture.
//
// The weather is already per asset (a restless temperament is an overcast day, a
// feral one a storm), but until 2026-12-12 it only existed as a chip in the type
// row: the plate itself was the same lit bake for every asset in a biome. Applying
// it in the plate shader turns 18 baked plates into 18 × 5 looks, which is the
// cheapest diversity the app has — no new geometry, no new bake, no new bytes.
//
// Kept pure and out of the shader source so the values can be tested in Node and a
// future renderer can reuse them. Every entry is a mild grade: the plate is a
// painted diorama, and a heavy tint reads as a filter over a photograph.

export const WEATHER_LOOK = Object.freeze({
  clear: Object.freeze({ tint: Object.freeze([1, 1, 1]), grade: 0, streaks: 0 }),
  breeze: Object.freeze({ tint: Object.freeze([1.02, 1.01, 0.98]), grade: 0.06, streaks: 0 }),
  overcast: Object.freeze({ tint: Object.freeze([0.94, 0.97, 1.02]), grade: 0.2, streaks: 0 }),
  rain: Object.freeze({ tint: Object.freeze([0.88, 0.94, 1.05]), grade: 0.28, streaks: 0.45 }),
  storm: Object.freeze({ tint: Object.freeze([0.8, 0.88, 1.08]), grade: 0.4, streaks: 1 }),
});

/** The look for a weather; anything unknown is drawn as a clear day, not as a guess. */
export function weatherLook(weather) {
  return WEATHER_LOOK[String(weather ?? '')] ?? WEATHER_LOOK.clear;
}

/** The same look as the four floats the shader takes: tint rgb, then the grade. */
export function weatherUniform(weather) {
  const look = weatherLook(weather);
  return [...look.tint, look.grade];
}
