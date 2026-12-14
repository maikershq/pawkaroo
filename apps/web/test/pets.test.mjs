import { strict as assert } from 'node:assert';
import { test } from 'node:test';

import { forgetPetSheets, petSheet, petSheetSources } from '../pets.js';

const sheet = { id: 'aave', palette: { body: '#b6509e', ink: '#1b1d2a' }, forms: [{ name: 'body', kind: 'blob' }] };
const answer = (body, { ok = true, status = 200 } = {}) => ({ ok, status, json: async () => body });

test('an asset is asked for its own anatomy, by id', () => {
  const sources = petSheetSources('pudgy-penguins', 'https://api.example');
  assert.deepEqual(sources, [
    'https://api.example/api/pet/pudgy-penguins',
    new URL('../vendor/baked/characters/pudgy-penguins.character.json', import.meta.url).href,
  ]);
});

test('the proxy answers first and the app copy is the stand-in', async () => {
  forgetPetSheets();
  const asked = [];
  const found = await petSheet('aave', {
    sources: petSheetSources('aave', ''),
    fetch: async (url) => {
      asked.push(url);
      return url.startsWith('/api/') ? answer(null, { ok: false, status: 404 }) : answer(sheet);
    },
  });
  assert.equal(found.id, 'aave');
  assert.equal(asked.length, 2, 'the proxy was tried before the app copy');
});

test('a source that is not there costs the next source nothing', async () => {
  forgetPetSheets();
  const found = await petSheet('bonk', {
    sources: petSheetSources('bonk', ''),
    fetch: async (url) => {
      if (url.startsWith('/api/')) throw new Error('offline');
      return answer({ ...sheet, id: 'bonk' });
    },
  });
  assert.equal(found.id, 'bonk');
});

test('no anatomy anywhere is null, not an error', async () => {
  forgetPetSheets();
  assert.equal(await petSheet('unknown-token', { sources: petSheetSources('unknown-token', ''), fetch: async () => answer(null, { ok: false, status: 404 }) }), null);
});

test('a host that answers the page for a missing file is not a sheet', async () => {
  forgetPetSheets();
  const html = { json: async () => ({ hello: 'not a sheet' }) };
  assert.equal(await petSheet('nvidia-xstock', { sources: petSheetSources('nvidia-xstock', ''), fetch: async () => html }), null);
});

test('a sheet is fetched once per asset', async () => {
  forgetPetSheets();
  let calls = 0;
  const fetch = async (_url, options) => {
    assert.equal(options.cache, 'no-cache', 'revalidate the authored design once per session');
    calls += 1;
    return answer(sheet);
  };
  const [first, second] = await Promise.all([petSheet('aave', { sources: ['a'], fetch }), petSheet('aave', { sources: ['a'], fetch })]);
  assert.equal(first, second);
  assert.equal(calls, 1);
});

test('an id that could leave the characters folder is refused, not fetched', () => {
  for (const id of ['../secrets', 'Aave', '', 'a/b', 'aave.character', null, 'x'.repeat(80)]) assert.deepEqual(petSheetSources(id, ''), [], `${id} must not become a url`);
});

test('an asset with no drawn anatomy still arrives as a character', async () => {
  // The earlier tests cached a stand-in sheet for 'aave'; this one measures what
  // happens when no source answers at all.
  forgetPetSheets();
  const { readFile } = await import('node:fs/promises');
  const { crestOf, petCostume } = await import('../collector/crests.js');
  const { validateSheet } = await import('../../lab/pet-character.js');
  const { anatomyFor } = await import('../pets.js');
  const catalogue = JSON.parse(await readFile(new URL('../vendor/fixtures.json', import.meta.url), 'utf8'));
  const none = async () => answer(null, { ok: false, status: 404 });
  let derived = 0;
  for (const asset of catalogue) {
    const costume = petCostume([crestOf(asset)], 'genome');
    const sheet = await anatomyFor(asset.id, costume, { sources: ['x'], fetch: none });
    assert.ok(sheet, `${asset.id} would show a stand-in`);
    assert.deepEqual(validateSheet(sheet), [], `${asset.id} derived an invalid anatomy`);
    if (sheet.id.startsWith('tail-')) derived += 1;
    else assert.equal(sheet.id, asset.id, `${asset.id} wears someone else's anatomy`);
  }
  assert.ok(derived >= 50, `only ${derived} assets still stand on a derived anatomy`);
  // The drawn sheet always wins for the asset it was drawn for.
  forgetPetSheets();
  const aave = petCostume([crestOf(catalogue.find((asset) => asset.id === 'aave'))], 'genome');
  const authored = await anatomyFor('aave', aave, { sources: ['x'], fetch: async () => answer(sheet) });
  assert.equal(authored.id, 'aave');
});

test('the default sheet read starts with the shipped artwork, with the proxy as fallback', async () => {
  forgetPetSheets();
  const calls = [];
  const found = await petSheet('aave', { fetch: async url => {
    calls.push(url);
    return answer(sheet);
  } });
  assert.equal(found.id, 'aave');
  assert.deepEqual(calls, [petSheetSources('aave')[1]]);
  forgetPetSheets();
});
