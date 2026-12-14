import { strict as assert } from 'node:assert';
import { test } from 'node:test';

import { mountIllustratedCamera } from '../collector/illustrated-camera.js';
import { loadBundledPortraits } from '../collector/portraits.js';
import { habitatSky } from '../collector/habitat-sky.js';
import { BIOMES } from '../vendor/core/habitat.js';

function harness({ reduced = false, size = [800, 420], encodedSize = 14 } = {}) {
  const document = new EventTarget();
  const motion = Object.assign(new EventTarget(), { matches: reduced });
  const requests = new Map();
  const images = [];
  const photos = [];
  const events = [];
  let nextFrame = 0;
  let drawing = [];
  let deferredEncode;
  let intersect;
  const context = {
    fillRect: (...args) => { drawing = [['background', ...args]]; },
    drawImage: (img, ...args) => drawing.push(['image', img.src, ...args]),
    ellipse: (...args) => drawing.push(['ellipse', ...args]),
    arc: (...args) => drawing.push(['arc', ...args]),
    translate: (...args) => drawing.push(['translate', ...args]),
    rotate: (...args) => drawing.push(['rotate', ...args]),
    scale: (...args) => drawing.push(['scale', ...args]),
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
  };
  for (const method of ['beginPath', 'closePath', 'clip', 'fill', 'stroke', 'save', 'restore', 'moveTo', 'lineTo', 'rect']) {
    context[method] = () => {};
  }
  const canvas = Object.assign(new EventTarget(), {
    ownerDocument: document,
    style: {},
    dataset: {},
    setAttribute() {},
    remove() { this.removed = true; },
    getContext: () => context,
    getBoundingClientRect: () => ({ left: 20, top: 30, width: size[0], height: size[1] }),
  });
  let displayCreated = false;
  document.createElement = () => {
    if (!displayCreated) {
      displayCreated = true;
      return canvas;
    }
    let captured;
    return {
      getContext: () => ({
        fillRect() {},
        drawImage(source, x, y, width, height) {
          assert.equal(source, canvas);
          if (width !== undefined) assert.ok(Math.max(width, height) <= 640, 'JPEG stays within the photo budget');
          captured = structuredClone(drawing);
        },
      }),
      toBlob(callback, type) {
        photos.push({ drawing: captured, type });
        if (deferredEncode) return void deferredEncode.push(callback);
        callback(new Blob([new Uint8Array(encodedSize)], { type }));
      },
    };
  };
  document.hidden = false;
  document.addEventListener('zoofolio:photo-study', (event) => events.push(event.detail));
  document.defaultView = Object.assign(new EventTarget(), {
    Image: class {
      constructor() { images.push(this); }
      naturalWidth = 768;
      naturalHeight = 768;
    },
    IntersectionObserver: class {
      constructor(callback) { intersect = (isIntersecting) => callback([{ isIntersecting }]); }
      observe() {}
      disconnect() {}
    },
    matchMedia: () => motion,
    requestAnimationFrame(callback) {
      requests.set(++nextFrame, callback);
      return nextFrame;
    },
    cancelAnimationFrame(id) { requests.delete(id); },
    CustomEvent,
  });
  const container = {
    ownerDocument: document,
    dataset: {},
    getBoundingClientRect: () => ({ width: size[0], height: size[1] }),
    append() {},
  };
  return {
    container, images, canvas, photos, events, document, motion, requests,
    drawing: () => drawing,
    intersect: (visible) => intersect(visible),
    holdEncoding: () => deferredEncode = [],
    async load() {
      for (const image of images) image.onload?.();
      await new Promise(setImmediate);
    },
    frame(time) {
      const callbacks = [...requests.values()];
      requests.clear();
      for (const callback of callbacks) callback(time);
    },
  };
}

function send(target, type, fields = {}) {
  const event = Object.assign(new Event(type, { cancelable: true }), fields);
  return target.dispatchEvent(event);
}

test('all habitat skies are distinct, self-contained illustrations with a safe default', () => {
  const skies = BIOMES.map(habitatSky);
  assert.equal(new Set(skies).size, BIOMES.length);
  for (const sky of skies) {
    assert.match(sky, /^data:image\/svg\+xml/);
    assert.doesNotMatch(decodeURIComponent(sky), /<image|<script|<foreignObject/);
  }
  assert.equal(habitatSky('__proto__'), habitatSky('quarry'));
});

test('capture waits for packaged artwork and encodes the displayed frame at bounded dimensions', async () => {
  const ui = harness({ reduced: true });
  const camera = mountIllustratedCamera(ui.container, { asset: { id: 'bonk' }, biome: 'canopy' });
  assert.equal(camera.getState(), 'preparing');
  assert.equal(await camera.takePhoto('habitat'), null);
  assert.equal(ui.photos.length, 0);

  await ui.load();
  assert.equal(camera.getState(), 'ready');
  assert.equal(ui.canvas.width, 800);
  assert.equal(ui.canvas.height, 420);
  assert.equal(ui.canvas.style.visibility, 'visible');
  assert.equal(ui.drawing()[1][1], habitatSky('canopy'));
  assert.match(ui.drawing()[2][1], /\/canopy\/plate\.webp\?v=[0-9a-f]+$/);
  assert.match(decodeURIComponent(ui.drawing().findLast(([kind, source]) => kind === 'image' && source.startsWith('data:'))[1]), /#F19B06/);
  const visible = structuredClone(ui.drawing());
  assert.equal((await camera.takePhoto('habitat')).type, 'image/jpeg');
  assert.deepEqual(ui.photos, [{ drawing: visible, type: 'image/jpeg' }]);
  assert.deepEqual(ui.events.at(-1), { assetId: 'bonk', moment: 'habitat', state: 'ready' });
  assert.equal(await camera.takePhoto('play'), null);
  camera.destroy();
  assert.equal(await camera.takePhoto('habitat'), null);
});

test('high-density illustrated camera caps the preview and pauses underneath a card', async () => {
  const ui = harness({ size: [400, 360] });
  ui.document.defaultView.devicePixelRatio = 3.5;
  const card = { open: false };
  ui.document.getElementById = id => id === 'collector-card' ? card : null;
  const camera = mountIllustratedCamera(ui.container, { asset: { id: 'bonk' }, biome: 'shrine' });
  await ui.load();
  assert.equal(ui.canvas.width, 1200);
  assert.equal(ui.canvas.height, 1080);
  assert.equal(ui.requests.size, 1);
  card.open = true;
  ui.document.dispatchEvent(new Event('zoofolio:card-visibility'));
  assert.equal(ui.requests.size, 0);
  card.open = false;
  ui.document.dispatchEvent(new Event('zoofolio:card-visibility'));
  assert.equal(ui.requests.size, 1);
  camera.destroy();
});

test('even without animation each moment visibly changes, and wallet scale sizes the resident', async () => {
  const mint = 'So11111111111111111111111111111111111111112';
  const asset = { snapshot: { id: mint, source: 'discovered' }, sheet: { plan: 'swimmer', palette: { body: '#FA1212' } } };
  const ui = harness({ reduced: true, size: [360, 550] });
  const camera = mountIllustratedCamera(ui.container, { asset, biome: 'sea', swimming: true, appearance: { scale: 1.14 } });
  await ui.load();
  const watch = structuredClone(ui.drawing());
  const resident = (drawing) => drawing.findLast(([key, source]) => key === 'image' && source.startsWith('data:'));
  assert.match(decodeURIComponent(resident(watch)[1]), /#FA1212/);

  camera.setMoment('play');
  const play = structuredClone(ui.drawing());
  assert.notDeepEqual(play, watch);
  assert.ok(play.filter(([key]) => key === 'ellipse').length > watch.filter(([key]) => key === 'ellipse').length);
  camera.setMoment('rest');
  const rest = structuredClone(ui.drawing());
  assert.notDeepEqual(rest, watch);
  assert.ok(resident(rest)[5] < resident(watch)[5], 'rest crouches');
  assert.equal(ui.requests.size, 0);
  camera.destroy();

  const neutral = harness({ reduced: true, size: [360, 550] });
  const neutralCamera = mountIllustratedCamera(neutral.container, { asset, biome: 'sea', swimming: true });
  await neutral.load();
  assert.ok(Math.abs(resident(watch)[4] / resident(neutral.drawing())[4] - 1.14) < 1e-8);
  neutralCamera.destroy();
});

test('illustrated play follows both toy sequences and keeps each handoff photographable', async () => {
  for (const swimming of [false, true]) {
    const ui = harness({ size: [393, 393] });
    const camera = mountIllustratedCamera(ui.container, {
      asset: { id: 'bonk' }, biome: swimming ? 'reef' : 'shrine', swimming,
    });
    camera.setMoment('play');
    await ui.load();
    const propDraws = new Set();
    for (let ms = 0; ms <= 17100; ms += 100) {
      ui.frame(ms);
      assert.equal(camera.getState(), 'ready');
      const drawing = ui.drawing();
      const steps = drawing.slice(drawing.findLastIndex(([key]) => key === 'image') + 1);
      if ([1000, 5000, 9500, 14000].includes(ms)) {
        propDraws.add(JSON.stringify(steps.map(([key]) => key)));
        assert.equal((await camera.takePhoto('play')).type, 'image/jpeg');
      }
    }
    assert.equal(propDraws.size, 4);
    camera.destroy();
  }
});

test('play animates, pauses offscreen or in hidden documents, and tears down pending capture', async () => {
  const ui = harness();
  const camera = mountIllustratedCamera(ui.container, { asset: { id: 'bonk' }, biome: 'canopy' });
  camera.setMoment('play');
  await ui.load();
  assert.equal(ui.requests.size, 1);
  const first = structuredClone(ui.drawing());
  ui.frame(0);
  ui.frame(100);
  const later = structuredClone(ui.drawing());
  assert.notDeepEqual(later, first);
  assert.ok(later.some(([key]) => key === 'arc'), 'land play includes a ball');

  ui.intersect(false);
  assert.equal(ui.requests.size, 0);
  assert.equal(await camera.takePhoto('play'), null);
  ui.intersect(true);
  assert.equal(ui.requests.size, 1);
  ui.document.hidden = true;
  ui.document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(ui.requests.size, 0);
  ui.document.hidden = false;
  ui.document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(ui.requests.size, 1);

  const callbacks = ui.holdEncoding();
  const pending = camera.takePhoto('play');
  camera.destroy();
  callbacks[0](new Blob(['encoded pixels'], { type: 'image/jpeg' }));
  assert.equal(await pending, null);
  assert.equal(ui.canvas.removed, true);
  assert.equal(ui.requests.size, 0);
});

test('a pending capture cannot outlive a moment change, even after switching back', async () => {
  const ui = harness();
  const camera = mountIllustratedCamera(ui.container, { asset: { id: 'bonk' }, biome: 'canopy' });
  await ui.load();
  const callbacks = ui.holdEncoding();
  const pending = camera.takePhoto('habitat');
  camera.setMoment('play');
  camera.setMoment('habitat');
  callbacks[0](new Blob(['original scene'], { type: 'image/jpeg' }));
  assert.equal(await pending, null);
  camera.destroy();
});

test('illustrated capture rejects a frame that cannot be compressed below the album limit', async () => {
  const ui = harness({ reduced: true, encodedSize: 500 * 1024 + 1 });
  const camera = mountIllustratedCamera(ui.container, { asset: { id: 'bonk' }, biome: 'canopy' });
  await ui.load();
  assert.equal(await camera.takePhoto('habitat'), null);
  assert.ok(ui.photos.length > 1);
  assert.ok(ui.photos.every((photo) => photo.drawing === ui.photos[0].drawing));
  camera.destroy();
});

test('missing habitat plate never yields a fabricated photo', async () => {
  const ui = harness({ reduced: true });
  const camera = mountIllustratedCamera(ui.container, { asset: { id: 'bonk' }, biome: 'canopy' });
  ui.images.find((image) => image.src.includes('/plate.webp?')).onerror();
  await ui.load();
  assert.equal(camera.getState(), 'unavailable');
  assert.equal(await camera.takePhoto('habitat'), null);
  assert.equal(ui.photos.length, 0);
  camera.destroy();
});

test('a bundled catalogue portrait is preferred and an unreadable one degrades to its local art', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({
    bonk: { file: 'bonk.webp', key: 'catalogue', rev: '1b0a4a2dd07d1bbf', mode: 'walk' },
  }));
  await loadBundledPortraits();

  const packaged = harness({ reduced: true });
  const first = mountIllustratedCamera(packaged.container, { asset: { id: 'bonk' }, biome: 'canopy' });
  await packaged.load();
  assert.ok(packaged.drawing().some(([kind, source]) => kind === 'image' && source.startsWith('collector/portraits/bonk.webp')));
  first.destroy();

  const fallback = harness({ reduced: true });
  const second = mountIllustratedCamera(fallback.container, { asset: { id: 'bonk' }, biome: 'canopy' });
  fallback.images.find((image) => image.src.startsWith('collector/portraits/bonk.webp')).onerror();
  await fallback.load();
  assert.equal(second.getState(), 'preparing');
  await fallback.load();
  assert.equal(second.getState(), 'ready');
  assert.ok(fallback.drawing().some(([kind, source]) => kind === 'image' && source.startsWith('data:image/svg+xml') && source !== habitatSky('canopy')));
  second.destroy();
});

test('a still portrait stays planted while an optional strip walks, pauses, and turns', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({
    bonk: { file: 'bonk.webp', key: 'catalogue', rev: '1b0a4a2dd07d1bbf', mode: 'walk' },
  }));
  await loadBundledPortraits();
  const position = (ui) => ui.drawing().filter(([kind]) => kind === 'translate').at(-1);
  const scale = (ui) => ui.drawing().filter(([kind]) => kind === 'scale').at(-1);

  const still = harness();
  const stillCamera = mountIllustratedCamera(still.container, { asset: { id: 'no-strip' }, biome: 'canopy' });
  await still.load();
  still.frame(0);
  const planted = position(still);
  still.frame(100);
  assert.equal(position(still)[1], planted[1], 'unanimated art does not slide over its shadow');
  stillCamera.destroy();

  const walking = harness();
  const walkingCamera = mountIllustratedCamera(walking.container, { asset: { id: 'bonk' }, biome: 'canopy' });
  await walking.load();
  await walking.load();
  walking.frame(0);
  const departure = position(walking);
  assert.ok(walking.drawing().some(([kind, source]) => kind === 'image' && source.startsWith('collector/walks-hd/bonk.webp')));
  walking.frame(100);
  assert.ok(position(walking)[1] > departure[1], 'strip advances along its route');
  // Follow the full clearing to its first planted turn. Its length depends
  // on the perch and props of this particular plate.
  let previous = position(walking);
  let turned = false;
  for (let time = 200; time <= 4000; time += 100) {
    walking.frame(time);
    const current = position(walking);
    if (scale(walking)[1] === -1) {
      assert.deepEqual(current, previous, 'route holds position during its turn');
      assert.ok(current[1] > departure[1] + 10, 'uses the open floor');
      assert.notEqual(current[2], departure[2], 'follows the projected depth of the route');
      turned = true;
      break;
    }
    previous = current;
  }
  assert.ok(turned, 'turns at the end of the clearing');
  assert.equal(scale(walking)[1], -1, 'resident faces its next travel direction before returning');
  walkingCamera.setMoment('play');
  assert.ok(walking.drawing().some(([kind, source]) => kind === 'image' && source.startsWith('collector/portraits/bonk.webp')),
    'play retains the original still portrait');
  walkingCamera.setMoment('rest');
  assert.ok(walking.drawing().some(([kind, source]) => kind === 'image' && source.startsWith('collector/portraits/bonk.webp')),
    'rest retains the original still portrait');
  walkingCamera.destroy();

  const reduced = harness({ reduced: true });
  const reducedCamera = mountIllustratedCamera(reduced.container, { asset: { id: 'bonk' }, biome: 'canopy' });
  await reduced.load();
  await reduced.load();
  assert.ok(reduced.drawing().some(([kind, source]) => kind === 'image' && source.startsWith('collector/portraits/bonk.webp')),
    'reduced motion retains the high-resolution portrait');
  assert.ok(!reduced.drawing().some(([kind, source]) => kind === 'image' && source.startsWith('collector/walks')));
  reducedCamera.destroy();
});

test('the illustrated lens pans, pinches, wheels, controls the displayed crop, and can freeze it', async () => {
  const ui = harness({ reduced: true });
  const controls = { zoomIn: new EventTarget(), zoomOut: new EventTarget(), reset: new EventTarget() };
  const camera = mountIllustratedCamera(ui.container, { asset: { id: 'bonk' }, biome: 'canopy', controls });
  await ui.load();

  assert.equal(ui.container.dataset.illustrationState, 'ready');
  assert.equal(controls.zoomOut.disabled, true);
  send(controls.zoomIn, 'click');
  assert.equal(camera.getLens().zoom, Math.SQRT2);
  assert.equal(controls.reset.disabled, false);
  send(controls.reset, 'click');
  assert.equal(camera.getLens().zoom, 1);

  assert.equal(send(ui.canvas, 'wheel', { clientX: 220, clientY: 230, deltaY: -Math.log(2) / .002, deltaMode: 0 }), false);
  assert.equal(camera.getLens().zoom, 2);
  send(ui.canvas, 'pointerdown', { pointerId: 1, pointerType: 'touch', button: 0, clientX: 220, clientY: 230 });
  send(ui.canvas, 'pointerdown', { pointerId: 2, pointerType: 'touch', button: 0, clientX: 420, clientY: 230 });
  send(ui.document.defaultView, 'pointermove', { pointerId: 2, pointerType: 'touch', button: 0, clientX: 520, clientY: 230 });
  assert.equal(camera.getLens().zoom, 2.5, 'pinch clamps at the shared lens maximum');
  send(ui.document.defaultView, 'pointerup', { pointerId: 2 });
  const beforePan = camera.getLens().centre;
  send(ui.document.defaultView, 'pointermove', { pointerId: 1, pointerType: 'touch', button: 0, clientX: 260, clientY: 250 });
  assert.notDeepEqual(camera.getLens().centre, beforePan, 'remaining pinch finger keeps panning');
  send(ui.document.defaultView, 'pointerup', { pointerId: 1 });

  const frozen = camera.freezeFrame();
  assert.ok(frozen);
  assert.equal(frozen.width, ui.canvas.width);
  camera.setLens({ zoom: 2.5, centre: { x: .2, y: .8 } });
  assert.equal(camera.getState(), 'out-of-frame');
  assert.equal(ui.container.dataset.illustrationState, 'out-of-frame');
  assert.equal(await camera.takePhoto('habitat'), null);
  camera.resetLens();
  assert.equal(camera.getState(), 'ready');
  camera.destroy();
});

test('a close-up keeps animating while the whole creature cannot fit in a photo', async () => {
  const ui = harness();
  const camera = mountIllustratedCamera(ui.container, { asset: { id: 'bonk' }, biome: 'garden' });
  await ui.load();
  camera.setLens({ zoom: 2.5, centre: { x: .2, y: .8 } });
  assert.equal(camera.getState(), 'out-of-frame');
  const first = structuredClone(ui.drawing());
  ui.frame(0);
  ui.frame(100);
  assert.notDeepEqual(ui.drawing(), first);
  assert.equal(ui.requests.size, 1);
  camera.destroy();
});
