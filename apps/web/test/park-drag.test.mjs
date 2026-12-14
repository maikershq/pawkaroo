import { strict as assert } from 'node:assert';
import { test } from 'node:test';

import { resolveParkLayout } from '../collector/park-layout.js';
import { HOLD_DELAY_MS, mountParkDrag } from '../collector/park-drag.js';

function createFakeSvgNode(tag, attrs = {}) {
  const attributes = new Map(Object.entries(attrs));
  const classes = new Set((attrs.class ?? '').split(/\s+/).filter(Boolean));
  const children = [];
  const node = Object.assign(new EventTarget(), {
    tagName: tag,
    parentNode: null,
    children,
    dataset: {},
    style: {},
    classList: {
      add: (...c) => c.forEach((x) => classes.add(x)),
      remove: (...c) => c.forEach((x) => classes.delete(x)),
      contains: (x) => classes.has(x),
      toggle: (x, force) => (force ? classes.add(x) : classes.delete(x)),
    },
    setAttribute(name, value) {
      attributes.set(name, String(value));
      if (name === 'class') {
        classes.clear();
        String(value).split(/\s+/).filter(Boolean).forEach((x) => classes.add(x));
      }
    },
    getAttribute(name) {
      return attributes.has(name) ? attributes.get(name) : null;
    },
    removeAttribute(name) {
      attributes.delete(name);
    },
    append(...items) {
      for (const item of items) {
        if (item.parentNode) item.parentNode.removeChild(item);
        item.parentNode = node;
        children.push(item);
      }
    },
    insertBefore(item, ref) {
      if (item.parentNode) item.parentNode.removeChild(item);
      item.parentNode = node;
      const idx = ref ? children.indexOf(ref) : -1;
      if (idx === -1) children.push(item);
      else children.splice(idx, 0, item);
      return item;
    },
    removeChild(item) {
      const idx = children.indexOf(item);
      if (idx >= 0) children.splice(idx, 1);
      item.parentNode = null;
      return item;
    },
    remove() {
      this.parentNode?.removeChild(this);
    },
    get nextSibling() {
      if (!this.parentNode) return null;
      const i = this.parentNode.children.indexOf(this);
      return i >= 0 ? this.parentNode.children[i + 1] ?? null : null;
    },
    get previousElementSibling() {
      if (!this.parentNode) return null;
      const i = this.parentNode.children.indexOf(this);
      return i > 0 ? this.parentNode.children[i - 1] : null;
    },
    querySelector(selector) {
      if (selector === '.park-rooms') return children.find((c) => c.classList.contains('park-rooms')) ?? null;
      if (selector.startsWith('.')) {
        const cls = selector.slice(1);
        for (const c of children) {
          if (c.classList.contains(cls)) return c;
          const found = c.querySelector?.(selector);
          if (found) return found;
        }
      }
      return null;
    },
    querySelectorAll(selector) {
      const out = [];
      const cls = selector.startsWith('.') ? selector.slice(1) : null;
      for (const c of children) {
        if (cls && c.classList.contains(cls)) out.push(c);
        if (c.querySelectorAll) out.push(...c.querySelectorAll(selector));
      }
      return out;
    },
    closest(selector) {
      let cur = node;
      const cls = selector.startsWith('.') ? selector.slice(1) : null;
      while (cur) {
        if (cls && cur.classList?.contains(cls)) return cur;
        cur = cur.parentNode;
      }
      return null;
    },
  });
  return node;
}

function createHarness() {
  const residents = Array.from({ length: 5 }, (_, i) => ({ id: `asset-${i}`, name: `Asset ${i}`, symbol: `A${i}` }));
  const layout = resolveParkLayout(residents, null);
  const view = new EventTarget();
  const timers = new Map();
  let nextTimerId = 1;
  let now = 0;
  view.setTimeout = (fn, ms) => {
    const id = nextTimerId++;
    timers.set(id, { fn, at: now + ms });
    return id;
  };
  view.clearTimeout = (id) => timers.delete(id);
  const advance = (ms) => {
    now += ms;
    for (const [id, entry] of [...timers.entries()]) {
      if (entry.at <= now) {
        timers.delete(id);
        entry.fn();
      }
    }
  };

  const doc = {
    defaultView: view,
    createElementNS: (_ns, tag) => createFakeSvgNode(tag),
  };
  const viewport = Object.assign(createFakeSvgNode('div'), {
    ownerDocument: doc,
    setPointerCapture: () => {},
    releasePointerCapture: () => {},
  });
  const map = createFakeSvgNode('svg', { viewBox: '0 0 400 800' });
  map.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 800 });
  const habitats = createFakeSvgNode('g');
  const roomsGroup = createFakeSvgNode('g', { class: 'park-rooms' });
  habitats.append(roomsGroup);
  const links = [];
  for (let i = 0; i < residents.length; i++) {
    const art = createFakeSvgNode('svg', { class: 'habitat-art' });
    const link = createFakeSvgNode('a', { class: 'habitat-link', transform: `translate(${layout.positions[i].x} ${layout.positions[i].y})` });
    link.dataset = { slot: String(i), residentId: residents[i].id };
    roomsGroup.append(art, link);
    links.push(link);
  }
  map.append(habitats);
  viewport.append(map);

  const commits = [];
  const statuses = [];
  let cameraCancels = 0;
  let cancels = 0;
  const drag = mountParkDrag({
    viewport,
    map,
    habitats,
    getContext: () => ({ residents, layout }),
    cancelCameraDrag: () => { cameraCancels++; },
    onStatus: (text) => statuses.push(text),
    onCommit: (detail) => commits.push(detail),
    onCancel: () => { cancels++; },
  });

  const screenOf = (pos) => ({
    x: layout.tx + pos.x * layout.scale,
    y: layout.ty + pos.y * layout.scale,
  });

  const fire = (target, type, props = {}) => {
    const ev = new Event(type, { cancelable: true, bubbles: true });
    const fields = {
      pointerId: 1,
      pointerType: 'mouse',
      button: 0,
      isPrimary: true,
      clientX: 0,
      clientY: 0,
      detail: 1,
      ...props,
    };
    for (const [key, value] of Object.entries(fields)) {
      Object.defineProperty(ev, key, { value, configurable: true });
    }
    target.dispatchEvent(ev);
    return ev;
  };

  return {
    residents, layout, viewport, view, map, habitats, roomsGroup, links, drag,
    commits, statuses, screenOf, fire, advance,
    cameraCancels: () => cameraCancels,
    cancels: () => cancels,
  };
}

test('a quick tap on a habitat does not activate drag and leaves normal click navigation alone', () => {
  const h = createHarness();
  const p = h.screenOf(h.layout.positions[0]);
  h.fire(h.viewport, 'pointerdown', { target: h.links[0], clientX: p.x, clientY: p.y });
  h.advance(100);
  h.fire(h.view, 'pointerup', { clientX: p.x, clientY: p.y });
  assert.equal(h.drag.isDragging(), false);
  assert.equal(h.cameraCancels(), 0);
  const click = h.fire(h.viewport, 'click', { target: h.links[0] });
  assert.equal(click.defaultPrevented, false);
});

test('moving before the hold threshold cancels pickup so camera pan takes over', () => {
  const h = createHarness();
  const p = h.screenOf(h.layout.positions[0]);
  h.fire(h.viewport, 'pointerdown', { target: h.links[0], clientX: p.x, clientY: p.y });
  h.advance(150);
  h.fire(h.view, 'pointermove', { clientX: p.x + 15, clientY: p.y });
  h.advance(HOLD_DELAY_MS);
  assert.equal(h.drag.isDragging(), false);
  assert.equal(h.cameraCancels(), 0);
});

test('holding for 360ms picks up the habitat, swaps on another room, and suppresses synthetic click', () => {
  const h = createHarness();
  const start = h.screenOf(h.layout.positions[0]);
  const dest = h.screenOf(h.layout.positions[2]);
  h.fire(h.viewport, 'pointerdown', { target: h.links[0], clientX: start.x, clientY: start.y });
  h.advance(HOLD_DELAY_MS);
  assert.equal(h.drag.isDragging(), true);
  assert.equal(h.cameraCancels(), 1);
  assert.ok(h.viewport.classList.contains('is-reordering'));
  assert.ok(h.roomsGroup.querySelector('.habitat-drop-grid'), 'renders drop guide layer');

  // Context menu is suppressed while dragging a habitat
  const ctx = h.fire(h.viewport, 'contextmenu', { target: h.links[0] });
  assert.equal(ctx.defaultPrevented, true);

  h.fire(h.view, 'pointermove', { clientX: dest.x, clientY: dest.y });
  h.fire(h.view, 'pointerup', { clientX: dest.x, clientY: dest.y });
  assert.equal(h.drag.isDragging(), false);
  assert.equal(h.commits.length, 1);
  assert.equal(h.commits[0].fromIndex, 0);
  assert.equal(h.commits[0].target.u, h.layout.cells[2].u);
  assert.equal(h.commits[0].target.v, h.layout.cells[2].v);
  assert.equal(h.commits[0].target.occupiedBy, 2);

  // Synthetic click right after drag release must NOT navigate
  const click = h.fire(h.viewport, 'click', { target: h.links[0] });
  assert.equal(click.defaultPrevented, true);
});

test('Escape or a second touch finger cleanly cancels an active drag without committing', () => {
  const h = createHarness();
  const start = h.screenOf(h.layout.positions[0]);
  const dest = h.screenOf(h.layout.positions[2]);
  h.fire(h.viewport, 'pointerdown', { target: h.links[0], clientX: start.x, clientY: start.y });
  h.advance(HOLD_DELAY_MS);
  assert.equal(h.drag.isDragging(), true);
  h.fire(h.view, 'pointermove', { clientX: dest.x, clientY: dest.y });
  h.fire(h.view, 'keydown', { key: 'Escape' });
  assert.equal(h.drag.isDragging(), false);
  assert.equal(h.commits.length, 0);
  assert.equal(h.cancels(), 1);

  // Second finger cancels during hold
  h.fire(h.viewport, 'pointerdown', { target: h.links[0], pointerId: 1, pointerType: 'touch', clientX: start.x, clientY: start.y });
  h.advance(150);
  h.fire(h.viewport, 'pointerdown', { target: h.links[1], pointerId: 2, pointerType: 'touch', clientX: dest.x, clientY: dest.y });
  h.advance(HOLD_DELAY_MS);
  assert.equal(h.drag.isDragging(), false);
});
