import { strict as assert } from 'node:assert';
import { test } from 'node:test';

import { fitPlate, frameCamera, SKY } from '../baked/fit.js';
import { viewShift } from '../vendor/baked/pet-view.js';
import { OrthographicCamera, Vector3 } from '../lib/three.js';

test('asymmetric sky margins keep the resident aligned with packed depth at maximum zoom', () => {
  const camera = new OrthographicCamera();
  const box = fitPlate({ width: 367, height: 372 });
  frameCamera(camera, 8, box, 367, 372);
  const centre = { x: .6, y: .32 };
  for (const zoom of [1, 1.6, 2.5]) {
    const { x, y } = viewShift({ centre, orthoScale: 8, camera, zoom });
    camera.position.set(x, y, 4);
    camera.zoom = zoom;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
    const point = new Vector3((centre.x - .5) * 8, (centre.y - .5) * 8, 0).project(camera);
    assert.ok(Math.abs((point.x + 1) / 2 * 367 - (box.left + box.side / 2)) < 1e-6);
    assert.ok(Math.abs((1 - point.y) / 2 * 372 - (box.top + box.side / 2)) < 1e-6);
  }
});

test('a zoom can draw through the margins without moving the fitted plate or stretching the camera', () => {
  for (const [width, height] of [[368, 368], [780, 300], [320, 460]]) {
    const box = fitPlate({ width, height });
    const camera = {};
    frameCamera(camera, 6, box, width, height);
    const { left, right, top, bottom } = camera;
    assert.ok(Math.abs((right - left) / (top - bottom) - width / height) < 1e-8);
    assert.ok(Math.abs(left + (right - left) * box.left / width + 3) < 1e-8);
    assert.ok(Math.abs(top - (top - bottom) * box.top / height - 3) < 1e-8);
    assert.ok(top > 3 && bottom <= -3 && left <= -3 && right >= 3);
  }
});

// docs/stories/01a261e21de58d0f-toy-habitats.md and the owner's NVIDIA xStock
// screenshot: the name block was drawn over the diorama's front corner because
// the plate was centred in the whole hero. The plate is a square, the stage is
// not, and the name block is not optional.

test('the plate keeps clear of the status bar even on a square stage', () => {
  const box = fitPlate({ width: 400, height: 400, inset: 0 });
  assert.equal(box.top, SKY, 'the sky band is reserved before the size is chosen');
  assert.equal(box.side, 400 - SKY);
  assert.equal(box.left, Math.round(SKY / 2));
});

test('a tall stage fills the width and sits down on the name', () => {
  // 400 x 520 with a 96 px name block leaves 424 of room; minus the sky band the
  // plate is 390, and it is anchored to the bottom of the room, not centred in it.
  const box = fitPlate({ width: 400, height: 520, inset: 96 });
  assert.deepEqual(box, { side: 390, left: 5, top: SKY });
  assert.equal(box.top + box.side, 520 - 96, 'bottom edge on the name block');
});

test('a wide stage takes the height, so the diorama never crops sideways', () => {
  const box = fitPlate({ width: 900, height: 520, inset: 96 });
  assert.deepEqual(box, { side: 390, left: 255, top: SKY });
});

test('a name block taller than the stage still leaves a picture', () => {
  const box = fitPlate({ width: 400, height: 520, inset: 900 });
  assert.equal(box.side, 64, 'clamped to the minimum, never zero or negative');
  assert.equal(box.top, 0);
});

test('a taller hero buys a bigger diorama, never a cropped one', () => {
  const short = fitPlate({ width: 432, height: 520, inset: 225 });
  const tall = fitPlate({ width: 432, height: 620, inset: 225 });
  assert.ok(tall.side > short.side, `${tall.side} > ${short.side}`);
  assert.ok(tall.top >= SKY && tall.top + tall.side <= 620 - 225, 'still inside its room');
});

test('missing or nonsense sizes do not produce a negative canvas', () => {
  for (const input of [{}, { width: 0, height: 0 }, { width: Number.NaN, height: -20, inset: -5 }]) {
    const box = fitPlate(input);
    assert.ok(box.side >= 64 && box.left >= 0 && box.top >= 0, JSON.stringify(box));
  }
});
