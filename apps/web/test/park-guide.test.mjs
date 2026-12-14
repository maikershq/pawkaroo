import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mountParkGuide } from '../collector/park-guide.js';
import { parseRoute } from '../collector/routes.js';

function setup(saved = new Map(), hidden = false) {
  const page = Object.assign(new EventTarget(), { hidden });
  const button = () => Object.assign(new EventTarget(), { focus() { page.activeElement = this; } });
  const trigger = button(), dismiss = button(), closeButton = button();
  const intro = { hidden: true }, nextStep = {}, guideContext = {};
  const dialog = Object.assign(new EventTarget(), {
    open: false, ownerDocument: page,
    showModal() { this.open = true; }, close() { this.open = false; },
  });
  let closes = 0;
  const store = { getItem: key => saved.get(key), setItem: (key, value) => saved.set(key, value) };
  const controller = mountParkGuide({ store, trigger, dismiss, closeButton, intro, nextStep, guideContext,
    dialog, onRequestClose: () => { closes++; } });
  const visit = (extra = {}) => controller.show({ connected: true, hasResidents: true, empty: false, open: false, ...extra });
  return { visit, controller, page, intro, dialog, dismiss, closeButton, trigger, nextStep, guideContext, closes: () => closes };
}

test('welcome appears on first visible Home only, without requiring any action', () => {
  const saved = new Map();
  setup(saved).controller.leave();
  const a = setup(saved, true);
  a.visit();
  assert.equal(a.intro.hidden, true);
  assert.equal(saved.size, 0);
  a.page.hidden = false;
  a.page.dispatchEvent(new Event('visibilitychange'));
  assert.equal(a.intro.hidden, false);
  assert.equal(a.page.activeElement, undefined);
  assert.equal(a.dialog.open, false);
  a.visit({ connected: false });
  assert.equal(a.intro.hidden, false);
  assert.match(a.nextStep.textContent, /preview/i);
  a.controller.leave();
  a.visit();
  assert.equal(a.intro.hidden, true);
  const reopened = setup(saved);
  reopened.visit();
  assert.equal(reopened.intro.hidden, true);
});

test('one dismissal persists across wallets and the guide stays available on request', () => {
  const a = setup();
  a.visit();
  a.dismiss.focus();
  a.dismiss.dispatchEvent(new Event('click'));
  a.visit({ connected: false });
  assert.equal(a.intro.hidden, true);
  assert.equal(a.page.activeElement, a.trigger);
  a.visit({ open: true });
  assert.equal(a.dialog.open, true);
  a.closeButton.dispatchEvent(new Event('click'));
  const cancel = new Event('cancel', { cancelable: true });
  a.dialog.dispatchEvent(cancel);
  assert.equal(cancel.defaultPrevented, true);
  assert.equal(a.closes(), 2);
  a.visit();
  assert.equal(a.dialog.open, false);
  assert.equal(a.intro.hidden, true);
  a.visit({ open: true });
  a.controller.leave();
  assert.equal(a.dialog.open, false);
});

test('empty camp and unread holdings give usable guidance, even with storage blocked', () => {
  const unavailable = { get() { throw Error('unavailable'); }, set() { throw Error('unavailable'); } };
  const a = setup(unavailable);
  a.visit({ hasResidents: false, empty: true });
  assert.match(a.nextStep.textContent, /seed/i);
  a.visit({ hasResidents: false, empty: false });
  assert.match(a.nextStep.textContent, /Wildlife/);
  assert.doesNotMatch(a.nextStep.textContent, /empty/i);
  a.controller.leave();
  a.visit();
  assert.equal(a.intro.hidden, true);
});

test('opening the guide directly uses Home history, bypasses the welcome and labels the entry', () => {
  const a = setup();
  a.visit({ open: true });
  assert.equal(a.dialog.open, true);
  assert.equal(a.intro.hidden, true);
  a.visit();
  assert.equal(a.intro.hidden, true);
  assert.equal(parseRoute('#/home/guide').guide, true);
  assert.deepEqual(parseRoute('#/home'), { name: 'home', biome: null });
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const menuStart = html.search(/<dialog[^>]*id="park-menu"/);
  assert.notEqual(menuStart, -1, 'Home has one native menu dialog');
  const menuEnd = html.indexOf('</dialog>', menuStart);
  const menu = html.slice(menuStart, menuEnd);
  assert.match(menu, /id="park-guide-key"[^>]*href="#\/home\/guide"[^>]*aria-haspopup="dialog"/, 'Guide opens from the park menu');
  assert.match(html, /<dialog[^>]+id="park-guide"[^>]+aria-labelledby="park-guide-title"/, 'Guide keeps its own dialog');
  const guideStart = html.search(/<dialog[^>]*id="park-guide"/);
  const guideEnd = html.indexOf('</dialog>', guideStart);
  assert.match(html.slice(guideStart, guideEnd), /id="park-sub"[^>]*href="#\/settings"/, 'Guide retains wallet settings');
});
