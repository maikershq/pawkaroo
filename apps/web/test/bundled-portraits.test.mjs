import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { portraitSubject } from '../collector/park-portrait.js';
import { loadBundledPortraits, portraitMotion, portraitUrl, residentArt, walkingArt } from '../collector/portraits.js';
import { walletResidents } from '../collector/wallet-residents.js';

const web = new URL('../', import.meta.url);
const json = async (path) => JSON.parse(await readFile(new URL(path, web), 'utf8'));

async function checkBundledArt(directory, width, height) {
  const [assets, snapshot, manifest] = await Promise.all([
    json('vendor/fixtures.json'), json('collector/wallet-snapshot.json'), json(`collector/${directory}/manifest.json`),
  ]);
  const residents = walletResidents(snapshot, assets, snapshot.metadata);
  const bundled = new Map([...assets, ...residents].map((asset) => [asset.id, asset]));
  assert.deepEqual(Object.keys(manifest).sort(), [...bundled.keys()].sort());
  for (const [id, asset] of bundled) {
    const { file, key, mode, rev } = manifest[id];
    assert.equal(file, `${id}.webp`);
    const subject = portraitSubject(asset);
    assert.equal(key, subject.key, id);
    if (subject.sheet) assert.equal(mode, subject.mode, id);
    const bytes = await readFile(new URL(`collector/${directory}/${file}`, web));
    assert.equal(rev, createHash('sha256').update(bytes).digest('hex').slice(0, 16), id);
    assert.equal(bytes.toString('ascii', 8, 16), 'WEBPVP8X', id);
    assert.ok(bytes[20] & 16, `${id} includes alpha`);
    assert.equal(bytes.readUIntLE(24, 3) + 1, width, id);
    assert.equal(bytes.readUIntLE(27, 3) + 1, height, id);
  }
  assert.equal(new Set(residents.map(({ id }) => manifest[id].rev)).size, residents.length);
}

test('every bundled wallet and catalogue familiar has a transparent 256px WebP', async () => {
  await checkBundledArt('portraits', 256, 256);
});

test('every bundled familiar has a transparent four-frame walking strip', async () => {
  await checkBundledArt('walks', 576, 144);
  await checkBundledArt('walks-hd', 1152, 288);
});

async function loadManifests(t) {
  t.mock.method(globalThis, 'fetch', async (url) => new Response(await readFile(new URL(url, web))));
  await loadBundledPortraits();
}

test('walking art uses a viewport over the strip and falls back to the resident art', async (t) => {
  await loadManifests(t);
  assert.match(walkingArt({ id: 'bonk' }, 96), /width="96" height="96" viewBox="0 0 64 64"/);
  assert.match(walkingArt({ id: 'bonk' }, 96), /data-detail-src="collector\/walks-hd\/bonk.webp\?v=[0-9a-f]{16}"/);
  assert.match(walkingArt({ id: 'bonk' }, 96), /data-walk-frames="4" data-walk-mode="walk".+<image href="collector\/walks\/bonk.webp\?v=[0-9a-f]{16}" width="256" height="64" preserveAspectRatio="none"\/>/);
  assert.equal(walkingArt({ id: 'new-familiar' }, 96), residentArt({ id: 'new-familiar' }, 96));
});

test('illustrated Details reuses the Home render only for a matching catalogue sheet', async (t) => {
  await loadManifests(t);
  for (const id of ['bonk', 'solana']) {
    const sheet = await json(`vendor/baked/characters/${id}.character.json`);
    const art = portraitUrl({ id });
    assert.ok(art);
    const asset = { id, sheet };
    assert.equal(portraitUrl(asset), art);
    assert.match(walkingArt({ id, sheet }, 144), /data-walk-frames="4"/);
    assert.equal(portraitUrl({ id, mint: 'A'.repeat(44), sheet }), undefined);
    assert.equal(portraitUrl({ id, mint: 'A'.repeat(44) }), undefined);
    sheet.palette.ink = '#663399';
    assert.equal(portraitUrl(asset), undefined);
  }
});

test('water identities use swim art and changed sheets bypass baked imagery', async (t) => {
  await loadManifests(t);
  const fish = { id: 'AvpZRQ4ZTimM2TQdm8cj7rcJcTqriDEFnWH7nSFC1foq', catalogued: false };
  assert.equal(portraitMotion(fish), 'swim');
  assert.match(walkingArt(fish, 96), /data-walk-mode="swim"/);
  const sheet = portraitSubject(fish).sheet;
  const customized = { ...fish, sheet: { ...sheet, palette: { ...sheet.palette, body: '#123456' } } };
  assert.equal(portraitUrl(customized), undefined);
  const fallback = walkingArt(customized, 96);
  assert.match(fallback, /fill="#123456"/);
  assert.match(fallback, /M22 44Q12 43 7 28/);
  assert.doesNotMatch(fallback, /data-walk-frames|opacity=".19"/);
});

test('future mints use exact verified metadata to choose their silhouette', () => {
  const id = 'B'.repeat(43) + 'C';
  const asset = { id, mint: id, catalogued: false };
  const identity = { mint: id, name: 'Emerald Whale', symbol: 'EMW', verified: true };
  const enriched = { ...asset, identity };
  assert.equal(portraitMotion(enriched), 'swim');
  assert.notEqual(portraitSubject(enriched).key, portraitSubject(asset).key);
  assert.equal(portraitSubject({ ...asset, identity: { ...identity, mint: 'Z'.repeat(44) } }).key,
    portraitSubject(asset).key);
  assert.equal(portraitSubject({ ...asset, identity: { ...identity, verified: false } }).key,
    portraitSubject(asset).key);
});
