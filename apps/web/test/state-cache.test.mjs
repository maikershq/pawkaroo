import assert from 'node:assert/strict';
import test from 'node:test';
import { createStateCache } from '../baked/state-cache.js';

test('only the last two viewed habitats keep their textures, including after a revisit', async () => {
  const cache = createStateCache();
  const disposed = [];
  const load = (id) => cache.get(id, async () => Object.fromEntries(
    ['plate', 'depth', 'mask', 'env', 'sun'].map(k => [k, { dispose: () => disposed.push(id + k) }])
  ));
  const first = await load('a');
  await load('b');
  assert.equal(await load('a'), first);
  await load('c');
  assert.deepEqual(disposed.sort(), ['bdepth', 'benv', 'bmask', 'bplate', 'bsun']);
  assert.equal(await load('a'), first);
});

test('shared loads honor each visit, abandoned requests cannot evict current textures, failures retry', async () => {
  const cache = createStateCache();
  const { promise, resolve } = Promise.withResolvers();
  const abandoned = cache.get('sea', () => promise, () => false);
  const live = cache.get('sea', () => assert.fail('duplicate decode'));
  resolve({});
  assert.equal(await abandoned, null);
  assert.equal(await live, await promise);
  await cache.get('garden', async () => ({}));
  await cache.get('shrine', async () => ({}), () => false);
  await assert.rejects(cache.get('ice', async () => { throw Error('offline'); }), /offline/);
  assert.equal(await cache.get('sea', () => assert.fail('unnecessary reload')), await promise);
  assert.ok(await cache.get('ice', async () => ({})));
});
