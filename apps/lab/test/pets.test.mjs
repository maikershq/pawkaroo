import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { buildPets, sheetProblems } from '../../../scripts/build-pets.mjs';
import { validateSheet } from '../pet-character.js';

const LAB = new URL('..', import.meta.url).pathname;
const sheetOf = async (id) => JSON.parse(await readFile(join(LAB, 'characters', `${id}.character.json`), 'utf8'));

test('every authored anatomy builds on the server, before any phone sees it', async () => {
  const { pets, failures } = await buildPets({ out: join(LAB, 'pets', 'manifest.json') });
  assert.deepEqual(failures, [], `broken sheets: ${JSON.stringify(failures)}`);
  const ids = Object.keys(pets);
  assert.ok(ids.includes('bonk'));
  assert.ok(ids.includes('aave'), 'the ghost is a bespoke anatomy');
  assert.ok(ids.includes('pudgy-penguins'), 'the penguin is a bespoke anatomy');
  for (const [id, pet] of Object.entries(pets)) {
    assert.ok(pet.triangles > 500, `${id} meshed into ${pet.triangles} triangles`);
    assert.ok(pet.height > 0.5 && pet.height < 3, `${id} is ${pet.height} tall`);
    assert.ok(pet.groups.includes('body'), `${id} has no body group`);
    assert.equal(typeof pet.gait.seconds, 'number', `${id} has no gait tempo`);
    assert.match(pet.sha256, /^[0-9a-f]{64}$/);
  }
});

test('a bespoke anatomy says what it is: plan, medium, height and footprint', async () => {
  const { pets } = await buildPets({});
  assert.equal(pets.aave.medium, 'air', 'a ghost floats');
  assert.equal(pets.aave.plan, 'spectre');
  assert.equal(pets['pudgy-penguins'].plan, 'waddle');
  assert.equal(pets['pudgy-penguins'].medium, 'land');
  assert.ok(pets.aave.footprint.x > 0, 'the ghost has a footprint even with no feet');
});

test('a sheet that cannot be drawn is reported, not swallowed', async () => {
  const broken = { ...(await sheetOf('bonk')), palette: {} };
  const problems = sheetProblems(broken);
  assert.ok(problems.length > 0);
  assert.deepEqual(validateSheet(await sheetOf('aave')), [], 'the authored one is clean');
});

test('the manifest the phone downloads lists every anatomy it can ask for', async () => {
  const manifest = JSON.parse(await readFile(join(LAB, 'pets', 'manifest.json'), 'utf8'));
  const ids = Object.keys(manifest.pets);
  assert.ok(ids.length >= 3);
  for (const id of ids) {
    assert.ok(manifest.pets[id].sheet.startsWith('characters/'), `${id} does not say where its sheet lives`);
    assert.match(manifest.pets[id].sha256, /^[0-9a-f]{64}$/);
  }
});

// Owner, 2026-12-11: "Also add a description/lore for the character!" A
// character that cannot be introduced is not a character, so the rules require
// the introduction and the manifest carries it.
test('every bespoke anatomy introduces itself, in the sheet and in the manifest', async () => {
  const manifest = JSON.parse(await readFile(join(LAB, 'pets', 'manifest.json'), 'utf8'));
  const sheets = (await readdir(join(LAB, 'characters'))).filter((name) => name.endsWith('.character.json'));
  assert.ok(sheets.length >= 6);
  for (const name of sheets) {
    const sheet = JSON.parse(await readFile(join(LAB, 'characters', name), 'utf8'));
    if (!sheet.id) continue; // an overlay sheet dresses another character
    assert.ok(sheet.epithet?.trim(), `${sheet.id} has no epithet`);
    // Short enough for the name row of a hero, so a paragraph is refused.
    assert.ok(sheet.epithet.split(/\s+/).length <= 7, `${sheet.id}'s epithet is a sentence, not a name`);
    assert.ok(sheet.lore?.trim().length > 40, `${sheet.id} has no lore worth reading`);
    assert.equal(manifest.pets[sheet.id]?.epithet, sheet.epithet, `${sheet.id} introduces itself differently in the manifest`);
    assert.equal(manifest.pets[sheet.id]?.lore, sheet.lore);
  }
});

// Owner, 2026-12-11: "Ensure no generic characters, each asset must get a
// custom character based on asset/project/company/team identity!" A derived
// sheet is the safety net for an asset whose anatomy is being drawn, never the
// shipped state, so the catalogue itself is the test: every asset the proxy can
// list has an authored anatomy, and every authored anatomy belongs to an asset
// that exists.
test('no asset in the catalogue is left without a character of its own', async () => {
  const catalogue = new Set();
  const collect = (value) => {
    if (Array.isArray(value)) return value.forEach(collect);
    if (!value || typeof value !== 'object') return;
    if (typeof value.id === 'string') catalogue.add(value.id);
    Object.values(value).forEach(collect);
  };
  for (const name of ['assets.json', 'imported.json']) {
    collect(JSON.parse(await readFile(join(LAB, '..', 'proxy', 'fixtures', name), 'utf8')));
  }
  assert.ok(catalogue.size > 40, `the catalogue fixture only lists ${catalogue.size} assets`);

  const sheets = (await readdir(join(LAB, 'characters'))).filter((name) => name.endsWith('.character.json'));
  const authored = new Set(sheets.map((name) => name.replace('.character.json', '')));

  const missing = [...catalogue].filter((id) => !authored.has(id));
  assert.deepEqual(missing, [], `assets still standing on a derived sheet: ${missing.join(', ')}`);
  const orphaned = [...authored].filter((id) => !catalogue.has(id));
  assert.deepEqual(orphaned, [], `sheets addressed to an asset that does not exist: ${orphaned.join(', ')}`);
});

// Owner, 2026-12-12: "Fix character shadow and walking." A sheet's gait is in the
// walker's own units (RULES in pet-motion.js), and the first pass wrote it as if
// those were metres: the median character walked 0.04 units a second, so crossing
// its own plate took ninety seconds, and its hop rose 17 mm. A character walks at
// a pace you can see.
test('a character walks at a pace you can see, and its hop has an arc', async () => {
  const WALK = { hop: 0.24, seconds: 0.36 }; // pet-motion.js RULES
  const sheets = (await readdir(join(LAB, 'characters'))).filter((name) => name.endsWith('.character.json'));
  for (const name of sheets) {
    const sheet = JSON.parse(await readFile(join(LAB, 'characters', name), 'utf8'));
    const pace = (WALK.hop * sheet.gait.hop) / (WALK.seconds * sheet.gait.seconds);
    assert.ok(pace >= 0.3 && pace <= 1.2, `${sheet.id} walks at ${pace.toFixed(2)} units a second`);
    assert.ok(0.07 * sheet.gait.arc >= 0.045, `${sheet.id} hops ${(0.07 * sheet.gait.arc).toFixed(3)} up, which nobody can see`);
  }
});

test('a sheet with no introduction is reported, not shipped', async () => {
  const bare = { ...(await sheetOf('aave')), epithet: '', lore: ' ' };
  const problems = sheetProblems(bare);
  assert.ok(problems.some((problem) => problem.includes('epithet')), problems.join('; '));
  assert.ok(problems.some((problem) => problem.includes('lore')), problems.join('; '));
});
