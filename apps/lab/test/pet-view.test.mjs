import assert from 'node:assert/strict';
import { test } from 'node:test';

import { clampView, dragPans, panTo, screenToPlate, viewShift, ZOOM, zoomTo } from '../pet-view.js';

const close = (a, b, eps = 1e-9) => Math.abs(a - b) < eps;
const same = (a, b) => close(a.x, b.x) && close(a.y, b.y);
const sameUv = (a, b) => close(a.u, b.u) && close(a.v, b.v);

// Owner, 2026-12-11: "User should be able to zoom on the habitat/character."
// The window is the plate, so the zoom has limits that come from the plate.
test('the whole plate at 1x, and never more than the plate allows', () => {
  const whole = clampView({});
  assert.equal(whole.zoom, 1);
  assert.ok(same(whole.centre, { x: 0.5, y: 0.5 }), 'at 1x the window is the plate');
  assert.equal(clampView({ zoom: 0.2 }).zoom, ZOOM.min, 'never smaller than the plate');
  assert.equal(clampView({ zoom: 9 }).zoom, ZOOM.max, 'and not so far that it is one pixel');
});

test('a zoomed window stays inside the plate', () => {
  const edge = clampView({ zoom: 2, centre: { x: 0, y: 1 } });
  assert.ok(edge.centre.x >= 0.25 - 1e-9 && edge.centre.y <= 0.75 + 1e-9, JSON.stringify(edge.centre));
  assert.ok(same(clampView({ zoom: 2.5, centre: { x: 0.5, y: 0.5 } }).centre, { x: 0.5, y: 0.5 }), 'the middle survives');
});

test('a pinch keeps the plate point under the fingers under the fingers', () => {
  const start = clampView({ zoom: 1 });
  const anchor = { x: 0.2, y: 0.8 };
  const before = screenToPlate({ view: start, u: anchor.x, v: anchor.y });
  const zoomed = zoomTo({ view: start, zoom: 2, anchor });
  const after = screenToPlate({ view: zoomed, u: anchor.x, v: anchor.y });
  assert.equal(zoomed.zoom, 2);
  assert.ok(close(zoomed.centre.y, 0.35), 'lower screen points have lower texture coordinates');
  assert.ok(sameUv(before, after), `anchor moved from ${JSON.stringify(before)} to ${JSON.stringify(after)}`);
});

test('a moving pinch carries the original plate point to its new midpoint', () => {
  const view = clampView({ zoom: 1.5, centre: { x: 0.55, y: 0.6 } });
  const origin = { x: 0.46, y: 0.53 };
  const anchor = { x: 0.62, y: 0.69 };
  const zoomed = zoomTo({ view, zoom: 2, origin, anchor });
  assert.ok(sameUv(
    screenToPlate({ view, u: origin.x, v: origin.y }),
    screenToPlate({ view: zoomed, u: anchor.x, v: anchor.y }),
  ));
});

test('zooming back out returns to the whole plate', () => {
  const zoomed = zoomTo({ view: clampView({}), zoom: 2.5, anchor: { x: 0.1, y: 0.1 } });
  const back = zoomTo({ view: zoomed, zoom: 1, anchor: { x: 0.1, y: 0.1 } });
  assert.equal(back.zoom, 1);
  assert.ok(same(back.centre, { x: 0.5, y: 0.5 }), JSON.stringify(back.centre));
});

test('a drag moves the window the way the plate moves under the finger', () => {
  const zoomed = clampView({ zoom: 2, centre: { x: 0.5, y: 0.5 } });
  const dragged = panTo({ view: zoomed, dx: 0.1, dy: 0 });
  assert.ok(dragged.centre.x < zoomed.centre.x, 'dragging right looks left');
  assert.ok(close(dragged.centre.x, 0.45), `expected 0.45, got ${dragged.centre.x}`);
  // Both axes share one convention: the window's y is measured down the screen,
  // like the touch that moves it. Written the other way round, a downward drag
  // pulled the plate upwards (owner, 2026-12-11: "drag is inverted vertically!").
  const down = panTo({ view: zoomed, dx: 0, dy: 0.1 });
  assert.ok(down.centre.y > zoomed.centre.y, 'dragging down walks the window down the plate');
  assert.ok(close(down.centre.y, 0.55), `expected 0.55, got ${down.centre.y}`);
  assert.ok(same(panTo({ view: clampView({}), dx: 0.4 }).centre, { x: 0.5, y: 0.5 }), 'nothing to drag at 1x');
});

test('the camera shift is the window centre against the plate, in world units', () => {
  assert.deepEqual(viewShift({ centre: { x: 0.5, y: 0.5 }, orthoScale: 6 }), { x: 0, y: 0 });
  const shifted = viewShift({ centre: { x: 0.75, y: 0.25 }, orthoScale: 6 });
  assert.ok(close(shifted.x, 1.5) && close(shifted.y, -1.5), JSON.stringify(shifted));
});

test('rubbish input cannot break the window', () => {
  for (const bad of [undefined, null, {}, { zoom: NaN, centre: null }, { zoom: Infinity, centre: { x: 'a', y: undefined } }]) {
    const view = clampView(bad ?? {});
    assert.ok(Number.isFinite(view.zoom) && Number.isFinite(view.centre.x) && Number.isFinite(view.centre.y), JSON.stringify(bad));
  }
  const junk = screenToPlate({ view: { zoom: NaN, centre: NaN }, u: NaN, v: undefined });
  assert.ok(Number.isFinite(junk.u) && Number.isFinite(junk.v), JSON.stringify(junk));
});

// Owner, 2026-12-11: "user should be able to drag too, also prevent swipe when
// user drags!" A drag means two things depending on the window: at 1x there is
// nothing to move, so it is the page turn; zoomed in, it moves the window and
// must never also turn the page.
test('a drag pans only when the window has somewhere to go', () => {
  assert.equal(dragPans({ zoom: 1, dx: 120, dy: 0 }), false, 'at 1x a drag is the page turn');
  assert.equal(dragPans({ zoom: 1.6, dx: 12, dy: 0 }), true, 'zoomed in a drag moves the window');
  assert.equal(dragPans({ zoom: 1.6, dx: 0, dy: -12 }), true, 'both axes pan');
});

test('a finger that has barely moved is still deciding', () => {
  assert.equal(dragPans({ zoom: 2, dx: 2, dy: 2 }), false, 'a tap with jitter is not a pan');
  assert.equal(dragPans({ zoom: 2, dx: 0, dy: 0 }), false);
  assert.equal(dragPans({ zoom: 2, dx: 40, dy: 1 }), true);
});

test('a pan is never a page turn, whatever the numbers say', () => {
  // The same travel at 1x and at 2x: only the 1x one is the swipe.
  assert.equal(dragPans({ zoom: 1, dx: -400, dy: 0 }), false);
  assert.equal(dragPans({ zoom: 2, dx: -400, dy: 0 }), true);
  // Rubbish falls back to the page turn, which is clamped inside the plate anyway.
  assert.equal(dragPans({ zoom: NaN, dx: NaN, dy: NaN }), false);
  assert.equal(dragPans({}), false);
});

// Owner, 2026-12-11: "Smoother drag!" The app now queues a frame's worth of
// pointer travel and pans once per frame, which is only honest if two halves of a
// drag land exactly where one whole drag does.
test('two halves of a drag land where one whole drag does', () => {
  const start = clampView({ zoom: 2, centre: { x: 0.5, y: 0.5 } });
  const whole = panTo({ view: start, dx: 0.2, dy: -0.1 });
  let halves = panTo({ view: start, dx: 0.1, dy: -0.05 });
  halves = panTo({ view: halves, dx: 0.1, dy: -0.05 });
  assert.ok(same(whole.centre, halves.centre), JSON.stringify({ whole: whole.centre, halves: halves.centre }));
  assert.equal(whole.zoom, halves.zoom);
});

test('a drag that reaches the edge stops there, and leftover travel is harmless', () => {
  const half = 0.5 / 2;
  // A positive travel moves the window's centre down-left, so it pins at `half`.
  const edge = panTo({ view: clampView({ zoom: 2 }), dx: 5, dy: 5 });
  assert.ok(close(edge.centre.x, half) && close(edge.centre.y, 1 - half), JSON.stringify(edge.centre));
  const again = panTo({ view: edge, dx: 5, dy: 5 });
  assert.ok(again.centre.x >= half - 1e-12 && again.centre.y <= 1 - half + 1e-12, JSON.stringify(again.centre));
});
