import { strict as assert } from 'node:assert';
import { test } from 'node:test';

import { PARK_SITE, PARK_TILE } from '../collector/park-map-geometry.js';
import { defaultParkCells, layoutParkRooms, parkSpacing } from '../collector/park-site.js';

test('all fitted room sprites stay inside the reserved lawn', () => {
  const { width, height, originX, originY, scale: atlasScale } = PARK_TILE.sprite;
  const counts = [...Array.from({ length: 250 }, (_, index) => index + 1), 500, 1000];
  for (const count of counts) {
    const { positions, scale, tx, ty } = layoutParkRooms(count);
    assert.equal(positions.length, count);
    for (const { x, y } of positions) {
      assert.ok(tx + (x - originX / atlasScale) * scale >= PARK_SITE.left - 1e-8, `${count} rooms, left`);
      assert.ok(tx + (x + (width - originX) / atlasScale) * scale <= PARK_SITE.right + 1e-8, `${count} rooms, right`);
      assert.ok(ty + (y - originY / atlasScale) * scale >= PARK_SITE.top - 1e-8, `${count} rooms, top`);
      assert.ok(ty + (y + (height - originY) / atlasScale) * scale <= PARK_SITE.bottom + 1e-8, `${count} rooms, bottom`);
    }
  }
});

test('adaptive spacing gives small parks breathing room and tightens smoothly as holdings grow', () => {
  assert.ok(parkSpacing(2) >= 1.38, '2 habitats have generous lawn spacing');
  assert.ok(parkSpacing(5) >= 1.35, '5 habitats stay uncrowded');
  assert.ok(parkSpacing(12) >= 1.24, '12 habitats still show clear paths');
  assert.ok(parkSpacing(24) >= 1.15, '24 habitats retain corridor space');
  assert.equal(parkSpacing(49), 1, 'dense 49-room parks switch cleanly to compact layout');
  let prev = parkSpacing(2);
  for (let count = 3; count <= 60; count++) {
    const next = parkSpacing(count);
    assert.ok(next <= prev + 1e-9, `spacing is non-increasing from ${count - 1} (${prev}) to ${count} (${next})`);
    assert.ok(next === 1 || next >= 1.13, `${count} rooms never leave tiny hairline cracks (${next})`);
    prev = next;
  }
});

test('room neighbors share the spaced tile lattice and stay readable at default zoom', () => {
  for (const count of [1, 2, 5, 11, 12, 24, 36, 49]) {
    const { positions, scale, spacing } = layoutParkRooms(count);
    assert.equal(spacing, parkSpacing(count));
    assert.ok(scale >= 0.55, `${count} rooms remain readable at default zoom (${scale})`);
    const cells = defaultParkCells(count);
    assert.equal(cells.length, count);
    const stepX = [PARK_TILE.xStep[0] * spacing, PARK_TILE.xStep[1] * spacing];
    const stepY = [PARK_TILE.yStep[0] * spacing, PARK_TILE.yStep[1] * spacing];
    const connected = new Set([positions[0]]);
    for (const { x, y } of connected) {
      for (const plot of positions) {
        const dx = plot.x - x;
        const dy = plot.y - y;
        if ([stepX, stepY].some(([sx, sy]) =>
          Math.min(Math.hypot(dx - sx, dy - sy), Math.hypot(dx + sx, dy + sy)) < 1e-6)) connected.add(plot);
      }
    }
    assert.equal(connected.size, count, `all rooms stay connected on the spaced lattice in the ${count}-plot park`);
  }
});
