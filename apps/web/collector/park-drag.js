import { PARK_TILE } from './park-map-geometry.js';
import { candidateDropCells, snapDropCell } from './park-layout.js';

export const HOLD_DELAY_MS = 360;
const PRIME_DELAY_MS = 120;
const HOLD_SLOP_PX = 7;
const LIFT_OFFSET_Y = 11;
const NS = 'http://www.w3.org/2000/svg';
const FLOOR_POINTS = PARK_TILE.corners.map((corner) => corner.join(',')).join(' ');

function clientToRoomPoint(map, layout, clientX, clientY) {
  const rect = map.getBoundingClientRect();
  if (!rect?.width || !rect.height) return null;
  const parts = (map.getAttribute('viewBox') ?? '0 0 400 800').split(/\s+/).map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return null;
  const [vbX, vbY, vbW, vbH] = parts;
  const mx = vbX + ((clientX - rect.left) / rect.width) * vbW;
  const my = vbY + ((clientY - rect.top) / rect.height) * vbH;
  return { x: (mx - layout.tx) / layout.scale, y: (my - layout.ty) / layout.scale };
}

/** Long-tap (touch) or hold-click (mouse) on a Home habitat to drag and reposition it. */
export function mountParkDrag({
  viewport,
  map,
  habitats,
  getContext,
  cancelCameraDrag,
  onStatus,
  onCommit,
  onCancel,
}) {
  const doc = viewport.ownerDocument;
  const view = doc.defaultView;
  let hold = null;
  let active = null;
  let suppressClick = false;
  const activePointers = new Set();

  function clearHoldTimers() {
    if (!hold) return;
    view.clearTimeout(hold.primeTimer);
    view.clearTimeout(hold.holdTimer);
    hold.link.classList.remove('is-holding');
    hold = null;
  }

  function clearTargetHighlight() {
    if (!active) return;
    active.swapLink?.classList.remove('is-swap-target');
    active.swapLink = null;
    if (active.targetPoly) {
      active.targetPoly.remove();
      active.targetPoly = null;
    }
  }

  function teardownVisuals(restoreOriginal) {
    if (!active) return;
    clearTargetHighlight();
    active.dropGrid?.remove();
    if (restoreOriginal && active.roomsGroup) {
      if (active.art) active.roomsGroup.insertBefore(active.art, active.nextSibling);
      active.roomsGroup.insertBefore(active.link, active.nextSibling);
    }
    active.link.classList.remove('is-dragging-habitat');
    active.liftGroup?.remove();
    viewport.classList.remove('is-reordering');
    try { viewport.releasePointerCapture?.(active.pointerId); } catch { /* ignore */ }
  }

  function cancel({ silent = false } = {}) {
    clearHoldTimers();
    if (!active) return;
    teardownVisuals(true);
    active = null;
    if (!silent) {
      onStatus?.('');
      onCancel?.();
    }
  }

  function updateTarget(roomPoint) {
    if (!active || !roomPoint) return;
    const dx = roomPoint.x - active.grabPoint.x;
    const dy = roomPoint.y - active.grabPoint.y;
    active.liftGroup.setAttribute('transform', `translate(${dx.toFixed(2)} ${(dy - LIFT_OFFSET_Y).toFixed(2)})`);
    const origin = active.layout.positions[active.slotIndex];
    const target = snapDropCell(active.candidates, origin.x + dx, origin.y + dy, active.layout.spacing);
    const prev = active.target;
    if (prev?.u === target?.u && prev?.v === target?.v) return;
    active.target = target;
    clearTargetHighlight();
    if (!target) return;

    if (target.occupiedBy !== null) {
      const swapLink = [...active.roomsGroup.querySelectorAll('.habitat-link')]
        .find((el) => Number(el.dataset.slot) === target.occupiedBy);
      if (swapLink) {
        swapLink.classList.add('is-swap-target');
        active.swapLink = swapLink;
      }
    }

    const poly = doc.createElementNS(NS, 'polygon');
    poly.setAttribute('class', target.occupiedBy !== null ? 'habitat-drop-target is-swap' : 'habitat-drop-target');
    poly.setAttribute('points', FLOOR_POINTS);
    poly.setAttribute('transform', `translate(${target.x} ${target.y})`);
    active.dropGrid.append(poly);
    active.targetPoly = poly;
  }

  function beginDrag(pending) {
    const context = getContext();
    const roomsGroup = habitats.querySelector('.park-rooms');
    if (!context?.layout || !context.residents?.length || !roomsGroup) {
      clearHoldTimers();
      return;
    }
    const { residents, layout } = context;
    const slotIndex = Number(pending.link.dataset.slot);
    if (!Number.isInteger(slotIndex) || !layout.cells[slotIndex]) {
      clearHoldTimers();
      return;
    }
    const grabPoint = clientToRoomPoint(map, layout, pending.clientX, pending.clientY);
    if (!grabPoint) {
      clearHoldTimers();
      return;
    }

    clearHoldTimers();
    cancelCameraDrag?.();
    suppressClick = true;
    viewport.classList.add('is-reordering');
    try { viewport.setPointerCapture?.(pending.pointerId); } catch { /* ignore */ }
    try { view.navigator?.vibrate?.(12); } catch { /* ignore */ }

    const candidates = candidateDropCells(layout, slotIndex);
    const dropGrid = doc.createElementNS(NS, 'g');
    dropGrid.setAttribute('class', 'habitat-drop-grid');
    dropGrid.setAttribute('aria-hidden', 'true');
    dropGrid.setAttribute('pointer-events', 'none');
    for (const cell of candidates.cells) {
      if (cell.occupiedBy !== null) continue;
      const slot = doc.createElementNS(NS, 'polygon');
      slot.setAttribute('class', cell.isOrigin ? 'habitat-drop-slot is-origin' : 'habitat-drop-slot');
      slot.setAttribute('points', FLOOR_POINTS);
      slot.setAttribute('transform', `translate(${cell.x} ${cell.y})`);
      dropGrid.append(slot);
    }
    roomsGroup.insertBefore(dropGrid, roomsGroup.children[0] ?? null);

    const art = pending.link.previousElementSibling?.classList?.contains('habitat-art')
      ? pending.link.previousElementSibling : null;
    const nextSibling = pending.link.nextSibling;
    const liftGroup = doc.createElementNS(NS, 'g');
    liftGroup.setAttribute('class', 'habitat-drag-lift');
    liftGroup.setAttribute('pointer-events', 'none');
    liftGroup.setAttribute('transform', `translate(0 ${-LIFT_OFFSET_Y})`);
    const origin = layout.positions[slotIndex];
    const shadow = doc.createElementNS(NS, 'polygon');
    shadow.setAttribute('class', 'habitat-drag-shadow');
    shadow.setAttribute('points', FLOOR_POINTS);
    shadow.setAttribute('transform', `translate(${origin.x} ${origin.y + LIFT_OFFSET_Y})`);
    liftGroup.append(shadow);
    if (art) liftGroup.append(art);
    pending.link.classList.add('is-dragging-habitat');
    liftGroup.append(pending.link);
    roomsGroup.append(liftGroup);

    active = {
      pointerId: pending.pointerId,
      slotIndex,
      resident: residents[slotIndex],
      residents,
      layout,
      candidates,
      roomsGroup,
      dropGrid,
      liftGroup,
      art,
      link: pending.link,
      nextSibling,
      grabPoint,
      target: null,
      targetPoly: null,
      swapLink: null,
    };

    updateTarget(grabPoint);
    onStatus?.(`Moving ${active.resident.name} · drag to place`);
  }

  function onPointerDown(event) {
    if (event.button !== 0) return;
    activePointers.add(event.pointerId);
    if (activePointers.size > 1) {
      cancel();
      return;
    }
    suppressClick = false;
    const link = event.target?.closest?.('.habitat-link');
    if (!link) return;
    const context = getContext();
    if (!context?.layout || !context.residents?.length) return;

    const pending = {
      pointerId: event.pointerId,
      link,
      startX: event.clientX,
      startY: event.clientY,
      clientX: event.clientX,
      clientY: event.clientY,
      primeTimer: 0,
      holdTimer: 0,
    };
    hold = pending;
    pending.primeTimer = view.setTimeout(() => {
      if (hold === pending) pending.link.classList.add('is-holding');
    }, PRIME_DELAY_MS);
    pending.holdTimer = view.setTimeout(() => {
      if (hold === pending) beginDrag(pending);
    }, HOLD_DELAY_MS);
  }

  function onPointerMove(event) {
    if (hold && event.pointerId === hold.pointerId) {
      hold.clientX = event.clientX;
      hold.clientY = event.clientY;
      if (Math.hypot(event.clientX - hold.startX, event.clientY - hold.startY) >= HOLD_SLOP_PX) {
        clearHoldTimers();
      }
      return;
    }
    if (!active || event.pointerId !== active.pointerId) return;
    const point = clientToRoomPoint(map, active.layout, event.clientX, event.clientY);
    updateTarget(point);
  }

  function onPointerUp(event) {
    activePointers.delete(event.pointerId);
    if (hold && event.pointerId === hold.pointerId) {
      clearHoldTimers();
      return;
    }
    if (!active || event.pointerId !== active.pointerId) return;
    const finished = active;
    const origin = finished.layout.cells[finished.slotIndex];
    const target = finished.target;
    const moved = Boolean(target && (target.u !== origin.u || target.v !== origin.v));
    teardownVisuals(!moved);
    active = null;
    if (moved) {
      onCommit?.({
        fromIndex: finished.slotIndex,
        resident: finished.resident,
        swappedWith: target.occupiedBy !== null ? finished.residents[target.occupiedBy] : null,
        target,
        layout: finished.layout,
      });
    } else {
      onStatus?.('');
      onCancel?.();
    }
  }

  function onPointerCancel(event) {
    activePointers.delete(event.pointerId);
    if (hold?.pointerId === event.pointerId) clearHoldTimers();
    if (active?.pointerId === event.pointerId) cancel();
  }

  function onClickCapture(event) {
    if (!suppressClick || event.detail === 0) return;
    suppressClick = false;
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  function onContextMenu(event) {
    if (hold || active || event.target?.closest?.('.habitat-link')) {
      event.preventDefault();
    }
  }

  function onKeyDown(event) {
    if (event.key === 'Escape' && active) {
      event.preventDefault();
      cancel();
    }
  }

  function onBlur() {
    activePointers.clear();
    cancel();
  }

  viewport.addEventListener('pointerdown', onPointerDown, true);
  view.addEventListener('pointermove', onPointerMove, true);
  view.addEventListener('pointerup', onPointerUp, true);
  view.addEventListener('pointercancel', onPointerCancel, true);
  viewport.addEventListener('click', onClickCapture, true);
  viewport.addEventListener('contextmenu', onContextMenu);
  view.addEventListener('keydown', onKeyDown);
  view.addEventListener('blur', onBlur);

  return {
    isDragging: () => Boolean(active),
    cancel: () => cancel({ silent: true }),
    destroy() {
      cancel({ silent: true });
      viewport.removeEventListener('pointerdown', onPointerDown, true);
      view.removeEventListener('pointermove', onPointerMove, true);
      view.removeEventListener('pointerup', onPointerUp, true);
      view.removeEventListener('pointercancel', onPointerCancel, true);
      viewport.removeEventListener('click', onClickCapture, true);
      viewport.removeEventListener('contextmenu', onContextMenu);
      view.removeEventListener('keydown', onKeyDown);
      view.removeEventListener('blur', onBlur);
    },
  };
}
