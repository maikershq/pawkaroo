import { HOLD_MS, pressKind, tapKind, tapStep } from '../collector/pet-reactions.js';
import { panTo, screenToPlate, ZOOM, zoomTo } from '../vendor/baked/pet-view.js';

const PRESS_SLOP = 8;
const pointOf = ({ clientX: x, clientY: y }) => ({ x, y });

export function createHabitatZoom(document) {
  const zoomBox = document.createElement('div');
  zoomBox.className = 'zoom';
  zoomBox.setAttribute('role', 'group');
  zoomBox.setAttribute('aria-label', 'Habitat zoom');
  zoomBox.innerHTML = '<button type="button" class="zoom-out" aria-label="Zoom out">\u2212</button><button type="button" class="zoom-in" aria-label="Zoom in">+</button>';
  const zoomOut = zoomBox.querySelector('.zoom-out');
  const zoomIn = zoomBox.querySelector('.zoom-in');
  return { group: zoomBox, zoomOut, zoomIn };
}

/** The whole stage accepts input. The lens is measured in canvas coordinates. */
export function mountHabitatGestures(stage, canvas, { pet, onLens, onInteract, frame = () => canvas.getBoundingClientRect() }) {
  const points = new Map();
  let mode;
  let press;
  let pinch;
  let holdTimer;
  let pending;
  let combo = { streak: 0, last: -Infinity };
  const lens = () => pending ?? pet.lensOf();

  const canvasPoint = ({ x, y }) => {
    const box = frame();
    return { x: (x - box.left) / Math.max(1, box.width), y: (y - box.top) / Math.max(1, box.height) };
  };
  const inCanvas = ({ x, y }) => {
    const { u, v } = screenToPlate({ view: lens(), u: x, v: y });
    return u >= 0 && u <= 1 && v >= 0 && v <= 1;
  };
  const pair = () => {
    const [a, b] = points.values();
    return {
      distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
      midpoint: canvasPoint({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }),
    };
  };
  const beginPinch = () => {
    mode = 'pinch';
    pinch = { ...pair(), lens: lens() };
  };
  const sit = () => {
    mode = 'hold';
    onInteract();
    pet.perform('sit');
  };
  const flush = () => {
    if (!pending) return;
    pet.setLens(pending);
    pending = null;
    onLens();
  };
  const onDown = (event) => {
    if (event.button !== 0 || event.target.closest('button')) return;
    const point = pointOf(event);
    points.set(event.pointerId, point);
    stage.setPointerCapture(event.pointerId);
    clearTimeout(holdTimer);
    if (points.size === 2) beginPinch();
    if (points.size !== 1) return;
    mode = 'press';
    press = { point, at: performance.now() };
    if (inCanvas(canvasPoint(point))) holdTimer = setTimeout(sit, HOLD_MS);
  };
  const move = (id, point) => {
    const previous = points.get(id);
    points.set(id, point);
    if (mode === 'pinch') {
      const { distance, midpoint } = pair();
      pending = zoomTo({
        view: pinch.lens,
        zoom: pinch.lens.zoom * distance / pinch.distance,
        origin: pinch.midpoint,
        anchor: midpoint,
      });
      return;
    }
    if (mode === 'press' && Math.hypot(point.x - press.point.x, point.y - press.point.y) > PRESS_SLOP) {
      clearTimeout(holdTimer);
      mode = 'drag';
    }
    if (mode === 'drag' && lens().zoom > ZOOM.min) {
      const box = frame();
      pending = panTo({
        view: lens(),
        dx: (point.x - previous.x) / Math.max(1, box.width),
        dy: (point.y - previous.y) / Math.max(1, box.height),
      });
    }
  };
  const onMove = (event) => {
    const point = pointOf(event);
    if (points.has(event.pointerId)) {
      move(event.pointerId, point);
      return;
    }
    if (points.size || event.buttons || event.pointerType !== 'mouse') return;
    const at = canvasPoint(point);
    if (inCanvas(at)) pet.lookAt(at.x, at.y);
    else pet.lookAway();
  };
  const remove = (id) => {
    const isPinchFinger = mode === 'pinch' && [...points.keys()].slice(0, 2).includes(id);
    points.delete(id);
    clearTimeout(holdTimer);
    if (points.size >= 2 && isPinchFinger) beginPinch();
    // The remaining finger can pan immediately. The pinch cannot become a tap.
    if (points.size === 1) mode = 'drag';
    if (!points.size) {
      mode = null;
      press = null;
      pinch = null;
    }
  };
  const onUp = (event) => {
    if (!points.has(event.pointerId)) return;
    const point = pointOf(event);
    move(event.pointerId, point);
    flush();
    if (mode === 'press' && inCanvas(canvasPoint(press.point))) {
      const { x, y } = canvasPoint(point);
      if (inCanvas({ x, y })) {
        const at = performance.now();
        if (pressKind({ held: at - press.at }) === 'sit') sit();
        else {
          const next = tapStep({ ...combo, at });
          combo = { streak: next.streak, last: next.last };
          const kind = tapKind(next.kind, { water: Boolean(pet.pose?.swimming) });
          onInteract();
          if (kind === 'come' || kind === 'dive') pet.callTo(x, y);
          else pet.perform(kind);
        }
      }
    }
    remove(event.pointerId);
  };
  const onCancel = (event) => {
    if (points.has(event.pointerId)) remove(event.pointerId);
  };
  const onLeave = () => pet.lookAway();
  const onContextMenu = (event) => {
    if (event.target === canvas) event.preventDefault();
  };
  const onWheel = (event) => {
    const anchor = canvasPoint(pointOf(event));
    if (!event.deltaY || !inCanvas(anchor) || event.target.closest('button')) return;
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? canvas.getBoundingClientRect().height : 1;
    const current = lens();
    pending = zoomTo({ view: current, zoom: current.zoom * Math.exp(-event.deltaY * unit * .002), anchor });
    event.preventDefault();
    flush();
  };
  stage.addEventListener('wheel', onWheel, { passive: false });
  const listeners = {
    pointerdown: onDown, pointermove: onMove, pointerup: onUp, pointercancel: onCancel,
    lostpointercapture: onCancel, pointerleave: onLeave, contextmenu: onContextMenu,
  };
  for (const [type, listener] of Object.entries(listeners)) stage.addEventListener(type, listener);
  return {
    flush,
    dispose() {
      stage.removeEventListener('wheel', onWheel);
      clearTimeout(holdTimer);
      for (const [type, listener] of Object.entries(listeners)) stage.removeEventListener(type, listener);
    },
  };
}
