import test from 'node:test';
import assert from 'node:assert/strict';
import { assetOrigin, assetOrder, browsePosition, filterAssets } from '../collector/asset-context.js';
import { swipeLanding } from '../collector/swipe-plan.js';
import { resolveCharacterHabitat } from '../collector/character-habitat.js';

const sol = { id: 'solana', name: 'Solana', symbol: 'SOL', assetClass: 'coin' };
const wrapped = { id: 'wrapped-solana', name: 'Wrapped SOL', symbol: 'WSOL', assetClass: 'token' };
const other = { id: 'other', name: 'Discovery', symbol: 'OTHER', assetClass: 'onchain-token' };
const assets = [sol, wrapped, other];
const residents = [other, sol];
const origin = (previous, options = {}) => assetOrigin({ previous, owner: 'A', held: true, ...options });

test('Home and residents browse only wallet assets in room order, including discoveries', () => {
  for (const parent of ['#/home', '#/home/residents']) {
    const source = origin(parent, { query: 'wrapped' });
    const order = assetOrder(source, { residents, assets });
    assert.deepEqual(order, ['other', 'solana']);
    assert.equal(swipeLanding({ order, id: 'solana' }), 'other');
    assert.deepEqual(browsePosition(source, order, 'solana'), { label: 'Wallet', number: 2, total: 2 });
    assert.equal(source.parent, parent);
  }
});

test('same held asset opened from Wildlife uses its shelf order and search', () => {
  const source = origin('#/wildlife/search', { query: ' Sol ', scroll: 378 });
  assert.deepEqual(assetOrder(source, { residents, assets }), ['solana', 'wrapped-solana']);
  const order = assetOrder(origin('#/wildlife', { query: 'Discovery' }), { residents, assets });
  assert.deepEqual(order, ['other']);
  assert.equal(swipeLanding({ id: 'other', order }), null);
  assert.equal(browsePosition(source, order, 'other').label, 'Wildlife');
  assert.equal(source.scroll, 378);
});

test('both kinds of biome list match the rendered filter', () => {
  const biome = resolveCharacterHabitat(sol).biome;
  for (const [root, items] of [['home', residents], ['wildlife', assets]]) {
    const scoped = assetOrder(origin('#/' + root + '/' + biome), { residents, assets });
    assert.ok(scoped.includes(sol.id));
    assert.deepEqual(scoped, filterAssets(items, '', biome).map(asset => asset.id));
  }
});

test('history follows the visible present entries and skips departed holdings', () => {
  const source = origin('#/home/history');
  assert.deepEqual(assetOrder(source, { residents, assets, present: [sol, wrapped, other] }), ['solana', 'other']);
  const order = assetOrder(source, { residents: [other], assets, present: [other] });
  assert.equal(browsePosition(source, order, 'solana').number, 0);
  assert.equal(swipeLanding({ order, id: 'solana' }), null);
});

test('album and offspring round trips preserve the parent. A different wallet cannot inherit filters', () => {
  const saved = origin('#/wildlife/search', { query: 'SOL', scroll: 68 });
  for (const previous of ['#/home/photos', '#/b/solana/bonk', '']) {
    assert.deepEqual(origin(previous, { saved }), saved);
  }
  const changed = origin('', { owner: 'B', saved });
  assert.equal(changed.query, '');
  assert.equal(changed.parent, null);
  assert.deepEqual(assetOrder(changed, { assets, residents }), assets.map(item => item.id));
});

test('direct links use Wildlife and stale wallet entries never widen to the catalogue', () => {
  const direct = origin('');
  assert.equal(direct.kind, 'wildlife');
  assert.equal(origin('#/home', { held: false }).kind, 'wildlife');
  const saved = origin('#/home/residents');
  const restored = origin('#/home/photos', { saved, held: false });
  assert.deepEqual(assetOrder(restored, { residents: [], assets }), []);
  assert.equal(restored.parent, '#/home/residents');
});
