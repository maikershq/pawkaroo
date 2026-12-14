import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mountHabitatGestures } from '../baked/gestures.js';
import { clampView } from '../vendor/baked/pet-view.js';

function fixture(zoom = 1) {
  const stage = new EventTarget();
  stage.closest = () => null;
  stage.setPointerCapture = () => {};
  const canvas = { getBoundingClientRect: () => ({ left: 40, top: 10, width: 200, height: 200 }) };
  let view = clampView({ zoom });
  const actions = [];
  const pet = {
    lensOf: () => view,
    setLens: (value) => { view = value; },
    callTo: (x, y) => actions.push(['call', x, y]),
    perform: (kind) => actions.push([kind]),
  };
  const gestures = mountHabitatGestures(stage, canvas, { pet, onLens() {}, onInteract() {} });
  return {
    ...gestures, pet, actions, stage,
    touch(type, id, x, y) {
      stage.dispatchEvent(Object.assign(new Event(type), { pointerId: id, clientX: x, clientY: y, button: 0 }));
    },
  };
}

test('a fit drag never reacts, even if the pointer returns to its starting point', () => {
  const f = fixture();
  f.touch('pointerdown', 1, 100, 100);
  f.touch('pointermove', 1, 120, 111);
  f.touch('pointerup', 1, 100, 100);
  assert.deepEqual(f.actions, []);
  f.touch('pointerdown', 2, 100, 100);
  f.touch('pointerup', 2, 102, 98);
  assert.deepEqual(f.actions, [['call', .31, .44]]);
  f.dispose();
});

test('a finger left down after a pinch pans without calling the familiar', () => {
  const f = fixture();
  f.touch('pointerdown', 1, 110, 110);
  f.touch('pointerdown', 2, 150, 110);
  f.touch('pointermove', 1, 90, 110);
  f.touch('pointerup', 2, 150, 110);
  const afterPinch = f.pet.lensOf();
  assert.equal(afterPinch.zoom, 1.5);
  f.touch('pointerup', 1, 103, 134);
  const afterDrag = f.pet.lensOf();
  assert.ok(afterDrag.centre.x < afterPinch.centre.x && afterDrag.centre.y > afterPinch.centre.y);
  assert.deepEqual(f.actions, []);
  f.dispose();
});

test('losing pointer capture cancels the press and allows the next tap', () => {
  const f = fixture();
  f.touch('pointerdown', 1, 100, 100);
  f.touch('lostpointercapture', 1, 100, 100);
  f.touch('pointerup', 1, 100, 100);
  assert.deepEqual(f.actions, []);
  f.touch('pointerdown', 2, 100, 100);
  f.touch('pointerup', 2, 100, 100);
  assert.deepEqual(f.actions, [['call', .3, .45]]);
  f.dispose();
});

test('wheel zoom keeps its off-center anchor and scrolling outside the plate stays available', () => {
  const f = fixture();
  const wheel = x => f.stage.dispatchEvent(Object.assign(new Event('wheel', { cancelable: true }), {
    clientX: x, clientY: 110, deltaMode: 0, deltaY: -Math.log(2) / .002,
  }));
  assert.equal(wheel(0), true);
  assert.equal(wheel(90), false);
  assert.equal(f.pet.lensOf().zoom, 2);
  assert.equal(f.pet.lensOf().centre.x, .375);
  f.dispose();
  assert.equal(wheel(90), true);
});
