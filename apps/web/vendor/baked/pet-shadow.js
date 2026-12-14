// The familiar's two ground shadows, sized and faded by the sun its plate was
// baked with.
//
// Blender's own reference view of the garden (`--views scene`) shows the familiar
// nearly unshadowed: the deck beside the orb reads the same as the deck under it,
// and the planted clutter only darkens the ground by a few percent. The decal
// used to remove 80% of the light with a hard core covering three quarters of the
// ellipse, which is why the owner saw a hole in the block rather than a shadow.
// These numbers are the "a hint, not a hole" rule: the two ellipses together never
// remove more than a third of the ground's light, and the sun's ellipse fades out
// from a third of its radius instead of being solid to the edge.

export const SHADOW = {
  cast: 0.18, // the sun's ellipse, thrown away from the light: the one the eye reads
  contact: 0.14, // the tight one under the feet, mostly hidden under the body itself
  core: 0.3, // the fraction of the sun's ellipse at full strength before it fades
  contactScale: 1.25, // times the body's radius, when it has no footprint to match
};

/**
 * A sphere's shadow on flat ground: its centre is pushed away from the sun by
 * `height / tan(elevation)` and stretched along the sun by `1 / sin(elevation)`.
 * A body in the air lifts its shadow off its feet and thins it; a swimmer's
 * contact shadow goes away entirely and its cast shadow weakens.
 */
export function shadowFor({ radius, sun, above = 0, lift = 0, onWater = false, opacity = 1 }) {
  const centre = Math.max(0, above + lift);
  const air = Math.max(0, above);
  const elevation = Math.max(0.2, -sun.y);
  const flat = Math.hypot(sun.x, sun.z) || 1;
  const push = (centre * Math.sqrt(1 - elevation ** 2)) / elevation;
  const cast = (SHADOW.cast * opacity * (onWater ? 0.45 : 1)) / (1 + 6 * air);
  return {
    push,
    away: { x: (sun.x / flat) * push, z: (sun.z / flat) * push },
    turn: Math.atan2(-sun.z, sun.x),
    scaleX: (radius * 2) / elevation,
    scaleY: radius * 1.9,
    cast,
    contact: onWater ? 0 : SHADOW.contact * opacity * Math.max(0, 1 - air * 10),
    contactScale: radius * SHADOW.contactScale,
  };
}

/** How much light the two ellipses remove where they overlap. */
export const shadowDepth = (cast, contact) => 1 - (1 - cast) * (1 - contact);
