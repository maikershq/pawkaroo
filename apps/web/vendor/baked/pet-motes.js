// The life in a baked habitat: motes that drift over the plate.
//
// The plate itself is a picture, and the only things moving on it were the water and
// the canopy — both tied to the data maps, both subtle. On the Seeker the habitat read
// as a photograph with a pet walking on it (owner, 2026-12-12: "Habitat must be
// animated!"). The low-poly habitat this replaced had motes per place — leaves in the
// garden, embers in the forge, fireflies in the quarry — and they were dropped when the
// baked plates arrived.
//
// So they come back here, as a layer of points drawn into the diorama's own world
// space. Because the plate writes the depth Blender baked and the familiar writes its
// own, a mote is hidden behind a stone or behind the pet by the depth test, which is
// what makes them read as being *in* the place rather than on the screen. One material
// serves every kind: the plan below says which way they travel and how they glow.

/** Mulberry32 over a string hash: the same place always gets the same motes. */
function rngFor(text) {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  let state = hash || 1;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * What drifts in each place, and which way it goes.
 *
 * `rise` is metres per second in the diorama's own scale: negative falls, positive
 * climbs. `glow` is how much the mote flickers, `sway` how far it wanders sideways.
 * `size` is a percentage of the canvas height, so a mote is the same size on a phone and
 * in the lab whatever the backing store is.
 */
export const MOTE_PLANS = Object.freeze({
  quarry: Object.freeze({ kind: 'fireflies', colour: 0xfff2b0, count: 26, size: 0.95, rise: 0.05, sway: 0.55, glow: 0.8 }),
  sea: Object.freeze({ kind: 'spray', colour: 0xe8f8ff, count: 20, size: 0.8, rise: 0.14, sway: 1.5, glow: 0.15 }),
  garden: Object.freeze({ kind: 'petals', colour: 0xff9ec4, count: 26, size: 1, rise: -0.5, sway: 1.2, glow: 0 }),
  courtyard: Object.freeze({ kind: 'leaves', colour: 0xf0a81c, count: 22, size: 1.05, rise: -0.55, sway: 1, glow: 0 }),
  forge: Object.freeze({ kind: 'embers', colour: 0xff8a3a, count: 30, size: 0.85, rise: 0.5, sway: 0.7, glow: 0.65 }),
  shrine: Object.freeze({ kind: 'petals', colour: 0xffc2d8, count: 24, size: 0.9, rise: 0.07, sway: 1.1, glow: 0.3 }),
  geode: Object.freeze({ kind: 'crystal glints', colour: 0xce9bff, count: 20, size: 0.83, rise: 0.06, sway: 0.32, glow: 0.92 }),
  mesa: Object.freeze({ kind: 'dust', colour: 0xe9a760, count: 29, size: 0.7, rise: 0.13, sway: 2, glow: 0 }),
  reef: Object.freeze({ kind: 'bubbles', colour: 0xaaf8f1, count: 27, size: 0.86, rise: 0.36, sway: 0.91, glow: 0.18 }),
  tidepool: Object.freeze({ kind: 'plankton', colour: 0x98b7ff, count: 33, size: 0.74, rise: 0.042, sway: 0.8, glow: 0.88 }),
  canopy: Object.freeze({ kind: 'pollen', colour: 0xdded94, count: 24, size: 0.71, rise: -0.15, sway: 1.62, glow: 0.22 }),
  mushroom: Object.freeze({ kind: 'spores', colour: 0xf3cbfb, count: 32, size: 0.84, rise: 0.092, sway: 0.7, glow: 0.52 }),
  observatory: Object.freeze({ kind: 'starlight', colour: 0xc3d3ff, count: 16, size: 0.72, rise: 0.027, sway: 0.28, glow: 0.96 }),
  sanctuary: Object.freeze({ kind: 'lotus petals', colour: 0xffb7ac, count: 19, size: 1.13, rise: -0.22, sway: 0.67, glow: 0.04 }),
  foundry: Object.freeze({ kind: 'copper sparks', colour: 0xfbb06e, count: 33, size: 0.72, rise: 0.68, sway: 1.17, glow: 0.83 }),
  steamworks: Object.freeze({ kind: 'steam', colour: 0xe2eee9, count: 27, size: 1.28, rise: 0.28, sway: 1.43, glow: 0 }),
  lantern: Object.freeze({ kind: 'lantern sparks', colour: 0xffcd74, count: 19, size: 0.87, rise: 0.28, sway: 0.58, glow: 0.77 }),
  glacier: Object.freeze({ kind: 'snow', colour: 0xf4fbff, count: 34, size: 0.87, rise: -0.32, sway: 1.72, glow: 0.2 }),
});

export const MOTE_KINDS = Object.freeze([...new Set(Object.values(MOTE_PLANS).map((plan) => plan.kind))]);

/** A windy day moves the same motes further; a storm tosses them. */
export const WIND_BY_WEATHER = Object.freeze({
  clear: 0.35,
  breeze: 1,
  overcast: 0.7,
  rain: 0.9,
  storm: 1.7,
});

/**
 * The colour's components as written, 0..1, without a colour-space conversion.
 *
 * The mote shader writes straight to the framebuffer — it has no tone-mapping or
 * output-encoding chunk — so a colour handed to it as linear light comes out pale: the
 * first petals rendered almost white. These numbers are the hex digits themselves.
 */
export function moteRGB(colour) {
  const hex = Number(colour) & 0xffffff;
  return [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
}

/**
 * Where the motes may live: the air of the diorama itself, not the sky above it.
 * The first box reached 2.1 units up, and in an isometric view that put every petal in
 * a plume up the left of the screen instead of drifting through the garden.
 */
export const MOTE_BOX = Object.freeze({ half: 2.2, bottom: 0.08, top: 1.5 });

/**
 * The motes for a place on a given day, or null for a place with none.
 * Unknown input is drawn as the garden's, so a new biome is visible rather than empty.
 */
export function motePlan(biome, weather = 'clear') {
  const base = MOTE_PLANS[biome] ?? MOTE_PLANS.garden;
  const wind = WIND_BY_WEATHER[weather] ?? WIND_BY_WEATHER.clear;
  // A storm lifts the count a little and a still day keeps it calm; never to zero,
  // because an empty sky reads as a dead habitat.
  const count = Math.max(6, Math.round(base.count * (0.75 + 0.35 * wind)));
  return Object.freeze({ ...base, wind, count });
}

/**
 * Seed attributes for one place: x/z in plate space, a phase, and a speed.
 * Positions are computed in the vertex shader, so the points all start at the origin
 * and the geometry is never culled for being outside a bounds sphere.
 */
export function moteSeeds(plan, biome = 'garden') {
  const random = rngFor(`${biome}:${plan.kind}`);
  const seeds = new Float32Array(plan.count * 4);
  for (let index = 0; index < plan.count; index += 1) {
    seeds[index * 4] = (random() * 2 - 1) * MOTE_BOX.half;
    seeds[index * 4 + 1] = (random() * 2 - 1) * MOTE_BOX.half;
    seeds[index * 4 + 2] = random();
    seeds[index * 4 + 3] = 0.65 + random() * 0.7;
  }
  return seeds;
}

export const MOTE_VERTEX = /* glsl */ `
in vec4 aSeed; // x, z, phase, speed
uniform float uTime;
uniform float uMotion;
uniform float uRise;
uniform float uSway;
uniform float uWind;
uniform float uSize;
uniform float uGlow;
uniform vec3 uBox; // half width, bottom, top
uniform vec2 uResolution;
out float vAlpha;
out float vGlow;

void main() {
  float span = uBox.z - uBox.y;
  // Motion is the shader's own clock so a still frame is a still picture.
  float t = uTime * mix(0.0, 1.0, uMotion);
  float speed = mix(0.6, 1.4, aSeed.w);
  // 0 at the bottom of the box, 1 at the top; wraps so the field never empties.
  float travel = fract(aSeed.z + t * uRise * speed / span);
  float height = uRise < 0.0 ? 1.0 - travel : travel;
  float y = uBox.y + height * span;
  float drift = sin(t * (0.7 + aSeed.w) + aSeed.z * 31.4) * 0.16 * uSway * uWind;
  float cross = cos(t * (0.5 + aSeed.z) + aSeed.w * 17.0) * 0.1 * uSway * uWind;
  vec3 p = vec3(aSeed.x + drift, y, aSeed.y + cross);
  // Fade in at the floor and out at the ceiling, so nothing pops.
  float edge = smoothstep(0.0, 0.12, height) * smoothstep(1.0, 0.86, height);
  float flicker = mix(1.0, 0.55 + 0.45 * sin(t * 3.1 + aSeed.z * 42.0), uGlow);
  vAlpha = edge * flicker;
  vGlow = uGlow;
  vec4 view = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * view;
  // A mote hangs in the air in front of the surface it crosses, so it wins the depth test
  // against the ground it is over; a chimney or a tree between it and the camera still
  // hides it, which is the part that tells the eye the place is solid.
  gl_Position.z -= 0.012 * gl_Position.w;
  gl_PointSize = uSize * uResolution.y * 0.01;
}
`;

export const MOTE_FRAGMENT = /* glsl */ `
precision highp float;
uniform vec3 uColour;
uniform float uOpacity;
in float vAlpha;
in float vGlow;
out vec4 fragColor;

void main() {
  // A round mote, soft at the edge; glow kinds keep a hot centre.
  vec2 at = gl_PointCoord - 0.5;
  float r = length(at) * 2.0;
  if (r > 1.0) discard;
  float soft = 1.0 - smoothstep(0.55, 1.0, r);
  float core = mix(1.0, 1.0 - smoothstep(0.0, 0.45, r) * 0.4, vGlow);
  float alpha = soft * core * vAlpha * uOpacity;
  if (alpha < 0.01) discard;
  fragColor = vec4(uColour, alpha);
}
`;
