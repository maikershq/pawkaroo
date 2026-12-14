import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { constrainCamera, maxParkZoom, mountParkCamera, resizeCamera, zoomCamera } from '../collector/park-camera.js';

const fit = { x: 0, y: 0, scale: 1 };
const fullMap = { width: 400, height: 600, map: { left: 0, right: 400, top: 0, bottom: 600 } };

test('pinching preserves the point under a moving midpoint', () => {
  const from = { x: 150, y: 200 };
  const to = { x: 180, y: 170 };
  assert.deepEqual(zoomCamera(fit, 2, from, to, fullMap), { x: -120, y: -230, scale: 2 });
  assert.deepEqual(zoomCamera(fit, 1, from, to, fullMap), { x: 30, y: -30, scale: 1 });
  assert.equal(zoomCamera(fit, 9, from, to, fullMap).scale, 4);
  assert.equal(zoomCamera(fit, 0.1, from, to, fullMap).scale, 1);
});

test('dense rendered rooms raise the ceiling while ordinary rooms retain 4x', () => {
  assert.equal(maxParkZoom(rect(0, 0, 136, 85)), 4);
  assert.equal(maxParkZoom(rect(0, 0, 24, 16)), 6);
});

test('drag spans the world and fit margin while retaining part of a narrow map', () => {
  assert.deepEqual(constrainCamera({ x: 1000, y: -1000, scale: 1 }, fullMap), { x: 80, y: -120, scale: 1 });
  assert.deepEqual(constrainCamera({ x: -3000, y: 3000, scale: 4 }, fullMap), { x: -1280, y: 120, scale: 4 });
  const landscape = { width: 800, height: 400, map: { left: 350, right: 450, top: 0, bottom: 400 } };
  assert.equal(constrainCamera({ x: -3000, y: 0, scale: 4 }, landscape).x, -1720);
  assert.equal(constrainCamera({ x: 3000, y: 0, scale: 4 }, landscape).x, -680);
});

test('resize holds the centered map point across responsive map geometry', () => {
  const landscape = { width: 700, height: 350, map: { left: 200, right: 500, top: 25, bottom: 325 } };
  assert.deepEqual(resizeCamera({ x: -100, y: -190, scale: 2 }, fullMap, landscape), { x: -275, y: -120, scale: 2 });
  assert.deepEqual(resizeCamera(fit, fullMap, landscape), fit);
});

const rect = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });

function send(target, type, fields = {}) {
  const event = Object.assign(new Event(type, { cancelable: true }), fields);
  return target.dispatchEvent(event);
}

function mountTestCamera(onDetail) {
  const view = new EventTarget();
  const viewport = new EventTarget();
  const zoomIn = new EventTarget();
  const zoomOut = new EventTarget();
  const reset = new EventTarget();
  let bounds = rect(40, 90, 400, 600);
  let extent;
  let room;
  const classes = new Set();
  const captures = new Set();
  let pose = fit;
  const map = {
    setAttribute(name, value) {
      assert.equal(name, 'viewBox');
      const [left, top, width] = value.split(' ').map(Number);
      const unit = Math.min(bounds.width / 400, bounds.height / 800);
      const scale = bounds.width / width / unit;
      pose = {
        x: -(left * unit + bounds.width / 2 - 200 * unit) * scale,
        y: -(top * unit + bounds.height / 2 - 400 * unit) * scale,
        scale,
      };
    },
  };
  const world = {
    querySelector: (selector) => {
      if (selector === '.park-map') return map;
      const target = selector === '.park-extent' ? extent
        : selector === '.habitat-floor' ? room : null;
      return target ? { getBoundingClientRect: () => screenRect(target) } : null;
    },
  };
  let notifyResize;
  view.ResizeObserver = class {
    constructor(callback) { notifyResize = callback; }
    observe() {}
  };
  viewport.ownerDocument = { defaultView: view };
  viewport.classList = {
    add: (value) => classes.add(value),
    remove: (value) => classes.delete(value),
    toggle: (value, force) => {
      if (force) classes.add(value);
      else classes.delete(value);
      return force;
    },
  };
  viewport.dataset = {};
  viewport.getBoundingClientRect = () => bounds;
  viewport.setPointerCapture = (id) => captures.add(id);
  const { refresh, cancelDrag } = mountParkCamera({ viewport, world, zoomIn, zoomOut, reset, onDetail });

  function state() {
    return Object.fromEntries(Object.entries(pose).map(([name, value]) => [name, Number(value.toFixed(9))]));
  }

  function screenRect({ left, top, width, height }) {
    const { x, y, scale } = state();
    return rect(bounds.left + x + left * scale, bounds.top + y + top * scale,
      width * scale, height * scale);
  }

  return {
    viewport, view, zoomIn, zoomOut, reset, classes, captures,
    state, refresh, cancelDrag, screenRect,
    setExtent(value) { extent = value; refresh(); },
    setRoom(value, refreshRoom = true) { room = value; if (refreshRoom) refresh(); },
    pointer(type, pointerId, x, y, pointerType = 'touch') {
      send(type === 'pointerdown' ? viewport : view, type, {
        pointerId, pointerType, button: 0, clientX: x + bounds.left, clientY: y + bounds.top,
      });
    },
    resize(width, height) {
      bounds = rect(bounds.left, bounds.top, width, height);
      notifyResize();
    },
  };
}

test('mouse tap stays native and a fit-level drag suppresses pointer clicks only', () => {
  const camera = mountTestCamera();
  camera.pointer('pointerdown', 1, 200, 300, 'mouse');
  camera.pointer('pointermove', 1, 203, 301, 'mouse');
  camera.pointer('pointerup', 1, 203, 301, 'mouse');
  assert.equal(send(camera.viewport, 'click', { detail: 1 }), true);
  assert.equal(camera.captures.size, 0);

  camera.pointer('pointerdown', 1, 200, 300, 'mouse');
  camera.pointer('pointermove', 1, 245, 270, 'mouse');
  assert.equal(camera.classes.has('is-dragging'), true);
  assert.equal(camera.captures.has(1), true);
  assert.deepEqual(camera.state(), { x: 45, y: -30, scale: 1 });
  assert.equal(camera.reset.disabled, false);
  camera.pointer('pointerup', 1, 245, 270, 'mouse');
  assert.equal(camera.classes.has('is-dragging'), false);
  assert.equal(send(camera.viewport, 'click', { detail: 1 }), false);
  assert.equal(send(camera.viewport, 'click', { detail: 0 }), true);

  camera.pointer('pointerdown', 1, 245, 270);
  camera.pointer('pointerup', 1, 245, 270);
  assert.equal(send(camera.viewport, 'click', { detail: 1 }), true);
});

test('pinch cancellation leaves a smooth single-finger drag until capture is lost', () => {
  const camera = mountTestCamera();
  camera.pointer('pointerdown', 1, 120, 240);
  camera.pointer('pointerdown', 2, 200, 240);
  assert.deepEqual([...camera.captures], [1, 2]);
  camera.pointer('pointermove', 2, 240, 240);
  assert.deepEqual(camera.state(), { x: -60, y: -120, scale: 1.5 });

  camera.pointer('pointercancel', 1, 120, 240);
  camera.pointer('pointermove', 2, 260, 255);
  assert.deepEqual(camera.state(), { x: -40, y: -105, scale: 1.5 });
  assert.equal(camera.classes.has('is-dragging'), true);
  send(camera.viewport, 'lostpointercapture', { pointerId: 2 });
  camera.pointer('pointermove', 2, 280, 270);
  assert.deepEqual(camera.state(), { x: -40, y: -105, scale: 1.5 });
  assert.equal(camera.classes.has('is-dragging'), false);
  assert.equal(send(camera.viewport, 'click', { detail: 1 }), false);
});

test('wheel zoom anchors at the cursor and zoom controls cap and reset the camera', () => {
  const camera = mountTestCamera();
  assert.equal(camera.zoomOut.disabled, true);
  assert.equal(camera.reset.disabled, true);
  assert.equal(send(camera.viewport, 'wheel', { clientX: 140, clientY: 250, deltaY: -Math.log(2) / 0.002, deltaMode: 0 }), false);
  assert.deepEqual(camera.state(), { x: -100, y: -160, scale: 2 });
  assert.equal(camera.zoomOut.disabled, false);
  send(camera.zoomIn, 'click');
  send(camera.zoomIn, 'click');
  assert.deepEqual(camera.state(), { x: -400, y: -620, scale: 4 });
  assert.equal(camera.zoomIn.disabled, true);
  camera.resize(800, 300);
  assert.equal(camera.state().scale, 4);
  assert.ok(Math.abs(camera.state().x + 800) < 0.001);
  assert.ok(Math.abs(camera.state().y + 310) < 0.001);
  send(camera.zoomOut, 'click');
  assert.equal(camera.zoomIn.disabled, false);
  send(camera.reset, 'click');
  assert.deepEqual(camera.state(), fit);
  assert.equal(camera.viewport.dataset.zoom, '1');
  assert.equal(camera.reset.disabled, true);
});

test('a denser park expands its ceiling and clamps back when its room layout changes', () => {
  const camera = mountTestCamera();
  camera.setRoom(rect(180, 240, 24, 16));
  for (let step = 0; step < 6; step += 1) send(camera.zoomIn, 'click');
  assert.equal(camera.state().scale, 6);
  assert.equal(camera.zoomIn.disabled, true);

  camera.setRoom(rect(180, 240, 48, 32));
  assert.equal(camera.state().scale, 4);
  assert.equal(camera.zoomIn.disabled, true);
  send(camera.reset, 'click');
  assert.deepEqual(camera.state(), fit);
  assert.equal(camera.reset.disabled, true);
});

test('resize clamps an enlarged ceiling against the newly rendered room size', () => {
  const camera = mountTestCamera();
  camera.setRoom(rect(180, 240, 24, 16));
  for (let step = 0; step < 6; step += 1) send(camera.zoomIn, 'click');
  camera.setRoom(rect(180, 240, 48, 32), false);
  camera.resize(800, 300);
  assert.equal(camera.state().scale, 4);
  assert.equal(camera.zoomIn.disabled, true);
});

test('uniform room labels follow cached floor geometry through zoom and resize', () => {
  const camera = mountTestCamera();
  camera.setRoom(rect(180, 240, 24, 16));
  assert.equal(camera.classes.has('is-label-hidden'), true);
  camera.setRoom(rect(20, 20, 136, 85), false);
  camera.resize(800, 300);
  assert.equal(camera.classes.has('is-label-hidden'), false);
  camera.setRoom(rect(180, 240, 24, 16));

  for (let step = 0; step < 4; step += 1) send(camera.zoomIn, 'click');
  assert.ok(Math.abs(camera.state().scale - 4) < 0.001);
  assert.equal(camera.classes.has('is-label-hidden'), false);
  send(camera.reset, 'click');
  assert.equal(camera.classes.has('is-label-hidden'), true);
});

test('focused condensed rooms keep their visual label rule', () => {
  const css = readFileSync(new URL('../collector/park-theme.css', import.meta.url), 'utf8');
  assert.match(css, /\.park-camera\.is-label-hidden \.habitat-link:focus \.habitat-name,/);
  assert.match(css, /\.park-camera\.is-label-hidden \.habitat-link:focus-within \.habitat-name/);
});

test('refresh picks up the room extent and repeated redraws preserve the camera', () => {
  const camera = mountTestCamera();
  camera.setExtent(rect(180, 240, 40, 120));
  for (let step = 0; step < 4; step += 1) send(camera.zoomIn, 'click');
  camera.pointer('pointerdown', 1, 200, 300, 'mouse');
  camera.pointer('pointermove', 1, -320, 300, 'mouse');
  camera.pointer('pointerup', 1, -320, 300, 'mouse');
  const dragged = camera.state();
  assert.equal(dragged.x, -848);
  camera.refresh();
  camera.refresh();
  assert.deepEqual(camera.state(), dragged);
  camera.setExtent(rect(80, 240, 40, 120));
  assert.deepEqual(camera.state(), { ...dragged, x: -448 });
});

test('keyboard focus brings an offscreen room into the zoomed viewport', () => {
  const camera = mountTestCamera();
  for (let step = 0; step < 2; step += 1) send(camera.zoomIn, 'click');
  const box = rect(350, 250, 30, 30);
  const link = { getBoundingClientRect: () => camera.screenRect(box) };
  camera.viewport.closest = (selector) => selector === 'a[href]' ? link : null;
  const visible = camera.viewport.getBoundingClientRect();
  assert.ok(link.getBoundingClientRect().left > visible.right);
  send(camera.viewport, 'focusin');
  assert.ok(link.getBoundingClientRect().right < visible.right);
  assert.ok(link.getBoundingClientRect().left > visible.left);
  assert.ok(Math.abs(camera.state().scale - 2) < 0.001);
});

test('physical floor size selects a detail level without flickering during a pinch', () => {
  const events = [];
  const camera = mountTestCamera(value => events.push(value));
  camera.view.devicePixelRatio = 3;
  camera.setRoom(rect(0, 0, 120, 60));
  send(camera.zoomIn, 'click');
  assert.deepEqual(events, [true]);
  camera.setRoom(rect(0, 0, 120, 54));
  assert.deepEqual(events, [true]);
  send(camera.reset, 'click');
  assert.deepEqual(events, [true, false]);
});

test('cancelDrag hands off an active press so habitat dragging does not pan the camera', () => {
  const camera = mountTestCamera();
  send(camera.zoomIn, 'click');
  const before = camera.state();
  camera.pointer('pointerdown', 1, 200, 300, 'mouse');
  assert.equal(typeof camera.cancelDrag, 'function');
  camera.cancelDrag();
  camera.pointer('pointermove', 1, 120, 240, 'mouse');
  camera.pointer('pointerup', 1, 120, 240, 'mouse');
  assert.deepEqual(camera.state(), before);
  assert.equal(camera.classes.has('is-dragging'), false);
});
