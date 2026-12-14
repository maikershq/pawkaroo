import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readAssetPage } from '../collector/asset-page.js';

test('a pending proxy never holds a page turn or changes an already displayed asset', async () => {
  const request = Promise.withResolvers();
  const local = { snapshot: { id: 'solana' }, meta: { mode: 'fixture' } };
  const proxy = { snapshot: { id: 'solana' }, origin: 'api' };
  const page = await readAssetPage('solana', () => request.promise, async () => local);
  assert.equal(page, local);
  request.resolve(proxy);
  assert.equal(await readAssetPage('solana', () => request.promise, async () => local), proxy);
  assert.equal(page.meta.mode, 'fixture');
});

test('one missing source still opens the other, and a missing asset rejects', async () => {
  const absent = async () => { throw new Error('not available'); };
  const found = async id => ({ snapshot: { id } });
  assert.equal((await readAssetPage('new', found, absent)).snapshot.id, 'new');
  assert.equal((await readAssetPage('offline', absent, found)).snapshot.id, 'offline');
  await assert.rejects(readAssetPage('missing', absent, absent));
});
