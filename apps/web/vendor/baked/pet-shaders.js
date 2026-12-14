// GLSL for the familiar drawn live over a baked habitat (plate-shaders.js).
//
// The familiar's jade is the node tree of quarry.py's jade() ported to GLSL. It
// is expensive (about 30 noise calls and 54 Voronoi cells a pixel), so it runs
// once per familiar into a small texture (PATTERN_FRAGMENT) and the per-frame
// shader only reads it. Colours, lighting and size stay live uniforms, so a hue
// or size change costs nothing; only a new seed re-runs the pattern pass.
// Lighting is a small physically-inspired model: wrap diffuse for light under the
// skin, a clear coat, a GGX sun highlight and reflections from the panorama
// Blender baked at the perch (env.png), whose mipmaps stand in for irradiance.

import { PLATE_VERTEX, SUN_SHADOW, UNPACK } from './plate-shaders.js';

/** The familiar is a sphere squashed to this height, as in quarry.py. */
export const SQUASH = 0.86;
/** Three vec4 uniforms per region. The largest authored surface uses 19. */
export const MAX_PAINT_REGIONS = 24;

const NOISE = /* glsl */ `
vec3 hash3(vec3 p) {
  p = vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6)));
  return fract(sin(p) * 43758.5453123);
}

float corner(vec3 cell, vec3 f, vec3 offset) {
  return dot(hash3(cell + offset) * 2.0 - 1.0, f - offset);
}

// Gradient (Perlin) noise, signed, about -1..1, like Blender's Noise Texture.
float perlin(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(
    mix(mix(corner(i, f, vec3(0, 0, 0)), corner(i, f, vec3(1, 0, 0)), u.x), mix(corner(i, f, vec3(0, 1, 0)), corner(i, f, vec3(1, 1, 0)), u.x), u.y),
    mix(mix(corner(i, f, vec3(0, 0, 1)), corner(i, f, vec3(1, 0, 1)), u.x), mix(corner(i, f, vec3(0, 1, 1)), corner(i, f, vec3(1, 1, 1)), u.x), u.y),
    u.z);
}

// Blender's Fac output: fBm normalised by its amplitudes, mapped to 0..1.
float fbm(vec3 p, float scale, int octaves, float roughness, float distortion) {
  p *= scale;
  p += distortion * vec3(perlin(p + 13.5), perlin(p + 37.2), perlin(p + 71.9));
  float sum = 0.0;
  float amp = 1.0;
  float norm = 0.0;
  for (int octave = 0; octave < 8; octave++) {
    if (octave >= octaves) break;
    sum += perlin(p) * amp;
    norm += amp;
    amp *= roughness;
    p *= 2.0;
  }
  return 0.5 + 0.5 * sum / norm;
}

// Distance to the nearest Voronoi cell edge, in cell units (Blender's Distance to Edge).
float voronoiEdge(vec3 x) {
  vec3 n = floor(x);
  vec3 f = fract(x);
  vec3 mg = vec3(0.0);
  vec3 mr = vec3(0.0);
  float md = 8.0;
  for (int k = -1; k <= 1; k++) for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec3 g = vec3(float(i), float(j), float(k));
    vec3 r = g + hash3(n + g) - f;
    float d = dot(r, r);
    if (d < md) { md = d; mr = r; mg = g; }
  }
  md = 8.0;
  for (int k = -1; k <= 1; k++) for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec3 g = mg + vec3(float(i), float(j), float(k));
    vec3 r = g + hash3(n + g) - f;
    if (dot(mr - r, mr - r) > 1e-5) md = min(md, dot(0.5 * (mr + r), normalize(r - mr)));
  }
  return md;
}

float band(float value, float low, float high) {
  return clamp((value - low) / (high - low), 0.0, 1.0);
}`;

/** Equirectangular lookup on the unit sphere, shared by the pattern and the body. */
const SPHERE = /* glsl */ `
const float PI = 3.14159265;
vec2 sphereUv(vec3 d) {
  return vec2(atan(d.z, d.x) / (2.0 * PI) + 0.5, asin(clamp(d.y, -1.0, 1.0)) / PI + 0.5);
}`;

export const PATTERN_VERTEX = PLATE_VERTEX;

// One texel per direction on the familiar's unit sphere:
// red = jade cloud, green = vein, blue = moss-cap noise, alpha = moss tone.
export const PATTERN_FRAGMENT = /* glsl */ `
out vec4 fragColor;
uniform float uSeed;
in vec2 vUv;
${SPHERE}
${NOISE}
// Blender built the familiar 0.32 units wide; the pattern uses those units so it
// matches quarry.py's jade() node for node.
const float BLENDER_RADIUS = 0.32;

void main() {
  float lon = (vUv.x - 0.5) * 2.0 * PI;
  float lat = (vUv.y - 0.5) * PI;
  vec3 d = vec3(cos(lat) * cos(lon), sin(lat), cos(lat) * sin(lon));
  vec3 p = vec3(d.x, d.y * ${SQUASH.toFixed(4)}, d.z) * BLENDER_RADIUS + uSeed;
  float cloud = fbm(p, 3.2, 7, 0.62, 0.4);
  vec3 warp = vec3(fbm(p, 1.4, 3, 0.5, 0.0), fbm(p + 5.1, 1.4, 3, 0.5, 0.0), fbm(p + 9.7, 1.4, 3, 0.5, 0.0));
  float vein = band(voronoiEdge(mix(p, warp, 0.35) * 1.7), 0.012, 0.0) * band(fbm(p, 2.0, 3, 0.5, 0.0), 0.48, 0.6);
  float cap = band(fbm(p, 6.0, 5, 0.6, 0.0), 0.42, 0.52);
  float mossy = band(fbm(p, 40.0, 3, 0.6, 0.0), 0.35, 0.7);
  fragColor = vec4(cloud, vein, cap, mossy);
}`;

export const PET_VERTEX = /* glsl */ `
in vec3 aPaint; // a character surface's paint at this vertex, linear RGB (pet-character.js); zero on the stone body
uniform float uOutlineWidth; // world units, set only on the ink shell
out vec3 vNormal;
out vec3 vLocal;
out vec3 vWorld;
out vec3 vPaint;
#ifdef VINYL
  in float aContact;
  out float vContact;
#endif
void main() {
  #ifdef VINYL
    vContact = aContact;
  #endif
  vLocal = position;
  vPaint = aPaint;
  vNormal = normalize(transpose(inverse(mat3(modelMatrix))) * normal);
  vWorld = (modelMatrix * vec4(position, 1.0)).xyz + vNormal * uOutlineWidth;
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}`;

export const PET_FRAGMENT = /* glsl */ `
out vec4 fragColor;
#define gl_FragColor fragColor
uniform sampler2D uEnv;
uniform sampler2D uPattern;
uniform vec3 uSunDir;
uniform vec3 uSunColour;
uniform vec3 uViewDir;
uniform vec3 uDark;
uniform vec3 uMid;
uniform vec3 uLight;
uniform float uEye; // 0 body, 1 eye, 2 stroke, 3 flat part, 3.25 iris, 4 painted character, 5 ink
uniform float uToon; // 1 uses the character's illustrated lighting, 0 uses the jade lighting
uniform vec4 uRegions[${1 + MAX_PAINT_REGIONS * 3}];
uniform vec3 uTint; // a part's flat brand colour (pet-species.js)
uniform float uTintGlow; // and how much it lights itself (an antenna tip, a gleam on gold plates)
uniform vec3 uPatchA; // up to two soft markings on the body (a shiba's cream muzzle and chest): direction, as the cheeks
uniform vec3 uPatchB;
uniform vec2 uPatchSize; // their sizes; 0 is none
uniform vec3 uPatchColour;
uniform vec3 uGlintA; // catchlights: x, y on the eye's face (-1..1), radius
uniform vec3 uGlintB;
uniform vec3 uCheekA; // cheek directions on the unit body, before the squash
uniform vec3 uCheekB;
uniform vec3 uBlushColour;
uniform float uBlushStrength;
uniform float uBlushSize;
uniform float uMoss; // 1 is the habitat jade's moss cap, less reads cleaner
uniform float uGlow; // light from inside the body
uniform float uAmbient;
uniform float uOpacity;
// 0: the familiar; 1: its part under the surface, seen through the water;
// 2: its reflection in the water (drawn with a mirrored model matrix).
uniform int uPass;
uniform sampler2D uMask;
uniform vec2 uResolution;
uniform vec4 uPlateUV;
uniform float uWater;
uniform float uWet; // 1 when the familiar stands in water, 0 on dry ground
in vec3 vNormal;
in vec3 vLocal;
in vec3 vWorld;
in vec3 vPaint;
#ifdef VINYL
  in float vContact;
#endif
${SPHERE}
${UNPACK}
${SUN_SHADOW}

vec3 env(vec3 d, float lod) {
  vec2 uv = sphereUv(d);
  return pow(textureLod(uEnv, vec2(uv.x, 1.0 - uv.y), lod).rgb, vec3(2.2));
}

float band(float value, float low, float high) {
  return clamp((value - low) / (high - low), 0.0, 1.0);
}

// The jade of quarry.py from the baked pattern: colour ramp, veins, moss cap.
vec3 jade(vec3 N, out float cap) {
  vec4 m = texture(uPattern, sphereUv(normalize(vec3(vLocal.x, vLocal.y / ${SQUASH.toFixed(4)}, vLocal.z))));
  vec3 colour = m.r < 0.55 ? mix(uDark, uMid, band(m.r, 0.32, 0.55)) : mix(uMid, uLight, band(m.r, 0.55, 0.78));
  colour = mix(colour, uLight, m.g * 0.3);
  cap = band(N.y, 0.8, 0.95) * m.b * uMoss;
  return mix(colour, mix(vec3(0.05, 0.1, 0.015), vec3(0.16, 0.24, 0.035), m.a), cap);
}

// GGX highlight from a small sun disc.
float ggx(vec3 N, vec3 H, float roughness) {
  float a = max(roughness * roughness, 0.002);
  float d = max(dot(N, H), 0.0);
  float denom = d * d * (a * a - 1.0) + 1.0;
  return a * a / (PI * denom * denom);
}

// Evaluate the sheet's ellipsoids in mesh coordinates. Derivatives follow the
// projected edge through zooms and turns, including tiny marks between vertices.
vec3 surfacePaint() {
  int count = int(uRegions[0].w);
  if (count == 0) return vPaint;
  vec3 colour = uRegions[0].rgb;
  for (int i = 0; i < count; ++i) {
    int start = 1 + 3 * i;
    vec4 centre = uRegions[start];
    vec3 delta = vLocal - centre.xyz;
    vec3 scaled = delta * uRegions[start + 1].xyz;
    float d = dot(scaled, scaled) - 1.0;
    if (centre.w > 0.5) {
      // Whole smooth blobs use the same radial metric as blobPrimitive.
      float r2 = dot(delta, delta);
      d = r2 * r2 / max(1e-16, dot(scaled, scaled)) - 1.0;
    }
    float edge = max(0.001, 0.7 * fwidth(d));
    colour = mix(colour, uRegions[start + 2].rgb, 1.0 - smoothstep(-edge, edge, d));
  }
  return colour;
}

#if defined(VINYL) || defined(VINYL_FACE)
// A large softbox above the left shoulder, skylight on the far contour and
// warm light reflected up from the base. All three follow the viewing angle.
vec3 vinylPaint(vec3 paint, vec3 N, vec3 V, float lit, float contact) {
  vec3 right = normalize(cross(vec3(0., 1., 0.), V));
  vec3 up = cross(V, right);
  vec3 key = normalize(-0.74 * right + 0.96 * up + 0.48 * V);
  float facing = dot(N, key);
  float diffuse = smoothstep(-0.90, 1.0, facing);
  vec3 pigment = sqrt(paint);
  vec3 colour = paint * mix(vec3(.52, .43, .58), vec3(1.20, 1.13, 1.08), diffuse);
  float edge = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 2.0);
  float bounce = max(-dot(N, up), 0.0);
  colour += (0.25 + 0.75 * pigment) * (edge * vec3(.08, .08, .14) + bounce * vec3(.085, .042, .036));
  float gloss = pow(max(dot(N, normalize(key + V * 0.52)), 0.0), 13.0);
  colour += (0.24 + 0.76 * pigment) * vec3(1.0, .87, .78) * (0.07 * diffuse + 0.18 * gloss);
  return colour * (1.0 - contact * vec3(.56, .64, .48)) * mix(vec3(.76, .78, .87), vec3(1.), lit);
}
#endif

// Model each painted shape with a warm key and cool reflected skylight. Keep
// the key off the camera axis even in a front-lit portrait or a profile walk.
vec3 toonPaint(vec3 paint, vec3 N, vec3 V, vec3 L, float lit) {
  vec3 right = cross(vec3(0.0, 1.0, 0.0), V);
  vec3 key = normalize(mix(L, V, 0.30) + vec3(0.0, 0.21, 0.0) - 0.66 * right);
  float facing = dot(N, key);
  float light = smoothstep(0.04, 0.15, facing);
  float crown = smoothstep(0.56, 0.85, facing);
  float under = 1.0 - smoothstep(-0.54, -0.30, facing);
  vec3 shade = mix(vec3(0.64, 0.54, 0.74), vec3(0.40, 0.34, 0.58), under);
  vec3 colour = paint * mix(shade, vec3(0.94, 0.92, 0.91), light);
  colour += crown * paint * vec3(0.16, 0.13, 0.08);

  // A soft edge return and a small brushed highlight separate neighbouring
  // surfaces on tiny sprites. Saturated marks keep their own hue.
  float edge = 1.0 - smoothstep(0.02, 0.43, dot(N, V));
  float bounce = edge * smoothstep(-0.42, 0.63, N.y) * (1.0 - light);
  float sheen = smoothstep(0.94, 0.98, dot(N, normalize(key + V * 0.26)));
  vec3 tint = sqrt(max(paint, vec3(0.0)));
  colour += bounce * (tint * vec3(0.25, 0.32, 0.41) + vec3(0.012, 0.022, 0.04));
  colour += lit * (0.03 * crown + 0.067 * sheen) * (0.52 + 0.48 * tint) * vec3(1.0, 0.91, 0.77);
  #ifdef CARD_LIGHT
    // Collectible print. A low side light picks out raised paws, feather
    // edges and scales in the palette of the illustrated environment.
    float rim = smoothstep(0.52, 0.88, dot(N, normalize(right + vec3(0., .64, 0.))));
    float enamel = smoothstep(.972, .984, dot(N, normalize(key + V * .36)));
    colour *= mix(vec3(.76, .68, .87), vec3(1.02), light);
    colour += uSunColour * rim * (.16 + .58 * edge) + enamel * vec3(.23, .20, .17);
  #endif
  float fill = 0.92 + 0.08 * clamp(uAmbient / 0.35, 0.0, 1.0);
  return colour * mix(vec3(0.74, 0.78, 0.88), vec3(1.0), lit) * fill;
}

void main() {
  if (uPass > 0) {
    // Through the water or in it: only for a familiar that is actually in the water, only
    // where the plate shows water, and only below the surface. The first two conditions are
    // not the same thing: a body on the pool's rim has water behind it and stone under it.
    if (uWet < 0.5) discard;
    vec2 st = uPlateUV.xy + gl_FragCoord.xy / uResolution * uPlateUV.zw;
    if (texture(uMask, vec2(st.x, 1.0 - st.y)).r < 0.5 || vWorld.y > uWater) discard;
  }
  vec3 N = normalize(vNormal);
  vec3 V = -uViewDir;
  vec3 L = -uSunDir;
  vec3 H = normalize(L + V);
  vec3 R = reflect(-V, N);
  float NV = max(dot(N, V), 1e-3);
  float NL = max(dot(N, L), 0.0);
  float fresnel = 0.04 + 0.96 * pow(1.0 - NV, 5.0);
  // Sun blocked by the canopy or a wall, from the map baked from the sun.
  float lit = sunLit(uPass == 2 ? vec3(vWorld.x, 2.0 * uWater - vWorld.y, vWorld.z) : vWorld, 0.003);
  NL *= lit;
  vec3 colour;
  float coverage = 1.0;
  if (uEye > 4.5) {
    // Warm ink fades toward the outer edge, where the normal grazes the view.
    colour = mix(uTint, vec3(0.105, 0.043, 0.025), 0.3);
    coverage = mix(0.12, 0.66, smoothstep(0.01, 0.36, abs(dot(N, V))));
  } else if (uEye > 3.5) {
    vec3 albedo = surfacePaint();
    #ifdef VINYL
    colour = vinylPaint(albedo, N, V, lit, vContact);
    #else
    if (uToon > 0.5) {
      colour = toonPaint(albedo, N, V, L, lit);
    } else {
      float wrap = max(0.0, (dot(N, L) + 0.35) / 1.35);
      vec3 diffuse = albedo * (uSunColour * mix(NL, wrap, 0.35) + env(N, 6.0) * uAmbient);
      colour = diffuse + uSunColour * ggx(N, H, 0.18) * NL * 0.04 + env(R, 1.0) * 0.04;
    }
    #endif
  } else if (uEye == 3.25 && uToon > 0.5) {
    #ifdef VINYL_FACE
    float reflection = pow(max(dot(N, normalize(V + vec3(-0.35, 0.44, 0.0))), 0.0), 8.0);
    colour = vec3(.013, .010, .022) + reflection * vec3(.025, .021, .030)
      + smoothstep(.1, 1., -vLocal.y) * vec3(.016, .008, .010);
    #else
    // Local coordinates keep the iris under its separate catchlights through
    // blinks and turns. Let the sheet's pigment pool below a deep plum pupil.
    float iris = smoothstep(0.23, 0.64, -vLocal.y + 0.35 * vLocal.x * vLocal.x);
    float border = smoothstep(0.20, 0.51, vLocal.z);
    vec3 pupil = vec3(0.011, 0.005, 0.016);
    colour = pupil + (uTint * 0.25 + vec3(0.020, 0.009, 0.015)) * iris * border;
    #endif
  } else if (uEye > 2.5 && uToon > 0.5) {
    #ifdef VINYL_FACE
    colour = uTintGlow > 1.0 ? uTint : vinylPaint(uTint, N, V, lit, 0.);
    #else
    // The ink, blush and eye glints on an illustrated face have their own paint.
    colour = uTint * (0.94 + 0.06 * max(lit, min(uTintGlow, 1.0)));
    #endif
  } else if (uEye > 0.5 && uEye < 2.5) {
    colour = vec3(0.003) * (uSunColour * NL + env(N, 6.0)) + fresnel * env(R, 0.0) + uSunColour * ggx(N, H, 0.05) * NL * 0.04;
    if (uEye < 1.5 && vLocal.z > 0.0) {
      // Two catchlights, fixed on the eye like a toy's painted ones: they make the face read at any light.
      float glint = max(1.0 - smoothstep(0.7, 1.0, length((vLocal.xy - uGlintA.xy) / uGlintA.z)),
                        1.0 - smoothstep(0.6, 1.0, length((vLocal.xy - uGlintB.xy) / uGlintB.z)));
      colour = mix(colour, vec3(1.5), glint);
    }
  } else {
    float cap = 0.0;
    vec3 albedo = uTint;
    if (uEye < 2.5) {
      albedo = jade(N, cap);
      vec3 dir = normalize(vec3(vLocal.x, vLocal.y / ${SQUASH.toFixed(4)}, vLocal.z));
      // A species' markings, soft at the edge, then the cheek blush over them.
      float marking = max(uPatchSize.x > 0.0 ? 1.0 - smoothstep(uPatchSize.x * 0.45, uPatchSize.x, distance(dir, uPatchA)) : 0.0,
                        uPatchSize.y > 0.0 ? 1.0 - smoothstep(uPatchSize.y * 0.45, uPatchSize.y, distance(dir, uPatchB)) : 0.0);
      albedo = mix(albedo, uPatchColour, marking * (1.0 - cap));
      // Cheek blush, soft at the edge, under the lighting so it shades with the body.
      float blush = max(1.0 - smoothstep(0.0, uBlushSize, distance(dir, uCheekA)), 1.0 - smoothstep(0.0, uBlushSize, distance(dir, uCheekB)));
      albedo = mix(albedo, uBlushColour, blush * blush * (3.0 - 2.0 * blush) * uBlushStrength);
    }
    float wrap = max(0.0, (dot(N, L) + 0.35) / 1.35);
    vec3 diffuse = albedo * (uSunColour * mix(NL, wrap, 0.35) + env(N, 6.0) * uAmbient);
    float roughness = 0.16 + 0.7 * cap;
    vec3 base = uSunColour * ggx(N, H, roughness) * NL * 0.04 + env(R, roughness * 6.0) * 0.04;
    float coat = 0.55 * (1.0 - cap);
    vec3 coatLight = uSunColour * ggx(N, H, 0.04) * NL + env(R, 0.0) * 0.7;
    colour = (diffuse + base) * (1.0 - coat * fresnel) + coat * fresnel * coatLight;
    // Light from inside: strongest where the body faces the eye, so the jade reads as translucent.
    colour += albedo * uGlow * (0.45 + 0.55 * NV) * (0.6 + 0.4 * lit);
    if (uEye > 2.5) colour += uTint * uTintGlow;
  }
  // The waterline: a thin bright meniscus where the body meets the surface; below
  // it the body fades into the pool's green the deeper it goes. A dry familiar has no
  // waterline at all, however close the plane happens to run to its body.
  float waterline = uWet * (1.0 - smoothstep(0.0, 0.012, abs(vWorld.y - uWater)));
  if (uPass == 0) colour = mix(colour, vec3(0.32, 0.4, 0.36), waterline * 0.7);
  if (uPass == 1) colour = mix(colour, vec3(0.03, 0.09, 0.08), clamp(0.35 + (uWater - vWorld.y) * 2.5, 0.35, 0.85));
  if (uPass == 2) colour *= 0.6;
  fragColor = vec4(colour, uOpacity * coverage * (uPass == 1 ? 0.55 : uPass == 2 ? 0.3 : 1.0));
  // The toon palette is already display-referred, including its painted shadows.
  if (uToon < 0.5) {
    #include <tonemapping_fragment>
  }
  #include <colorspace_fragment>
  if (uToon < 0.5) {
    // Blender's 'Medium High Contrast' look on top of AgX: a little saturation and an S around mid grey.
    // The toon tones carry it already; the S curve would eat them.
    fragColor.rgb = clamp(mix(vec3(dot(fragColor.rgb, vec3(0.2126, 0.7152, 0.0722))), fragColor.rgb, 1.12), 0.0, 1.0);
    fragColor.rgb = fragColor.rgb * fragColor.rgb * (3.0 - 2.0 * fragColor.rgb) * 0.35 + fragColor.rgb * 0.65;
  }
}`;

export const SHADOW_VERTEX = /* glsl */ `
out vec2 vUv;
out vec3 vWorld;
void main() {
  vUv = uv;
  vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}`;

// A soft ellipse that behaves like a decal: it is drawn slid toward the camera
// (uSlide) so it never loses the depth test to the stone it lies on, then keeps
// only the pixels whose baked depth is where the ellipse really is. Over a ledge
// it stops at the edge instead of floating above the lower step, and where the
// ground is already in shade (canopy, wall) the cast shadow fades out.
export const SHADOW_FRAGMENT = /* glsl */ `
out vec4 fragColor;
uniform float uStrength;
uniform float uCore;
uniform vec4 uPads[2]; // Mirrored contact points and inverse radii in plane UVs.
uniform float uShade;
uniform sampler2D uDepth;
uniform vec2 uResolution;
uniform vec4 uPlateUV;
uniform vec3 uSlide;
uniform vec2 uRange; // near, far
in vec2 vUv;
in vec3 vWorld;
${UNPACK}
${SUN_SHADOW}
void main() {
  float r = length(vUv - 0.5) * 2.0;
  vec2 st = uPlateUV.xy + gl_FragCoord.xy / uResolution * uPlateUV.zw;
  float baked = unpack(texture(uDepth, vec2(st.x, 1.0 - st.y)));
  float here = gl_FragCoord.z + length(uSlide) / (uRange.y - uRange.x);
  if (abs(baked - here) > 0.12 / (uRange.y - uRange.x)) discard;
  float lit = mix(1.0, sunLit(vWorld - uSlide, 0.0015), uShade);
  float density = 1.0 - smoothstep(uCore, 1.0, r);
  for (int i = 0; i < 2; ++i) {
    if (uPads[i].z <= 0.) break;
    vec2 p = vec2(abs(vUv.x - .5), vUv.y - .5);
    float d = length((p - uPads[i].xy) * uPads[i].zw);
    density += 1.45 * (1.0 - smoothstep(.16, 1.3, d));
  }
  fragColor = vec4(0.0, 0.0, 0.0, uStrength * lit * density);
}`;
