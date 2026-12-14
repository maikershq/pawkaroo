import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createTrafficClock, roadPoint, trafficFrame, trafficSpeed } from '../collector/park-traffic.js';

const fit = { left: -32, top: -50, right: 432, bottom: 850 };

test('shorter Solana slots speed traffic up, with bounded extremes and a neutral fallback', () => {
  assert.equal(trafficSpeed(214, 214), 1);
  assert.ok(trafficSpeed(210, 214) > 1);
  assert.ok(trafficSpeed(218, 214) < 1);
  assert.equal(trafficSpeed(1, 214), 1.55);
  assert.equal(trafficSpeed(5000, 214), .55);
  for (const ms of [null, 0, '400', -1, NaN, Infinity]) {
    assert.equal(trafficSpeed(ms, 200), 1);
    assert.equal(trafficSpeed(220, ms), 1);
  }
});

test('the traffic clock integrates speed without moving cars on sample arrival', async () => {
  let now = 1234567000;
  const first = now;
  let calls = 0;
  const status = {};
  const clock = createTrafficClock(async () => {
    calls++;
    if (calls > 2) throw new Error('offline');
    return { slot: calls, slotMs: calls === 1 ? 375 : 440, baselineSlotMs: 400, sampledAt: now };
  }, status, () => now);
  await clock.sample(false);
  assert.equal(calls, 0);
  await Promise.all([clock.sample(true), clock.sample(true)]);
  assert.equal(calls, 1);
  assert.match(status.textContent, /375 ms/);
  assert.equal(clock.seconds, 0);
  clock.advance(.05);
  assert.ok(clock.seconds > .05 && clock.seconds < .052);
  for (let i = 0; i < 180; i++) clock.advance(.05);
  const before = clock.seconds;
  now += 60_000;
  await clock.sample(true);
  assert.equal(clock.seconds, before);
  assert.match(status.textContent, /440 ms/);
  for (let i = 0; i < 180; i++) clock.advance(.05);
  assert.ok(clock.seconds > before && clock.seconds < before + 9);
  now += 60_000;
  await clock.sample(true);
  assert.match(status.textContent, /440 ms/);
  now = first + 211_000;
  await clock.sample(true);
  assert.doesNotMatch(status.textContent, /440 ms/);
  for (let i = 0; i < 300; i++) clock.advance(.05);
  const steady = clock.seconds;
  clock.advance(.05);
  assert.ok(Math.abs(clock.seconds - steady - .05) < .0001);
});

test('stale, invalid and future readings cannot override ordinary traffic', async () => {
  const now = 1000000;
  for (const data of [null, { sampledAt: now }, { slot: 1, sampledAt: now, slotMs: '370' },
    { slot: 1, slotMs: 370, sampledAt: now - 151000 }, { slot: 1, slotMs: 370, sampledAt: now + 99000 }]) {
    const clock = createTrafficClock(async () => ({ ...data, baselineSlotMs: 400 }), {}, () => now);
    await clock.sample(true);
    clock.advance(.05);
    assert.equal(clock.seconds, .05);
  }
});

test('road lanes follow one painted road across the park and its outskirts', () => {
  for (const [x, y] of [[0, 650], [80, 656], [198, 661], [315, 668], [400, 678]]) {
    const east = roadPoint(x, 1);
    const west = roadPoint(x, -1);
    assert.ok(Math.abs((east.y + west.y) / 2 - y) < 2, `center at ${x}`);
    assert.ok(east.y - west.y >= 11 && east.y - west.y <= 14);
    assert.ok(Math.abs(east.angle) < 10);
  }
  assert.ok(roadPoint(-650, 1).y < roadPoint(0, 1).y);
  assert.ok(roadPoint(1100, 1).y > roadPoint(400, 1).y);
  for (const seam of [0, 400]) {
    assert.ok(Math.abs(roadPoint(seam + 1, 1).angle - roadPoint(seam - 1, 1).angle) < 1);
  }
});

test('traffic stays inside the camera, with no lane collisions or mirrored duplicates', () => {
  assert.deepEqual(trafficFrame(0, { ...fit, bottom: 600 }), []);
  for (let t = 0; t < 90; t += .25) {
    const cars = trafficFrame(t, fit);
    assert.ok(cars.length >= 2 && cars.length <= 6);
    assert.equal(new Set(cars.map(car => car.key)).size, cars.length);
    for (const car of cars) {
      assert.ok(car.x >= fit.left - 40 && car.x <= fit.right + 40);
      assert.equal(car.y, roadPoint(car.x, car.direction).y);
      for (const other of cars) {
        if (car !== other && car.direction === other.direction) assert.ok(Math.abs(car.x - other.x) > 60);
      }
    }
  }
});

test('the terrain bake no longer stamps stationary vehicles on the road', () => {
  const script = readFileSync(new URL('../../../scripts/blender/park_map.py', import.meta.url), 'utf8');
  const landscape = script.slice(script.indexOf('def landscape('), script.indexOf('def camera_and_light('));
  assert.equal(landscape.includes('pickup('), false);
});
