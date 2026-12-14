import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  CELL, buildCharacter, buildFace, clearCharacterGeometry, hasCharacterGeometry, installCharacterGeometry, prepareCharacterGeometry,
} from '../pet-character.js';
import { Group } from '../lib/three.js';
import { SHEETS } from '../pet-library.js';

const material = () => ({ uniforms: {} });
const options = { material, hull: material, key: 'same-key' };

test('face strokes reuse surface samples around each tube ring', () => {
  const holder = new Group();
  holder.userData.pivot = [0, 0, 0];
  let samples = 0;
  const field = (x, y, z) => {
    samples += 1;
    return Math.hypot(x, y, z) - 0.4;
  };
  buildFace(SHEETS.bonk, { centre: [0, 0, 0], radius: 0.4, field }, { holder, flat: material });
  assert.ok(samples > 0 && samples < 100_000, `${samples} distance samples`);
});

function transferFromWorker(sheet) {
  const payload = prepareCharacterGeometry(structuredClone(sheet));
  const buffers = new Set();
  function collect(value) {
    if (ArrayBuffer.isView(value)) buffers.add(value.buffer);
    else if (value && typeof value === 'object') Object.values(value).forEach(collect);
  }
  collect(payload);
  assert.ok(buffers.size > 0);
  const received = structuredClone(payload, { transfer: [...buffers] });
  for (const buffer of buffers) assert.equal(buffer.byteLength, 0);
  installCharacterGeometry(sheet, received);
}

function surfaces(built) {
  const parts = [];
  built.root.traverse((node) => {
    if (!node.userData.kind) return;
    node.onBeforeRender();
    const { attributes, index } = node.geometry;
    parts.push({
      group: node.parent.name, kind: node.userData.kind,
      positions: attributes.position.array, normals: attributes.normal.array,
      colours: attributes.aPaint.array, indices: index.array,
      regions: node.material.uniforms.uRegions?.value,
    });
  });
  return parts;
}

for (const id of ['usd-coin', 'solana']) {
  test(`${id} retains painted surfaces, bands and ink across transfer and repeated builds`, () => {
    const sheet = structuredClone(SHEETS[id]);
    const original = buildCharacter(structuredClone(sheet), options);
    const expected = surfaces(original);
    transferFromWorker(sheet);
    // The face still samples its own field. No other group or band should be sampled again.
    const torso = sheet.forms.find((form) => form.role === 'torso');
    Object.defineProperty(torso, 'scale', { get() { assert.fail('body remeshed'); } });
    const first = buildCharacter(sheet, options);
    assert.deepEqual(surfaces(first), expected);
    assert.deepEqual(first.footprint, original.footprint);
    assert.equal(first.height, original.height);
    for (const part of surfaces(first)) {
      part.positions.fill(0);
      part.indices.fill(0);
      if (part.regions?.[3]) part.regions.fill(0);
    }
    const next = buildCharacter(sheet, { ...options, key: 'later', mood: 'happy' });
    assert.deepEqual(surfaces(next), expected);
  });
}

test('same id and caller key cannot reuse a different sheet or grid resolution', () => {
  const sheet = structuredClone(SHEETS['usd-coin']);
  transferFromWorker(sheet);
  const normal = buildCharacter(sheet, options).painted[0].attributes.position;
  const coarse = buildCharacter(sheet, { ...options, cell: CELL * 2 }).painted[0].attributes.position;
  assert.ok(coarse.count < normal.count);
  const changed = structuredClone(sheet);
  changed.forms.find((form) => form.role === 'head').scale[0] *= 1.5;
  const altered = buildCharacter(changed, options).painted[0].attributes.position;
  assert.ok(altered.count > normal.count);
  assert.deepEqual(buildCharacter(sheet, options).painted[0].attributes.position.array, normal.array);
});

test('only the four most recently installed or displayed sheets stay ready', () => {
  clearCharacterGeometry();
  const sheets = Array.from({ length: 5 }, () => structuredClone(SHEETS.solana));
  const parts = prepareCharacterGeometry(sheets[0]);
  for (const sheet of sheets.slice(0, 4)) installCharacterGeometry(sheet, structuredClone(parts));
  buildCharacter(sheets[0], options);
  installCharacterGeometry(sheets[4], parts);
  assert.deepEqual(sheets.map(hasCharacterGeometry), [true, false, true, true, true]);
  clearCharacterGeometry();
  assert.ok(sheets.every((sheet) => !hasCharacterGeometry(sheet)));
});
