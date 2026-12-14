import { strict as assert } from 'node:assert';
import { test } from 'node:test';

import { PARK_SITE, PARK_TILE } from '../collector/park-map-geometry.js';
import { defaultParkCells, layoutParkRooms } from '../collector/park-site.js';
import {
  PARK_LAYOUT_PREFIX,
  candidateDropCells,
  clearParkLayout,
  fromParkLattice,
  loadParkLayout,
  moveHabitatCell,
  resolveParkLayout,
  saveParkLayout,
  snapDropCell,
  toParkLattice,
} from '../collector/park-layout.js';

const { sprite } = PARK_TILE;
const artLeft = -sprite.originX / sprite.scale;
const artRight = (sprite.width - sprite.originX) / sprite.scale;
const artTop = -sprite.originY / sprite.scale;
const artBottom = (sprite.height - sprite.originY) / sprite.scale;

function makeResidents(count) {
  return Array.from({ length: count }, (_, i) => ({ id: `asset-${i}`, name: `Asset ${i}`, symbol: `A${i}` }));
}

function makeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    keys: () => [...map.keys()],
  };
}

function assertSpritesInSite(layout, label) {
  const { positions, scale, tx, ty } = layout;
  for (const { x, y } of positions) {
    assert.ok(tx + (x + artLeft) * scale >= PARK_SITE.left - 1e-6, `${label}: left`);
    assert.ok(tx + (x + artRight) * scale <= PARK_SITE.right + 1e-6, `${label}: right`);
    assert.ok(ty + (y + artTop) * scale >= PARK_SITE.top - 1e-6, `${label}: top`);
    assert.ok(ty + (y + artBottom) * scale <= PARK_SITE.bottom + 1e-6, `${label}: bottom`);
  }
}

test('lattice transforms round-trip integer coordinates accurately across spacings', () => {
  for (const spacing of [1, 1.24, 1.42]) {
    for (const [u, v] of [[0, 0], [1, 0], [0, 1], [-2, 3], [4, -5]]) {
      const { x, y } = fromParkLattice(u, v, spacing);
      const [ru, rv] = toParkLattice(x, y, spacing);
      assert.ok(Math.abs(ru - u) < 1e-9);
      assert.ok(Math.abs(rv - v) < 1e-9);
    }
  }
});

test('resolveParkLayout matches layoutParkRooms identically when no custom positions exist', () => {
  for (const count of [1, 2, 5, 12, 16, 49]) {
    const base = layoutParkRooms(count);
    const resolved = resolveParkLayout(makeResidents(count), null);
    assert.equal(resolved.custom, false);
    assert.equal(resolved.scale, base.scale);
    assert.equal(resolved.tx, base.tx);
    assert.equal(resolved.ty, base.ty);
    assert.deepEqual(resolved.positions, base.positions);
    assert.equal(resolved.cells.length, count);
    assert.deepEqual(resolved.cells, defaultParkCells(count));
  }
});

test('moving a habitat onto an empty lawn cell keeps other tiles pinned when fitting in PARK_SITE', () => {
  const residents = makeResidents(5);
  const initial = resolveParkLayout(residents, null);
  const { cells: candidates } = candidateDropCells(initial, 0);
  const emptyTarget = candidates.find((c) => c.occupiedBy === null && !(c.u === initial.cells[0].u && c.v === initial.cells[0].v));
  assert.ok(emptyTarget, 'a 5-room park exposes empty drop cells on the lawn');

  const saved = moveHabitatCell(residents, initial, 0, emptyTarget);
  const next = resolveParkLayout(residents, saved);
  assert.equal(next.custom, true);
  assert.deepEqual(next.cells[0], { u: emptyTarget.u, v: emptyTarget.v });
  for (let i = 1; i < 5; i++) {
    assert.deepEqual(next.cells[i], initial.cells[i], `room ${i} stays on its lattice cell`);
  }
  assertSpritesInSite(next, '5-room custom move');
});

test('moving a single habitat on the lawn actually moves its rendered position instead of re-centering', () => {
  const residents = makeResidents(1);
  const initial = resolveParkLayout(residents, null);
  const { cells: candidates } = candidateDropCells(initial, 0);
  const movedTarget = candidates.find((c) => c.occupiedBy === null && (c.u !== 0 || c.v !== 0));
  assert.ok(movedTarget, 'a 1-room park still has empty drop cells on the lawn');

  const saved = moveHabitatCell(residents, initial, 0, movedTarget);
  const next = resolveParkLayout(residents, saved);
  const oldScreenX = initial.tx + initial.positions[0].x * initial.scale;
  const oldScreenY = initial.ty + initial.positions[0].y * initial.scale;
  const newScreenX = next.tx + next.positions[0].x * next.scale;
  const newScreenY = next.ty + next.positions[0].y * next.scale;
  assert.ok(Math.hypot(newScreenX - oldScreenX, newScreenY - oldScreenY) > 15, 'single habitat visibly moves on the lawn');
  assertSpritesInSite(next, '1-room custom move');
});

test('dropping onto an occupied habitat swaps both positions cleanly', () => {
  const residents = makeResidents(5);
  const initial = resolveParkLayout(residents, null);
  const target = { u: initial.cells[2].u, v: initial.cells[2].v };
  const saved = moveHabitatCell(residents, initial, 0, target);
  const next = resolveParkLayout(residents, saved);
  assert.equal(next.custom, true);
  assert.deepEqual(next.cells[0], initial.cells[2]);
  assert.deepEqual(next.cells[2], initial.cells[0]);
  assert.equal(next.scale, initial.scale);
  assert.equal(next.tx, initial.tx);
  assert.equal(next.ty, initial.ty);
});

test('all park sizes expose valid drop targets and preserve PARK_SITE containment after custom moves', () => {
  for (const count of [1, 2, 4, 5, 12, 16, 49]) {
    const residents = makeResidents(count);
    const initial = resolveParkLayout(residents, null);
    const { cells: candidates } = candidateDropCells(initial, 0);
    const empty = candidates.filter((c) => c.occupiedBy === null && !(c.u === initial.cells[0].u && c.v === initial.cells[0].v));
    assert.ok(empty.length >= 1, `${count} rooms always have at least one empty candidate cell`);
    const saved = moveHabitatCell(residents, initial, 0, empty[0]);
    const next = resolveParkLayout(residents, saved);
    assertSpritesInSite(next, `${count}-room expanded move`);
  }
});

test('new tokens, departed tokens, and colliding saved entries resolve without duplicates or crashes', () => {
  const residents = makeResidents(4);
  // asset-0 and asset-1 collide on (1, 1); asset-99 departed; asset-2 and asset-3 are new
  const saved = {
    'asset-0': [1, 1],
    'asset-1': [1, 1],
    'asset-99': [2, 0],
    'asset-2': ['bad', null],
  };
  const next = resolveParkLayout(residents, saved);
  const keys = new Set(next.cells.map(({ u, v }) => `${u},${v}`));
  assert.equal(keys.size, 4, 'every resident receives a unique cell');
  assert.deepEqual(next.cells[0], { u: 1, v: 1 });
  assertSpritesInSite(next, 'collision recovery');
});

test('snapDropCell picks the nearest candidate cell within spaced range and returns null far off-lawn', () => {
  const residents = makeResidents(5);
  const layout = resolveParkLayout(residents, null);
  const candidates = candidateDropCells(layout, 0);
  const target = candidates.cells.find((c) => c.occupiedBy === 2);
  const hit = snapDropCell(candidates, target.x + 5, target.y - 4, layout.spacing);
  assert.equal(hit?.u, target.u);
  assert.equal(hit?.v, target.v);
  assert.equal(snapDropCell(candidates, 5000, 5000, layout.spacing), null);
});

test('storage helpers scope layouts per wallet, validate data, and clear cleanly', () => {
  const storage = makeStorage();
  const owner = '7EYnhQoR9YM3N7UoaKRoA44Uy8JeaZV3qyouov87awMs';
  assert.equal(loadParkLayout(storage, owner), null);
  saveParkLayout(storage, owner, { solana: [1, -1], bonk: [0, 1] });
  assert.ok(storage.keys().includes(`${PARK_LAYOUT_PREFIX}${owner}`));
  assert.deepEqual(loadParkLayout(storage, owner), { solana: [1, -1], bonk: [0, 1] });
  assert.equal(loadParkLayout(storage, 'OtherWallet11111111111111111111111111111111'), null);

  clearParkLayout(storage, owner);
  assert.equal(loadParkLayout(storage, owner), null);

  storage.setItem(`${PARK_LAYOUT_PREFIX}${owner}`, '{not valid json');
  assert.equal(loadParkLayout(storage, owner), null);
});
