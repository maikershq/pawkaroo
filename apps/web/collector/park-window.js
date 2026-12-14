import { PARK_TILE } from './park-map-geometry.js';
import { TERRAIN_REV } from './pocket-habitat.js';

const MARGIN = 32;
export const PARK_WORLD = { left: -800, right: 1200, top: -400, bottom: 1200 };
const CELL = 100;
const BLEED = CELL * 2 / 240; // Two source pixels overlap on each edge.
const NS = 'http://www.w3.org/2000/svg';

/** Invert the camera without per-room layout reads or moving hit boxes. */
export function parkWindow({ x, y, scale }, { map, width, height }, margin = MARGIN) {
  const units = Math.min((map.right - map.left) / 400, (map.bottom - map.top) / 800);
  const left = (map.left + map.right) / 2 - 200 * units;
  const top = (map.top + map.bottom) / 2 - 400 * units;
  return {
    left: ((-margin - x) / scale - left) / units,
    top: ((-margin - y) / scale - top) / units,
    right: ((width + margin - x) / scale - left) / units,
    bottom: ((height + margin - y) / scale - top) / units,
  };
}

export function roomInWindow({ x, y }, { tx, ty, scale }, bounds) {
  const { sprite } = PARK_TILE;
  const left = tx + (x - sprite.originX / sprite.scale) * scale;
  const top = ty + (y - sprite.originY / sprite.scale) * scale;
  return left < bounds.right && top < bounds.bottom &&
    left + sprite.width / sprite.scale * scale > bounds.left &&
    top + sprite.height / sprite.scale * scale > bounds.top;
}

// Keep the full world behind even exceptionally tall or wide camera windows.
export function parkFrame(width, height, fit) {
  const scale = Math.max(Math.min((fit.right - fit.left) / 400, (fit.bottom - fit.top) / 800),
    width / (PARK_WORLD.right - PARK_WORLD.left), height / (PARK_WORLD.bottom - PARK_WORLD.top));
  const box = (w, h) => ({
    left: (width - w * scale) / 2, right: (width + w * scale) / 2,
    top: (height - h * scale) / 2, bottom: (height + h * scale) / 2,
  });
  return { map: box(400, 800), world: box(PARK_WORLD.right - PARK_WORLD.left, PARK_WORLD.bottom - PARK_WORLD.top) };
}

export function terrainCells(bounds) {
  const cells = [];
  // The park and camp have their own center. Larger outer tiles share a
  // continuous landscape, so neither the entrance nor the river repeats.
  function collect(left, top, right, bottom, size, outer) {
    const x0 = Math.max(0, Math.floor((bounds.left - left) / size));
    const y0 = Math.max(0, Math.floor((bounds.top - top) / size));
    for (let row = y0; top + row * size < Math.min(bounds.bottom, bottom); row++) {
      for (let col = x0; left + col * size < Math.min(bounds.right, right); col++) {
        const x = left + col * size;
        const y = top + row * size;
        if (outer && x >= 0 && x < 400 && y >= 0 && y < 800) continue;
        cells.push({ x, y, col, row, outer, size });
      }
    }
  }
  collect(0, 0, 400, 800, CELL, false);
  collect(PARK_WORLD.left, PARK_WORLD.top, PARK_WORLD.right, PARK_WORLD.bottom, CELL * 2, true);
  return cells;
}

export function mountParkTerrain(layer) {
  const tiles = new Map();
  let camp = false;
  let bounds;
  function update() {
    const keep = new Set();
    for (const { x, y, col, row, size, outer } of bounds ? terrainCells(bounds) : []) {
      const area = outer ? 'world' : camp ? 'camp' : 'park';
      const key = `${area}/${col}-${row}`;
      keep.add(key);
      if (tiles.has(key)) continue;
      const image = layer.ownerDocument.createElementNS(NS, 'image');
      image.setAttribute('x', x - BLEED);
      image.setAttribute('y', y - BLEED);
      image.setAttribute('width', size + 2 * BLEED);
      image.setAttribute('height', size + 2 * BLEED);
      image.setAttribute('href', `collector/terrain/${key}.webp?v=${TERRAIN_REV}`);
      layer.append(image);
      tiles.set(key, image);
    }
    for (const [key, image] of tiles) {
      if (keep.has(key)) continue;
      image.removeAttribute('href');
      image.remove();
      tiles.delete(key);
    }
  }
  return {
    setView(value) { bounds = value; update(); },
    setCamp(value) {
      if (camp === value) return;
      camp = value;
      update();
    },
  };
}
