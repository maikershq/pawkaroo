import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mountParkAmbient } from '../collector/park-ambient.js';

function setup() {
  const page = Object.assign(new EventTarget(), { hidden: false });
  const preference = Object.assign(new EventTarget(), { matches: false });
  page.defaultView = { matchMedia: () => preference };
  const home = { ownerDocument: page, dataset: {} };
  const children = new Set();
  const layer = {
    get innerHTML() { return [...children].map(node => node.svg).join(''); },
    insertAdjacentHTML(where, svg) {
      assert.equal(where, 'beforeend');
      const node = { svg, remove: () => children.delete(node) };
      this.lastElementChild = node;
      children.add(node);
    },
    children,
  };
  const controller = mountParkAmbient(home, layer);
  return { page, preference, home, layer, controller };
}

const fit = { left: -20, right: 420, top: -50, bottom: 900 };

test('map motion follows visible Home, user pause and live motion preferences', () => {
  const { preference, home, layer, controller } = setup();
  assert.equal(layer.innerHTML, '');
  controller.setView(fit, true);
  const drawing = layer.innerHTML;
  assert.match(drawing, /park-river/);
  assert.match(drawing, /park-butterfly/);
  assert.equal(home.dataset.ambient, 'paused');
  controller.setView(fit, false);
  assert.equal(home.dataset.ambient, 'active');
  controller.setView(null);
  assert.equal(layer.innerHTML, '');
  assert.equal(home.dataset.ambient, 'paused');
  preference.matches = true;
  preference.dispatchEvent(new Event('change'));
  controller.setView(fit, false);
  assert.equal(home.dataset.ambient, 'paused');
  preference.matches = false;
  preference.dispatchEvent(new Event('change'));
  assert.equal(home.dataset.ambient, 'active');
  controller.setView(fit, true);
  assert.equal(home.dataset.ambient, 'paused');
  assert.equal(layer.innerHTML, drawing);
  const retained = layer.lastElementChild;
  controller.setView({ left: 260, right: 400, top: 500, bottom: 720 });
  assert.ok(layer.children.has(retained));
  controller.setView({ left: 120, right: 280, top: 280, bottom: 480 });
  assert.equal(layer.innerHTML, '');
  controller.setView({ left: -100, right: 100, top: 710, bottom: 755 });
  assert.equal(layer.innerHTML.match(/id="park-river-channel"/g).length, 1);
  assert.match(layer.innerHTML, /park-river--outer/);
  assert.doesNotMatch(layer.innerHTML, /park-butterfly/);
  controller.setView({ left: 810, right: 1110, top: 720, bottom: 900 });
  assert.match(layer.innerHTML, /park-river--outer/);
  assert.doesNotMatch(layer.innerHTML, /park-river-channel/);
  controller.setView({ left: 810, right: 1110, top: 900, bottom: 1190 });
  assert.equal(layer.innerHTML, '');
});

test('scenery sits behind interactive rooms in the same camera and has no hit targets', () => {
  const index = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(index, /class="park-terrain"[^>]*><\/g>\s*<rect id="park-ground-light"[^>]+pointer-events="none"\/>\s*<g id="park-traffic" aria-hidden="true" pointer-events="none"><\/g>\s*<g id="park-ambient" aria-hidden="true" pointer-events="none"><\/g>\s*<g id="habitats">/);
  const { layer, controller } = setup();
  controller.setView(fit);
  assert.doesNotMatch(layer.innerHTML, /<(a|button)\s|tabindex=/);
});
