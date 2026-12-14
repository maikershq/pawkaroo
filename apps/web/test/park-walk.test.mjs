import { strict as assert } from 'node:assert';
import { test } from 'node:test';

import { PARK_TILE } from '../collector/park-map-geometry.js';
import { parkWalkPlan, sampleParkWalk } from '../collector/park-walk.js';

test('resident id determines a stable route and independent starting rhythm', () => {
  const plans = Array.from({ length: 49 }, (_, index) => parkWalkPlan(`mint-${index}`, 'mesa'));
  const starts = plans.map((plan) => sampleParkWalk(plan, 0));
  assert.equal(new Set(starts.map(({ x, y }) => `${x},${y}`)).size, plans.length);
  assert.ok(starts.some(({ moving }) => moving));
  assert.ok(starts.some(({ moving }) => !moving));
  assert.ok(new Set(plans.map(({ duration }) => duration.toFixed(1))).size > 10);
  for (const seconds of [0, 0.3, 10, 1_000]) {
    assert.deepEqual(sampleParkWalk(plans[0], seconds), sampleParkWalk(parkWalkPlan('mint-0', 'mesa'), seconds));
  }
  assert.notDeepEqual(starts[0], sampleParkWalk(parkWalkPlan('mint-0', 'garden'), 0));
});

test('every habitat keeps feet in the floor interior through walks and rests', () => {
  const { corners, slots } = PARK_TILE;
  for (const biome of Object.keys(slots)) {
    for (const id of ['mint-a', 'mint-b', 'mint-c']) {
      const plan = parkWalkPlan(id, biome);
      const facing = new Set();
      const activity = new Set();
      let previous = sampleParkWalk(plan, -0.05);
      for (let seconds = 0; seconds < plan.duration + 0.05; seconds += 0.05) {
        const point = sampleParkWalk(plan, seconds);
        assert.ok(Number.isFinite(point.x) && Number.isFinite(point.y), biome);
        assert.ok(point.phase >= 0 && point.phase < 1, biome);
        assert.ok(point.facing === 1 || point.facing === -1, biome);
        for (const [[ax, ay], [bx, by]] of corners.map((corner, index) => [corner, corners[(index + 1) % corners.length]])) {
          const dx = bx - ax;
          const dy = by - ay;
          const clearance = (dx * (point.y - ay) - dy * (point.x - ax)) / Math.hypot(dx, dy);
          assert.ok(clearance >= 8, `${biome} interior clearance: ${clearance}`);
        }
        assert.ok(Math.hypot(point.x - previous.x, point.y - previous.y) <= 1.5, `${biome} stays continuous`);
        if (!point.moving) assert.equal(point.phase, 0);
        if (point.moving && previous.moving && Math.abs(point.x - previous.x) > 0.15) {
          assert.equal(point.facing, Math.sign(point.x - previous.x), `${biome} faces its travel direction`);
        }
        facing.add(point.facing);
        activity.add(point.moving);
        previous = point;
      }
      assert.equal(activity.size, 2, `${biome} both walks and rests`);
      assert.equal(facing.size, 2, `${biome} faces both sides`);
    }
  }
});

test('walking advances the four-frame gait and resumes the same route each cycle', () => {
  const plan = parkWalkPlan('solana', 'courtyard');
  const frames = new Set();
  for (let seconds = -1; seconds < plan.duration; seconds += 1 / 60) {
    const point = sampleParkWalk(plan, seconds);
    const nextCycle = sampleParkWalk(plan, seconds + plan.duration);
    assert.ok(Math.hypot(point.x - nextCycle.x, point.y - nextCycle.y) < 1e-8);
    assert.equal(point.moving, nextCycle.moving);
    assert.equal(point.facing, nextCycle.facing);
    if (point.moving) frames.add(Math.floor(point.phase * 4));
  }
  assert.deepEqual([...frames].sort(), [0, 1, 2, 3]);
});

test('land gait reaches each rest on a planted contact phase with bounded distance steps', () => {
  const plan = parkWalkPlan('sure-footed', 'courtyard');
  for (const leg of plan.legs) {
    const distance = Math.abs(leg.to - leg.from);
    const justBeforeRest = sampleParkWalk(plan, leg.arrive - plan.offset - .0001);
    const planted = sampleParkWalk(plan, leg.arrive - plan.offset);
    assert.ok(leg.stride >= Math.min(5, distance) && leg.stride <= 18, 'stride fits the route');
    assert.equal(distance / leg.stride, leg.steps, 'whole contact steps');
    assert.ok(justBeforeRest.phase > .99, 'final step completes before the rest');
    assert.equal(planted.moving, false);
    assert.equal(planted.phase, 0, 'rest starts on the planted frame');
  }
});

test('every land lane bounds complete step lengths across resident rhythms', () => {
  for (const biome of Object.keys(PARK_TILE.slots)) {
    for (let id = 0; id < 32; id++) {
      const plan = parkWalkPlan(`stride-${id}`, biome);
      for (const leg of plan.legs) {
        assert.ok(leg.arrive - leg.start >= .32 - 1e-10, 'a short shuffle has time to land');
        assert.ok(leg.steps >= 1, 'every moving footpath includes a step');
        assert.ok(leg.stride >= Math.min(5, Math.abs(leg.to - leg.from)) && leg.stride <= 18, `${biome} stride bound`);
        assert.equal(Math.abs(leg.to - leg.from) / leg.stride, leg.steps, `${biome} exact contact count`);
      }
    }
  }
});

test('reversing walkers turn while planted, before their next leg begins', () => {
  const plan = parkWalkPlan('gentle-turn', 'mesa');
  const index = plan.legs.findIndex(({ turning }) => turning);
  assert.notEqual(index, -1);
  const leg = plan.legs[index];
  const next = plan.legs[(index + 1) % plan.legs.length];
  const time = (fraction) => leg.arrive + (leg.end - leg.arrive) * fraction - plan.offset;
  const arriving = sampleParkWalk(plan, time(.1));
  const middle = sampleParkWalk(plan, time(.5));
  const departing = sampleParkWalk(plan, time(.9));
  assert.equal(arriving.moving, false);
  assert.equal(departing.moving, false);
  assert.equal(arriving.phase, 0);
  assert.equal(departing.phase, 0);
  assert.equal(arriving.facing, leg.arriveFacing);
  assert.equal(departing.facing, next.departFacing);
  assert.notEqual(arriving.facing, departing.facing, 'direction changes during the planted pause');
  assert.ok(Math.abs(middle.turn) > 0, 'turn has a visible lean without scaling through zero');
});

test('every lane retains its projected x-axis direction while walking and turning', () => {
  for (const biome of Object.keys(PARK_TILE.slots)) {
    const plan = parkWalkPlan('screen-facing', biome);
    let movingChecks = 0;
    let turnChecks = 0;
    for (const leg of plan.legs) {
      const middle = leg.start + (leg.arrive - leg.start) * .5 - plan.offset;
      const moving = sampleParkWalk(plan, middle);
      const after = sampleParkWalk(plan, middle + .01);
      if (Math.abs(after.x - moving.x) > 1e-5) {
        assert.equal(moving.facing, Math.sign(after.x - moving.x), `${biome} follows its moving tangent`);
        movingChecks++;
      }
      if (!leg.turning) continue;
      const next = plan.legs[leg.next];
      const time = (fraction) => leg.arrive + (leg.end - leg.arrive) * fraction - plan.offset;
      assert.equal(sampleParkWalk(plan, time(.1)).facing, leg.arriveFacing, `${biome} arrives facing its tangent`);
      assert.equal(sampleParkWalk(plan, time(.9)).facing, next.departFacing, `${biome} leaves facing its tangent`);
      turnChecks++;
    }
    assert.ok(movingChecks > 0, `${biome} checks moving direction`);
    assert.ok(turnChecks > 0, `${biome} checks planted turn direction`);
  }
});

test('body plans add restrained land poses without affecting aquatic gait', () => {
  const moment = (plan) => plan.legs[0].start + (plan.legs[0].arrive - plan.legs[0].start) * .32 - plan.offset;
  const waddlePlan = parkWalkPlan('body-waddle', 'garden', 'walk', 'waddle');
  const waddle = sampleParkWalk(waddlePlan, moment(waddlePlan));
  const quadrupedPlan = parkWalkPlan('body-quad', 'garden', 'walk', 'quadruped');
  const quadruped = sampleParkWalk(quadrupedPlan, moment(quadrupedPlan));
  const waderPlan = parkWalkPlan('body-wader', 'garden', 'walk', 'wader');
  const wader = sampleParkWalk(waderPlan, moment(waderPlan));
  const swimPlan = parkWalkPlan('body-swim', 'sea', 'swim', 'waddle');
  const swim = sampleParkWalk(swimPlan, moment(swimPlan));
  assert.ok(Math.abs(waddle.roll) > 0 && waddle.lift > 0, 'waddle rolls in alternating steps');
  assert.ok(quadruped.lift > 0 && Math.abs(quadruped.lean) > 0, 'quadruped trots');
  assert.ok(wader.lift > 0 && Math.abs(wader.lean) > 0, 'wader has a high, light step');
  assert.deepEqual({ lift: swim.lift, lean: swim.lean, roll: swim.roll }, { lift: 0, lean: 0, roll: 0 });
});

test('swim routes stay in the three lake corridors and animate without land lanes', () => {
  const { xStep: [ax, ay], yStep: [bx, by] } = PARK_TILE;
  const determinant = ax * by - ay * bx;
  const floor = ({ x, y }) => {
    const a = (by * x - bx * y) * 5 / determinant;
    const b = (ax * y - ay * x) * 5.25 / determinant;
    return { u: (a + b) / Math.SQRT2, v: (b - a) / Math.SQRT2 };
  };
  // The dry region is the flat top of the sandbar in pawkaroo_coast.lagoon.
  const sand = ({ u, v }) => ((u + .27) / 1.36) ** 2 + ((v + 1.285) / .60) ** 2 < 1;
  const contains = ({ u, v }) => u > -1.16 && u < .46 && v > -.22 && v < .6;
  for (const biome of ['sea', 'reef', 'tidepool']) {
    for (const mint of ['4FZx6dEXdq22xC7mviT7a4w8botD4Fpbay3MnoVALzB6', '8oNKiUVaHssErFLe8dDbgB6pXmXUxAvr3YFtVemBXeQP']) {
      const swim = parkWalkPlan(mint, biome, 'swim');
      const walk = parkWalkPlan(mint, biome, 'walk');
      let strokes = false;
      assert.equal(swim.motion, 'swim');
      for (let time = 0; time < Math.max(swim.duration, walk.duration); time += .025) {
        const point = sampleParkWalk(swim, time);
        assert.ok(contains(floor(point)), `${biome} water contact`);
        assert.ok(sand(floor(sampleParkWalk(walk, time))), `${biome} dry contact`);
        if (point.moving && point.phase > 0) strokes = true;
      }
      assert.ok(strokes, `${biome} has a repeating swim stroke`);
    }
  }
  assert.throws(() => parkWalkPlan('fish', 'forge', 'swim'), /no swim route/);
});
