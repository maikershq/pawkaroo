import { PARK_SITE, PARK_TILE } from './park-map-geometry.js';

const { corners, xStep, yStep, sprite } = PARK_TILE;
const floorLeft = Math.min(...corners.map(([x]) => x));
const floorRight = Math.max(...corners.map(([x]) => x));
const floorTop = Math.min(...corners.map(([, y]) => y));
const floorBottom = Math.max(...corners.map(([, y]) => y));
const artLeft = -sprite.originX / sprite.scale;
const artRight = (sprite.width - sprite.originX) / sprite.scale;
const artTop = -sprite.originY / sprite.scale;
const artBottom = (sprite.height - sprite.originY) / sprite.scale;
const FLOOR_W = 354;
const FLOOR_H = 354;
const CENTER_X = 200;
const CENTER_Y = 390;
// Reserve a sunlit southern runway so the roadside landing trail, flowers and trees breathe.
const CAP_BOTTOM = 578;
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/**
 * Adaptive isometric lattice spacing factor.
 * Gives small and medium parks generous grass corridors for garden footpaths,
 * tapers smoothly as habitats grow, and switches cleanly to compact districts
 * at 37+ holdings so every room stays readable without extra camera dragging.
 */
export function parkSpacing(count) {
  if (count <= 1) return 1.38;
  if (count <= 4) return 1.42;
  if (count >= 37) return 1;
  const t = Math.log(count / 4) / Math.log(36 / 4);
  return Number((1.42 - 0.28 * t).toFixed(3));
}

function staggeredCells(count, cols) {
  const cells = [];
  for (let index = 0; index < count; index++) {
    const col = index % cols;
    const row = Math.floor(index / cols);
    const u = col + Math.ceil(row / 2);
    const v = col - Math.floor(row / 2);
    cells.push({ u, v });
  }
  return cells;
}

function isConnectedCells(cells) {
  if (cells.length <= 1) return true;
  const keys = new Set(cells.map(({ u, v }) => `${u},${v}`));
  const seen = new Set([`${cells[0].u},${cells[0].v}`]);
  const queue = [cells[0]];
  let head = 0;
  while (head < queue.length) {
    const { u, v } = queue[head++];
    for (const [du, dv] of DIRS) {
      const k = `${u + du},${v + dv}`;
      if (keys.has(k) && !seen.has(k)) {
        seen.add(k);
        queue.push({ u: u + du, v: v + dv });
      }
    }
  }
  return seen.size === cells.length;
}

function fitStaggered(cells, spacing) {
  const positions = [];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const { u, v } of cells) {
    const x = (u * xStep[0] + v * yStep[0]) * spacing;
    const y = (u * xStep[1] + v * yStep[1]) * spacing;
    positions.push({ x, y });
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const left = minX + floorLeft;
  const right = maxX + floorRight;
  const top = minY + floorTop;
  const bottom = maxY + floorBottom;
  const centerX = (left + right) / 2;
  const centerY = (top + bottom) / 2;
  // Preserve floor framing and perimeter breathing space while capping full sprite bounds.
  const scale = Math.min(
    1.38,
    FLOOR_W / (right - left),
    FLOOR_H / (bottom - top),
    (CENTER_X - PARK_SITE.left) / (centerX - minX - artLeft),
    (PARK_SITE.right - CENTER_X) / (maxX + artRight - centerX),
    (CENTER_Y - PARK_SITE.top) / (centerY - minY - artTop),
    (CAP_BOTTOM - CENTER_Y) / (maxY + artBottom - centerY),
  );
  return {
    positions,
    cells,
    spacing,
    left,
    right,
    top,
    bottom,
    scale,
    tx: CENTER_X - centerX * scale,
    ty: CENTER_Y - centerY * scale,
  };
}

/** Default integer lattice coordinates (u, v) optimised for portrait legibility. */
export function defaultParkCells(count) {
  if (count <= 0) return [];
  if (count === 1) return [{ u: 0, v: 0 }];
  const spacing = parkSpacing(count);
  const minCols = count >= 6 ? 2 : 1;
  const maxCols = Math.min(count, Math.max(minCols, Math.ceil(Math.sqrt(count))));
  let best = null;
  for (let cols = minCols; cols <= maxCols; cols++) {
    const cells = staggeredCells(count, cols);
    if (!isConnectedCells(cells)) continue;
    const fitted = fitStaggered(cells, spacing);
    if (!best || fitted.scale > best.scale + 1e-6) best = fitted;
  }
  return best ? best.cells : staggeredCells(count, 1);
}

/** Lay out a nonempty collection on the spaced tile lattice inside the baked lawn. */
export function layoutParkRooms(count) {
  const spacing = parkSpacing(count);
  const cells = defaultParkCells(count);
  return fitStaggered(cells, spacing);
}
