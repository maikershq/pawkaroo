// One baked habitat state, as scripts/blender/quarry.py writes it: a plate (the
// picture), maps of data beside it, and meta.json with the cameras they were
// shot with. Pictures become textures; maps the CPU also reads (depth for taps,
// ground for walking) keep their bytes.

import { DataTexture, Matrix4, NearestFilter, OrthographicCamera, Vector3 } from '../../lib/three.js';
import { Ground } from './pet-motion.js';

const LINEAR = 1006;
const LINEAR_MIPMAP_LINEAR = 1008;

/** Decode an image byte-exact (no colour management, no premultiplication). */
export async function pixels(url) {
  const blob = await (await fetch(url)).blob();
  const bitmap = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const canvas = document.createElement('canvas');
  try {
    const { width, height } = bitmap;
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.drawImage(bitmap, 0, 0);
    const { data } = context.getImageData(0, 0, width, height);
    return { data: new Uint8Array(data.buffer), width, height };
  } finally {
    bitmap.close();
    canvas.width = canvas.height = 0;
  }
}

export function texture({ data, width, height }, { nearest = false, mips = false } = {}) {
  const made = new DataTexture(data, width, height);
  made.magFilter = nearest ? NearestFilter : LINEAR;
  made.minFilter = nearest ? NearestFilter : mips ? LINEAR_MIPMAP_LINEAR : LINEAR;
  made.generateMipmaps = mips;
  made.needsUpdate = true;
  return made;
}

/** An orthographic camera placed as Blender placed it (three.js lookAt matches its up axis). */
export function orthoCamera({ orthoScale, near, far, position, target }) {
  const half = orthoScale / 2;
  const camera = new OrthographicCamera(-half, half, half, -half, near, far);
  camera.position.set(...position);
  camera.lookAt(new Vector3(...target));
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();
  return camera;
}

/** World to sun-map clip space, for the shadow lookups. */
export function sunMatrix(sunView) {
  const camera = orthoCamera(sunView);
  return new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
}

const KINDS = ['plate', 'depth', 'env', 'mask', 'ground', 'sun'];

export async function loadState(base, revision) {
  const started = performance.now();
  const suffix = revision ? `?v=${encodeURIComponent(revision)}` : '';
  const meta = await (await fetch(`${base}/meta.json${suffix}`)).json();
  const files = { plate: 'plate.png', depth: 'depth.png', env: 'env.png', ...meta.files };
  const present = KINDS.filter((kind) => files[kind]);
  const decoded = Object.fromEntries(await Promise.all(present.map(async (kind) => [kind, await pixels(`${base}/${files[kind]}${suffix}`)])));
  const camera = meta.camera;
  return {
    meta,
    plate: texture(decoded.plate, { mips: true }),
    depth: texture(decoded.depth, { nearest: true }),
    depthPixels: decoded.depth,
    env: texture(decoded.env, { mips: true }),
    mask: decoded.mask ? texture(decoded.mask) : null,
    sun: decoded.sun ? texture(decoded.sun, { nearest: true }) : null,
    sunMatrix: meta.sunView ? sunMatrix(meta.sunView) : new Matrix4(),
    ground: decoded.ground ? new Ground(decoded.ground, meta.ground, meta.water) : null,
    camera: orthoCamera({ ...camera, orthoScale: camera.orthoScale }),
    loadMs: Math.round(performance.now() - started),
  };
}

/** The world point under a pixel of the plate (u, v in 0..1 from the top left), or null for sky. */
export function worldAt(state, u, v) {
  const { data, width, height } = state.depthPixels;
  const at = (Math.min(height - 1, Math.floor(v * height)) * width + Math.min(width - 1, Math.floor(u * width))) * 4;
  const depth = (data[at] * 256 + data[at + 1]) / 65535;
  if (depth >= 0.999) return null;
  const { orthoScale, near, far } = state.meta.camera;
  const e = state.camera.matrixWorld.elements;
  const half = orthoScale / 2;
  const x = (u * 2 - 1) * half;
  const y = (1 - v * 2) * half;
  const distance = near + depth * (far - near);
  const p = state.camera.position;
  return {
    x: p.x + e[0] * x + e[4] * y - e[8] * distance,
    y: p.y + e[1] * x + e[5] * y - e[9] * distance,
    z: p.z + e[2] * x + e[6] * y - e[10] * distance,
  };
}
