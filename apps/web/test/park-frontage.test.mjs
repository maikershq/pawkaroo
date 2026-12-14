import { strict as assert } from 'node:assert';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

import { groveTree, parkFrontage, parkFrontageLayout } from '../collector/park-frontage.js';
import { PARK_TILE } from '../collector/park-map-geometry.js';
import { layoutParkRooms } from '../collector/park-site.js';

const { xStep, yStep } = PARK_TILE;
const floorArea = Math.abs(xStep[0] * yStep[1] - xStep[1] * yStep[0]);

function area(points) {
  return points.reduce((sum, [x, y], index) => {
    const [nx, ny] = points[(index + 1) % points.length];
    return sum + x * ny - y * nx;
  }, 0) / 2;
}

test('the apron wraps each spaced island or fused district cleanly without duplicating tile edges', () => {
  for (const count of [1, 2, 5, 11, 12, 17, 24, 36, 49, 150]) {
    const transform = layoutParkRooms(count);
    const { loops, edges, paths } = parkFrontageLayout(transform.positions, transform);
    const totalArea = loops.reduce((sum, loop) => sum + area(loop), 0);
    assert.ok(Math.abs(totalArea - count * floorArea * transform.scale ** 2) < 1e-5, `${count} rooms total apron area`);
    if (transform.spacing > 1.03 && count > 1) {
      assert.equal(loops.length, count, `${count} spaced habitats each get their own island outline`);
      assert.equal(edges.length, count * 4);
      assert.ok(paths.length >= count - 1, `${count} spaced habitats have connecting garden paths`);
    } else {
      assert.equal(loops.length, 1, `${count} compact rooms merge into one district apron`);
      assert.equal(loops[0].length, edges.length);
    }
  }
});

test('connecting garden paths unify spaced parks and detached custom islands without crossing any floor', () => {
  for (const count of [2, 5, 8, 12, 20, 30, 36]) {
    const transform = layoutParkRooms(count);
    const { scale, tx, ty, positions } = transform;
    const floors = positions.map(({ x, y }) => PARK_TILE.corners.map(([cx, cy]) => [tx + (x + cx) * scale, ty + (y + cy) * scale]));
    const { paths } = parkFrontageLayout(positions, transform);
    assert.ok(paths.length >= count - 1, `${count} spaced habitats are linked`);
    // Verify graph connectivity across all habitats via path links.
    const adj = Array.from({ length: count }, () => []);
    for (const p of paths) {
      adj[p.from].push(p.to);
      adj[p.to].push(p.from);
    }
    const visited = new Set([0]);
    const queue = [0];
    while (queue.length) {
      const curr = queue.shift();
      for (const next of adj[curr]) {
        if (!visited.has(next)) { visited.add(next); queue.push(next); }
      }
    }
    assert.equal(visited.size, count, `all ${count} habitats are reachable through garden paths`);
    // Interior path midpoints must never cut through any habitat floor.
    for (const path of paths) {
      for (const section of path.sections.slice(1, -1)) {
        const [x, y] = section.center;
        const hitsFloor = floors.some((corners) => corners.every(([ax, ay], idx) => {
          const [bx, by] = corners[(idx + 1) % corners.length];
          return (bx - ax) * (y - ay) - (by - ay) * (x - ax) > 0.2;
        }));
        assert.equal(hitsFloor, false, `${count}-room path stays clear of room interiors`);
      }
    }
  }

  // Disconnected custom layout (user dragged one habitat far across the lawn) gets a curved MST bridge.
  const spacing = 1.38;
  const cells = [{ u: 0, v: 0 }, { u: 1, v: 0 }, { u: -2, v: 1 }];
  const positions = cells.map(({ u, v }) => ({
    x: (u * xStep[0] + v * yStep[0]) * spacing,
    y: (u * xStep[1] + v * yStep[1]) * spacing,
  }));
  const transform = { scale: 0.72, tx: 220, ty: 380, spacing };
  const { paths } = parkFrontageLayout(positions, transform);
  assert.ok(paths.some((p) => p.kind === 'bridge'), 'detached custom habitat gets a curved bridge path');
  assert.equal(paths.length, 2, 'three habitats form one connected path tree');

  // Reordering plots (e.g. painter-order sort after dragging slot 0 to bottom-right) keeps paths exact.
  const shuffled = [positions[2], positions[0], positions[1]];
  const shuffledOut = parkFrontageLayout(shuffled, transform);
  assert.equal(shuffledOut.paths.length, 2, 'plot array order never scrambles path endpoints');
  for (const path of shuffledOut.paths) {
    assert.ok(path.sections.slice(1, -1).every(({ center: [x, y] }) =>
      shuffled.every(({ x: px, y: py }) => Math.hypot(x - (transform.tx + px * transform.scale), y - (transform.ty + py * transform.scale)) > 20)),
    'reordered plots never generate diagonal room-crossing paths');
  }
});

test('the outline follows concave corners and preserves an interior gap', () => {
  const plots = [];
  for (let u = -1; u < 2; u++) {
    for (let v = -1; v < 2; v++) {
      if (u === 0 && v === 0) continue;
      plots.push({ x: u * xStep[0] + v * yStep[0], y: u * xStep[1] + v * yStep[1] });
    }
  }
  const transform = { scale: .8, tx: 200, ty: 400 };
  const { loops } = parkFrontageLayout(plots, transform);
  assert.equal(loops.length, 2);
  assert.ok(Math.abs(loops.reduce((sum, loop) => sum + area(loop), 0) - 8 * floorArea * .8 ** 2) < 1e-6);
  assert.ok(loops.some((loop) => area(loop) < 0));
});

test('the entrance connects to an exposed wall and stays clear of all floor interiors', () => {
  const counts = [...Array.from({ length: 75 }, (_, index) => index + 1), 100, 150, 500, 1000];
  for (const count of counts) {
    const transform = layoutParkRooms(count);
    const { scale, tx, ty, positions } = transform;
    const floors = positions.map(({ x, y }) => PARK_TILE.corners.map(([cx, cy]) => [tx + (x + cx) * scale, ty + (y + cy) * scale]));
    const { trail } = parkFrontageLayout(positions, transform);
    assert.ok(trail, `${count} rooms have a usable route`);
    assert.deepEqual(trail.sections[0].center, [201.4, 619.4]);
    assert.deepEqual(trail.sections.at(-1).center, trail.entry);
    assert.ok(trail.edge.normal[1] > 0);
    for (let section = 1; section < trail.sections.length; section++) {
      const { left, right } = trail.sections[section];
      const previous = trail.sections[section - 1];
      for (const along of [0, .5, 1]) {
        for (const across of [0, .25, .5, .75, 1]) {
          const x = (1 - along) * (previous.left[0] * (1 - across) + previous.right[0] * across)
            + along * (left[0] * (1 - across) + right[0] * across);
          const y = (1 - along) * (previous.left[1] * (1 - across) + previous.right[1] * across)
            + along * (left[1] * (1 - across) + right[1] * across);
          assert.ok(y <= 619.4 + 1e-8, `${count} rooms stay north of the roadside landing`);
          const occupied = floors.some((corners) => corners.every(([ax, ay], index) => {
            const [bx, by] = corners[(index + 1) % corners.length];
            return (bx - ax) * (y - ay) - (by - ay) * (x - ax) > .005;
          }));
          assert.equal(occupied, false, `${count} rooms have clear entry paving`);
        }
      }
    }
  }
});

test('frontage SVG leaves room links and camera input available', () => {
  assert.equal(parkFrontage([], {}), '');
  const transform = layoutParkRooms(49);
  const svg = parkFrontage(transform.positions, transform);
  assert.match(svg, /class="park-frontage" aria-hidden="true" pointer-events="none"/);
  assert.doesNotMatch(svg, /<a\b|<text\b|NaN|Infinity/);
});

test('lazy tree crowns and roadside flowers share the paints on the park layer', () => {
  const fit = layoutParkRooms(3);
  const layer = parkFrontage(fit.positions, fit);
  const crowns = Array.from({ length: 9 }, (_, tone) =>
    groveTree({ point: [50, 200], size: 1, tone }, tone)).join('');
  const paints = [...layer.matchAll(/Gradient id="([^"]+)"/g)].map(([, id]) => id);
  assert.equal(paints.length, new Set(paints).size);
  for (const [, id] of (layer + crowns).matchAll(/url\(#([^)]+)\)/g)) {
    assert.ok(paints.includes(id), `missing park paint ${id}`);
  }
});

test('phone-scale trees and both planted verges stay outside the rooms, trail and garden paths', () => {
  for (const count of [1, 5, 11, 16, 49, 150]) {
    const fit = layoutParkRooms(count);
    const site = parkFrontageLayout(fit.positions, fit);
    assert.ok(site.trees.length >= 10, `${count} rooms leave a planted perimeter`);
    assert.deepEqual(site.trees, parkFrontageLayout(fit.positions, fit).trees);
    assert.ok(site.trees.some(({ tone }) => tone % 4 < 2));
    assert.ok(site.trees.some(({ tone }) => tone % 4 >= 2));
    const floors = fit.positions.map(({ x, y }) => PARK_TILE.corners.map(([cx, cy]) =>
      [fit.tx + (x + cx) * fit.scale, fit.ty + (y + cy) * fit.scale]));
    const before = [];
    for (const { point, bounds } of site.trees) {
      assert.ok(bounds.bottom - bounds.top >= 30);
      assert.ok(before.every(([px, py]) => Math.hypot(point[0] - px, point[1] - py) >= 30));
      before.push(point);
      for (let x = bounds.left; x <= bounds.right; x += 2) {
        for (let y = bounds.top; y <= bounds.bottom; y += 2) {
          const inFloor = floors.some((corners) => corners.every(([ax, ay], index) => {
            const [bx, by] = corners[(index + 1) % corners.length];
            return (bx - ax) * (y - ay) - (by - ay) * (x - ax) > .005;
          }));
          assert.equal(inFloor, false, `${count} rooms stay clear of tree crowns`);
        }
      }
      for (const { left, right } of site.trail.sections) {
        assert.ok(Math.max(left[0], right[0]) < bounds.left || Math.min(left[0], right[0]) > bounds.right
          || Math.max(left[1], right[1]) < bounds.top || Math.min(left[1], right[1]) > bounds.bottom,
        `${count} rooms keep the walk clear`);
      }
      for (const path of site.paths) {
        for (const { left, right } of path.sections) {
          assert.ok(Math.max(left[0], right[0]) < bounds.left || Math.min(left[0], right[0]) > bounds.right
            || Math.max(left[1], right[1]) < bounds.top || Math.min(left[1], right[1]) > bounds.bottom,
          `${count} rooms keep connecting garden paths clear of trees`);
        }
      }
    }
    assert.ok((parkFrontage(fit.positions, fit).match(/park-verge-flowers/g) ?? []).length >= 4);
  }
});

test('only tree crowns sway, with staggered motion scoped to active Home', async () => {
  const fit = layoutParkRooms(49);
  const svg = parkFrontageLayout(fit.positions, fit).trees.map(groveTree).join('');
  const trees = [...svg.matchAll(/class="park-grove-tree"[\s\S]*?(?=class="park-grove-tree"|$)/g)];
  const timings = new Set();
  assert.ok(trees.length >= 10);
  for (const [tree] of trees) {
    const crown = tree.match(/class="park-grove-crown" style="--park-wind-duration:([\d.]+)s;--park-wind-delay:(-[\d.]+)s"/);
    assert.ok(crown, 'each tree has one independently timed crown');
    const trunk = tree.indexOf('fill="url(#park-bark)"');
    assert.ok(trunk >= 0 && trunk < crown.index, 'the planted trunk is outside the animated group');
    timings.add(crown[0]);
  }
  assert.ok(timings.size > 5);
  const css = await readFile(new URL('../collector/park-wind.css', import.meta.url), 'utf8');
  assert.match(css, /@media \(prefers-reduced-motion: no-preference\)\s*\{\s*#home\[data-ambient="active"\] \.park-grove-crown\s*\{/);
  assert.equal(css.match(/\banimation:/g)?.length, 1);
});
