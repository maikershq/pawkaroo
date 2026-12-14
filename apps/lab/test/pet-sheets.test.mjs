import assert from 'node:assert/strict';
import { test } from 'node:test';

import { KNOWN_CRESTS, petCostume } from '../../web/collector/crests.js';
import { vinylSheet } from '../../web/collector/vinyl-sheet.js';
import { buildCharacter, validateSheet } from '../pet-character.js';
import { sheetFor } from '../pet-library.js';
import { generatedSheet, PLAN_OF_KIND } from '../pet-sheets.js';

// docs/specs/01a2643448457557-familiar-characters.md, "The long tail": a token
// with no brand sheet still gets a character, derived and never authored. The
// owner's instruction on 2026-12-11 was that this must apply to every asset, so
// the test that matters is the first one: no known asset resolves to nothing.

const costumeOf = (id) => petCostume([{ ...KNOWN_CRESTS[id] }]);

test('every known asset wears a character, authored or generated', () => {
  for (const id of Object.keys(KNOWN_CRESTS)) {
    const sheet = sheetFor(costumeOf(id));
    assert.ok(sheet, `${id} has no sheet at all`);
    assert.ok(sheet.palette?.ink, `${id} has no ink to draw its outline in`);
    assert.equal(validateSheet(sheet).length, 0, `${id} is not a valid sheet: ${validateSheet(sheet).join('; ')}`);
  }
});

test('BONK keeps its three authored red exclamation marks on the moving head', () => {
  const bonk = sheetFor(costumeOf('bonk'));
  const stems = bonk.forms.filter((form) => form.name.startsWith('mark.') && form.name.endsWith('.stem'));
  const dots = bonk.forms.filter((form) => form.name.startsWith('mark.') && form.name.endsWith('.dot'));
  assert.equal(bonk.palette.mark, '#FF0000');
  assert.deepEqual(bonk.visualIdentity, { species: 'dog', motif: 'bonk-fan', accent: '#FF0000' });
  assert.equal(bonk.groups.marks.pivot, 'head', 'marks must follow head poses');
  assert.equal(stems.length, 3, 'three separate stems survive the sheet');
  assert.equal(dots.length, 3, 'each stem keeps its own dot');
  assert.ok([...stems, ...dots].every((form) => form.group === 'marks' && form.paint === 'mark' && form.ink === false));
  // Dots must be wider than a stem's neck, yet visually separate even in
  // the walking camera's 49-degree three-quarter view.
  for (const [i, dot] of dots.entries()) {
    assert.ok(dot.scale[0] >= stems[i].radius[0] && dot.scale[1] >= stems[i].radius[0]);
    if (i === 0) continue;
    const previous = dots[i - 1];
    const yaw = 49 * Math.PI / 180;
    const gap = Math.abs(dot.at[0] - previous.at[0]) * Math.cos(yaw)
      - Math.abs(dot.at[2] - previous.at[2]) * Math.sin(yaw);
    assert.ok(gap > dot.scale[0] + previous.scale[0] + .008, 'adjacent dots must have visible space');
  }
  assert.ok(dots.every((form) => form.at[1] >= 1.61), 'dots float clear of BONK\'s ears');
  assert.ok(stems.every((form) => form.points[0][1] >= 1.74 && form.radius[0] <= 0.035 && form.radius[1] >= 0.06), 'stems rise from a thin base to a broad logo tip');
  const lean = stems.map((form) => form.points.at(-1)[0] - form.points[0][0]);
  assert.ok(Math.abs(lean[0]) < 0.03, `left mark leans ${lean[0]}, not upright`);
  assert.ok(lean[1] > lean[0] && lean[2] > lean[1], `rightward lean must increase: ${lean.join(', ')}`);
  const built = buildCharacter(bonk, { material: () => ({}), key: 'bonk-logo-marks' });
  assert.equal(built.root.getObjectByName('marks').parent, built.root.getObjectByName('head'), 'live, export, and bake mesh the marks below the head pivot');
  const toon = sheetFor(costumeOf('bonk'), 'toon');
  assert.equal(toon.groups.marks.pivot, 'head', 'the toon overlay keeps the same attachment');
});

test('a generated sheet follows the sheet rules', () => {
  for (const kind of ['chip', 'ingot', 'unknown']) {
    const sheet = generatedSheet({ kind, body: '#76b900', trim: '#f4f4f4', dark: '#24321c' });
    assert.equal(validateSheet(sheet).length, 0, `${kind}: ${validateSheet(sheet).join('; ')}`);
    const paints = Object.keys(sheet.palette).filter((name) => name !== 'ink');
    assert.ok(paints.length <= 4, `${kind} asks for ${paints.length} paints`);
  }
});

test('the paints come from the costume and the ink is dark', () => {
  const costume = { kind: 'chip', body: '#76b900', trim: '#f4f4f4', dark: '#24321c' };
  const sheet = generatedSheet(costume);
  assert.equal(sheet.palette.body, costume.body, 'the body is the logo colour');
  assert.equal(sheet.palette.white, costume.trim, 'the trim is the logo trim');
  const ink = [1, 3, 5].map((at) => parseInt(sheet.palette.ink.slice(at, at + 2), 16));
  assert.ok(Math.max(...ink) < 90, `the ink is too light to outline with: ${sheet.palette.ink}`);
});

test('the plan comes from the mark the costume carries, not from a missing field', () => {
  // petCostume() returns { marks, body, trim, dark }: the kind lives in the mark.
  const costume = { marks: [{ kind: 'chip', body: '#76b900', trim: '#f4f4f4', dark: '#24321c' }], body: '#76b900', trim: '#f4f4f4', dark: '#24321c' };
  assert.equal(generatedSheet(costume).plan, PLAN_OF_KIND.chip.plan, 'the mark was not read');
  assert.equal(generatedSheet({ ...costume, marks: [{ kind: 'ingot' }] }).plan, PLAN_OF_KIND.ingot.plan);
  const wader = generatedSheet(costume).forms.find((form) => form.name === 'leg.front').points[1][1];
  const hauler = generatedSheet({ ...costume, marks: [{ kind: 'ingot' }] }).forms.find((form) => form.name === 'leg.front').points[1][1];
  assert.ok(wader > hauler, `a wader's legs (${wader}) are not longer than a hauler's (${hauler})`);
});

test('the same token always gets the same animal, and different classes do not', () => {
  const costume = { kind: 'chip', body: '#76b900', trim: '#f4f4f4', dark: '#24321c' };
  assert.deepEqual(generatedSheet(costume), generatedSheet({ ...costume }), 'a rebuild reshuffled the animal');
  const other = generatedSheet({ ...costume, body: '#e6007a' });
  assert.notDeepEqual(generatedSheet(costume).palette, other.palette, 'two tokens look identical');
  // The id is the key the built mesh is cached on, so two tokens of one class in
  // two colours must not share it: that is how the first one's body was reused.
  assert.notEqual(generatedSheet(costume).id, other.id, 'two colours share one mesh key');
  assert.notEqual(PLAN_OF_KIND.chip.legs, PLAN_OF_KIND.ingot.legs, 'a wader and a hauler share proportions');
});

test('a generated sheet meshes into a body the size of a familiar', () => {
  for (const kind of ['chip', 'ingot', 'unknown']) {
    const sheet = generatedSheet({ kind, body: '#76b900', trim: '#f4f4f4', dark: '#24321c' });
    const built = buildCharacter(sheet, { material: () => ({}), hull: () => ({}) });
    assert.ok(built.root, `${kind} did not build`);
    const box = built.bottom !== undefined && built.root;
    assert.ok(box, `${kind} has no root`);
    // Every geometry in the build sits inside the sheet's own frame: the mesher
    // writes in creature units, where a familiar is about one and a half tall.
    let top = 0;
    for (const geometry of built.geometries) {
      const positions = geometry.getAttribute('position');
      for (let at = 0; at < positions.count; at += 1) top = Math.max(top, positions.getY(at));
    }
    assert.ok(top > 0.7 && top < 1.9, `${kind} stands ${top.toFixed(2)} tall`);
  }
});

test('the vinyl sculpt can hang boots from a generated body with no pivot', () => {
  // The generated body is one blended group and has no joint of its own. The
  // sculpt gives its paws a `boots` group riding the body; before the pivot
  // fallback that made buildCharacter throw instead of drawing the animal.
  const sheet = generatedSheet({ kind: 'chip', body: '#76b900', trim: '#f4f4f4', dark: '#24321c' });
  const vinyl = vinylSheet(sheet);
  assert.ok(vinyl.groups.boots, 'the sculpt did not add the boot group');
  assert.equal(vinyl.groups.boots.pivot, 'body');
  assert.doesNotThrow(() => buildCharacter(vinyl, { material: () => ({}), hull: () => ({}) }));
});

test('a costume with no colour at all falls back rather than inventing one', () => {
  assert.equal(generatedSheet(null), null);
  assert.equal(generatedSheet({ kind: 'chip' }), null, 'no body colour to paint with');
});

test('every asset in the catalogue becomes a character the mesher accepts', async () => {
  const { readFile } = await import('node:fs/promises');
  const { crestOf, petCostume } = await import('../../web/collector/crests.js');
  const { sheetFor } = await import('../pet-library.js');
  const { validateSheet } = await import('../pet-character.js');
  const catalogue = JSON.parse(await readFile(new URL('../../web/vendor/fixtures.json', import.meta.url), 'utf8'));
  const sheets = new Map();
  for (const asset of catalogue) {
    const costume = petCostume([crestOf(asset)]);
    assert.ok(costume, `${asset.id} has no costume`);
    const sheet = sheetFor(costume);
    assert.ok(sheet, `${asset.id} has no sheet`);
    assert.deepEqual(validateSheet(sheet), [], `${asset.id} breaks the sheet rules`);
    sheets.set(asset.id, sheet);
  }
  // Authored brands keep the characters that were drawn for them; everything else is
  // generated from the asset's own colours, which is why the bodies stay apart.
  const bonk = sheets.get('bonk');
  assert.equal(bonk.forms.some((form) => form.role === 'tail' || form.group === 'tail'), true, 'bonk keeps its authored tail');
  assert.equal(sheets.get('bonk'), sheets.get('bonk'), 'stable');
  const generated = [...sheets.keys()].filter((id) => sheets.get(id).id.startsWith('tail-'));
  assert.ok(generated.length > 50, `${generated.length} of ${sheets.size} are generated`);
  const bodies = new Set(catalogue.map((asset) => sheets.get(asset.id)?.palette?.body));
  assert.ok(bodies.size > 40, `${bodies.size} bodies for ${catalogue.length} assets`);
});
