import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Ground, Walker } from '../../lab/pet-motion.js';
import { BIOMES } from '../vendor/core/habitat.js';
import { PARK_TILE } from '../collector/park-map-geometry.js';
import { parkWalkPlan } from '../collector/park-walk.js';
import { habitatDirectory, pocketHabitat } from '../collector/pocket-habitat.js';

const rooms = [
  ...BIOMES.map(biome => ['guest', biome, false]),
  ...['sea', 'reef', 'tidepool'].map(biome => ['fish', biome, true]),
  ['bonk', 'shrine'], ['solana', 'quarry'], ['usd-coin', 'garden'],
];

// Undo the map camera projection to compare tile contacts to live world coordinates.
function world({ x, y }, height) {
  const { xStep: [ax, ay], yStep: [bx, by] } = PARK_TILE;
  const lift = (height - .075) * Math.sqrt((ax / 5) ** 2 + (bx / 5.25) ** 2 - (ay / 5) ** 2 - (by / 5.25) ** 2);
  const det = ax * by - ay * bx;
  return { x: (by * x - bx * (y + lift)) * 5 / det, z: (ay * x - ax * (y + lift)) * 5.25 / det };
}

test('Home routes and entry points fit their own foreground, sandbar or lagoon', () => {
  for (const [id, biome, swim] of rooms) {
    const { walk } = pocketHabitat(id, biome, swim);
    const plan = parkWalkPlan(id, biome, swim ? 'swim' : 'walk');
    assert.ok(walk?.contains(walk.spawn.x, walk.spawn.z), id + ' ' + biome);
    assert.ok(plan.points.at(-1).distance > 16, 'room to move in ' + biome);
    for (const point of plan.points) {
      const { x, z } = world(point, walk.height);
      assert.ok(walk.contains(x, z), id + ' ' + biome);
    }
  }
  assert.notDeepEqual(parkWalkPlan('bonk', 'shrine').points, parkWalkPlan('guest', 'shrine').points);
});

test('saved positions on scenery reset to the perch even with no species filter', () => {
  const walk = pocketHabitat('solana', 'quarry').walk;
  const ground = {
    meta: { x0: -2.27, x1: 2.27, y0: -2.27, y1: 2.27 },
    sample: (x, z) => ({ kind: 'stone', height: x < 0 && z < 0 ? 2 : .075 }),
  };
  for (const start of [{ x: -1, z: -1 }, { x: -20, z: 30 }]) {
    const walker = new Walker(ground, { radius: 1.24, squash: 1, start, walk });
    assert.equal(walker.feet.y, .075);
    assert.ok(Math.hypot(walker.feet.x - walk.spawn.x, walker.feet.z - walk.spawn.z) < .06);
    assert.ok(walker.goTo(-4, 3), 'a tap past the edge still has a reachable destination');
    walker.resize(1.5);
    for (let i = 0; i < 250; i++) {
      const { x, z } = walker.update(i * .05);
      assert.ok(walk.contains(x, z));
    }
  }
});

const magick = spawnSync('magick', ['-version']).status === 0;
test('every walk area clears the shipped terrain, including the space between steps', {
  skip: !magick && 'Install ImageMagick to check the baked ground maps',
}, () => {
  for (const [id, biome, swim] of rooms) {
    const label = id + ' ' + biome;
    const { walk } = pocketHabitat(id, biome, swim);
    const dir = new URL('../collector/' + habitatDirectory(id, biome) + '/', import.meta.url);
    const meta = JSON.parse(readFileSync(new URL('meta.json', dir)));
    const data = execFileSync('magick', [fileURLToPath(new URL(meta.files.ground, dir)), '-depth', '8', 'rgba:-']);
    const ground = new Ground({ data, width: meta.ground.size }, meta.ground, meta.water);
    const kind = swim ? 'water' : 'stone';
    const height = swim ? meta.water : meta.perch[1];
    const check = (x, z) => {
      const point = ground.sample(x, z);
      assert.equal(point.kind, kind, label);
      assert.ok(Math.abs(point.height - height) < .018, label + ' height ' + point.height);
    };
    for (let i = 0; i < 160; i++) {
      const angle = 2 * Math.PI * i / 160;
      const { x, z } = walk.point(Math.cos(angle), Math.sin(angle));
      for (let j = 0; j < 20; j++) {
        const a = 2 * Math.PI * j / 20;
        check(x + walk.clearance * Math.cos(a), z + walk.clearance * Math.sin(a));
      }
    }
    const walker = new Walker(ground, {
      radius: 1.36, squash: .5, start: { x: -1.9, z: -1.9 }, walk,
      allow: cell => cell.kind === kind, random: () => .41,
    });
    assert.ok(walker.grid.spots.length > 60, label + ' room to move');
    for (const i of walker.grid.spots) {
      const { x, z } = walker.grid.cells[i];
      assert.ok(walk.contains(x, z), label);
      check(x, z);
    }
    let time = 0;
    const positions = new Set();
    for (const sign of [-1, 1, -1]) {
      walker.goTo(2 * sign, -2 * sign, { pause: 0 });
      for (let i = 0; i < 180; i++) {
        const { x, z } = walker.update(time += .05);
        positions.add(x.toFixed(2));
        assert.ok(walk.contains(x, z), label);
        check(x, z);
      }
    }
    assert.ok(positions.size > 20, label + ' traverses open floor');
  }
});
