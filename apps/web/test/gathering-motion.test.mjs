import assert from 'node:assert/strict';
import test from 'node:test';

import { GATHERING_LOOP_SECONDS, sampleGatheringPose } from '../collector/gathering-motion.js';

const roles = ['scout', 'wader', 'waddler', 'grazer', 'hopper', 'watcher'];
const lanes = {
  scout: [15, 43, 66, 76], wader: [36, 74, 32, 41], waddler: [66, 85, 70, 77],
  grazer: [17, 37, 53, 61], hopper: [31, 52, 84, 89], watcher: [62, 82, 53, 60],
};

test('roaming poses are finite and exactly repeat each 24 second loop', () => {
  for (const role of roles) {
    for (const seconds of [-5.2, 0, 1.25, 7.9, 13.4, 23.999]) {
      const pose = sampleGatheringPose(role, seconds);
      assert.deepEqual(pose, sampleGatheringPose(role, seconds + GATHERING_LOOP_SECONDS), `${role} seam`);
      for (const key of ['x', 'y', 'lift', 'lean', 'scaleX', 'scaleY']) assert.ok(Number.isFinite(pose[key]), `${role} ${key}`);
      assert.ok(pose.lift >= 0 && pose.scaleX > 0 && pose.scaleY > 0, `${role} valid transform`);
      assert.ok(pose.facing === 1 || pose.facing === -1, `${role} facing`);
      assert.ok(pose.frame >= 0 && pose.frame <= 3 && typeof pose.usingStrip === 'boolean');
    }
  }
});

test('each creature roams its own safe lane and leaves the lantern clear', () => {
  for (const role of roles) {
    const [minX, maxX, minY, maxY] = lanes[role];
    let lowX = Infinity, highX = -Infinity, rests = 0;
    for (let seconds = 0; seconds < GATHERING_LOOP_SECONDS; seconds += 1 / 30) {
      const pose = sampleGatheringPose(role, seconds);
      assert.ok(pose.x >= minX - 1e-6 && pose.x <= maxX + 1e-6, `${role} x lane`);
      assert.ok(pose.y >= minY - 1e-6 && pose.y <= maxY + 1e-6, `${role} y lane`);
      assert.ok(pose.x < 44 || pose.x > 56 || pose.y < 58 || pose.y > 68, `${role} avoids lamp`);
      lowX = Math.min(lowX, pose.x);
      highX = Math.max(highX, pose.x);
      if (!pose.usingStrip) rests++;
    }
    assert.ok(highX - lowX > 17, `${role} has real horizontal roaming`);
    assert.ok(rests > 40, `${role} takes independent planted rests`);
  }
});

test('ground gait advances only while travelling and faces the horizontal route', () => {
  for (const role of roles) {
    let previous = sampleGatheringPose(role, 0);
    const frames = new Set();
    for (let seconds = 1 / 60; seconds < GATHERING_LOOP_SECONDS; seconds += 1 / 60) {
      const pose = sampleGatheringPose(role, seconds);
      const dx = pose.x - previous.x;
      if (pose.usingStrip && previous.usingStrip && Math.abs(dx) > .02) assert.equal(pose.facing, Math.sign(dx), `${role} faces travel`);
      if (!pose.usingStrip && !previous.usingStrip) assert.equal(pose.frame, 0, `${role} does not walk while planted`);
      if (pose.usingStrip) frames.add(pose.frame);
      previous = pose;
    }
    assert.deepEqual([...frames].sort(), [0, 1, 2, 3], `${role} uses every gait frame`);
  }
});

test('independent phases keep a creature roaming and the silhouettes separated', () => {
  const groundRoles = roles;
  for (let seconds = 0; seconds < GATHERING_LOOP_SECONDS; seconds += .1) {
    const poses = Object.fromEntries(roles.map(role => [role, sampleGatheringPose(role, seconds)]));
    assert.ok(groundRoles.some(role => poses[role].usingStrip), `someone roams at ${seconds}s`);
    for (let left = 0; left < roles.length; left++) for (let right = left + 1; right < roles.length; right++) {
      const a = poses[roles[left]], b = poses[roles[right]];
      assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > 9.5, `${roles[left]}/${roles[right]} separation`);
    }
  }
});

test('a walking foot pose advances before the body slides across the clearing', () => {
  for (const role of roles.filter(role => role !== 'hopper')) {
    let start = sampleGatheringPose(role, 0);
    for (let tick = 1; tick <= GATHERING_LOOP_SECONDS * 120; tick++) {
      const pose = sampleGatheringPose(role, tick / 120);
      if (pose.frame !== start.frame || pose.usingStrip !== start.usingStrip) start = pose;
      assert.ok(Math.hypot(pose.x - start.x, pose.y - start.y) < 1.6,
        `${role} stays on one foot frame for less than 1.6 clearing units`);
      assert.equal(pose.airborne, 0, 'walkers keep a foot in contact');
    }
  }
});

test('species keep distinct walking, hopping, waddling and wading gaits', () => {
  const scan = role => Array.from({ length: 720 }, (_, index) => sampleGatheringPose(role, index / 30));
  const maximum = (role, key) => Math.max(...scan(role).map(pose => pose[key]));
  const minimum = (role, key) => Math.min(...scan(role).map(pose => pose[key]));
  assert.ok(maximum('hopper', 'lift') > 6, 'hopper has substantial ballistic lift');
  assert.ok(minimum('wader', 'lift') === 0 && maximum('wader', 'lift') > .7, 'shore runner alternates ground contact and lift');
  assert.ok(maximum('waddler', 'lean') > 5 && minimum('waddler', 'lean') < -5, 'penguin rolls over each foot');
  assert.ok(maximum('grazer', 'lean') > 6, 'grazer pauses to nibble');
  assert.ok(maximum('watcher', 'lean') - minimum('watcher', 'lean') > 3, 'watcher scans while resting');
});

test('hopper plants both coordinates at contact and grazer enters/exits nibbling softly', () => {
  let plantedContacts = 0;
  for (let seconds = 0; seconds < GATHERING_LOOP_SECONDS; seconds += .01) {
    const pose = sampleGatheringPose('hopper', seconds);
    const next = sampleGatheringPose('hopper', seconds + .01);
    if (pose.lift === 0 && next.lift === 0 && pose.scaleX > 1.04 && next.scaleX > 1.04) {
      assert.equal(pose.airborne, 0, 'the shadow meets the feet on landing');
      assert.equal(pose.x, next.x, 'hopper x is planted during crouch/landing');
      assert.equal(pose.y, next.y, 'hopper y is planted during crouch/landing');
      plantedContacts++;
    }
    assert.ok(pose.airborne >= 0 && pose.airborne <= 1);
    if (pose.lift > 7) assert.ok(pose.airborne > .9, 'the shadow separates at the apex');
  }
  assert.ok(plantedContacts > 20, 'hopper has sustained planted contacts');

  const beforeRest = sampleGatheringPose('grazer', 18.899);
  const startRest = sampleGatheringPose('grazer', 18.9);
  const endRest = sampleGatheringPose('grazer', 21.2);
  const afterRest = sampleGatheringPose('grazer', 21.201);
  assert.ok(Math.abs(beforeRest.lean - startRest.lean) < .01, 'grazer does not snap into nibble');
  assert.ok(Math.abs(endRest.lean - afterRest.lean) < .01, 'grazer does not snap out of nibble');
});

test('invalid roles and times fail clearly', () => {
  assert.throws(() => sampleGatheringPose('otter', 0), /Unknown gathering role/);
  assert.throws(() => sampleGatheringPose('scout', Number.NaN), /finite/);
});
