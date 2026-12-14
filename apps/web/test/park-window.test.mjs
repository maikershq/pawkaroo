import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mountParkTerrain, parkFrame, PARK_WORLD, parkWindow, terrainCells, roomInWindow } from '../collector/park-window.js';
import { constrainCamera } from '../collector/park-camera.js';
import { layoutParkRooms } from '../collector/park-site.js';
import { PARK_TILE } from '../collector/park-map-geometry.js';
import { habitatMapSvg } from '../collector/views.js';

const geometry = { width: 400, height: 900, map: { left: 0, right: 400, top: 50, bottom: 850 } };
const fit = parkWindow({ x: 0, y: 0, scale: 1 }, geometry);
const zoom = parkWindow({ x: -600, y: -1350, scale: 4 }, geometry);

test('one camera window accounts for centering, zoom and 32 screen pixels of overscan', () => {
  assert.deepEqual(fit, { left: -32, top: -82, right: 432, bottom: 882 });
  assert.deepEqual(zoom, { left: 142, top: 279.5, right: 258, bottom: 520.5 });
  const wide = parkWindow({ x: 0, y: 0, scale: 1 },
    { width: 1000, height: 400, map: { left: 400, right: 600, top: 0, bottom: 400 } });
  assert.equal(wide.left, -864);
  assert.equal(wide.top, -64);
});

test('terrain streams only intersecting cells from the continuous landscape', () => {
  assert.equal(terrainCells(fit).length, 48);
  assert.equal(terrainCells(zoom).length, 8);
  const cells = terrainCells({ left: -900, top: -500, right: 1300, bottom: 1300 });
  assert.equal(cells.filter(c => c.outer).length, 72);
  assert.equal(cells.filter(c => !c.outer).length, 32);
  assert.equal(new Set(cells.map(c => [c.outer, c.col, c.row].join('/'))).size, cells.length);
  for (let x = -750; x < 1200; x += 100) {
    for (let y = -350; y < 1200; y += 100) {
      assert.equal(cells.filter(c => c.x <= x && c.x + c.size > x && c.y <= y && c.y + c.size > y).length, 1);
    }
  }
});

test('room visibility includes tall roofs and excludes the overflowing atlas and walk strip', () => {
  const site = layoutParkRooms(50);
  const count = bounds => site.positions.filter(pos => roomInWindow(pos, site, bounds)).length;
  const floorOnly = bounds => site.positions.filter(({ x, y }) => {
    const minY = site.ty + (y - 42.3) * site.scale;
    const maxY = site.ty + (y + 42.3) * site.scale;
    const minX = site.tx + (x - 68.1) * site.scale;
    const maxX = site.tx + (x + 68.1) * site.scale;
    return minX < bounds.right && maxX > bounds.left && minY < bounds.bottom && maxY > bounds.top;
  }).length;
  assert.equal(count(fit), 50);
  assert.equal(count(zoom), 32);
  assert.ok(count(zoom) > floorOnly(zoom), 'includes tall roofs crossing the bottom edge');
  const unit = { tx: 0, ty: 0, scale: 1 };
  assert.equal(roomInWindow({ x: 200, y: 590 }, unit, zoom), true);
  assert.equal(roomInWindow({ x: 200, y: 600 }, unit, zoom), false);
  assert.equal(roomInWindow({ x: 340, y: 400 }, unit, zoom), false);
});

test('all pan limits stay inside the generated world in portrait, landscape and ultrawide', () => {
  for (const [width, height] of [[393, 873], [873, 393], [320, 1500], [3440, 900], [2560, 380]]) {
    const fitWidth = Math.min(width, .94 * height);
    const area = { width, height, ...parkFrame(width, height,
      { left: 0, right: fitWidth, top: 0, bottom: 2 * fitWidth }) };
    for (const scale of [1, 1.4, 2, 4, 9]) {
      for (const x of [-99999, 0, 99999]) for (const y of [-99999, 0, 99999]) {
        const view = parkWindow(constrainCamera({ x, y, scale }, area), area, 0);
        assert.ok(view.left >= PARK_WORLD.left - .001 && view.right <= PARK_WORLD.right + .001);
        assert.ok(view.top >= PARK_WORLD.top - .001 && view.bottom <= PARK_WORLD.bottom + .001);
        if (x !== 0) assert.ok(Math.abs(x > 0 ? view.left - PARK_WORLD.left : view.right - PARK_WORLD.right) < .001);
        if (y !== 0) assert.ok(Math.abs(y > 0 ? view.top - PARK_WORLD.top : view.bottom - PARK_WORLD.bottom) < .001);
      }
    }
  }
});

test('the initial map retains every wallet link without requesting any room artwork', () => {
  const rooms = Array.from({ length: 100 }, (_, i) =>
    ({ biome: 'sea', resident: { id: 'asset-' + i, name: 'Fish' } }));
  const map = habitatMapSvg(rooms);
  assert.equal(map.match(/class="habitat-link"/g).length, 100);
  assert.equal(map.match(/class="habitat-floor"/g).length, 100);
  assert.equal(/<image\b|class="park-critter"|class="habitat-scenery"/.test(map), false);
});

test('panning reuses overlapping terrain, retires old cells and drops every source off Home', () => {
  const nodes = new Set();
  const layer = {
    ownerDocument: {
      createElementNS(ns, name) {
        assert.equal(ns, 'http://www.w3.org/2000/svg');
        assert.equal(name, 'image');
        return {
          setAttribute(key, value) { this[key] = value; },
          removeAttribute(key) { delete this[key]; },
          remove() { nodes.delete(this); },
        };
      },
    },
    append(node) { nodes.add(node); },
  };
  const terrain = mountParkTerrain(layer);
  terrain.setCamp(true);
  assert.equal(nodes.size, 0);
  terrain.setView(zoom);
  assert.equal(nodes.size, 8);
  const before = [...nodes];
  assert.ok(before.every(node => node.href.includes('/camp/')));
  terrain.setView({ ...zoom, left: zoom.left + 100, right: zoom.right + 100 });
  assert.equal(nodes.size, 8);
  assert.equal(before.filter(node => nodes.has(node)).length, 4);
  assert.equal(before.filter(node => !node.href).length, 4);
  terrain.setCamp(false);
  assert.ok(before.every(node => !node.href));
  assert.ok([...nodes].every(node => node.href.includes('/park/')));
  terrain.setView(null);
  assert.equal(nodes.size, 0);
});

test('all 72 outer tiles contain distinct artwork and a two-pixel bleed', () => {
  const hashes = new Set();
  for (const { col, row, outer } of terrainCells(PARK_WORLD)) {
    if (!outer) continue;
    const data = readFileSync(new URL(`../collector/terrain/world/${col}-${row}.webp`, import.meta.url));
    assert.equal(data.toString('ascii', 12, 16), 'VP8 ');
    assert.equal(data.readUInt16LE(26) & 0x3fff, 484);
    assert.equal(data.readUInt16LE(28) & 0x3fff, 484);
    hashes.add(createHash('sha256').update(data).digest('hex'));
  }
  assert.equal(hashes.size, 72);
});

test('both terrain sets include edge overlap and all individual room crops are packaged', () => {
  const check = (path, width, height) => {
    const data = readFileSync(new URL('../collector/terrain/' + path + '.webp', import.meta.url));
    assert.equal(data.toString('ascii', 12, 16), 'VP8L');
    const dimensions = data.readUInt32LE(21);
    assert.equal(1 + (dimensions & 0x3fff), width);
    assert.equal(1 + ((dimensions >>> 14) & 0x3fff), height);
  };
  for (const map of ['park', 'camp']) {
    for (let x = 0; x < 4; x++) for (let y = 0; y < 8; y++) check(`${map}/${x}-${y}`, 244, 244);
  }
  for (const biome of Object.keys(PARK_TILE.slots)) {
    check('rooms/' + biome, PARK_TILE.sprite.width, PARK_TILE.sprite.height);
  }
});
