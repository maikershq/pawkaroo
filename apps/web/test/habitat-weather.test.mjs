import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { OrthographicCamera, Vector3 } from '../lib/three.js';
import { normaliseSnapshot } from '../../../packages/core/src/snapshot.js';
import { deriveTraits } from '../../../packages/core/src/traits.js';
import { BIOMES, deriveHabitat } from '../../../packages/core/src/habitat.js';
import { buildScene, frame } from '../habitat/index.js';
import { sharedUniforms } from '../habitat/materials.js';

// Weather belongs to the whole view, not to the island. Rain once fell only in
// a column over the terrain and the pixel pass then painted the sky over any
// streak that reached open air, so it showed only where it crossed the island.

const fixtures = JSON.parse(await readFile(new URL('../../proxy/fixtures/assets.json', import.meta.url), 'utf8'));
const base = deriveHabitat(deriveTraits(normaliseSnapshot(fixtures.find((asset) => asset.id === 'solana'))));

/** The hero is portrait on a phone, a shelf still is square, a desktop is wide. */
const ASPECTS = [400 / 516, 1, 16 / 9];

function rainOf(scene) {
  const rain = scene.children.find((child) => child.isLineSegments);
  assert.ok(rain, 'a rainy habitat has rain');
  const seeds = rain.geometry.getAttribute('aSeed').array;
  let half = 0;
  for (let i = 0; i < seeds.length; i += 4) half = Math.max(half, Math.abs(seeds[i]), Math.abs(seeds[i + 1]));
  const { uTop, uBottom } = rain.material.uniforms;
  return { half, top: uTop.value, bottom: uBottom.value, count: seeds.length / 8 };
}

/** Does the camera ray through this screen point cross the rain box? */
function crosses(camera, sx, sy, box) {
  const origin = new Vector3(sx, sy, -1).unproject(camera);
  const dir = camera.getWorldDirection(new Vector3());
  let near = -Infinity;
  let far = Infinity;
  const axes = [['x', -box.half, box.half], ['y', box.bottom, box.top], ['z', -box.half, box.half]];
  for (const [axis, min, max] of axes) {
    if (Math.abs(dir[axis]) < 1e-9) {
      if (origin[axis] < min || origin[axis] > max) return false;
      continue;
    }
    const a = (min - origin[axis]) / dir[axis];
    const b = (max - origin[axis]) / dir[axis];
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
  }
  return far > Math.max(near, 0);
}

for (const weather of ['rain', 'storm']) {
  test(`${weather} falls across the whole frame in every biome and shape`, () => {
    for (const biome of BIOMES) {
      const built = buildScene({ ...base, biome, weather }, sharedUniforms());
      const box = rainOf(built.scene);
      for (const aspect of ASPECTS) {
        const camera = new OrthographicCamera();
        frame(camera, built, aspect, 0);
        const missed = [];
        for (const sx of [-0.95, -0.5, 0, 0.5, 0.95]) {
          for (const sy of [0.95, 0.6, 0.2, -0.2, -0.5]) if (!crosses(camera, sx, sy, box)) missed.push(`${sx},${sy}`);
        }
        assert.deepEqual(missed, [], `${biome} ${weather} at aspect ${aspect.toFixed(2)}: no rain at ${missed.join(' ')}`);
      }
    }
  });
}

test('a storm is heavier than rain', () => {
  const rain = rainOf(buildScene({ ...base, weather: 'rain' }, sharedUniforms()).scene);
  const storm = rainOf(buildScene({ ...base, weather: 'storm' }, sharedUniforms()).scene);
  assert.ok(storm.count > rain.count);
});

test('the sky is drawn first inside the scene, so streaks and motes over open air survive the pixel pass', () => {
  const built = buildScene({ ...base, weather: 'rain' }, sharedUniforms());
  const sky = built.scene.children.find((child) => child.name === 'sky');
  assert.ok(sky, 'the scene has a sky');
  assert.equal(sky.material.depthWrite, false);
  assert.equal(sky.material.depthTest, false);
  assert.equal(sky.frustumCulled, false);
  const others = built.scene.children.filter((child) => child !== sky && child.isMesh);
  assert.ok(others.every((child) => child.renderOrder > sky.renderOrder), 'the sky draws before everything else');
});

test('an asset colour tints the sky, and only when asked', async () => {
  const { applyLight } = await import('../habitat/index.js');
  const { lightAt } = await import('../habitat/sky.js');
  const { Color } = await import('../lib/three.js');
  const light = lightAt(13, 'clear');
  const plain = buildScene({ ...base, weather: 'clear' }, sharedUniforms());
  const tinted = buildScene({ ...base, weather: 'clear', tint: '#9945ff' }, sharedUniforms());
  applyLight(plain, sharedUniforms(), light);
  applyLight(tinted, sharedUniforms(), light);
  const top = (built) => built.sky.material.uniforms.uTop.value;
  assert.ok(top(plain).equals(light.top), 'no tint keeps the light key');
  const purple = new Color('#9945ff');
  const distance = (a) => Math.hypot(a.r - purple.r, a.g - purple.g, a.b - purple.b);
  assert.ok(distance(top(tinted)) < distance(top(plain)), 'the tinted sky leans to the asset colour');
});
