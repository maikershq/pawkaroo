import test from 'node:test';
import assert from 'node:assert/strict';
import { mountFieldCamera, photoSubjectKey } from '../collector/field-camera-ui.js';
import { PHOTO_MAX_BYTES } from '../collector/photo-book.js';
import { parseRoute } from '../collector/routes.js';

class Control extends EventTarget {
  dataset = {};
  attributes = new Map();
  setAttribute(name, value) { this.attributes.set(name, value); }
  removeAttribute(name) { this.attributes.delete(name); }
  click() { this.dispatchEvent(new Event('click')); }
}

const jpeg = new Blob(['frame'], { type: 'image/jpeg' });
const flush = () => new Promise(resolve => setImmediate(resolve));
function fixture({ forSubject = async () => [], save = async () => ({ status: 'saved' }), take = async () => jpeg } = {}) {
  const elements = new Map();
  const byId = id => {
    if (!elements.has(id)) elements.set(id, new Control());
    return elements.get(id);
  };
  const buttons = ['habitat','play','rest'].map(moment => Object.assign(new Control(), { dataset: { moment } }));
  const overlays = new Set();
  byId('art').closest = selector => {
    assert.equal(selector, '.hero');
    return { append: overlay => overlays.add(overlay) };
  };
  const root = Object.assign(new Control(), {
    ownerDocument: Object.assign(new EventTarget(), {
      createElement: () => Object.assign(new Control(), { remove() { overlays.delete(this); } }),
    }),
    querySelector: id => byId(id.slice(1)),
    querySelectorAll: () => buttons, closest: () => byId('exhibit'),
  });
  let owner = 'preview:park';
  const camera = mountFieldCamera({ root, illustration: byId('art'), book: { forSubject, save }, profile: () => owner });
  camera.setSubject({ key: 'native:solana', asset: { id: 'solana', name: 'Solana' }, biome: 'quarry',
    renderer: { setPhotoStudy: () => true, getPhotoStudyState: () => 'ready', clearPhotoStudy() {}, takeStudyPhoto: take } });
  return { elements: byId, buttons, camera, overlays, changeOwner: next => { owner = next; } };
}

test('photo slots separate exact mints, catalogue-only creatures, native and wrapped SOL', () => {
  const wrapped = 'So11111111111111111111111111111111111111112';
  assert.equal(photoSubjectKey({ id: 'solana', symbol: 'SOL' }), 'native:solana');
  assert.equal(photoSubjectKey({ id: 'wrapped-solana', symbol: 'SOL' }), 'mint:' + wrapped);
  assert.notEqual(photoSubjectKey({ id: 'bonk', symbol: 'DUP' }), photoSubjectKey({ id: 'usd-coin', symbol: 'DUP' }));
  assert.equal(photoSubjectKey({ id: 'pocket-fox' }), 'catalogue:pocket-fox');
  assert.deepEqual(parseRoute('#/home/photos'), { name: 'home', biome: null, photos: true });
});

test('scope change while encoding cannot write a frame to either profile', async () => {
  let finish;
  let writes = 0;
  const ui = fixture({ take: () => new Promise(resolve => { finish = resolve; }), save: () => { writes++; } });
  ui.elements('photo-open').click();
  await flush();
  ui.elements('photo-shutter').click();
  ui.changeOwner('wallet:park');
  finish(jpeg);
  await flush();
  assert.equal(writes, 0);
  assert.equal(ui.overlays.size, 0);
  ui.camera.setSubject(null);
});

test('exposure stays outside the JPEG, coalesces rapid shots and clears on close', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const saved = [];
  const ui = fixture({ save: async (_, { blob }) => { saved.push(blob); return { status: 'saved' }; } });
  ui.elements('photo-open').click();
  await flush();
  ui.elements('photo-shutter').click();
  assert.equal(ui.overlays.size, 0, 'wait for encoding');
  await flush();
  const [first] = ui.overlays;
  assert.equal(first?.className, 'photo-flash');
  assert.equal(first.attributes.get('aria-hidden'), 'true');
  ui.elements('photo-shutter').click();
  await flush();
  assert.equal(ui.overlays.size, 1);
  assert.ok(ui.overlays.has(first));
  t.mock.timers.tick(500);
  assert.equal(ui.overlays.size, 0);
  ui.elements('photo-shutter').click();
  await flush();
  assert.equal(ui.overlays.size, 1, 'replace flashes again');
  assert.equal(saved.length, 3);
  assert.ok(saved.every(blob => blob === jpeg));
  ui.elements('photo-open').click();
  assert.equal(ui.overlays.size, 0);
});

test('missing, empty, oversized or non-JPEG captures never flash or save', async () => {
  const frames = [
    null, new Blob([], { type: 'image/jpeg' }), new Blob(['frame'], { type: 'image/png' }),
    new Blob([new Uint8Array(PHOTO_MAX_BYTES + 1)], { type: 'image/jpeg' }),
  ];
  let writes = 0;
  const ui = fixture({ take: async () => frames.shift(), save: async () => { writes++; } });
  ui.elements('photo-open').click();
  await flush();
  const count = frames.length;
  for (let shot = 0; shot < count; shot++) {
    ui.elements('photo-shutter').click();
    await flush();
    assert.equal(ui.overlays.size, 0);
  }
  assert.equal(frames.length, 0);
  assert.equal(writes, 0);
  ui.camera.setSubject(null);
});

test('concurrent first shot is kept until the keeper explicitly replaces it', async () => {
  const writes = [];
  const ui = fixture({ save: async (owner, record, opts) => {
    writes.push({ owner, key: record.key, moment: record.moment, replace: opts.replace });
    return { status: writes.length === 1 ? 'duplicate' : 'saved' };
  } });
  ui.elements('photo-open').click();
  await flush();
  ui.buttons[1].click();
  ui.elements('photo-shutter').click();
  await flush();
  assert.equal(ui.elements('photo-shutter').textContent, 'Replace photo');
  ui.elements('photo-shutter').click();
  await flush();
  assert.deepEqual(writes.map(x=>x.replace), [false,true]);
  assert.ok(writes.every(x=>x.owner === 'preview:park' && x.key === 'native:solana' && x.moment === 'play'));
  assert.equal(ui.elements('photo-count').textContent, '1 of 3 moments');
  ui.camera.setSubject(null);
});

test('album read failure keeps shutter closed and offers retry', async () => {
  const ui = fixture({ forSubject: async () => { throw Error('Storage unavailable.'); } });
  ui.elements('photo-open').click();
  await flush();
  assert.equal(ui.elements('photo-shutter').disabled, true);
  ui.elements('photo-shutter').click();
  await flush();
  assert.equal(ui.overlays.size, 0);
  assert.match(ui.elements('photo-status').textContent, /Storage unavailable.*retry/i);
  ui.camera.setSubject(null);
});

test('field camera shares the default illustrated habitat and releases it on navigation', async () => {
  const ui = fixture({ save: async () => ({ status: 'saved' }) });
  let moment = 'habitat';
  let captures = 0;
  let destroyed = false;
  const frame = {};
  ui.camera.setSubject({ asset: { id: 'bonk', name: 'Bonk' }, key: 'catalogue:bonk', biome: 'garden',
    illustratedView: {
      getState: () => 'ready',
      setMoment(next) { moment = next; },
      async takePhoto(next) { assert.equal(next, moment); captures++; return jpeg; },
      freezeFrame: () => frame,
      destroy() { destroyed = true; },
    },
  });
  assert.equal(ui.camera.freezeFrame(), frame);
  ui.elements('photo-open').click();
  await flush();
  ui.buttons[1].click();
  assert.equal(moment, 'play');
  ui.elements('photo-shutter').click();
  await flush();
  assert.equal(captures, 1);
  assert.equal(ui.overlays.size, 1);
  ui.elements('photo-open').click();
  assert.equal(moment, 'habitat');
  assert.equal(destroyed, false);
  ui.camera.setSubject(null);
  assert.equal(destroyed, true);
  assert.equal(ui.camera.freezeFrame(), null);
});
