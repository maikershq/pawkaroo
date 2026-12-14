import assert from 'node:assert/strict';
import test from 'node:test';
import { BufferGeometry, Float32BufferAttribute, Group, Mesh } from '../lib/three.js';
import { habitatRadius, meshExtent } from '../pet-fit.js';

const parkGround = { x0: -2.27, x1: 2.27, y0: -3, y1: 3 };
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} ≈ ${expected}`);

test('fitting uses the shorter floor edge and the full physical extent', () => {
  for (const [extent, heightScale] of [[3.5, 0.92], [4.1, 1.65], [2, 1]]) {
    const radius = habitatRadius(parkGround, extent, 0.8, heightScale);
    close(radius * extent * heightScale, 4.54 * 0.28);
  }
  close(habitatRadius({ ...parkGround, y1: 0 }, 3.5, 0.8) * 3.5, 3 * 0.28);
});

test('babies stay visibly smaller, and oversize traits cannot fill the plot', () => {
  const span = 4.54;
  for (const [growth, share] of [[0.05, 0.25], [0.6, 0.256], [0.8, 0.28], [1.05, 0.31], [8, 0.32]]) {
    close(habitatRadius(parkGround, 2, growth) * 2 / span, share);
  }
});

test('legacy plates keep the original radius and malformed ground falls back', () => {
  close(habitatRadius(null, 2, 0.85), 0.34);
  close(habitatRadius({ ...parkGround, x0: 6 }, 2, 0.85), 0.34);
  close(habitatRadius(parkGround, Infinity, 0.85), 0.34);
});

test('procedural geometry includes translated, turned attachments in the figure’s scale', () => {
  const vertices = new Float32BufferAttribute([-1, -1, -1, 1, 1, 1], 3);
  const geometry = new BufferGeometry().setAttribute('position', vertices);
  const parent = new Group();
  parent.position.set(6, -1, 2);
  parent.scale.setScalar(4);
  const body = new Mesh(geometry);
  parent.add(body);
  const neck = new Group();
  neck.position.y = 1;
  neck.rotation.x = Math.PI / 2;
  body.add(neck);
  const horns = new Mesh(geometry);
  horns.position.z = -1;
  horns.scale.z = 2;
  neck.add(horns);
  close(meshExtent(body), 5);
});
