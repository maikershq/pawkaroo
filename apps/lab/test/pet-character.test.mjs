import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Mesh, Vector3 } from '../lib/three.js';
import { KNOWN_CRESTS, petCostume } from '../../web/collector/crests.js';
import {
  CELL, buildCharacter, characterRig, cloneCharacter, groupField, hullWidth, mergeSheet, meshField, paintAt, poseCharacter, surfacePoint, validateSheet,
} from '../pet-character.js';
import { SHEETS, SHEET_OF_KIND, sheetFor } from '../pet-library.js';
import LOOK from '../familiar-look.json' with { type: 'json' };
import LOOK_MODULE from '../familiar-look.js';

// Owner, 2026-12-11: "Real 3D character based on the asset/token graphic
// attributes and associate brand identity", "Each should have a custom body
// shape (not based on a sphere or cube, etc)". A character is a sheet of forms
// melted into a few surfaces; these tests hold the rules in
// docs/specs/01a2643448457557-familiar-characters.md.

// The mesher reads the face's rules from a module, not a JSON import, because a
// WebView that refuses import attributes must still be able to load it. The two
// files say the same thing, and this is what keeps them saying it.
test('the mesher\'s face rules match familiar-look.json', () => {
  assert.deepEqual(LOOK_MODULE, LOOK);
});

const costumeOf = (id) => petCostume([{ ...KNOWN_CRESTS[id] }]);
const sphere = (radius) => (x, y, z) => Math.hypot(x, y, z) - radius;

function signedVolume(positions, indices) {
  let volume = 0;
  for (let at = 0; at < indices.length; at += 3) {
    const [a, b, c] = [indices[at], indices[at + 1], indices[at + 2]].map((index) => [positions[index * 3], positions[index * 3 + 1], positions[index * 3 + 2]]);
    volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
  }
  return volume;
}

/** How many separate pieces a mesh has: triangles joined through shared vertices. */
function pieces(positions, indices) {
  const parent = Array.from({ length: positions.length / 3 }, (_, index) => index);
  const find = (index) => (parent[index] === index ? index : (parent[index] = find(parent[index])));
  for (let at = 0; at < indices.length; at += 3) {
    const [a, b, c] = [find(indices[at]), find(indices[at + 1]), find(indices[at + 2])];
    parent[b] = a;
    parent[c] = a;
  }
  return new Set(Array.from({ length: positions.length / 3 }, (_, index) => find(index))).size;
}

/** Edges that leave a hole: a closed surface crosses every edge as often one way as the other. */
function openEdges(indices) {
  const seen = new Map();
  for (let at = 0; at < indices.length; at += 3) {
    for (const [from, to] of [[indices[at], indices[at + 1]], [indices[at + 1], indices[at + 2]], [indices[at + 2], indices[at]]]) {
      const key = `${from}>${to}`;
      seen.set(key, (seen.get(key) ?? 0) + 1);
    }
  }
  let open = 0;
  for (const [key, count] of seen) {
    const [from, to] = key.split('>');
    if (seen.get(`${to}>${from}`) !== count) open += 1;
  }
  return open;
}

const hashOf = (positions) => {
  let hash = 0;
  for (let index = 0; index < positions.length; index += 1) hash = (hash * 31 + Math.round(positions[index] * 1e4)) | 0;
  return hash;
};

test('every sheet is valid: named forms, known paints, a face target, signature roles', () => {
  for (const [id, sheet] of Object.entries(SHEETS)) {
    assert.deepEqual(validateSheet(sheet), [], id);
    assert.ok(sheet.forms.some((form) => form.role === 'head'), `${id} has a head`);
    assert.ok(sheet.forms.some((form) => form.role === 'torso'), `${id} has a body`);
    assert.ok(sheet.forms.length >= 6, `${id} is more than a blob with ears`);
  }
});

test('a bare ellipsoid for a head or a body is refused', () => {
  const sheet = structuredClone(SHEETS.bonk);
  const head = sheet.forms.find((form) => form.role === 'head');
  delete head.bumps;
  head.scale = [0.4, 0.39, 0.4];
  assert.ok(validateSheet(sheet).some((problem) => problem.includes('bare ellipsoid')));
});

test('a sheet is picked by the costume kind, toon by default', () => {
  assert.equal(sheetFor(costumeOf('bonk')).id, 'bonk');
  assert.equal(sheetFor(costumeOf('solana')).id, 'solana');
  assert.equal(sheetFor(costumeOf('usd-coin')).id, 'usd-coin');
  // Changed on 2026-12-11: a brand with no authored sheet is no longer bare. It
  // wears a sheet generated from its class and colours (pet-sheets.js), so the
  // plain stone is left only for a costume with no colour at all.
  assert.match(sheetFor(costumeOf('nvidia-xstock')).id, /^tail-/);
  assert.equal(sheetFor(null), null);
  assert.deepEqual(Object.keys(SHEET_OF_KIND).sort(), ['arcs', 'bars', 'shiba']);
});

test('the toon overlay changes only what it names', () => {
  const toon = sheetFor(costumeOf('bonk'), 'toon');
  const toy = sheetFor(costumeOf('bonk'), 'toy');
  const leg = (sheet) => sheet.forms.find((form) => form.name === 'leg.front');
  assert.ok(leg(toon).points[1][1] < leg(toy).points[1][1], 'the toon legs are shorter');
  assert.deepEqual(toon.forms.find((form) => form.name === 'tail').points.length, toy.forms.find((form) => form.name === 'tail').points.length);
  // an overlay that only moves the brows keeps their size and paint
  assert.ok(toon.face.brows.size, 'brows keep their size');
  assert.equal(toon.face.eyes.omega ?? toon.face.mouth.omega, true);
  assert.equal(toy.face.mouth.omega, undefined);
  assert.equal(mergeSheet(toy, { forms: [] }).forms.length, toy.forms.length);
});

test('the mesher makes a closed surface that faces outward', () => {
  const mesh = meshField(sphere(0.5), [-0.7, -0.7, -0.7], [0.7, 0.7, 0.7], 0.05);
  assert.equal(openEdges(mesh.indices), 0);
  assert.equal(pieces(mesh.positions, mesh.indices), 1);
  const volume = signedVolume(mesh.positions, mesh.indices);
  assert.ok(volume > 0, 'the winding is outward');
  assert.ok(Math.abs(volume / ((4 / 3) * Math.PI * 0.125) - 1) < 0.03, `volume ${volume}`);
  for (let index = 0; index < mesh.positions.length; index += 3) {
    const length = Math.hypot(mesh.positions[index], mesh.positions[index + 1], mesh.positions[index + 2]);
    assert.ok(Math.abs(length - 0.5) < 0.03, `vertex on the sphere: ${length}`);
    assert.ok(Math.abs(Math.hypot(mesh.normals[index], mesh.normals[index + 1], mesh.normals[index + 2]) - 1) < 1e-3);
  }
});

test('a melted group is one piece, and its surface is the field', () => {
  for (const id of ['bonk', 'solana', 'usd-coin']) {
    const sheet = sheetFor(costumeOf(id));
    for (const [group, spec] of Object.entries(sheet.groups)) {
      if (!spec.blend) continue;
      const { field, min, max } = groupField(sheet, group);
      const mesh = meshField(field, min, max, CELL);
      assert.equal(pieces(mesh.positions, mesh.indices), 1, `${id}/${group} is one piece`);
      assert.equal(openEdges(mesh.indices), 0, `${id}/${group} is closed`);
      let worst = 0;
      for (let index = 0; index < mesh.positions.length; index += 3) worst = Math.max(worst, Math.abs(field(mesh.positions[index], mesh.positions[index + 1], mesh.positions[index + 2])));
      assert.ok(worst < CELL * 0.6, `${id}/${group} lies on the field: ${worst}`);
      assert.ok(signedVolume(mesh.positions, mesh.indices) > 0, `${id}/${group} faces outward`);
    }
  }
});

test('paint regions reach the vertices', () => {
  const sheet = sheetFor(costumeOf('bonk'));
  const built = buildCharacter(sheet, { material: () => ({}), hull: () => ({}), key: 'paint' });
  const head = built.geometries[0].getAttribute('aPaint');
  const colours = new Set();
  for (let index = 0; index < head.count; index += 1) colours.add([head.getX(index), head.getY(index), head.getZ(index)].map((value) => value.toFixed(2)).join(','));
  assert.ok(colours.size >= 2, 'the head is painted in more than one colour');
  const coat = paintAt(sheet, 'coat', [], [0, 1.4, 0.4]);
  const cream = paintAt(sheet, 'coat', [{ centre: [0, 1.4, 0.4], radii: [0.2, 0.2, 0.2], paint: 'cream' }], [0, 1.4, 0.4]);
  assert.notDeepEqual(coat, cream);
  assert.deepEqual(paintAt(sheet, 'coat', [{ centre: [5, 5, 5], radii: [0.2, 0.2, 0.2], paint: 'cream' }], [0, 1.4, 0.4]), coat);
});

test('a shared portrait material switches local paint between the head, body and solid logo in either pass', () => {
  const portrait = { uniforms: {} };
  const water = { uniforms: {} };
  const built = buildCharacter(SHEETS.bonk, { material: () => portrait, key: 'local-paint' });
  const mirror = cloneCharacter(built, () => water);
  const draw = (root, group) => {
    const mesh = root.getObjectByName(group).children.find((node) => node.userData.kind === 'paint');
    mesh.onBeforeRender();
    return mesh.material.uniforms.uRegions.value;
  };
  const head = draw(built.root, 'head');
  assert.equal(head[3], 5, 'two mirrored cheeks and a muzzle');
  assert.equal(head[4], -head[16], 'cheeks mirror in sheet space');
  assert.equal(head[7], 0, 'cheek paint is ellipsoidal');
  assert.equal(head.at(-9), 1, 'muzzle follows the blob radius');
  assert.equal(draw(built.root, 'marks')[3], 0, 'red marks keep their vertex colour');
  assert.equal(portrait.uniformsNeedUpdate, true);
  const body = draw(built.root, 'body');
  assert.equal(body[3], 8);
  assert.equal(draw(mirror, 'head'), head);
  assert.equal(portrait.uniforms.uRegions.value, body, 'reflection leaves the portrait alone');
  assert.equal(draw(mirror, 'marks')[3], 0);
  assert.equal(draw(mirror, 'body'), body);
  assert.equal(draw(built.root, 'head'), head);
});

test('whole-form paint covers a flattened paw along its diagonal', () => {
  const sheet = SHEETS.bonk;
  const paw = sheet.forms.find((form) => form.name === 'paw.front');
  const radius = Math.hypot(paw.scale[1], paw.scale[2]) / Math.SQRT2;
  const point = [0, -radius / Math.SQRT2, radius / Math.SQRT2];
  const region = { centre: [0, 0, 0], radii: paw.scale.map((s) => s * 1.05), paint: paw.paint };
  assert.deepEqual(paintAt(sheet, 'coat', [region], point), paintAt(sheet, 'coat', [], point));
  assert.deepEqual(paintAt(sheet, 'coat', [{ ...region, radial: true }], point), paintAt(sheet, paw.paint, [], point));
});

test('the character stands on its float line and has a footprint', () => {
  const material = () => ({});
  for (const id of ['bonk', 'solana', 'usd-coin']) {
    const sheet = sheetFor(costumeOf(id));
    const built = buildCharacter(sheet, { material, hull: material });
    assert.ok(built.bottom < -0.2 && built.bottom > -1.2, `${id} bottom ${built.bottom}`);
    assert.ok(Math.abs(built.bottom + built.height * (sheet.float ?? 0.42)) < 1e-6);
    assert.ok(built.footprint.x > 0.3 && built.footprint.z > 0.5, `${id} footprint ${JSON.stringify(built.footprint)}`);
    assert.ok(built.head.radius > 0.2, `${id} head radius`);
    let lowest = Infinity;
    built.root.updateMatrixWorld(true);
    const v = new Vector3();
    built.root.traverse((node) => {
      // the outline shell hangs below the body by its own width: the character stands on its painted surfaces
      if (node.userData.kind === 'hull') return;
      const position = node.geometry?.getAttribute('position');
      if (!position) return;
      for (let index = 0; index < position.count; index += 1) lowest = Math.min(lowest, v.fromBufferAttribute(position, index).applyMatrix4(node.matrixWorld).y);
    });
    assert.ok(Math.abs(lowest - built.bottom) < 1e-6, `${id} lowest vertex ${lowest} is the bottom ${built.bottom}`);
  }
});

test('the head surface answers the face rule', () => {
  const sheet = sheetFor(costumeOf('bonk'));
  const built = buildCharacter(sheet, { material: () => ({}), hull: () => ({}) });
  const { field, centre } = built.head;
  for (const [lateral, vertical] of [[0.4, 0.12], [-0.4, 0.12], [0, -0.2], [0.7, -0.08]]) {
    const ahead = Math.sqrt(1 - lateral ** 2 - vertical ** 2);
    const point = surfacePoint(field, centre, [lateral, vertical, ahead]);
    assert.ok(Math.abs(field(...point)) < 3e-3, `face point on the surface: ${field(...point)}`);
    assert.ok(Math.hypot(point[0] - centre[0], point[1] - centre[1], point[2] - centre[2]) > 0.2);
  }
});

test('the same sheet gives the same mesh, and the copies share it', () => {
  const sheet = sheetFor(costumeOf('solana'));
  // two different cache keys, so the mesher really runs twice
  const first = buildCharacter(sheet, { material: () => ({}), hull: () => ({}), key: 'first' });
  const second = buildCharacter(sheet, { material: () => ({}), hull: () => ({}), key: 'second' });
  const geometries = (root) => {
    const seen = new Set();
    root.traverse((node) => node.geometry && seen.add(node.geometry));
    return seen;
  };
  assert.deepEqual([...geometries(first.root)].map((geometry) => hashOf(geometry.getAttribute('position').array)), [...geometries(second.root)].map((geometry) => hashOf(geometry.getAttribute('position').array)));
  const copy = cloneCharacter(first, () => ({}));
  assert.equal(geometries(copy).size, geometries(first.root).size);
  let meshes = 0;
  copy.traverse((node) => { if (node instanceof Mesh) meshes += 1; });
  assert.ok(meshes > 0);
});

test('the live outline stays under one CSS pixel across canvas sizes and detail zoom', () => {
  for (const [canvas, orthoScale] of [[1104, 6.2], [331, 4.8], [240, 6.2]]) {
    for (const zoom of [1, 1.6, 2.5]) {
      const worldWidth = hullWidth({ canvas, orthoScale, zoom });
      const pixels = (worldWidth * canvas * zoom) / orthoScale;
      assert.ok(pixels >= 0.75 && pixels <= 0.9, `${canvas}px canvas at ${zoom}×: ${pixels}px outline`);
    }
  }
});

test('toon irises take their pigment from the animal and keep it through a reflection', () => {
  const flat = (colour, glow, kind) => ({ colour, glow, kind });
  for (const id of ['bonk', 'solana']) {
    const sheet = SHEETS[id];
    const built = buildCharacter(sheet, { material: () => ({}), flat });
    const mirror = cloneCharacter(built, () => ({}), { flat });
    for (const root of [built.root, mirror]) {
      const { eyes } = characterRig(root, built.head.group);
      for (const eye of eyes) {
        assert.equal(eye.children[0].material.kind, 3.25);
        assert.equal(eye.children[0].material.colour, sheet.palette.trim ?? sheet.palette.coat);
        assert.equal(eye.children[1].material.kind, 3);
      }
    }
  }
});

test('blink, gaze and closed-eye expressions pose through the same rig in the reflection', () => {
  const { root, head } = buildCharacter(sheetFor(costumeOf('bonk')), { material: () => ({}), key: 'face-rig' });
  const main = characterRig(root, head.group);
  const copy = characterRig(cloneCharacter({ root }, () => ({})), head.group);
  assert.equal(main.eyes.length, 2);
  assert.equal(copy.eyes.length, 2);
  assert.equal(main.eyes[0].children.length, 3, 'catchlights move with the eye');
  const [x, y, z] = main.eyes[0].position.toArray();
  for (const rig of [main, copy]) {
    poseCharacter(rig, { mood: 'calm', blink: 1, gazeX: 1, yaw: 0.28 });
    assert.ok(rig.eyes[0].scale.y < 0.1);
    assert.ok(rig.eyes[0].position.x > x);
    assert.equal(rig.head.rotation.y, 0.28);
    poseCharacter(rig, { mood: 'calm', joy: 0.9 });
    assert.deepEqual(rig.lids.filter((lid) => lid.visible).map((lid) => lid.userData.lid), ['happy', 'happy']);
    poseCharacter(rig, { mood: 'asleep' });
    assert.deepEqual(rig.lids.filter((lid) => lid.visible).map((lid) => lid.userData.lid), ['sleep', 'sleep']);
    assert.ok(rig.eyes.every((eye) => !eye.visible));
    poseCharacter(rig, { mood: 'calm' });
    assert.deepEqual(rig.eyes[0].position.toArray(), [x, y, z]);
    assert.equal(rig.head.rotation.y, 0);
  }
});

test('toon face paint and catchlights survive the portrait and water draw passes', () => {
  const flat = () => ({ uniforms: { uToon: { value: 0 } } });
  const sheet = sheetFor(costumeOf('bonk'));
  const built = buildCharacter(sheet, { material: () => ({}), flat, key: 'toon-face-paint' });
  const clone = cloneCharacter(built, () => ({}), { flat });
  for (const root of [built.root, clone]) {
    const rig = characterRig(root, built.head.group);
    for (const group of rig.eyes) {
      const [ink, glint, accent] = group.children;
      assert.equal(ink.material.uniforms.uToon.value, 1);
      assert.equal(glint.userData.flat.colour, '#fff6db');
      assert.ok(glint.scale.x > accent.scale.x * 2.5);
    }
    const cheeks = rig.head.children.filter((node) => node.userData.flat?.colour === LOOK.cheeks.colour);
    assert.equal(cheeks.length, 2);
    assert.ok(cheeks.every((node) => node.material.uniforms.uToon.value === 1));
  }
});
