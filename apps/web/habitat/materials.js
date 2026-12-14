// Shaders. Each effect the references pay for with a render pass is faked here
// with arithmetic on positions the GPU already has: water colour from depth
// instead of refraction, foam at the edges instead of a depth pre-pass, rain and
// embers animated in the vertex shader so the CPU never touches them per frame.

import {
  AdditiveBlending,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  MeshLambertMaterial,
  ShaderMaterial,
  Vector2,
  Vector3,
} from '../lib/three.js';

/** One set of uniforms every animated material reads, updated once per frame. */
export function sharedUniforms() {
  return {
    uTime: { value: 0 },
    uWind: { value: 1 },
    uNight: { value: 0 },
    uSunDir: { value: new Vector3(0.6, 1, -0.3).normalize() },
    uSunColor: { value: new Color(1, 1, 1) },
    uAmbient: { value: new Color(0.4, 0.45, 0.5) },
  };
}

// --- water, lava and falls -----------------------------------------------------

/** A water body as a box: a rippling top, the two sides the camera sees, falls. */
export function waterGeometry({ x0, x1, z0, z1, floor, top, falls = [] }) {
  const position = [];
  const kind = [];
  const lift = [];
  const push = (x, y, z, k, l) => {
    position.push(x, y, z);
    kind.push(k);
    lift.push(l);
  };
  const segments = Math.max(4, Math.round(Math.max(x1 - x0, z1 - z0) * 6));
  const dx = (x1 - x0) / segments;
  const dz = (z1 - z0) / segments;
  for (let i = 0; i < segments; i += 1) {
    for (let j = 0; j < segments; j += 1) {
      const ax = x0 + i * dx;
      const az = z0 + j * dz;
      for (const [x, z] of [[ax, az], [ax, az + dz], [ax + dx, az + dz], [ax, az], [ax + dx, az + dz], [ax + dx, az]]) push(x, top, z, 1, 1);
    }
  }
  // Sides sit a hair inside the block so the terrain's own faces win where both exist.
  const inset = 0.004;
  for (let s = 0; s < segments; s += 1) {
    const za = z0 + s * dz;
    const zb = za + dz;
    const x = x1 - inset;
    for (const [z, y, l] of [[zb, floor, 0], [za, floor, 0], [za, top, 1], [zb, floor, 0], [za, top, 1], [zb, top, 1]]) push(x, y, z, 0, l);
    const xa = x0 + s * dx;
    const xb = xa + dx;
    const z = z1 - inset;
    for (const [px, y, l] of [[xa, floor, 0], [xb, floor, 0], [xb, top, 1], [xa, floor, 0], [xb, top, 1], [xa, top, 1]]) push(px, y, z, 0, l);
  }
  for (const fall of falls) {
    for (const [x, y] of [[fall.x0, fall.bottom], [fall.x1, fall.bottom], [fall.x1, top], [fall.x0, fall.bottom], [fall.x1, top], [fall.x0, top]]) push(x, y, fall.z, 2, 0);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3));
  geometry.setAttribute('aKind', new Float32BufferAttribute(kind, 1));
  geometry.setAttribute('aLift', new Float32BufferAttribute(lift, 1));
  return geometry;
}

export function waterMaterial(uniforms, spec, wave) {
  const lava = spec.kind === 'lava';
  return new ShaderMaterial({
    transparent: !lava,
    depthWrite: lava,
    uniforms: {
      ...uniforms,
      uWave: { value: wave },
      uLava: { value: lava ? 1 : 0 },
      uDeep: { value: new Color(spec.deep) },
      uShallow: { value: new Color(spec.shallow) },
      uFoam: { value: new Color(0xf2fbff) },
      uTop: { value: spec.top },
      uFloor: { value: spec.floor },
      uFallBottom: { value: spec.falls?.[0]?.bottom ?? -3 },
      uBounds: { value: [spec.x0, spec.z0, spec.x1, spec.z1] },
    },
    vertexShader: /* glsl */ `
      attribute float aKind;
      attribute float aLift;
      uniform float uTime;
      uniform float uWave;
      varying vec3 vWorld;
      varying float vKind;
      varying float vLift;
      varying float vCrest;
      float wave(vec2 p) {
        return sin(p.x * 2.4 + uTime * 1.4) * 0.5 + sin(p.y * 3.1 - uTime * 1.1) * 0.4 + sin((p.x - p.y) * 5.3 + uTime * 2.3) * 0.25;
      }
      void main() {
        vec3 p = position;
        float h = wave(p.xz);
        p.y += aLift * h * (0.012 + uWave * 0.11);
        vec4 world = modelMatrix * vec4(p, 1.0);
        vWorld = world.xyz;
        vKind = aKind;
        vLift = aLift;
        vCrest = h / 1.15 * 0.5 + 0.5;
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uWave;
      uniform float uLava;
      uniform float uTop;
      uniform float uFloor;
      uniform float uFallBottom;
      uniform vec4 uBounds;
      uniform vec3 uDeep;
      uniform vec3 uShallow;
      uniform vec3 uFoam;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uAmbient;
      varying vec3 vWorld;
      varying float vKind;
      varying float vLift;
      varying float vCrest;
      void main() {
        float depth = clamp((uTop - vWorld.y) / max(uTop - uFloor, 0.01), 0.0, 1.0);
        vec3 colour;
        float alpha = 1.0;
        if (uLava > 0.5) {
          float flow = sin(vWorld.x * 6.0 + uTime * 0.5 + sin(vWorld.z * 5.0 - uTime * 0.3) * 2.0) * sin(vWorld.z * 7.0 + uTime * 0.35);
          float crust = smoothstep(0.15, 0.55, flow);
          colour = mix(uShallow * 1.7, uDeep, vKind > 0.5 ? crust : depth * 0.8);
        } else if (vKind > 1.5) {
          float streak = fract(vWorld.y * 5.0 + uTime * 2.2 + sin(vWorld.x * 41.0) * 0.4);
          colour = mix(uShallow, uFoam, step(0.62, streak) * 0.75) * (uAmbient + uSunColor * 0.4);
          alpha = 0.88 * smoothstep(uFallBottom, uFallBottom + 1.4, vWorld.y);
        } else if (vKind > 0.5) {
          vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
          if (n.y < 0.0) n = -n;
          float ripple = sin(vWorld.x * 9.0 + uTime * 1.7 + sin(vWorld.z * 7.0 + uTime) * 1.2) * sin(vWorld.z * 8.0 - uTime * 1.3);
          vec3 base = mix(uDeep, uShallow, 0.5 + 0.2 * ripple);
          float edge = min(min(vWorld.x - uBounds.x, uBounds.z - vWorld.x), min(vWorld.z - uBounds.y, uBounds.w - vWorld.z));
          // Crest foam is speckled by the ripple so big waves break into flecks, not blobs.
          float foam = smoothstep(0.06, 0.0, edge) * 0.7 + step(0.86, vCrest + ripple * 0.12) * uWave * 0.85;
          colour = base * (uAmbient + uSunColor * max(dot(n, uSunDir), 0.0) * 0.55);
          vec3 view = normalize(cameraPosition - vWorld);
          // Glints, not a mirror: only where a ripple crest catches the sun.
          float glint = step(0.82, ripple) * pow(max(dot(reflect(-uSunDir, n), view), 0.0), 8.0);
          colour += uSunColor * glint * 0.8;
          colour = mix(colour, uFoam * (uAmbient + uSunColor * 0.6), clamp(foam, 0.0, 1.0));
          alpha = 0.62;
        } else {
          colour = mix(uShallow, uDeep, pow(depth, 0.7)) * (uAmbient * 1.15 + uSunColor * 0.22);
          float caustic = pow(abs(sin(vWorld.y * 18.0 + sin((vWorld.x + vWorld.z) * 6.0 + uTime * 1.3) * 2.0)), 12.0);
          colour += uShallow * caustic * (1.0 - depth) * 0.3;
          colour = mix(colour, uFoam * (uAmbient + uSunColor * 0.5), smoothstep(0.965, 1.0, vLift) * 0.6);
          alpha = 0.66 + depth * 0.26;
        }
        gl_FragColor = vec4(colour, alpha);
      }`,
  });
}

// --- lit materials -------------------------------------------------------------

/** Vertex-coloured Lambert whose `sway` attribute bends it in the wind. */
export function swayMaterial(uniforms) {
  const material = new MeshLambertMaterial({ vertexColors: true });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uWind = uniforms.uWind;
    shader.vertexShader = `attribute float sway;\nuniform float uTime;\nuniform float uWind;\n${shader.vertexShader}`.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      float bend = sway * uWind;
      transformed.x += sin(uTime * 1.9 + position.x * 2.3 + position.z * 1.7) * 0.018 * bend;
      transformed.z += cos(uTime * 1.5 + position.z * 2.1 + position.x) * 0.014 * bend;`,
    );
  };
  material.customProgramCacheKey = () => 'habitat-sway';
  return material;
}

// --- additive light ----------------------------------------------------------------

/** Warm pools of light on the ground around lanterns and windows, night only. */
export function poolMaterial(uniforms) {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: { uNight: uniforms.uNight },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vColour;
      void main() {
        vUv = uv;
        vColour = instanceColor;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uNight;
      varying vec2 vUv;
      varying vec3 vColour;
      void main() {
        float r = length(vUv - 0.5) * 2.0;
        float a = pow(max(1.0 - r, 0.0), 2.0) * (0.08 + uNight * 0.6);
        gl_FragColor = vec4(vColour * a, 1.0);
      }`,
  });
}

/** The lighthouse beam: an open cone, brightest at the lamp. */
export function beamMaterial(uniforms) {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: { uNight: uniforms.uNight },
    vertexShader: /* glsl */ `
      varying float vAlong;
      void main() {
        vAlong = uv.y;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uNight;
      varying float vAlong;
      void main() {
        float a = pow(vAlong, 1.6) * (0.06 + uNight * 0.32);
        gl_FragColor = vec4(vec3(1.0, 0.93, 0.7) * a, 1.0);
      }`,
  });
}

// --- particles ---------------------------------------------------------------------

const MOTE_MODES = { leaves: 0, petals: 0, embers: 1, fireflies: 2 };

/**
 * Rain streaks or drifting motes, all moved by the vertex shader; never
 * frustum-culled. Seeds spread over x and z in [-half, half].
 */
export function particleGeometry(count, rng, pairs, half = 2) {
  const seeds = [];
  const ends = [];
  for (let index = 0; index < count; index += 1) {
    const seed = [(rng() * 2 - 1) * half, (rng() * 2 - 1) * half, rng(), 0.6 + rng() * 0.8];
    for (let end = 0; end < (pairs ? 2 : 1); end += 1) {
      seeds.push(...seed);
      ends.push(end);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(new Array(ends.length * 3).fill(0), 3));
  geometry.setAttribute('aSeed', new Float32BufferAttribute(seeds, 4));
  geometry.setAttribute('aEnd', new Float32BufferAttribute(ends, 1));
  return geometry;
}

export function particleMaterial(uniforms, { kind, colour, top = 2.2, bottom = -1, size = 2 }) {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: uniforms.uTime,
      uWind: uniforms.uWind,
      uNight: uniforms.uNight,
      uColour: { value: new Color(colour) },
      uMode: { value: kind === 'rain' ? 3 : MOTE_MODES[kind] ?? 0 },
      uTop: { value: top },
      uBottom: { value: bottom },
      uSize: { value: size },
    },
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      attribute float aEnd;
      uniform float uTime;
      uniform float uWind;
      uniform float uNight;
      uniform float uMode;
      uniform float uTop;
      uniform float uBottom;
      uniform float uSize;
      varying float vAlpha;
      void main() {
        float span = uTop - uBottom;
        float t = uTime * aSeed.w;
        vec3 p = vec3(aSeed.x, 0.0, aSeed.y);
        vAlpha = 1.0;
        if (uMode > 2.5) {
          p.y = uTop - mod(aSeed.z * span + uTime * 3.2 * aSeed.w, span);
          // Slant with the wind around the middle of the fall, so the field
          // stays centred, and thin out below the island instead of stopping.
          p.x += uWind * 0.08 * (uTop - p.y - span * 0.5) - aEnd * uWind * 0.03;
          p.y += aEnd * 0.16;
          vAlpha = 0.55 * smoothstep(uBottom, uBottom + 1.2, p.y);
        } else if (uMode > 1.5) {
          p.y = 0.45 + sin(t * 0.7 + aSeed.z * 6.0) * 0.3;
          p.x += sin(t * 0.5 + aSeed.z * 11.0) * 0.3;
          p.z += cos(t * 0.4 + aSeed.z * 7.0) * 0.3;
          vAlpha = uNight * (0.5 + 0.5 * sin(uTime * 3.0 + aSeed.z * 20.0));
        } else if (uMode > 0.5) {
          p.y = uBottom + mod(aSeed.z * span + t * 0.35, span);
          p.x += sin(t * 2.0 + aSeed.z * 9.0) * 0.08;
          vAlpha = 1.0 - (p.y - uBottom) / span;
        } else {
          p.y = uTop - mod(aSeed.z * span + t * 0.22, span);
          p.x += sin(t * 1.3 + aSeed.z * 6.0) * 0.16 + uWind * 0.05 * (uTop - p.y);
          p.z += cos(t * 1.1 + aSeed.z * 5.0) * 0.1;
        }
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        gl_PointSize = uSize;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColour;
      varying float vAlpha;
      void main() {
        if (vAlpha <= 0.01) discard;
        gl_FragColor = vec4(uColour, vAlpha);
      }`,
  });
}

// --- the pixel pass ------------------------------------------------------------------

/**
 * The Niwa trick, and the reason the Seeker can afford any of this: the scene is
 * shaded at a fraction of the screen, then this pass outlines silhouettes from
 * depth, converts to sRGB and quantises with a 4×4 Bayer
 * dither. The canvas is upscaled by the compositor with nearest filtering.
 */
export function postMaterial() {
  return new ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tColour: { value: null },
      tDepth: { value: null },
      uResolution: { value: new Vector2(1, 1) },
      uFlash: { value: 0 },
      uLevels: { value: 24 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D tColour;
      uniform sampler2D tDepth;
      uniform vec2 uResolution;
      uniform float uFlash;
      uniform float uLevels;
      varying vec2 vUv;
      float bayer(vec2 p) {
        vec2 q = mod(floor(p), 4.0);
        int index = int(q.x + q.y * 4.0);
        float m[16] = float[16](0.0, 8.0, 2.0, 10.0, 12.0, 4.0, 14.0, 6.0, 3.0, 11.0, 1.0, 9.0, 15.0, 7.0, 13.0, 5.0);
        return m[index] / 16.0 - 0.47;
      }
      vec3 toSrgb(vec3 c) {
        c = clamp(c, 0.0, 1.0);
        return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
      }
      void main() {
        vec2 px = 1.0 / uResolution;
        float depth = texture2D(tDepth, vUv).r;
        vec3 colour = texture2D(tColour, vUv).rgb;
        // Open sky has no depth: no outline there. The sky itself is drawn in
        // the scene, under the weather, so rain over open air survives.
        if (depth < 0.99999) {
          float edge = 0.0;
          edge = max(edge, abs(depth - texture2D(tDepth, vUv + vec2(px.x, 0.0)).r));
          edge = max(edge, abs(depth - texture2D(tDepth, vUv - vec2(px.x, 0.0)).r));
          edge = max(edge, abs(depth - texture2D(tDepth, vUv + vec2(0.0, px.y)).r));
          edge = max(edge, abs(depth - texture2D(tDepth, vUv - vec2(0.0, px.y)).r));
          colour *= 1.0 - 0.3 * step(0.012, edge);
        }
        vec3 srgb = toSrgb(colour) + uFlash * vec3(0.45, 0.5, 0.62);
        srgb *= 1.0 - 0.22 * pow(length(vUv - 0.5) * 1.35, 2.6);
        srgb = floor(srgb * uLevels + 0.5 + bayer(gl_FragCoord.xy)) / uLevels;
        gl_FragColor = vec4(srgb, 1.0);
      }`,
  });
}
