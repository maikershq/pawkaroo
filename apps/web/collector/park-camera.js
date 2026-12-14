import { parkFrame, parkWindow } from './park-window.js';

const MIN_ZOOM = 1;
const BASE_MAX_ZOOM = 4;
// The park labels use 10px type with a painted outline. Below this projected
// room size they read as ticker noise instead of a useful room name.
const LEGIBLE_ROOM_SIZE = 64;
// A floor this small is difficult to inspect or target precisely. The room is
// measured after the SVG layout has scaled it, so this also follows responsive
// map sizes instead of guessing from the number of holdings.
const INSPECTABLE_ROOM_SIZE = 96;
const ZOOM_STEP = Math.SQRT2;
const PAN_MARGIN = 0.2;
const DRAG_THRESHOLD = 6;
const FIT = { x: 0, y: 0, scale: MIN_ZOOM };

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export function maxParkZoom(room) {
  if (!room) return BASE_MAX_ZOOM;
  const size = Math.min(room.right - room.left, room.bottom - room.top);
  return Number.isFinite(size) && size > 0
    ? Math.max(BASE_MAX_ZOOM, INSPECTABLE_ROOM_SIZE / size)
    : BASE_MAX_ZOOM;
}

function boundAxis(offset, scale, size, start, end) {
  const margin = size * PAN_MARGIN;
  // Keep the map visible even when the responsive SVG is narrower than its world.
  const visible = Math.min(size, (end - start) * scale) * PAN_MARGIN;
  const min = Math.max(size * (1 - scale) - margin, visible - end * scale);
  const max = Math.min(margin, size - visible - start * scale);
  return clamp(offset, min, max);
}

export function constrainCamera({ x, y, scale }, { width, height, map, extent = map, world }) {
  if (world) {
    x = clamp(x, width - scale * world.right, -scale * world.left);
    y = clamp(y, height - scale * world.bottom, -scale * world.top);
  } else {
    x = boundAxis(x, scale, width, extent.left, extent.right);
    y = boundAxis(y, scale, height, extent.top, extent.bottom);
  }
  return { x, y, scale };
}

export function zoomCamera(camera, scale, from, to, geometry) {
  scale = clamp(scale, MIN_ZOOM, geometry?.maxZoom ?? BASE_MAX_ZOOM);
  const ratio = scale / camera.scale;
  return constrainCamera({
    x: to.x - (from.x - camera.x) * ratio,
    y: to.y - (from.y - camera.y) * ratio,
    scale,
  }, geometry);
}

function resizeAxis(offset, scale, previousSize, size, previousStart, previousEnd, start, end) {
  const previousCenter = (previousSize / 2 - offset) / scale;
  const fraction = (previousCenter - previousStart) / (previousEnd - previousStart);
  return size / 2 - (start + fraction * (end - start)) * scale;
}

export function resizeCamera(camera, previous, next) {
  if (camera.scale === MIN_ZOOM && camera.x === 0 && camera.y === 0) return FIT;
  const { scale } = camera;
  return constrainCamera({
    x: resizeAxis(camera.x, scale, previous.width, next.width,
      previous.map.left, previous.map.right, next.map.left, next.map.right),
    y: resizeAxis(camera.y, scale, previous.height, next.height,
      previous.map.top, previous.map.bottom, next.map.top, next.map.bottom),
    scale,
  }, next);
}

function localBounds(element, viewport, { x, y, scale }) {
  const bounds = element?.getBoundingClientRect();
  if (!bounds?.width || !bounds.height) return;
  return {
    left: (bounds.left - viewport.left - x) / scale,
    right: (bounds.right - viewport.left - x) / scale,
    top: (bounds.top - viewport.top - y) / scale,
    bottom: (bounds.bottom - viewport.top - y) / scale,
  };
}

function sameMap(previous, next) {
  // Browsers round transformed bounding boxes when measuring in screen pixels.
  return previous.width === next.width && previous.height === next.height
    && Object.keys(next.map).every((side) => Math.abs(previous.map[side] - next.map[side]) < 0.01);
}

function pinchPose(first, second, { left, top }) {
  return {
    center: { x: (first.x + second.x) / 2 - left, y: (first.y + second.y) / 2 - top },
    distance: Math.max(1, Math.hypot(first.x - second.x, first.y - second.y)),
  };
}

function revealOffset(start, end, size) {
  const margin = 12;
  if (end - start > size - 2 * margin) return (size - start - end) / 2;
  if (start < margin) return margin - start;
  if (end > size - margin) return size - margin - end;
  return 0;
}

export function mountParkCamera({ viewport, world, zoomIn, zoomOut, reset, onDetail, onView }) {
  const view = viewport.ownerDocument.defaultView;
  const map = world.querySelector('.park-map');
  const fitBox = world.querySelector('.park-fit-box');
  const pointers = new Map();
  let camera = FIT;
  let geometry;
  let press;
  let suppressClick = false;
  let roomLabelsHidden;
  let detail = false;

  function syncRoomLabels() {
    const size = (geometry?.labelRoomSize ?? 0) * camera.scale;
    // A land resident spans ~58% of its floor's height. Hysteresis keeps
    // fingers hovering at the transition from swapping textures repeatedly.
    const next = size * (view.devicePixelRatio || 1) >= (detail ? 200 : 240);
    if (next !== detail) {
      detail = next;
      onDetail?.(detail);
    }
    if (geometry) onView?.(parkWindow(camera, geometry), detail, {
      width: geometry.width, height: geometry.height, rect: parkWindow(camera, geometry, 0),
    });
    const hidden = size > 0 && size < LEGIBLE_ROOM_SIZE;
    if (hidden === roomLabelsHidden) return;
    roomLabelsHidden = hidden;
    viewport.classList.toggle('is-label-hidden', hidden);
  }

  // Keep the SVG surface at viewport size, including at the largest zoom.
  function project(pose, frame) {
    const { left, top, right, bottom } = parkWindow(pose, frame, 0);
    map.setAttribute('viewBox', `${left} ${top} ${right - left} ${bottom - top}`);
  }

  function render(next) {
    camera = next;
    const { x, y, scale } = camera;
    if (geometry) project(camera, geometry);
    viewport.dataset.zoom = String(scale);
    zoomIn.disabled = scale === (geometry?.maxZoom ?? BASE_MAX_ZOOM);
    zoomOut.disabled = scale === MIN_ZOOM;
    reset.disabled = scale === MIN_ZOOM && x === 0 && y === 0;
    syncRoomLabels();
  }

  function measure() {
    const bounds = viewport.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const fit = localBounds(fitBox, bounds, FIT);
    const next = {
      width: bounds.width,
      height: bounds.height,
      ...(fit ? parkFrame(bounds.width, bounds.height, fit) :
        { map: { left: 0, right: bounds.width, top: 0, bottom: bounds.height } }),
    };
    const previous = geometry;
    const changed = !previous || !sameMap(previous, next);
    if (changed) project(FIT, next);
    const pose = changed ? FIT : camera;
    const room = localBounds(world.querySelector('.habitat-floor'), bounds, pose);
    if (!next.world) next.extent = localBounds(world.querySelector('.park-extent'), bounds, pose);
    next.maxZoom = maxParkZoom(room);
    next.labelRoomSize = room && Math.min(room.right - room.left, room.bottom - room.top);
    if (previous && camera !== FIT) {
      const resized = changed ? resizeCamera(camera, previous, next) : constrainCamera(camera, next);
      const center = { x: next.width / 2, y: next.height / 2 };
      geometry = next;
      render(resized.scale > next.maxZoom ? zoomCamera(resized, next.maxZoom, center, center, next) : resized);
      return;
    }
    geometry = next;
    syncRoomLabels();
  }

  function pan(x, y) {
    render(constrainCamera({ x: camera.x + x, y: camera.y + y, scale: camera.scale }, geometry));
  }

  function startDrag() {
    suppressClick = true;
    viewport.classList.add('is-dragging');
    // Capture only after committing to a drag so a tap still targets its SVG link.
    for (const id of pointers.keys()) {
      try { viewport.setPointerCapture(id); } catch { /* The pointer may have ended. */ }
    }
  }

  function pointerDown(event) {
    if (!geometry || event.button !== 0) return;
    if (pointers.size && (event.pointerType !== 'touch' || press.type !== 'touch')) return;
    const point = { x: event.clientX, y: event.clientY };
    if (!pointers.size) {
      suppressClick = false;
      press = { ...point, type: event.pointerType };
    }
    pointers.set(event.pointerId, point);
    if (pointers.size > 1) startDrag();
  }

  function pointerMove(event) {
    const previous = pointers.get(event.pointerId);
    if (!previous) return;
    const [first, second] = pointers.values();
    const point = { x: event.clientX, y: event.clientY };
    pointers.set(event.pointerId, point);
    if (second) {
      if (previous !== first && previous !== second) return;
      const bounds = viewport.getBoundingClientRect();
      const before = pinchPose(first, second, bounds);
      const after = previous === first ? pinchPose(point, second, bounds) : pinchPose(first, point, bounds);
      render(zoomCamera(camera, camera.scale * after.distance / before.distance,
        before.center, after.center, geometry));
      return;
    }
    if (!suppressClick) {
      if (Math.hypot(point.x - press.x, point.y - press.y) < DRAG_THRESHOLD) return;
      startDrag();
      pan(point.x - press.x, point.y - press.y);
      return;
    }
    pan(point.x - first.x, point.y - first.y);
  }

  function pointerEnd(event) {
    pointers.delete(event.pointerId);
    if (!pointers.size) viewport.classList.remove('is-dragging');
  }

  function zoomBy(factor) {
    if (!geometry) return;
    const center = { x: geometry.width / 2, y: geometry.height / 2 };
    render(zoomCamera(camera, camera.scale * factor, center, center, geometry));
  }

  viewport.addEventListener('pointerdown', pointerDown);
  view.addEventListener('pointermove', pointerMove, true);
  view.addEventListener('pointerup', pointerEnd, true);
  view.addEventListener('pointercancel', pointerEnd, true);
  view.addEventListener('blur', () => {
    pointers.clear();
    viewport.classList.remove('is-dragging');
  });
  viewport.addEventListener('lostpointercapture', (event) => {
    // A touch link loses implicit capture when the viewport takes it over.
    if (event.target === viewport) pointerEnd(event);
  });
  viewport.addEventListener('click', (event) => {
    if (!suppressClick || event.detail === 0) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
  viewport.addEventListener('dragstart', (event) => event.preventDefault());
  viewport.addEventListener('wheel', (event) => {
    if (!geometry || !event.deltaY) return;
    event.preventDefault();
    const { left, top } = viewport.getBoundingClientRect();
    const point = { x: event.clientX - left, y: event.clientY - top };
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? geometry.height : 1;
    render(zoomCamera(camera, camera.scale * Math.exp(-event.deltaY * unit * 0.002), point, point, geometry));
  }, { passive: false });
  viewport.addEventListener('focusin', (event) => {
    const link = event.target.closest('a[href]');
    if (!link || pointers.size || !geometry) return;
    const bounds = viewport.getBoundingClientRect();
    const item = link.getBoundingClientRect();
    pan(revealOffset(item.left - bounds.left, item.right - bounds.left, bounds.width),
      revealOffset(item.top - bounds.top, item.bottom - bounds.top, bounds.height));
  });
  zoomIn.addEventListener('click', () => zoomBy(ZOOM_STEP));
  zoomOut.addEventListener('click', () => zoomBy(1 / ZOOM_STEP));
  reset.addEventListener('click', () => render(FIT));

  function cancelDrag() {
    pointers.clear();
    press = undefined;
    suppressClick = false;
    viewport.classList.remove('is-dragging');
  }

  render(FIT);
  measure();
  const observer = new view.ResizeObserver(measure);
  observer.observe(viewport);
  if (fitBox) observer.observe(fitBox);
  return { refresh: measure, cancelDrag };
}
