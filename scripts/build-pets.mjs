#!/usr/bin/env node
// Build every bespoke anatomy on the server and write what the phone downloads.
//
//     node scripts/build-pets.mjs [--only aave] [--out DIR]
//
// The characters are sheets of forms (`apps/lab/characters/<id>.character.json`),
// and this script is their build step: it validates each one against the same rules
// the lab enforces, meshes it headlessly through the very mesher the device uses,
// and records what came out — height, footprint, triangles, group list and gait — in
// `apps/lab/pets/manifest.json`. A sheet that does not build fails here rather than
// on a phone.
//
// The mesh itself is not shipped. A built character is about 200 kB of buffers; the
// sheet it comes from is four, and it carries the gait and the pivots the animation
// needs. `npm run bundle` copies the sheets and the manifest into the app, and the
// proxy serves them at /api/pet/:id, so a phone downloads the anatomy and builds it
// at load, the way the lab already does.

import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCharacter, validateSheet } from '../apps/lab/pet-character.js';

const here = dirname(fileURLToPath(import.meta.url));
export const ROOT = join(here, '..');
export const SHEETS = join(ROOT, 'apps', 'lab', 'characters');
export const MANIFEST = join(ROOT, 'apps', 'lab', 'pets', 'manifest.json');

/** What a sheet needs to be buildable, beyond the lab's own rules. */
export function sheetProblems(sheet) {
  const problems = validateSheet(sheet);
  if (!sheet?.id) problems.push('a sheet needs an id');
  if (!sheet?.gait || typeof sheet.gait !== 'object') problems.push('a sheet needs a gait');
  if (!sheet?.groups?.body) problems.push('a sheet needs a body group');
  return problems;
}

/** Mesh a sheet the way the device will, and report it. */
export function buildSheet(sheet) {
  // Nothing is drawn here: the mesher only assigns a material to each mesh, and the
  // lab's three cut has no materials at all. The device passes its own when it builds.
  const built = buildCharacter(sheet, {
    material: () => null,
    flat: () => null,
    key: sheet.id,
  });
  let triangles = 0;
  let meshes = 0;
  built.root.traverse((node) => {
    if (!node.isMesh) return;
    meshes += 1;
    const index = node.geometry.getIndex();
    triangles += (index ? index.count : node.geometry.getAttribute('position').count) / 3;
  });
  return { built, triangles: Math.round(triangles), meshes };
}

const sha256 = (buffer) => createHash('sha256').update(buffer).digest('hex');

export async function buildPets({ only = '', sheetsDir = SHEETS, out = MANIFEST } = {}) {
  const files = (await readdir(sheetsDir)).filter((name) => name.endsWith('.character.json')).sort();
  const pets = {};
  const failures = [];
  for (const file of files) {
    const raw = await readFile(join(sheetsDir, file));
    let sheet;
    try {
      sheet = JSON.parse(raw.toString('utf8'));
    } catch (error) {
      failures.push({ file, problems: [`not json: ${error.message}`] });
      continue;
    }
    if (only && sheet.id !== only) continue;
    const problems = sheetProblems(sheet);
    if (problems.length) {
      failures.push({ file, problems });
      continue;
    }
    let built;
    try {
      built = buildSheet(sheet);
    } catch (error) {
      failures.push({ file, problems: [`the mesher threw: ${error.message}`] });
      continue;
    }
    pets[sheet.id] = {
      id: sheet.id,
      name: sheet.name ?? sheet.id,
      // How the character introduces itself, so a list, a proxy response or a
      // share card can name it without loading the sheet.
      epithet: sheet.epithet,
      lore: sheet.lore,
      plan: sheet.plan ?? null,
      medium: sheet.medium ?? 'land',
      gait: sheet.gait,
      groups: Object.keys(sheet.groups),
      height: Number(built.built.height.toFixed(4)),
      footprint: Object.fromEntries(Object.entries(built.built.footprint).map(([key, value]) => [key, Number(value.toFixed(4))])),
      triangles: built.triangles,
      meshes: built.meshes,
      sheet: relative(join(ROOT, 'apps', 'lab'), join(sheetsDir, file)),
      sha256: sha256(raw),
    };
  }
  return { pets, failures, out };
}

export function report({ pets, failures }) {
  const ids = Object.keys(pets);
  const triangles = ids.reduce((total, id) => total + pets[id].triangles, 0);
  const meshes = ids.reduce((total, id) => total + pets[id].meshes, 0);
  console.log(`built ${ids.length} bespoke anatomies: ${triangles} triangles, ${meshes} meshes`);
  for (const id of ids) {
    const pet = pets[id];
    console.log(`  ${id.padEnd(16)} ${String(pet.triangles).padStart(6)} tris  ${String(pet.meshes).padStart(3)} meshes  ${pet.height.toFixed(2)} tall  ${pet.medium.padEnd(5)} ${pet.plan ?? ''}`);
  }
  for (const failure of failures) console.error(`  ✗ ${failure.file}: ${failure.problems.join('; ')}`);
}

export async function main(argv = process.argv.slice(2)) {
  let only = '';
  let out = MANIFEST;
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === '--only') only = argv[++index];
    else if (argv[index] === '--out') out = argv[++index];
    else throw new Error(`unknown flag ${argv[index]}`);
  }
  const result = await buildPets({ only, out });
  report(result);
  if (result.failures.length) {
    process.exitCode = 1;
    return result;
  }
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, `${JSON.stringify({ builtAt: new Date().toISOString(), pets: result.pets }, null, 2)}\n`);
  console.log(`wrote ${relative(ROOT, out)}`);
  return result;
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) await main();
