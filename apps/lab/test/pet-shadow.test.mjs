import assert from 'node:assert/strict';
import { test } from 'node:test';

import { SHADOW, shadowDepth, shadowFor } from '../pet-shadow.js';

// The sun the garden plate was baked with (apps/lab/garden/grown/meta.json).
const SUN = { x: 0.42076, y: -0.66119, z: -0.62112 };

// Owner, 2026-12-11: the familiar's decal shadow read as "a dark patch" on the
// deck. Blender's reference view of the same plate shows the familiar almost
// unshadowed, so the decal must stay a hint: never a hole.
test('the two ellipses never remove more than a third of the ground light', () => {
  const shading = shadowFor({ radius: 0.36, sun: SUN });
  assert.ok(shadowDepth(shading.cast, shading.contact) <= 0.33, `removes ${shadowDepth(shading.cast, shading.contact)}`);
  assert.ok(shading.cast > 0.02, 'a cast shadow still exists');
  assert.ok(SHADOW.core <= 0.4, 'the sun ellipse fades from the middle, it is not solid to the edge');
});

test('a body on the ground shadows its own feet', () => {
  const shading = shadowFor({ radius: 0.36, sun: SUN });
  assert.equal(shading.push, 0);
  assert.equal(shading.away.x, 0);
  assert.ok(shading.contact > 0, 'a standing body has a contact shadow');
});

test('a body in the air throws its shadow away from the sun and thins it', () => {
  const ground = shadowFor({ radius: 0.36, sun: SUN });
  const air = shadowFor({ radius: 0.36, sun: SUN, above: 0.4, lift: 0.1 });
  assert.ok(air.push > 0.3, `pushed ${air.push}`);
  assert.ok(Math.hypot(air.away.x, air.away.z) > 0.3, 'the shadow moves away from the light');
  assert.ok(air.cast < ground.cast / 2, 'a high body barely shadows the ground');
  assert.equal(air.contact, 0, 'nothing is touching the ground');
});

test('the sun stretches the ellipse along its own bearing', () => {
  const shading = shadowFor({ radius: 0.36, sun: SUN });
  assert.ok(shading.scaleX > shading.scaleY, 'longer along the sun than across it');
  assert.ok(Math.abs(shading.scaleY - 0.36 * 1.9) < 1e-9);
  assert.ok(Math.abs(shading.turn - Math.atan2(-SUN.z, SUN.x)) < 1e-9);
});

test('a swimmer keeps a faint cast shadow and loses its contact ring', () => {
  const dry = shadowFor({ radius: 0.36, sun: SUN });
  const wet = shadowFor({ radius: 0.36, sun: SUN, onWater: true });
  assert.equal(wet.contact, 0);
  assert.ok(Math.abs(wet.cast - dry.cast * 0.45) < 1e-9);
});
