// GLSL for the baked habitat plate, now moving.
//
// The plate pass draws a full-screen quad. Every opaque plate pixel writes the
// depth Blender baked for it (16 bits packed in red and green), so the familiar,
// drawn afterwards with the same orthographic camera, is hidden by any stone or
// leaf that stands in front of it. Two plates can be blended for a habitat that
// changes state; depth follows whichever plate dominates.
//
// Movement comes from the data maps baked beside the plate (look_maps.py), not
// from new renders. mask.png says which pixels are water (red) and how much a
// pixel sways in the wind (green). Each pixel's world position is rebuilt from
// its baked depth, so water swell, the rings a diving familiar leaves, the wake
// of a swimming one and gusts in the canopy are anchored in the world, not on
// the screen. Pixels move a pixel or two (refraction, sway); the stone, the
// light and the depth stay as Blender rendered them.

/** Shared: unpack a 16-bit depth stored in red (high byte) and green (low byte). */
export const UNPACK = /* glsl */ `
float unpack(vec4 d) {
  return (d.r * 255.0 * 256.0 + d.g * 255.0) / 65535.0;
}`;

/** Shared: how much sun reaches a world point, from the depth map baked from the sun. */
export const SUN_SHADOW = /* glsl */ `
uniform sampler2D uSunMap;
uniform mat4 uSunMatrix;
float sunLit(vec3 world, float bias) {
  vec4 clip = uSunMatrix * vec4(world, 1.0);
  vec3 p = clip.xyz / clip.w * 0.5 + 0.5;
  if (p.x <= 0.0 || p.y <= 0.0 || p.x >= 1.0 || p.y >= 1.0) return 1.0;
  vec2 st = vec2(p.x, 1.0 - p.y);
  vec2 texel = 1.5 / vec2(textureSize(uSunMap, 0));
  float lit = 0.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    lit += p.z - bias <= unpack(texture(uSunMap, st + vec2(float(i), float(j)) * texel)) ? 1.0 : 0.0;
  }
  return lit / 9.0;
}`;

export const PLATE_VERTEX = /* glsl */ `
out vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

export const PLATE_FRAGMENT = /* glsl */ `
out vec4 fragColor;
uniform sampler2D uPlateA;
uniform sampler2D uDepthA;
uniform sampler2D uPlateB;
uniform sampler2D uDepthB;
uniform sampler2D uMask;
uniform float uBlend;
uniform float uTime;
uniform float uMotion;
uniform float uTexel;
uniform vec3 uCamPos;
uniform vec3 uCamRight;
uniform vec3 uCamUp;
uniform vec3 uCamForward;
uniform vec3 uCamRange; // half width, near, far
uniform float uWater;
uniform vec4 uSplash; // x, z, seconds since the dive, unused
uniform vec4 uSwimmer; // x, z, speed 0..1, swimming 0/1
uniform vec4 uPlateUV; // lower-left origin and extent in the plate
uniform vec4 uWeather; // the day's tint rgb, then how far it greys the plate out
uniform float uRain; // 0 on a clear day, 1 in a storm
uniform float uStudio;
in vec2 vUv;
${UNPACK}
${SUN_SHADOW}

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}

vec3 worldAt(vec2 uv, float depth) {
  vec2 ndc = uv * 2.0 - 1.0;
  return uCamPos + uCamRight * ndc.x * uCamRange.x + uCamUp * ndc.y * uCamRange.x + uCamForward * (uCamRange.y + depth * (uCamRange.z - uCamRange.y));
}

// Water height in arbitrary units: a slow two-octave swell, the ring a dive
// sends out, and the small rings that follow a swimmer.
float waterHeight(vec2 p) {
  float t = uTime;
  float h = (vnoise(p * 2.6 + vec2(t * 0.22, t * 0.15)) * 0.6 + vnoise(p * 6.3 - vec2(t * 0.31, -t * 0.27)) * 0.4) * 0.35;
  float age = uSplash.z;
  if (age < 4.0) {
    float r = distance(p, uSplash.xy);
    float front = age * 0.55;
    h += sin((r - front) * 34.0) * exp(-abs(r - front) * 9.0) * exp(-age * 1.1) * 0.06;
  }
  if (uSwimmer.w > 0.5) {
    float r = distance(p, uSwimmer.xy);
    h += sin(r * 30.0 - t * 5.5) * exp(-r * 4.0) * (0.35 + 0.65 * uSwimmer.z) * 0.05;
  }
  return h;
}

void main() {
  // The window: a zoomed plate is the same picture looked at through a smaller
  // part of its own coordinates, so every read below is the baked pixel that
  // belongs under this screen pixel at this zoom. The familiar is drawn by a
  // camera zoomed and shifted to match, so plate and pet stay welded together.
  vec2 vu = uPlateUV.xy + vUv * uPlateUV.zw;
  bool outside = vu.x < 0.0 || vu.y < 0.0 || vu.x > 1.0 || vu.y > 1.0;
  vec2 st = vec2(vu.x, 1.0 - vu.y);
  vec2 dx = dFdx(st), dy = dFdy(st);
  vec4 mask = texture(uMask, st);
  bool second = uBlend >= 0.5;
  float depth = unpack(second ? texture(uDepthB, st) : texture(uDepthA, st));
  vec3 world = worldAt(vu, depth);
  // A fine coloured contour only at depth breaks. Ignore the expected slope
  // of a continuous floor at this zoom. No neighbour texture reads.
  float discontinuity = fwidth(depth) * (uCamRange.z - uCamRange.y);
  // Fade the lower-resolution depth contour as its texels become visible.
  float ink = smoothstep(0.055, 0.21, discontinuity) * smoothstep(0.15, 0.9, length(dx) / uTexel);
  if (outside) {
    gl_FragDepth = 1.0;
    fragColor = vec4(0.0);
    return;
  }
  // The sparse mask is coverage, not packed data. Fade the ripple and
  // tint at the edge so a 384 px shoreline cannot cut steps into the sand.
  float water = smoothstep(0.12, 0.88, mask.r);
  vec2 offset = vec2(0.0);
  float sparkle = 0.0;
  float shade = 0.0;
  if (uMotion > 0.0 && water > 0.0) {
    vec2 p = world.xz;
    float e = 0.012;
    float h = waterHeight(p);
    vec2 slope = vec2(waterHeight(p + vec2(e, 0.0)) - h, waterHeight(p + vec2(0.0, e)) - h) / e;
    offset = clamp(slope * 0.0035, -0.006, 0.006) * uMotion * water;
    shade = (slope.x - slope.y) * 0.05 * water;
    if (abs(world.y - uWater) < 0.03) {
      float t = uTime;
      sparkle = pow(max(0.0, vnoise(p * 41.0 + vec2(t * 0.5, -t * 0.3)) * vnoise(p * 57.0 - vec2(t * 0.4, t * 0.6)) - 0.62), 2.0) * 14.0;
      sparkle *= sunLit(world, 0.0015) * uMotion * water;
    }
  } else if (uMotion > 0.0 && mask.g > 0.0) {
    float t = uTime;
    float gust = 0.55 + 0.45 * sin(t * 0.7 + world.x * 1.3 - world.z * 0.9);
    offset = vec2(sin(t * 2.3 + world.x * 9.0 + world.y * 7.0), cos(t * 1.9 + world.z * 8.0 + world.y * 5.0)) * mask.g * gust * uTexel * 1.6 * uMotion;
  }
  // Filter at the camera footprint. Waves and wind must not change mip levels.
  vec4 base = textureGrad(uPlateB, st, dx, dy);
  vec4 colour = base;
  if (uBlend < 1.0) colour = mix(textureGrad(uPlateA, st, dx, dy), base, uBlend);
  float alpha = second ? base.a : colour.a;
  if (offset != vec2(0.0)) {
    vec2 moved = st + offset;
    vec4 movedMask = texture(uMask, moved);
    if (water > 0.0 ? movedMask.r > 0.5 : movedMask.g > 0.05) {
      vec4 shifted = textureGrad(uPlateB, moved, dx, dy);
      if (uBlend < 1.0) shifted = mix(textureGrad(uPlateA, moved, dx, dy), shifted, uBlend);
      if (shifted.a >= 0.5) colour = mix(colour, shifted, water > 0.0 ? water : 1.0);
    }
  }
  // Push the existing facets into warm light and cool shadow. Keep the
  // brightest accents on the animal, above the landscape's tonal range.
  float value = dot(colour.rgb, vec3(0.299, 0.587, 0.114));
  float light = smoothstep(0.47, 0.55, value);
  colour.rgb = mix(vec3(value), colour.rgb, 1.24 - .24 * uStudio);
  colour.rgb += mix(vec3(-0.027, -0.015, 0.012), vec3(0.032, 0.02, 0.006), light) * (1.0 - uStudio);
  if (water > 0.0) {
    // Narrow sunlit ribbons on the existing water surface, even in a still.
    float time = uTime * uMotion;
    float lane = world.z * 11.0 + world.x * 5.0 + sin(world.x * 6.0 + time * 0.64);
    float glint = smoothstep(0.94, 1.0, sin(lane + time * 0.50)) *
                  smoothstep(0.21, 0.83, sin(world.x * 10.0 - world.z * 5.0 - time * 0.42));
    colour.rgb = mix(colour.rgb, vec3(0.03, 0.68, 0.84), 0.26 * water);
    colour.rgb += glint * vec3(0.16, 0.14, 0.11) * water;
  } else if (mask.g > 0.0) {
    float dapple = smoothstep(0.58, 0.65, vnoise(world.xz * 4.7 + world.y * 1.7));
    colour.rgb += vec3(0.09, 0.08, 0.01) * mask.g * dapple;
  }
  colour.rgb = mix(colour.rgb, vec3(0.10, 0.09, 0.21), ink * 0.23 * (1.0 - uStudio));
  colour.rgb = colour.rgb * (1.0 + shade) + vec3(1.0, 0.93, 0.8) * sparkle;
  // The weather, over the top of the bake: the same plate on a clear day and in a
  // storm is the same geometry with a different sky, which is five looks per plate
  // for no new bytes. The grade stays mild so the paint still reads as paint.
  float luma = dot(colour.rgb, vec3(0.299, 0.587, 0.114));
  colour.rgb = mix(colour.rgb, vec3(luma), uWeather.w) * uWeather.rgb;
  if (uRain > 0.0 && uMotion > 0.0) {
    // Streaks: high frequency across, slow along and scrolling down, so the eye
    // reads falling rain rather than noise. Only on a live plate — a still is a
    // picture of the place, not of the minute.
    vec2 fall = vec2(st.x * 130.0 + st.y * 9.0, st.y * 5.0 + uTime * 1.7);
    float streak = smoothstep(0.62, 0.95, vnoise(fall)) * uRain;
    colour.rgb += vec3(0.74, 0.82, 0.98) * streak * 0.1 * colour.a;
  }
  gl_FragDepth = alpha > 0.5 ? depth : 1.0;
  fragColor = vec4(colour.rgb, colour.a);
}`;
