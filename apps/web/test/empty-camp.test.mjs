import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isEmptyCamp, mountEmptyCamp } from '../collector/empty-camp.js';

test('the campsite shares the normal controls row below the planting card', () => {
  const css = readFileSync(new URL('../collector/empty-camp.css', import.meta.url), 'utf8');
  assert.doesNotMatch(css, /\.park-camera-controls/);
});

test('only a complete empty wallet earns the campground', () => {
  const snapshot = { owner: 'one', nativeSol: false, mints: [], stakingStatus: 'complete' };
  assert.equal(isEmptyCamp(null), false);
  assert.equal(isEmptyCamp(snapshot), true);
  assert.equal(isEmptyCamp({ ...snapshot, stakingStatus: 'unavailable' }), false);
  assert.equal(isEmptyCamp({ ...snapshot, stakingStatus: undefined }), false);
  assert.equal(isEmptyCamp({ ...snapshot, nativeSol: true }), false);
  assert.equal(isEmptyCamp({ ...snapshot, mints: ['SKR'] }), false);
  assert.equal(isEmptyCamp({ ...snapshot, zeroMints: ['mint'] }), true);
  assert.equal(isEmptyCamp({ ...snapshot, unverifiedMints: ['mint'] }), false);
});

test('planting survives redraws and reloads, stays with the wallet, and leaves room count alone', () => {
  const storage = new Map();
  const store = { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) };
  function mount() {
    const button = new EventTarget();
    const card = {}, garden = {}, message = {};
    const landscape = { value: false, setCamp(value) { this.value = value; } };
    const camp = mountEmptyCamp({ card, garden, message, button, landscape, store });
    return { camp, button, card, garden, message, landscape };
  }
  const { camp, button, card, garden, landscape } = mount();
  camp.show('one', true);
  assert.equal(landscape.value, true);
  button.dispatchEvent(new Event('click'));
  camp.show('one', true);
  assert.match(garden.innerHTML, /camp-bloom/);
  const reopened = mount();
  reopened.camp.show('one', true);
  assert.equal(reopened.garden.innerHTML, garden.innerHTML);
  camp.show('two', true);
  assert.equal(garden.innerHTML, '');
  camp.show('two', false);
  assert.equal(card.hidden, true);
  assert.equal(landscape.value, false);
  button.dispatchEvent(new Event('click'));
  assert.equal(garden.innerHTML, '');
});
