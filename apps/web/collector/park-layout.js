import { PARK_SITE, PARK_TILE } from './park-map-geometry.js';
import { defaultParkCells, layoutParkRooms } from './park-site.js';

export const PARK_LAYOUT_PREFIX = 'pawkaroo:park-layout:';

const { corners, xStep, yStep, sprite } = PARK_TILE;
const [xx, xy] = xStep;
const [yx, yy] = yStep;
const determinant = xx * yy - xy * yx;
const floorLeft = Math.min(...corners.map(([x]) => x));
const floorRight = Math.max(...corners.map(([x]) => x));
const floorTop = Math.min(...corners.map(([, y]) => y));
const floorBottom = Math.max(...corners.map(([, y]) => y));
const artLeft = -sprite.originX / sprite.scale;
const artRight = (sprite.width - sprite.originX) / sprite.scale;
const artTop = -sprite.originY / sprite.scale;
const artBottom = (sprite.height - sprite.originY) / sprite.scale;
const SITE_W = PARK_SITE.right - PARK_SITE.left;
const SITE_H = PARK_SITE.bottom - PARK_SITE.top;
const TILE_RADIUS = Math.hypot(xStep[0], xStep[1]);
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const cellKey = (u, v) => `${u},${v}`;

export function fromParkLattice(u, v, spacing = 1) {
  return { x: (u * xx + v * yx) * spacing, y: (u * xy + v * yy) * spacing };
}

export function toParkLattice(x, y, spacing = 1) {
  const factor = spacing || 1;
  return [(x * yy - y * yx) / (determinant * factor), (y * xx - x * xy) / (determinant * factor)];
}

function validPair(value) {
  return Array.isArray(value) && value.length === 2
    && Number.isInteger(value[0]) && Number.isInteger(value[1])
    && Math.abs(value[0]) <= 64 && Math.abs(value[1]) <= 64;
}

export function loadParkLayout(storage, owner) {
  if (!storage || !owner) return null;
  let raw;
  try {
    raw = storage.getItem(`${PARK_LAYOUT_PREFIX}${owner}`);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    const source = parsed?.cells && typeof parsed.cells === 'object' ? parsed.cells : null;
    if (!source) return null;
    const clean = {};
    let count = 0;
    for (const [id, pair] of Object.entries(source)) {
      if (typeof id === 'string' && id && validPair(pair)) {
        clean[id] = [pair[0], pair[1]];
        count++;
      }
    }
    return count ? clean : null;
  } catch {
    return null;
  }
}

export function saveParkLayout(storage, owner, cells) {
  if (!storage || !owner) return null;
  const clean = {};
  let count = 0;
  for (const [id, pair] of Object.entries(cells ?? {})) {
    if (typeof id === 'string' && id && validPair(pair)) {
      clean[id] = [pair[0], pair[1]];
      count++;
    }
  }
  try {
    if (count) storage.setItem(`${PARK_LAYOUT_PREFIX}${owner}`, JSON.stringify({ version: 1, cells: clean }));
    else storage.removeItem(`${PARK_LAYOUT_PREFIX}${owner}`);
  } catch { /* Private browsing or full quota keeps in-memory state. */ }
  return count ? clean : null;
}

export function clearParkLayout(storage, owner) {
  if (!storage || !owner) return;
  try {
    storage.removeItem(`${PARK_LAYOUT_PREFIX}${owner}`);
  } catch { /* ignore */ }
}

function spriteFitsSite({ x, y }, { scale, tx, ty }) {
  return tx + (x + artLeft) * scale >= PARK_SITE.left - 1e-6
    && tx + (x + artRight) * scale <= PARK_SITE.right + 1e-6
    && ty + (y + artTop) * scale >= PARK_SITE.top - 1e-6
    && ty + (y + artBottom) * scale <= PARK_SITE.bottom + 1e-6;
}

function fitCells(cells, base) {
  const spacing = base.spacing ?? 1;
  const positions = cells.map(({ u, v }) => fromParkLattice(u, v, spacing));
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const { x, y } of positions) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const left = minX + floorLeft;
  const right = maxX + floorRight;
  const top = minY + floorTop;
  const bottom = maxY + floorBottom;

  // Keep untouched tiles pixel-stable whenever the custom set still fits at the base transform.
  if (positions.every((pos) => spriteFitsSite(pos, base))) {
    return { positions, cells, spacing, left, right, top, bottom, scale: base.scale, tx: base.tx, ty: base.ty };
  }

  const spanX = (maxX + artRight) - (minX + artLeft);
  const spanY = (maxY + artBottom) - (minY + artTop);
  const scale = Math.min(base.scale, SITE_W / spanX, SITE_H / spanY);
  const minTx = PARK_SITE.left - (minX + artLeft) * scale;
  const maxTx = PARK_SITE.right - (maxX + artRight) * scale;
  const minTy = PARK_SITE.top - (minY + artTop) * scale;
  const maxTy = PARK_SITE.bottom - (maxY + artBottom) * scale;
  // Clamp minimally from the base anchor so moving a single habitat stays where dropped.
  const tx = minTx <= maxTx ? clamp(base.tx, minTx, maxTx) : (minTx + maxTx) / 2;
  const ty = minTy <= maxTy ? clamp(base.ty, minTy, maxTy) : (minTy + maxTy) / 2;
  return { positions, cells, spacing, left, right, top, bottom, scale, tx, ty };
}

function nearestFreeCell(taken, seeds, base) {
  const spacing = base.spacing ?? 1;
  const seen = new Set();
  const queue = [];
  for (const seed of seeds) {
    const k = cellKey(seed.u, seed.v);
    if (!seen.has(k)) {
      seen.add(k);
      queue.push(seed);
    }
  }
  let head = 0;
  let fallback = null;
  while (head < queue.length && seen.size < 400) {
    const cell = queue[head++];
    const k = cellKey(cell.u, cell.v);
    if (!taken.has(k)) {
      if (spriteFitsSite(fromParkLattice(cell.u, cell.v, spacing), base)) return cell;
      if (!fallback) fallback = cell;
    }
    for (const [du, dv] of DIRS) {
      const next = { u: cell.u + du, v: cell.v + dv };
      const nk = cellKey(next.u, next.v);
      if (!seen.has(nk)) {
        seen.add(nk);
        queue.push(next);
      }
    }
  }
  return fallback ?? { u: 0, v: 0 };
}

/** Resolve room coordinates from wallet residents and optional per-wallet saved cells. */
export function resolveParkLayout(residents, savedCells) {
  const count = residents.length;
  if (!count) return null;
  const base = layoutParkRooms(count);
  const defaults = defaultParkCells(count);
  if (!savedCells || typeof savedCells !== 'object') {
    return { ...base, cells: defaults, custom: false };
  }

  const assigned = new Array(count).fill(null);
  const taken = new Set();
  let hasAnySaved = false;
  for (let i = 0; i < count; i++) {
    const pair = savedCells[residents[i].id];
    if (!validPair(pair)) continue;
    const k = cellKey(pair[0], pair[1]);
    if (taken.has(k)) continue;
    assigned[i] = { u: pair[0], v: pair[1] };
    taken.add(k);
    hasAnySaved = true;
  }
  if (!hasAnySaved) {
    return { ...base, cells: defaults, custom: false };
  }

  for (let i = 0; i < count; i++) {
    if (assigned[i]) continue;
    const freeDefault = defaults.find(({ u, v }) => !taken.has(cellKey(u, v)));
    const picked = freeDefault ?? nearestFreeCell(taken, [...assigned.filter(Boolean), ...defaults], base);
    assigned[i] = picked;
    taken.add(cellKey(picked.u, picked.v));
  }

  const custom = assigned.some((cell, i) => cell.u !== defaults[i].u || cell.v !== defaults[i].v);
  if (!custom) return { ...base, cells: defaults, custom: false };
  return { ...fitCells(assigned, base), custom: true };
}

/** Valid drop targets for dragging a habitat: all occupied rooms (swap) plus open lawn slots. */
export function candidateDropCells(layout, draggedIndex) {
  const count = layout.cells.length;
  const base = layoutParkRooms(count);
  const spacing = layout.spacing ?? base.spacing ?? 1;
  const minScale = count > 20 ? Math.min(base.scale, 0.48) : Math.max(0.55, Math.min(layout.scale, base.scale * 0.72));
  const occupied = new Map();
  layout.cells.forEach((cell, index) => occupied.set(cellKey(cell.u, cell.v), index));

  const byKey = new Map();
  const addCell = (u, v) => {
    const k = cellKey(u, v);
    if (byKey.has(k)) return;
    const { x, y } = fromParkLattice(u, v, spacing);
    const owner = occupied.has(k) ? occupied.get(k) : null;
    byKey.set(k, { u, v, x, y, occupiedBy: owner === draggedIndex ? null : owner, isOrigin: owner === draggedIndex });
  };

  // Always include every currently occupied cell (allows swapping any two rooms).
  for (const { u, v } of layout.cells) addCell(u, v);

  // Scan the entire lawn bounding box in current lattice space.
  const cornersMap = [
    [PARK_SITE.left, PARK_SITE.top],
    [PARK_SITE.right, PARK_SITE.top],
    [PARK_SITE.right, PARK_SITE.bottom],
    [PARK_SITE.left, PARK_SITE.bottom],
  ];
  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (const [mx, my] of cornersMap) {
    const [lu, lv] = toParkLattice((mx - layout.tx) / layout.scale, (my - layout.ty) / layout.scale, spacing);
    minU = Math.min(minU, Math.floor(lu) - 1);
    maxU = Math.max(maxU, Math.ceil(lu) + 1);
    minV = Math.min(minV, Math.floor(lv) - 1);
    maxV = Math.max(maxV, Math.ceil(lv) + 1);
  }

  for (let u = minU; u <= maxU; u++) {
    for (let v = minV; v <= maxV; v++) {
      if (byKey.has(cellKey(u, v))) continue;
      const pos = fromParkLattice(u, v, spacing);
      if (spriteFitsSite(pos, layout)) addCell(u, v);
    }
  }

  // Ensure even tightly packed or single-room parks can expand one ring into the lawn.
  const seeds = count === 1
    ? [
      { u: -1, v: -1 }, { u: 0, v: -1 }, { u: 1, v: -1 },
      { u: -1, v: 0 }, { u: 0, v: 0 }, { u: 1, v: 0 },
      { u: -1, v: 1 }, { u: 0, v: 1 }, { u: 1, v: 1 },
    ]
    : layout.cells.flatMap(({ u, v }) => DIRS.map(([du, dv]) => ({ u: u + du, v: v + dv })));

  for (const { u, v } of seeds) {
    const k = cellKey(u, v);
    if (byKey.has(k)) continue;
    const trial = layout.cells.map((c, idx) => (idx === draggedIndex ? { u, v } : c));
    const fitted = fitCells(trial, base);
    if (fitted.scale >= minScale - 1e-6) addCell(u, v);
  }

  return { cells: [...byKey.values()], byKey };
}

/** Return the updated per-resident cell map after moving or swapping a habitat. */
export function moveHabitatCell(residents, layout, fromIndex, targetCell) {
  const nextCells = layout.cells.map((cell) => ({ ...cell }));
  const origin = nextCells[fromIndex];
  if (!origin || !targetCell) return null;
  if (origin.u === targetCell.u && origin.v === targetCell.v) return null;

  const swapIndex = nextCells.findIndex(
    (cell, idx) => idx !== fromIndex && cell.u === targetCell.u && cell.v === targetCell.v,
  );
  if (swapIndex >= 0) {
    nextCells[swapIndex] = { u: origin.u, v: origin.v };
  }
  nextCells[fromIndex] = { u: targetCell.u, v: targetCell.v };

  const defaults = defaultParkCells(residents.length);
  const matchesDefault = nextCells.every((c, i) => c.u === defaults[i].u && c.v === defaults[i].v);
  if (matchesDefault) return {};

  const map = {};
  for (let i = 0; i < residents.length; i++) {
    map[residents[i].id] = [nextCells[i].u, nextCells[i].v];
  }
  return map;
}

/** Snap a room-local point (lx, ly) to the closest candidate cell within range. */
export function snapDropCell(candidates, lx, ly, spacing = 1) {
  let best = null;
  let bestDist = Infinity;
  const maxDist = TILE_RADIUS * Math.max(1.45, spacing * 1.18);
  for (const cell of candidates.cells) {
    const dist = Math.hypot(lx - cell.x, ly - cell.y);
    if (dist < bestDist) {
      bestDist = dist;
      best = cell;
    }
  }
  return bestDist <= maxDist ? best : null;
}
