import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mountAssetTurn } from '../collector/asset-turn.js';

function node() {
  const element = new EventTarget();
  const classes = new Set();
  const properties = new Map();
  return Object.assign(element, {
    classList: {
      add: (...keys) => keys.forEach(key => classes.add(key)),
      remove: (...keys) => keys.forEach(key => classes.delete(key)),
      contains: key => classes.has(key),
    },
    style: {
      setProperty: (key, value) => properties.set(key, value),
      getPropertyValue: key => properties.get(key),
      removeProperty: key => properties.delete(key),
    },
    querySelector: () => null,
    contains: target => element === target,
  });
}

function setup(preview) {
  const root = node();
  const surface = node();
  const stage = node();
  const view = node();
  const motion = Object.assign(node(), { matches: false });
  const selection = { isCollapsed: true };
  const turns = [];
  const transitions = [];
  Object.assign(view, { matchMedia: () => motion, getSelection: () => selection, innerWidth: 400, scrollY: 83 });
  surface.append = child => {
    surface.peer = child;
    child.remove = () => { if (child === surface.peer) surface.peer = null; };
  };
  const document = stage.ownerDocument = surface.ownerDocument = {
    defaultView: view, documentElement: root,
    startViewTransition(update) {
      const { promise, resolve } = Promise.withResolvers();
      const effect = { ready: Promise.resolve(), finished: promise, update, skipTransition: resolve };
      transitions.push(effect);
      return effect;
    },
  };
  const turn = mountAssetTurn({
    surface, stage, preview, onTurn: ({ direction }) => { turns.push(direction); return true; },
  });
  const send = (type, x, y = 100, props = {}, dest = surface) => {
    const event = new Event(type, { cancelable: true });
    for (const [key, value] of Object.entries({
      isPrimary: true, pointerType: 'touch', pointerId: 1, clientX: x, clientY: y, ...props,
    })) Object.defineProperty(event, key, { value });
    dest.dispatchEvent(event);
    return event;
  };
  const swipe = (target, dx = -125) => {
    send('pointerdown', 210, 100, { target });
    send('pointermove', 210 + dx / 2);
    send('pointerup', 210 + dx);
  };
  return { root, surface, stage, view, document, motion, selection, turns, transitions, turn, send, swipe };
}

test('the whole screen follows a drag, snaps back below threshold and pages in both directions', () => {
  const { surface, send, swipe, turns } = setup();
  send('pointerdown', 220);
  send('pointermove', 190);
  assert.match(surface.style.getPropertyValue('--asset-drag'), /^-/);
  send('pointerup', 190);
  assert.equal(surface.style.getPropertyValue('--asset-drag'), undefined);
  assert.deepEqual(turns, []);
  swipe(surface);
  swipe(surface, 102);
  assert.deepEqual(turns, ['next', 'prev']);
});

test('swiping a button never fires its action, ordinary taps and keyboard clicks still work', () => {
  const { send, swipe, turns } = setup();
  const button = { closest: selector => selector.includes('button') ? button : null };
  swipe(button);
  assert.deepEqual(turns, ['next']);
  assert.ok(send('click', 85, 100, { detail: 1 }).defaultPrevented);
  send('pointerdown', 95, 100, { target: button });
  send('pointerup', 95);
  assert.equal(send('click', 95, 100, { detail: 1 }).defaultPrevented, false);
  assert.equal(send('click', 95, 100, { detail: 0 }).defaultPrevented, false);
  send('pointerdown', 110, 100, { target: button });
  send('pointerup', 98);
  assert.equal(send('click', 98, 100, { detail: 1 }).defaultPrevented, false);
  swipe({ closest: () => ({}) });
  assert.deepEqual(turns, ['next']);
});

test('the adjacent page stays exactly one width away, even on reversal and through release', async () => {
  const { surface, send, turn, transitions } = setup(async direction => Object.assign(node(), { direction }));
  send('pointerdown', 210);
  send('pointermove', 30);
  await Promise.resolve();
  assert.equal(surface.style.getPropertyValue('--asset-drag'), '-180px');
  assert.equal(surface.peer.direction, 'next');
  assert.equal(surface.peer.style.getPropertyValue('--asset-side'), '100%');
  send('pointermove', 350);
  await Promise.resolve();
  assert.equal(surface.style.getPropertyValue('--asset-drag'), '140px');
  assert.equal(surface.peer.direction, 'prev');
  assert.equal(surface.peer.style.getPropertyValue('--asset-side'), '-100%');
  send('pointerup', 360);
  turn.slide('prev', () => {});
  assert.equal(surface.peer.direction, 'prev');
  transitions[0].update();
  assert.equal(surface.peer, null);
});

test('a late preview cannot replace the other side or come back after cancellation', async () => {
  const first = Promise.withResolvers();
  const second = node();
  const { surface, send, turn } = setup(direction => direction === 'next' ? first.promise : Promise.resolve(second));
  send('pointerdown', 160);
  send('pointermove', 60);
  send('pointermove', 240);
  first.resolve(node());
  await Promise.resolve();
  assert.equal(surface.peer, second);
  turn.cancel();
  assert.equal(surface.peer, null);
  send('pointerdown', 160);
  send('pointermove', 60);
  send('pointercancel', 60);
  await Promise.resolve();
  assert.equal(surface.peer, null);
});

test('a late preview cannot uncover the viewport before it can move with the finger', async () => {
  const ready = Promise.withResolvers();
  const { surface, send, turn } = setup(() => ready.promise);
  send('pointerdown', 320);
  send('pointermove', 150);
  assert.equal(surface.style.getPropertyValue('--asset-drag'), undefined);
  ready.resolve(node());
  await Promise.resolve();
  assert.equal(surface.style.getPropertyValue('--asset-drag'), '-170px');
  turn.cancel();
});

test('arrows slide a prepared neighbour and keep it through the first live frame', async () => {
  const { surface, turn, transitions } = setup();
  const page = node();
  const reveal = Promise.withResolvers();
  const anim = { cancel() {} };
  surface.animate = (frames, timing) => Object.assign(anim, { frames, timing });
  let fade;
  page.animate = () => fade = { cancel() {} };
  turn.slide('next', () => reveal.promise, page);
  assert.equal(transitions.length, 0);
  assert.equal(surface.peer, page);
  anim.onfinish();
  assert.equal(surface.peer, page);
  assert.ok(page.classList.contains('asset-cover'));
  reveal.resolve();
  await Promise.resolve();
  assert.ok(fade);
  fade.onfinish();
  assert.equal(surface.peer, null);
});

test('mobile content can double innerWidth during a drag without changing its landing edge', () => {
  const { surface, root, view, send, turn } = setup(() => node());
  root.clientWidth = 392;
  view.innerWidth = 392;
  let destination;
  surface.animate = frames => {
    destination = frames.at(-1).transform;
    return { cancel() {} };
  };
  send('pointerdown', 320);
  send('pointermove', 290);
  // Mobile Chromium includes the offscreen neighbour in window.innerWidth.
  view.innerWidth = 754;
  send('pointerup', 82);
  turn.slide('next', () => {});
  assert.equal(destination, 'translate3d(-392px, 0, 0)');
});

test('a flick carries both pages to the edge faster than a slow drag, with no snapshot or second commit', async () => {
  async function release(elapsed) {
    const { surface, send, turn, transitions } = setup(async () => node());
    const effect = { cancel() {} };
    surface.animate = (frames, timing) => Object.assign(effect, { frames, timing });
    send('pointerdown', 280, 100, { timeStamp: 0 });
    send('pointermove', 150, 100, { timeStamp: elapsed / 2 });
    await Promise.resolve();
    send('pointerup', 90, 100, { timeStamp: elapsed });
    let commits = 0;
    turn.slide('next', () => commits++);
    assert.equal(transitions.length, 0);
    assert.equal(commits, 0);
    assert.ok(surface.peer);
    assert.match(effect.frames[0].transform, /-190px/);
    assert.match(effect.frames[1].transform, /-400px/);
    effect.onfinish();
    effect.onfinish();
    assert.equal(commits, 1);
    assert.equal(surface.peer, null);
    return effect.timing.duration;
  }
  const slow = await release(390);
  const fast = await release(70);
  assert.ok(fast >= 90 && fast < slow && slow <= 250);
});

test('normal stage swipes page, enlarged scenes keep their own pan and camera sessions stay put', () => {
  const { stage, surface, swipe, turns } = setup();
  swipe(stage);
  stage.classList.add('zoomed');
  swipe(stage);
  swipe(surface);
  stage.classList.remove('zoomed');
  stage.querySelector = selector => selector.includes('data-pannable') ? {} : null;
  swipe(stage);
  surface.querySelector = () => ({});
  swipe(surface);
  assert.deepEqual(turns, ['next', 'next']);
});

test('vertical scroll, selection, hold, multi-touch and cancelled gestures never turn', () => {
  const { stage, surface, view, selection, swipe, turns, send } = setup();
  const start = () => send('pointerdown', 225, 100, { target: stage, timeStamp: 42 });
  const end = () => send('pointerup', 50, 100, { timeStamp: 670 });
  start(); send('pointermove', 220, 150); end();
  start(); send('pointermove', 150, 110, { timeStamp: 590 }); end();
  start(); send('pointermove', 180);
  send('pointerdown', 185, 140, { isPrimary: false, pointerId: 2 }, view); end();
  for (const type of ['pointercancel', 'lostpointercapture']) {
    start(); send('pointermove', 190); send(type, 180); end();
    assert.equal(surface.style.getPropertyValue('--asset-drag'), undefined);
  }
  selection.isCollapsed = false;
  swipe(surface);
  assert.deepEqual(turns, []);
});

test('a later turn or Back cancels a queued transition before it can commit an old page', async () => {
  const { turn, transitions, root } = setup();
  const visits = [];
  turn.slide('next', () => visits.push('a'));
  turn.slide('prev', () => visits.push('b'));
  transitions[0].update();
  transitions[1].update();
  assert.deepEqual(visits, ['b']);
  assert.ok(root.classList.contains('asset-prev'));
  turn.slide('next', () => visits.push('c'));
  turn.cancel();
  transitions[2].update();
  await Promise.resolve();
  assert.deepEqual(visits, ['b']);
  assert.ok(!root.classList.contains('asset-next'));
});

test('a fresh drag settles the previous turn exactly once before tracking the new finger', () => {
  const { surface, send, turn, turns, transitions, motion } = setup();
  const visits = [];
  turn.slide('next', () => visits.push('a'));
  send('pointerdown', 80);
  assert.deepEqual(visits, ['a']);
  transitions[0].update();
  send('pointermove', 205);
  assert.equal(surface.style.getPropertyValue('--asset-drag'), '125px');
  send('pointerup', 260);
  assert.deepEqual(turns, ['prev']);
  turn.slide('prev', () => visits.push('b'));
  motion.matches = true;
  motion.dispatchEvent(new Event('change'));
  assert.deepEqual(visits, ['a', 'b']);
  transitions[1].update();
  assert.deepEqual(visits, ['a', 'b']);
});

test('a second finger stroke on the moving neighbour survives its replacement', async () => {
  const { surface, send, turn, turns } = setup(async () => node());
  surface.animate = () => ({ cancel() {} });
  let captured;
  surface.setPointerCapture = id => { captured = id; };
  send('pointerdown', 320);
  send('pointermove', 70);
  await Promise.resolve();
  send('pointerup', 45);
  turn.slide('next', () => {});
  send('pointerdown', 300, 100, { target: surface.peer, pointerId: 2 });
  assert.equal(captured, 2);
  send('pointerup', 10, 100, { pointerId: 2 });
  assert.deepEqual(turns, ['next', 'next']);
});

test('reduced motion is immediate, and older WebViews still page without native transitions', () => {
  const { document, surface, send, motion, turn, transitions } = setup();
  const visits = [];
  motion.matches = true;
  send('pointerdown', 190); send('pointermove', 60);
  assert.equal(surface.style.getPropertyValue('--asset-drag'), undefined);
  turn.slide('prev', () => visits.push(1));
  assert.equal(transitions.length, 0);
  motion.matches = false;
  delete document.startViewTransition;
  turn.slide('next', () => visits.push(2));
  assert.deepEqual(visits, [1, 2]);
});
