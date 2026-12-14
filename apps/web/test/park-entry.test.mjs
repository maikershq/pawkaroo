import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mountParkEntry } from '../collector/park-entry.js';
import { mountGathering } from '../collector/entry-gathering.js';
import { mountGuestTags } from '../collector/entry-tags.js';

function setup(onConnect) {
  const document = { activeElement: null };
  class Element extends EventTarget {
    hidden = false;
    disabled = false;
    dataset = {};
    attributes = new Map();
    textContent = '';
    ownerDocument = document;
    setAttribute(key, value) { this.attributes.set(key, value); }
    focus() { document.activeElement = this; }
    click() { this.dispatchEvent(new Event('click')); }
  }
  const root = new Element();
  const splash = new Element(), connect = new Element(), button = new Element(), status = new Element();
  const elements = new Map([
    ['[data-entry-splash]', splash], ['[data-entry-connect]', connect],
    ['[data-connect-wallet]', button], ['[data-entry-status]', status],
  ]);
  root.querySelector = selector => elements.get(selector);
  const ui = mountParkEntry({ root, onConnect });
  return { ui, root, splash, connect, button, status, document };
}

const settle = () => new Promise(resolve => setImmediate(resolve));

const WELCOME_CAST = {
  scout: 'bonk', wader: 'solana', waddler: 'pudgy-penguins',
  grazer: 'grass', hopper: 'pancakeswap-token', watcher: 'kamino',
};

test('the roaming rig reprojects its feet on resize and keeps resting portraits grounded for reduced motion', () => {
  const values = () => ({
    setProperty(key, value) { this[key] = value; },
    removeProperty(key) { delete this[key]; },
  });
  const guests = Object.keys(WELCOME_CAST).map(role => Object.assign(new EventTarget(), {
    dataset: { guest: role, name: role, symbol: role }, style: values(),
    setAttribute() {},
    querySelector(selector) { return selector === '.entry-puppet' ? this.puppet : null; },
    puppet: {
      style: values(), classList: new Set(),
      strip: { style: values(), complete: true, naturalWidth: 576, naturalHeight: 144 },
      querySelector() { return this.strip; },
    },
  }));
  const reduced = new EventTarget();
  reduced.matches = false;
  const page = new EventTarget();
  page.hidden = false;
  let observer, rect = { left: 0, top: 0, width: 320, height: 500 };
  const backdrop = { getBoundingClientRect: () => ({ ...rect, height: rect.height * 1.4 }) };
  page.defaultView = {
    matchMedia() { return reduced; },
    getComputedStyle() { return { objectPosition: '50% 50%' }; },
    ResizeObserver: class { constructor(callback) { observer = callback; } observe() {} },
    requestAnimationFrame() { return 1; },
    cancelAnimationFrame() {},
  };
  const clock = { currentTime: 0, play() {}, pause() {} };
  const clearing = {
    ownerDocument: page,
    closest: () => page,
    parentElement: { querySelector: () => backdrop },
    style: values(),
    classList: { add() {}, toggle() {} },
    querySelector(selector) { return selector === '.entry-firefly-flight' ? { getAnimations: () => [clock] } : {}; },
    querySelectorAll() { return guests; },
    getBoundingClientRect() { return rect; },
  };
  const rig = mountGathering(clearing);
  rig.setVisible(true);
  const initial = guests[0].style.transform;
  const initialX = Number(/calc\((-?[\d.]+)px/.exec(initial)?.[1]);
  assert.ok(Number.isFinite(initialX), 'initial pose uses a measured clearing width');
  rect = { left: 0, top: 0, width: 640, height: 1000 };
  observer([{ contentRect: rect }]);
  const resizedX = Number(/calc\((-?[\d.]+)px/.exec(guests[0].style.transform)?.[1]);
  assert.ok(Math.abs(resizedX - initialX * 2) < .05, 'same crop at double size doubles the foot coordinate');
  assert.ok(guests.every(guest => guest.puppet.classList.has('has-steps')));
  const frames = new Set();
  for (let second = 0; second < 24; second += .25) {
    clock.currentTime = second * 1000;
    observer([{ contentRect: rect }]);
    frames.add(guests[0].puppet.strip.style.transform);
  }
  assert.equal(frames.size, 4, 'BONK advances all four frames on its route');
  reduced.matches = true;
  reduced.dispatchEvent(new Event('change'));
  for (const guest of guests) {
    assert.match(guest.style.transform, /translate\(/, 'static portrait stays on the painted ground');
    assert.equal(guest.puppet.strip.style.transform, undefined);
  }
});

test('restoring shows the splash until the wallet decision, with no minimum delay', () => {
  let calls = 0;
  const v = setup(() => { calls++; });
  assert.equal(v.splash.hidden, false);
  assert.equal(v.connect.hidden, true);
  v.button.click();
  assert.equal(calls, 0);
  v.ui.enter();
  assert.equal(v.root.hidden, true);
  v.ui.requireWallet();
  assert.equal(v.root.hidden, false);
  assert.equal(v.splash.hidden, true);
  assert.equal(v.connect.hidden, false);
  assert.equal(v.button.disabled, false);
});

test('one tap opens one wallet and parent owns admission', async () => {
  let finish, calls = 0;
  const v = setup(() => { calls++; return new Promise(resolve => { finish = resolve; }); });
  v.ui.requireWallet();
  v.button.click(); v.button.click();
  assert.equal(calls, 1);
  assert.equal(v.button.disabled, true);
  assert.equal(v.button.textContent, 'Waiting for wallet…');
  assert.match(v.status.textContent, /in your wallet/);
  finish({ address: 'test' });
  await settle();
  assert.equal(v.root.hidden, false);
  assert.equal(v.button.disabled, true);
  v.ui.enter();
  assert.equal(v.root.hidden, true);
});

test('cancel and unavailable wallets keep the park closed and allow immediate retry', async () => {
  let calls = 0;
  const v = setup(async () => {
    if (++calls === 1) throw Object.assign(new Error('Cancelled'), { code: 'WALLET_CANCELLED' });
    throw Object.assign(new Error('Install a compatible wallet and try again.'), { code: 'WALLET_UNAVAILABLE' });
  });
  v.ui.requireWallet();
  v.button.click();
  await settle();
  assert.equal(v.root.hidden, false);
  assert.equal(v.button.disabled, false);
  assert.equal(v.status.textContent, 'Connection cancelled. Try again.');
  v.button.click();
  await settle();
  assert.equal(calls, 2);
  assert.match(v.status.textContent, /install a compatible wallet/i);
});

test('an old wallet error cannot replace a restored or disconnected session', async () => {
  let reject;
  const v = setup(() => new Promise((_, no) => { reject = no; }));
  v.ui.requireWallet();
  v.button.click();
  v.ui.enter();
  v.ui.requireWallet('Wallet disconnected.');
  reject(new Error('Old failure'));
  await settle();
  assert.equal(v.status.textContent, 'Wallet disconnected.');
  assert.equal(v.button.disabled, false);
  v.ui.restoring();
  assert.equal(v.splash.hidden, false);
  assert.equal(v.connect.hidden, true);
});

test('the welcome scene presents the finance-first Connect roaming park and its accessible wallet action', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../collector/park-entry.css', import.meta.url), 'utf8');
  const start = html.indexOf('<section id="park-entry"');
  const end = html.indexOf('<div id="park-shell"');
  assert.ok(start >= 0 && end > start, 'entry scene is present before the park shell');
  const welcome = html.slice(start, end);
  assert.doesNotMatch(welcome, /class="entry-landscape"[^>]*aria-hidden="true"/);
  assert.match(welcome, /class="entry-brand"[^>]*>[\s\S]*?<img[^>]*src="wordmark\.svg"[^>]*alt="Pawkaroo"/);
  assert.doesNotMatch(welcome, /Your portfolio/i);
  assert.match(welcome, /<h1 class="entry-brand"/);
  assert.match(welcome, /<figcaption>CoinGecko × Solana<\/figcaption>/);
  assert.match(welcome, /src="collector\/coingecko-solana-cubes\.webp"/);
  const cubes = readFileSync(new URL('../collector/coingecko-solana-cubes.webp', import.meta.url));
  assert.equal(cubes.toString('ascii', 8, 12), 'WEBP');
  assert.match(welcome, /class="entry-action">\s*<p data-entry-status[^>]*><\/p>\s*<p class="entry-explainer">Tap a creature to see its token\.<\/p>\s*<button type="button" data-connect-wallet>/);
  assert.match(css, /\[data-entry-status\]:not\(:empty\) \+ \.entry-explainer\s*\{ display: none; \}/);
  const buttons = [...welcome.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)]
    .filter(([, attributes]) => !attributes.includes('data-guest='));
  assert.equal(buttons.length, 1, 'entry offers one connect action');
  assert.match(buttons[0][1], /data-connect-wallet(?:\s|=|$)/);
  assert.ok(/aria-label\s*=/.test(buttons[0][1]) || /\S/.test(buttons[0][2]), 'connect action has an accessible name');

  assert.doesNotMatch(welcome, /collector\/poster\//);
  for (const [role, id] of Object.entries(WELCOME_CAST)) {
    const guest = welcome.split(`data-guest="${role}"`)[1].split('</button>')[0];
    for (const directory of ['portraits', 'walks']) {
      const file = `collector/${directory}/${id}.webp`;
      assert.ok(guest.includes(`src="${file}"`), `${role} uses the canonical ${id} ${directory} render`);
      const manifest = JSON.parse(readFileSync(new URL(`../collector/${directory}/manifest.json`, import.meta.url)));
      const bytes = readFileSync(new URL(`../${file}`, import.meta.url));
      assert.equal(createHash('sha256').update(bytes).digest('hex').slice(0, 16), manifest[id].rev);
    }
  }
  assert.match(welcome, /class="entry-landscape"[^>]*>\s*<img class="entry-backdrop" src="collector\/lantern-clearing\.webp"/);
  const clearing = readFileSync(new URL('../collector/lantern-clearing.webp', import.meta.url));
  assert.equal(createHash('sha256').update(clearing).digest('hex'), '0869a714e8e07e885ddc81bacc45d25ac58ae0b29d4075250bbae17a3159551f');
  assert.match(css, /\.entry-firefly-flight\b/, 'park retains the firefly flight');
});

test('all six Connect buttons identify the same catalog assets as their artwork offline', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const catalog = JSON.parse(readFileSync(new URL('../../proxy/fixtures/imported.json', import.meta.url)));
  const guests = [...html.matchAll(/<button type="button" class="entry-guest" data-guest="([^"]+)" data-name="([^"]+)" data-symbol="([^"]+)"/g)];
  assert.equal(guests.length, 6);
  assert.deepEqual(new Set(guests.map(([, role]) => role)), new Set(Object.keys(WELCOME_CAST)));
  for (const [, role, name, symbol] of guests) {
    const asset = catalog.find(asset => asset.id === WELCOME_CAST[role]);
    assert.deepEqual({ name, symbol }, { name: asset.name, symbol: asset.symbol });
  }
  assert.match(html, /class="entry-clearing"[^>]*\binert\b/);
  assert.match(html, /class="entry-tag"[^>]*hidden/);
});

test('the interactive tag uses Pawkaroo colours and a local portrait in every motion mode', () => {
  const css = readFileSync(new URL('../collector/entry-gathering.css', import.meta.url), 'utf8');
  const tag = css.match(/\.entry-tag\s*\{([^}]+)\}/)[1];
  assert.match(tag, /background: var\(--cream\)/);
  assert.match(css, /\.entry-tag span\s*\{[^}]*var\(--cobalt\)/);
  assert.match(css, /\[aria-pressed="true"\]::before\s*\{[^}]*var\(--gold\)/);
  assert.match(css, /@media \(prefers-reduced-motion: no-preference\)\s*\{\s*\.entry-tag/);
});

test('one visitor at a time gets a moving tag, cleared on dismissal or wallet handoff', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const root = new EventTarget();
  const name = {}, ticker = {}, portrait = {};
  const tag = {
    hidden: true, offsetWidth: 130, offsetHeight: 34, classList: { toggle() {} },
    style: { setProperty(key, value) { this[key] = value; } },
    querySelector: key => key === 'strong' ? name : key === 'img' ? portrait : ticker,
  };
  const clearing = { closest: () => root, querySelector: () => tag };
  const actors = [['Solana', 'SOL'], ['Bonk', 'BONK']].map(([name, symbol]) => ({
    guest: Object.assign(new EventTarget(), {
      dataset: { name, symbol }, offsetWidth: 60,
      querySelector: () => ({ src: symbol + '.webp' }),
      setAttribute(key, value) { this[key] = value; },
    }),
    foot: { x: 40, y: 180, scale: .8 },
  }));
  const [sol, bonk] = actors.map(a => a.guest);
  const tags = mountGuestTags(clearing, actors);
  tags.resize({ width: 320, height: 340 });
  const tap = guest => guest.dispatchEvent(new Event('click'));
  tags.enable(false);
  tap(sol);
  assert.equal(tag.hidden, true);
  tags.enable(true);
  tap(sol);
  assert.equal(sol['aria-label'], 'Solana (SOL)');
  assert.equal(sol['aria-pressed'], 'true');
  assert.equal(tag.hidden, false);
  assert.equal(name.textContent, 'Solana');
  assert.equal(portrait.src, 'SOL.webp');
  assert.equal(ticker.textContent, 'SOL');
  const first = tag.style.transform;
  actors[0].foot.x = 280;
  tags.position();
  assert.notEqual(tag.style.transform, first);
  t.mock.timers.tick(2500);
  tap(bonk);
  t.mock.timers.tick(2000);
  assert.equal(sol['aria-pressed'], 'false');
  assert.equal(bonk['aria-pressed'], 'true');
  assert.equal(name.textContent, 'BONK');
  assert.equal(ticker.textContent, '');
  tap(bonk);
  assert.equal(tag.hidden, true);
  // The front visitor's enlarged touch area reaches the one behind it.
  actors[0].foot = { x: 250, y: 180, scale: .8 };
  actors[1].foot = { x: 260, y: 205, scale: .9 };
  bonk.dispatchEvent(Object.assign(new Event('click'), { detail: 1, clientX: 250, clientY: 162 }));
  assert.equal(sol['aria-pressed'], 'true');
  assert.equal(bonk['aria-pressed'], 'false');
  tags.dismiss();
  tap(sol);
  root.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape' }));
  assert.equal(tag.hidden, true);
  tap(sol);
  t.mock.timers.tick(4500);
  assert.equal(tag.hidden, true);
  tap(bonk);
  tags.enable(false);
  assert.equal(tag.hidden, true);
  assert.equal(clearing.inert, true);
  assert.equal(bonk['aria-pressed'], 'false');
});
