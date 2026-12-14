// Light and weather. The hour comes from the phone, the weather from the
// familiar's temperament: the same habitat is golden at 18:00 and lantern-lit at
// 23:00, and a feral asset gets its storm at any hour.

import { Color, IcosahedronGeometry, ShaderMaterial, Vector3 } from '../lib/three.js';
import { MeshBuilder, tint } from './kit.js';

const KEYS = {
  day: { sun: 0xfff1d8, sunPower: 2.4, sky: 0xc4dcff, ground: 0x6a5642, hemiPower: 1.15, top: 0x2b5059, bottom: 0x112429 },
  golden: { sun: 0xffb06a, sunPower: 2.0, sky: 0xffc8a4, ground: 0x4c3a40, hemiPower: 0.85, top: 0x4b3a5a, bottom: 0x1c1729 },
  night: { sun: 0xa8bcff, sunPower: 0.95, sky: 0x4d64a3, ground: 0x24232f, hemiPower: 0.9, top: 0x1b2a4a, bottom: 0x0a0e1a },
};

const WEATHER = {
  clear: { clouds: 0, dim: 1, wind: 0.35, rain: 0 },
  breeze: { clouds: 2, dim: 0.95, wind: 0.7, rain: 0 },
  overcast: { clouds: 4, dim: 0.7, wind: 1.1, rain: 0 },
  rain: { clouds: 5, dim: 0.6, wind: 1.5, rain: 900 },
  storm: { clouds: 6, dim: 0.5, wind: 2.3, rain: 1400 },
};

export const weatherOf = (name) => WEATHER[name] ?? WEATHER.clear;

/**
 * Where rain falls: the whole view, not a column over the island. Wider than
 * the terrain on x and z, from well above the tallest thing to below the floor,
 * where the shader thins it out. The camera fits `bounds`, so this follows it.
 */
export function rainField({ min, max }) {
  const half = Math.max(Math.abs(min.x), Math.abs(max.x), Math.abs(min.z), Math.abs(max.z)) + 2.6;
  return { half, top: max.y + 3.4, bottom: min.y - 1.8 };
}

const smooth = (low, high, value) => {
  const t = Math.min(1, Math.max(0, (value - low) / (high - low)));
  return t * t * (3 - 2 * t);
};

/** Blend the three light keys for an hour in [0, 24). */
export function lightAt(hour, weatherName) {
  const t = (hour - 6) / 13;
  const daylight = t > 0 && t < 1 ? Math.sin(t * Math.PI) : 0;
  const night = 1 - smooth(0.02, 0.2, daylight);
  const golden = (1 - night) * (1 - smooth(0.3, 0.62, daylight));
  const day = Math.max(0, 1 - night - golden);
  const mix = (key) => {
    const out = new Color(0, 0, 0);
    for (const [name, weight] of [['day', day], ['golden', golden], ['night', night]]) out.add(tint(KEYS[name][key]).multiplyScalar(weight));
    return out;
  };
  const scalar = (key) => KEYS.day[key] * day + KEYS.golden[key] * golden + KEYS.night[key] * night;
  const weather = weatherOf(weatherName);
  const grey = tint(0x5a6066);
  const azimuth = night > 0.5 ? 0.6 : -1.1 + Math.min(1, Math.max(0, t)) * 2.4;
  const elevation = night > 0.5 ? 1.1 : 0.35 + daylight * 0.9;
  return {
    night,
    sunDirection: new Vector3(Math.cos(azimuth), elevation, Math.sin(azimuth)).normalize(),
    sun: mix('sun').multiplyScalar(scalar('sunPower') * weather.dim),
    sky: mix('sky').lerp(grey, (1 - weather.dim) * 0.6),
    ground: mix('ground'),
    hemiPower: scalar('hemiPower') * (0.75 + weather.dim * 0.25),
    top: mix('top').lerp(grey.clone().multiplyScalar(0.5), (1 - weather.dim) * 0.7),
    bottom: mix('bottom'),
  };
}

/**
 * Clouds as low-poly blobs merged into one mesh, darker underneath. A storm
 * cloud is one heavy mass over the block, as in the lighthouse still.
 */
export function buildClouds(rng, weatherName) {
  const { clouds } = weatherOf(weatherName);
  if (!clouds) return null;
  const builder = new MeshBuilder();
  const heavy = weatherName === 'rain' || weatherName === 'storm';
  const base = tint(heavy ? 0x5d636c : 0xe8edf2);
  const belly = tint(heavy ? 0x2e333b : 0xa9b4c0);
  const masses = heavy ? 1 : clouds;
  for (let mass = 0; mass < masses; mass += 1) {
    // Light clouds hang off the left and right corners of the frame, clear of
    // the trees at the back. A heavy one leans in from the right, so the tallest
    // prop in the middle (the lighthouse) stays in view under it.
    const side = mass % 2 ? 1 : -1;
    const cx = heavy ? 0.7 : side * 1.7 + (rng() - 0.5) * 0.5;
    const cz = heavy ? -1.3 : -side * 1.7 + (rng() - 0.5) * 0.5;
    const cy = heavy ? 2.1 + rng() * 0.2 : 2.4 + mass * 0.18 + rng() * 0.3;
    const puffs = heavy ? 4 + Math.round(clouds / 2) : 3 + Math.round(rng() * 2);
    const spread = heavy ? 0.75 : 0.4;
    for (let puff = 0; puff < puffs; puff += 1) {
      const radius = (heavy ? 0.34 : 0.2) + rng() * (heavy ? 0.22 : 0.14);
      const y = cy + rng() * radius * 0.6;
      builder.add(new IcosahedronGeometry(1, 1), {
        position: [cx + (rng() - 0.5) * spread * 2, y, cz + (rng() - 0.5) * spread * 1.6],
        scale: [radius * 1.25, radius * 0.8, radius],
        colourAt: (vertex) => (vertex.y < y - radius * 0.2 ? belly : base),
      });
    }
  }
  return builder.build();
}

/**
 * The backdrop, drawn first inside the scene rather than painted by the pixel
 * pass, so rain, motes and the lighthouse beam blend over it like over terrain.
 */
export function skyMaterial() {
  return new ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uTop: { value: new Color(0x274a52) },
      uBottom: { value: new Color(0x10232a) },
    },
    vertexShader: /* glsl */ `
      varying float vY;
      void main() {
        vY = uv.y;
        gl_Position = vec4(position.xy, 1.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uTop;
      uniform vec3 uBottom;
      varying float vY;
      void main() {
        gl_FragColor = vec4(mix(uBottom, uTop, smoothstep(0.0, 1.0, vY)), 1.0);
      }`,
  });
}
