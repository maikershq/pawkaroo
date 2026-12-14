import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { BIOMES, habitatFamily } from '../../../packages/core/src/habitat.js';
import { MOTE_BOX, MOTE_FRAGMENT, MOTE_KINDS, MOTE_PLANS, MOTE_VERTEX, motePlan, moteRGB, moteSeeds } from '../pet-motes.js';

// The habitat is a baked plate with a pet walking on it. Water and canopy moved; nothing
// else did, so it read as a photograph. These motes are the life that was missing, and
// they have to exist in every place the app can show.

const PET = await readFile(new URL('../live-pet.js', import.meta.url), 'utf8');

test('every place the app can show has something drifting in it', () => {
  assert.deepEqual(Object.keys(MOTE_PLANS).sort(), [...BIOMES].sort(), 'one plan per biome');
  for (const biome of BIOMES) {
    const plan = motePlan(biome, 'clear');
    assert.ok(plan.count >= 6, `${biome} needs enough motes to read as life`);
    assert.ok(MOTE_KINDS.includes(plan.kind), `${biome} uses a known kind`);
    assert.ok(Number.isInteger(plan.colour) && plan.colour > 0 && plan.colour <= 0xffffff, `${biome} colour is 24-bit`);
    assert.notEqual(plan.rise, 0, `${biome} motes travel somewhere`);
  }
});

test('habitat variants have their own palette and motion within the point budget', () => {
  for (const biome of BIOMES) {
    const family = habitatFamily(biome);
    if (family === biome) continue;
    const variant = motePlan(biome);
    const base = motePlan(family);
    assert.notEqual(variant.kind, base.kind, `${biome} has its own drift`);
    assert.notEqual(variant.colour, base.colour, `${biome} has its own palette`);
    assert.notDeepEqual([variant.rise, variant.sway, variant.glow], [base.rise, base.sway, base.glow], `${biome} has its own motion`);
    assert.ok(motePlan(biome, 'storm').count <= 60, `${biome} stays within the point budget in a storm`);
  }
});

test('wind carries the same motes further, and a storm never empties the sky', () => {
  const calm = motePlan('forge', 'clear');
  const windy = motePlan('forge', 'breeze');
  const storm = motePlan('forge', 'storm');
  assert.ok(calm.wind < windy.wind && windy.wind < storm.wind, 'wind rises with the weather');
  assert.ok(storm.count > calm.count, 'a storm lifts more of them');
  assert.ok(calm.count >= 6 && storm.count <= 60, 'and stays inside a sane count');
});

test('an unknown place or day is drawn, not skipped', () => {
  assert.deepEqual(motePlan('atlantis', 'clear'), motePlan('garden', 'clear'));
  assert.equal(motePlan('forge', 'hurricane').wind, motePlan('forge', 'clear').wind);
});

test('the seeds are deterministic, inside the box, and ordered by place', () => {
  const forge = motePlan('forge', 'clear');
  const seeds = moteSeeds(forge, 'forge');
  assert.equal(seeds.length, forge.count * 4, 'four numbers per mote');
  assert.deepEqual([...seeds], [...moteSeeds(forge, 'forge')], 'same place, same seeds');
  assert.notDeepEqual([...seeds], [...moteSeeds(forge, 'quarry')], 'a different place is a different sky');
  for (let index = 0; index < forge.count; index += 1) {
    assert.ok(Math.abs(seeds[index * 4]) <= MOTE_BOX.half, 'x inside the plate');
    assert.ok(Math.abs(seeds[index * 4 + 1]) <= MOTE_BOX.half, 'z inside the plate');
    assert.ok(seeds[index * 4 + 2] >= 0 && seeds[index * 4 + 2] <= 1, 'phase in range');
    assert.ok(seeds[index * 4 + 3] >= 0.6 && seeds[index * 4 + 3] <= 1.4, 'speed in range');
  }
});

test('the renderer draws them into the place, not over it', () => {
  assert.match(MOTE_VERTEX, /gl_PointSize/, 'points have a size');
  assert.match(MOTE_VERTEX, /uMotion/, 'a still plate freezes them');
  assert.match(MOTE_VERTEX, /fract\(/, 'the field wraps instead of emptying');
  assert.match(PET, /pet-motes\.js/, 'the renderer imports the plan');
  assert.match(PET, /motePlan\(/, 'and asks for the place it is drawing');
  assert.match(PET, /renderOrder/, 'drawn after the plate and the pet, so depth hides them');
  // A scene keeps every object added to it: the old sky has to leave with the old place,
  // or a garden's petals keep drifting over the forge.
  assert.match(PET, /petScene\.remove\(this\.motes\)/, 'the previous place\'s motes are removed');
});

test('both stages are GLSL3 and pass exactly what the other reads', () => {
  // This is the test the first version needed: the fragment still assigned gl_FragColor
  // and the two stages disagreed, so the material compiled to nothing and the habitat
  // stayed empty while the renderer happily reported points drawn.
  const outs = [...MOTE_VERTEX.matchAll(/^out\s+(\w+)\s+(\w+);/gm)].map((match) => match[2]);
  const reads = [...MOTE_FRAGMENT.matchAll(/^in\s+(\w+)\s+(\w+);/gm)].map((match) => match[2]);
  assert.ok(outs.length >= 2, 'the vertex stage passes at least alpha and glow');
  assert.deepEqual(reads, outs, 'the fragment reads what the vertex writes');
  assert.match(MOTE_FRAGMENT, /^out vec4 fragColor;$/m, 'the fragment declares its own output');
  for (const source of [MOTE_VERTEX, MOTE_FRAGMENT]) {
    assert.doesNotMatch(source, /\battribute\b|\bvarying\b|gl_FragColor/, 'GLSL3 spelling only');
  }
});

test('the colour is written as its own hex digits, not as linear light', () => {
  // The mote shader writes straight to the framebuffer, with no tone mapping and no
  // output encoding. A colour converted to linear first came out almost white on screen.
  assert.deepEqual(moteRGB(0xff9ec4).map((value) => Math.round(value * 255)), [255, 158, 196]);
  assert.deepEqual(moteRGB(0x000000), [0, 0, 0]);
  assert.deepEqual(moteRGB(0xffffff), [1, 1, 1]);
});
