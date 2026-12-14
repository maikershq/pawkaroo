import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Mesh, Vector3 } from '../lib/three.js';
import { bodyGeometry, FACE, facePoint } from '../pet-face.js';
import { Walker } from '../pet-motion.js';
import { partMotion } from '../pet-parts.js';
import { BodyShape, FORM_OF_CLASS, FORM_OF_KIND, SPECIES, buildParts, recipeFor, toCreature } from '../pet-species.js';
import { KNOWN_CRESTS, petCostume } from '../../web/collector/crests.js';

// Owner, 2026-12-10: "familiar must take other shape than a sphere to match
// token identity" and "familiar is cute creature (pokemon like)!". Each brand
// costume is its own original creature; a token with none stays a sprout.

const costumeOf = (id) => petCostume([{ ...KNOWN_CRESTS[id] }]);
const flat = (material) => material;

/** An object's box in its parent's world, from its meshes' vertices (the lab's three.js cut has no Box3). */
function boxOf(object) {
  object.updateMatrixWorld(true);
  const min = new Vector3(Infinity, Infinity, Infinity);
  const max = new Vector3(-Infinity, -Infinity, -Infinity);
  const v = new Vector3();
  object.traverse((node) => {
    const position = node.geometry?.getAttribute('position');
    if (!position) return;
    for (let index = 0; index < position.count; index += 1) {
      v.fromBufferAttribute(position, index).applyMatrix4(node.matrixWorld);
      min.min(v);
      max.max(v);
    }
  });
  return { min, max, empty: min.x > max.x };
}
const gapTo = (box, point) => point.clone().clamp(box.min, box.max).distanceTo(point);
const holds = (outer, inner, margin) => ['x', 'y', 'z'].every((axis) => inner.min[axis] >= outer.min[axis] - margin && inner.max[axis] <= outer.max[axis] + margin);

test('every brand costume is its own species, and no costume is a sprout', () => {
  const forms = new Set();
  for (const [id, crest] of Object.entries(KNOWN_CRESTS)) {
    const form = FORM_OF_KIND[crest.costume.kind];
    assert.ok(SPECIES[form], `${id} has a species`);
    assert.equal(recipeFor(costumeOf(id)).form, form);
    forms.add(form);
  }
  assert.equal(forms.size, Object.keys(KNOWN_CRESTS).length, 'no two brands share a species');
  assert.equal(recipeFor(null).form, 'sprout');
});

test('a token with no crest takes the body its asset class implies, and keeps the leaf', () => {
  for (const [assetClass, form] of Object.entries(FORM_OF_CLASS)) {
    const recipe = recipeFor(null, null, assetClass);
    assert.equal(recipe.form, form, `${assetClass} is a ${form}`);
    assert.ok(SPECIES[form].body, `${form} has its own body, not the plain stone`);
    const slots = recipe.parts.map((part) => part.slot);
    assert.ok(slots.includes('leaf'), `${form} still wears the unknown-token leaf`);
    // Piers under the arch are the only part a class body adds to the leaf.
    assert.deepEqual([...new Set(slots)].filter((slot) => slot !== 'leaf'), form === 'bridge' ? ['legs'] : [], `${form} wears nothing it should not`);
  }
  // A class key the table does not know is another gap, not a guess.
  assert.equal(recipeFor(null, null, 'nonsense').form, 'sprout', 'an unknown class stays a sprout');
  assert.equal(recipeFor(null, null, null).form, 'sprout', 'no class, no crest: a sprout');
  // A brand still wins over its class: BONK is a coin-class token and a pup.
  assert.equal(recipeFor(costumeOf('bonk'), null, 'coin').form, 'pup', 'a known brand keeps its creature');
});

test('a branded creature is not a sphere: its body is pushed into its own shape', () => {
  const sphere = new BodyShape(null);
  // 256 directions spread evenly over the sphere (a Fibonacci lattice).
  const probes = Array.from({ length: 256 }, (_, index) => {
    const y = 1 - (2 * (index + 0.5)) / 256;
    const around = index * Math.PI * (3 - Math.sqrt(5));
    const ring = Math.sqrt(1 - y * y);
    return new Vector3(Math.cos(around) * ring, y, Math.sin(around) * ring);
  });
  const silhouettes = new Set();
  for (const [form, species] of Object.entries(SPECIES)) {
    if (form === 'sprout') continue;
    const shape = new BodyShape(species.body);
    const moved = Math.max(...probes.map((d) => shape.point(d).distanceTo(sphere.point(d))));
    // 18 % is the point where the outline stops reading as a ball at card size.
    // The old 8 % floor passed the pup at 0.106, which is why it looked round.
    assert.ok(moved > 0.18, `${form} body moves at least 18 % of its radius off the sphere (moved ${moved.toFixed(3)})`);
    silhouettes.add(JSON.stringify([species.body, species.parts.map((part) => part.slot).sort()]));
  }
  assert.equal(silhouettes.size, Object.keys(SPECIES).length - 1, 'every species has its own body and parts');
});

test('no two species share a silhouette', () => {
  // Different data is not enough: two recipes could still draw the same outline.
  const probes = Array.from({ length: 256 }, (_, index) => {
    const y = 1 - (2 * (index + 0.5)) / 256;
    const around = index * Math.PI * (3 - Math.sqrt(5));
    const ring = Math.sqrt(1 - y * y);
    return new Vector3(Math.cos(around) * ring, y, Math.sin(around) * ring);
  });
  const forms = Object.keys(SPECIES).filter((form) => form !== 'sprout');
  const shapes = new Map(forms.map((form) => [form, new BodyShape(SPECIES[form].body)]));
  for (let i = 0; i < forms.length; i += 1) {
    for (let j = i + 1; j < forms.length; j += 1) {
      const [a, b] = [shapes.get(forms[i]), shapes.get(forms[j])];
      const far = Math.max(...probes.map((d) => a.point(d).distanceTo(b.point(d))));
      assert.ok(far > 0.3, `${forms[i]} and ${forms[j]} differ by ${far.toFixed(3)} of a radius`);
    }
  }
});

test('the face sits on each body, eyes forward', () => {
  for (const [form, species] of Object.entries(SPECIES)) {
    const shape = new BodyShape(species.body);
    for (const side of [-1, 1]) {
      const eye = facePoint(FACE.eyes.lateral * side, FACE.eyes.vertical, shape);
      assert.ok(eye.point.distanceTo(shape.point(eye.dir)) < 1e-9, `${form} eye on the surface`);
      assert.ok(eye.normal.dot(eye.dir) > 0.5, `${form} eye faces out`);
      assert.ok(toCreature(eye.point).z > 0.3, `${form} eye on the front`);
    }
  }
});

test('the plain body and face are unchanged for a familiar with no species shape', () => {
  const plain = bodyGeometry(1).getAttribute('position');
  const shaped = bodyGeometry(1, new BodyShape(null)).getAttribute('position');
  for (let index = 0; index < plain.count; index += 997) {
    assert.ok(Math.abs(plain.getX(index) - shaped.getX(index)) < 1e-9 && Math.abs(plain.getY(index) - shaped.getY(index)) < 1e-9);
  }
  assert.deepEqual(facePoint(0.36, 0.34).point.toArray(), facePoint(0.36, 0.34, new BodyShape(null)).point.toArray());
});

test('every part is fixed to the body and mirrored parts mirror', () => {
  for (const [form, species] of Object.entries(SPECIES)) {
    const recipe = recipeFor(null, form);
    const shape = new BodyShape(recipe.body);
    const { group, parts } = buildParts(recipe, shape, flat);
    group.updateMatrixWorld(true);
    const body = boxOf(new Mesh(bodyGeometry(1, shape)));
    for (const part of parts) {
      const box = boxOf(part.pivot);
      assert.ok(!box.empty, `${form} ${part.slot} has a mesh`);
      assert.ok(part.pivot.position.distanceTo(shape.point(part.dir)) < 1e-9, `${form} ${part.slot} is anchored on the body's surface`);
      const gap = gapTo(box, part.pivot.position);
      assert.ok(gap < 0.05, `${form} ${part.slot} touches its anchor (gap ${gap.toFixed(3)})`);
      assert.ok(holds(body, box, 0.9), `${form} ${part.slot} stays near the body`);
    }
    const mirrored = parts.filter((part) => part.mirrored);
    for (const right of mirrored) {
      const left = parts.find((part) => !part.mirrored && part.spec === right.spec);
      const [a, b] = [toCreature(left.pivot.position), toCreature(right.pivot.position)];
      assert.ok(Math.abs(a.x + b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9 && Math.abs(a.z - b.z) < 1e-9, `${form} ${right.slot} mirrors`);
    }
  }
});

test('each creature stays light enough to draw three times a frame on a phone', () => {
  for (const form of Object.keys(SPECIES)) {
    const recipe = { ...recipeFor(null), form, body: SPECIES[form].body, parts: recipeFor(null, form).parts };
    const { group } = buildParts(recipe, new BodyShape(recipe.body), flat);
    let triangles = 0;
    group.traverse((node) => {
      if (!node.geometry) return;
      triangles += (node.geometry.index?.count ?? node.geometry.getAttribute('position').count) / 3;
    });
    assert.ok(triangles < 9000, `${form} parts: ${triangles} triangles`);
  }
});

test('an offspring has one parent\'s body and the other parent\'s signature part, in that parent\'s colours', () => {
  const crests = [KNOWN_CRESTS.solana, KNOWN_CRESTS.bonk];
  // The genome's first digit picks which parent gives the body and colours.
  const child = recipeFor(petCostume(crests, '1'));
  const body = child.form;
  const other = body === 'pup' ? 'streak' : 'pup';
  const slot = SPECIES[other].signature;
  assert.ok(child.parts.some((part) => part.slot === slot && part.from === other), `${body} child wears the ${other}'s ${slot}`);
  assert.ok(!child.parts.some((part) => part.slot === slot && part.from === body), `the ${body}'s own ${slot} gives way`);
  const otherBrand = other === 'pup' ? KNOWN_CRESTS.bonk.costume : KNOWN_CRESTS.solana.costume;
  const borrowed = child.parts.filter((part) => part.from === other);
  assert.ok(borrowed.every((part) => [otherBrand.body, otherBrand.trim, otherBrand.dark].includes(part.baseColour)), 'borrowed parts keep their brand');
  assert.deepEqual(recipeFor(petCostume(crests, '1')), child, 'the same child is always the same');
});

test('the genome digit picks the parent whose body the child wears', () => {
  // The spec ties this to the first digit of the genome, not to the order the
  // crests arrive in; petCostume() puts the picked parent last in `marks`.
  const crests = [KNOWN_CRESTS.solana, KNOWN_CRESTS.bonk];
  assert.equal(recipeFor(petCostume(crests, '0')).form, 'streak', 'digit 0 gives SOL the body');
  assert.equal(recipeFor(petCostume(crests, '1')).form, 'pup', 'digit 1 gives BONK the body');
  // Reversing the parents swaps which index the digit points at, so the mirror
  // image of the rule holds: digit 0 on the reversed pair is the pup.
  assert.equal(recipeFor(petCostume([...crests].reverse(), '0')).form, 'pup', 'the digit indexes the pair it is given');
});

/** A flat stone block: enough for the walker, with no baked map to load. */
const flatGround = () => ({
  water: -0.5,
  meta: { x0: -2, x1: 2, y0: -2, y1: 2 },
  sample: (x, z) => (Math.abs(x) < 1.8 && Math.abs(z) < 1.8 ? { height: 0, kind: 'stone' } : { height: 0, kind: 'none' }),
});
const seeded = (seed) => () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};

/** Walk a species for `seconds` and report what it actually did. */
function walk(form, seconds = 30) {
  const walker = new Walker(flatGround(), { radius: 0.25, squash: 0.66, start: { x: 0, z: 0 }, random: seeded(7), gait: SPECIES[form].gait });
  let hops = 0;
  let distance = 0;
  let highest = 0;
  let previous = null;
  for (let t = 0; t <= seconds; t += 1 / 60) {
    const pose = walker.update(t);
    if (previous) distance += Math.hypot(pose.x - previous.x, pose.z - previous.z);
    if (pose.mode === 'hop' && previous?.mode !== 'hop') hops += 1;
    highest = Math.max(highest, pose.y ?? 0);
    previous = pose;
  }
  return { hops, distance, highest };
}

test('each gait moves the way the spec says', () => {
  const pup = walk('pup');
  const streak = walk('streak');
  const shell = walk('shell');
  const pangolin = walk('pangolin');
  for (const [form, run] of Object.entries({ pup, streak, shell, pangolin })) {
    assert.ok(run.distance > 1, `${form} actually goes somewhere (${run.distance.toFixed(2)})`);
  }
  // Bounces: hops more often and higher than the steady coin turtle.
  assert.ok(pup.hops > shell.hops, `pup hops more (${pup.hops} vs ${shell.hops})`);
  assert.ok(pup.highest > shell.highest, `pup hops higher (${pup.highest.toFixed(3)} vs ${shell.highest.toFixed(3)})`);
  // Dashes: covers more ground in the same time, though it hops less often than the pup.
  assert.ok(streak.distance > shell.distance * 2, `streak covers ground (${streak.distance.toFixed(2)} vs ${shell.distance.toFixed(2)})`);
  assert.ok(streak.distance > pup.distance, `streak outruns the pup (${streak.distance.toFixed(2)} vs ${pup.distance.toFixed(2)})`);
  // Plods, but not slower than the turtle that rests longest.
  assert.ok(pangolin.distance < pup.distance, 'the pangolin plods');
});

test('a part animation follows the walk and the tap', () => {
  // Swing is a wave: one instant proves nothing, so each case scans a window.
  const swing = (anim, state, axis = 1, seconds = 3) => {
    let widest = 0;
    for (let t = 0; t <= seconds; t += 1 / 60) {
      const motion = partMotion(anim, { t, moving: 0, landed: 9, react: 0, ...state });
      widest = Math.max(widest, Math.abs(motion.turn[axis]));
    }
    return widest;
  };
  const peak = (anim, state) => {
    let brightest = 0;
    for (let t = 0; t <= 3; t += 1 / 60) brightest = Math.max(brightest, partMotion(anim, { t, moving: 0, landed: 9, react: 0, ...state }).glow ?? 0);
    return brightest;
  };
  // A dog's tail always wags, and more often when it moves or is happy: the
  // amplitude is fixed, the rate is what changes, so count swings, not width.
  const wags = (state) => {
    let crossings = 0;
    let last = 0;
    for (let t = 0; t <= 6; t += 1 / 120) {
      const value = partMotion('wag', { t, moving: 0, landed: 9, react: 0, ...state }).turn[1];
      if (last !== 0 && Math.sign(value) !== Math.sign(last)) crossings += 1;
      last = value;
    }
    return crossings;
  };
  assert.ok(wags({ moving: 1 }) > wags({}) * 1.2, `the tail wags faster on the move (${wags({ moving: 1 })} vs ${wags({})})`);
  assert.ok(wags({ react: 1 }) > wags({}) * 1.2, 'and faster after a tap');
  // Ears are still except just after a landing.
  assert.ok(swing('flop', { landed: 0 }, 2) > swing('flop', { landed: 9 }, 2), 'ears flop on landing');
  // A chip rests dim, lights while moving, flashes on a tap.
  const rest = peak('pulse', {});
  const moving = peak('pulse', { moving: 1 });
  assert.ok(moving > rest, `the antenna is brighter on the move (${moving.toFixed(2)} vs ${rest.toFixed(2)})`);
  assert.ok(peak('pulse', { react: 1 }) > moving, 'and flashes on a tap');
  // Shell legs pull in, a pangolin tail curls under.
  assert.ok(partMotion('tuck', { t: 0, moving: 0, landed: 9, react: 1 }).scale < partMotion('tuck', { t: 0, moving: 0, landed: 9, react: 0 }).scale, 'legs tuck in');
  assert.ok(partMotion('curl', { t: 0, moving: 0, landed: 9, react: 1 }).turn[0] > partMotion('curl', { t: 0, moving: 0, landed: 9, react: 0 }).turn[0], 'the tail curls under');
});

test('the creature stands on its lowest point', () => {
  for (const [form, species] of Object.entries(SPECIES)) {
    const recipe = recipeFor(null, form);
    const shape = new BodyShape(species.body);
    const { bottom } = buildParts({ ...recipe, body: species.body }, shape, flat);
    const geometry = bodyGeometry(1, shape);
    geometry.computeBoundingBox();
    // The mesh stores float32 positions: equal to about 1e-7.
    assert.ok(bottom <= geometry.boundingBox.min.y + 1e-6, `${form} bottom counts the body`);
    assert.ok(bottom > -1.2 && bottom < -0.5, `${form} bottom ${bottom.toFixed(3)} is a plausible foot line`);
  }
});
