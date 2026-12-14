import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { bulge, FACE, facePoint, FACING, moodFor, strokeGeometry } from '../pet-face.js';
import { SQUASH } from '../pet-shaders.js';

/** The extent of a stroke's centre line (v = 0) along x or y. */
const span = (geometry, axis) => {
  const position = geometry.getAttribute('position');
  let low = Infinity;
  let high = -Infinity;
  for (let index = 0; index < position.count; index += 1) {
    if (Math.abs(geometry.userData.v[index]) > 1e-6) continue;
    const value = axis === 'x' ? position.getX(index) : position.getY(index);
    low = Math.min(low, value);
    high = Math.max(high, value);
  }
  return [low, high];
};

test('the look file the Blender renders read is the one the live face uses', () => {
  const file = JSON.parse(readFileSync(new URL('../familiar-look.json', import.meta.url), 'utf8'));
  assert.deepEqual(FACE, file);
  for (const mood of Object.values(FACE.moods)) assert.deepEqual(Object.keys(mood).sort(), ['eyes', 'happy', 'lid', 'sink', 'sleep', 'smile']);
});

test('a stroke\'s centre line is one unit wide, centred, and bows the way it is asked to', () => {
  const smile = strokeGeometry(FACE.mouth.arc, FACE.mouth.thickness);
  const [left, right] = span(smile, 'x');
  assert.ok(Math.abs(left + 0.5) < 0.02 && Math.abs(right - 0.5) < 0.02, `x from ${left} to ${right}`);
  const [low, high] = span(smile, 'y');
  assert.ok(Math.abs(low + high) < 0.05, `centred: ${low}..${high}`);
  // A smile's middle sits below its ends; a happy closed eye's middle above.
  const middleY = (geometry) => {
    const position = geometry.getAttribute('position');
    const { u, v } = geometry.userData;
    const index = u.findIndex((value, i) => Math.abs(value - 0.5) < 1e-6 && Math.abs(v[i]) < 1e-6);
    return position.getY(index);
  };
  assert.ok(middleY(smile) < 0);
  assert.ok(middleY(strokeGeometry(FACE.closedEyes.arc, FACE.closedEyes.thickness, true)) > 0);
  // A bad day's mouth is nearly a line.
  const flat = strokeGeometry(FACE.mouth.arc * FACE.moods.bad.smile, FACE.mouth.thickness);
  const [flatLow, flatHigh] = span(flat, 'y');
  assert.ok(flatHigh - flatLow < (high - low) * 0.4);
});

test('face parts sit on the lumpy body, and the face looks the way the familiar faces', () => {
  for (const [lateral, vertical] of [[FACE.eyes.lateral, FACE.eyes.vertical], [0, FACE.mouth.vertical], [-FACE.cheeks.lateral, FACE.cheeks.vertical]]) {
    const { dir, point, normal } = facePoint(lateral, vertical);
    assert.ok(Math.abs(dir.length() - 1) < 1e-9);
    const b = bulge(dir.x, dir.y, dir.z);
    assert.ok(Math.abs(point.x - dir.x * b) < 1e-9 && Math.abs(point.y - dir.y * b * SQUASH) < 1e-9);
    assert.ok(normal.dot(FACING) > 0.5, 'faces forward');
  }
  // The mouth is under the eyes, the eyes above the body's middle for the app's downward camera.
  assert.ok(facePoint(0, FACE.mouth.vertical).point.y < facePoint(FACE.eyes.lateral, FACE.eyes.vertical).point.y);
  assert.ok(FACE.eyes.vertical > 0);
});

test('the mood follows the trait, with joy on a hop and surprise after a tap', () => {
  assert.equal(moodFor('calm', { mode: 'rest' }, false), FACE.moods.calm);
  assert.equal(moodFor('good', { mode: 'hop' }, false), FACE.moods.joy);
  assert.equal(moodFor('bad', { mode: 'hop' }, false), FACE.moods.bad, 'no joy on a bad day');
  assert.equal(moodFor('asleep', { mode: 'hop' }, false), FACE.moods.asleep);
  assert.equal(moodFor('bad', { mode: 'rest' }, true), FACE.moods.surprised);
  assert.equal(moodFor('unknown', null, false), FACE.moods.calm);
});

test('every stroke faces out, so none is culled as a back face', () => {
  const backFacing = (geometry) => {
    const position = geometry.getAttribute('position');
    const index = geometry.getIndex();
    let back = 0;
    for (let i = 0; i < index.count; i += 3) {
      const [a, b, c] = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
      const ux = position.getX(b) - position.getX(a);
      const uy = position.getY(b) - position.getY(a);
      const vx = position.getX(c) - position.getX(a);
      const vy = position.getY(c) - position.getY(a);
      if (ux * vy - uy * vx < -1e-12) back += 1; // the tapered tips leave a few zero-area triangles: those are fine
    }
    return back;
  };
  assert.equal(backFacing(strokeGeometry(FACE.mouth.arc, FACE.mouth.thickness)), 0, 'smile');
  assert.equal(backFacing(strokeGeometry(FACE.closedEyes.arc, FACE.closedEyes.thickness, true)), 0, 'happy eyes');
  assert.equal(backFacing(strokeGeometry(FACE.closedEyes.arc, FACE.closedEyes.thickness, false)), 0, 'sleepy eyes');
});
