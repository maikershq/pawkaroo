import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { marketHtml } from '../collector/views.js';

// The Long Tail rules require the CoinGecko credit wherever its data renders.
// The footer alone leaves the price card unattributed while it is on screen,
// so the market panel carries the credit too. These tests keep that credit on
// the one panel that prints a price.

const SNAPSHOT = { priceUsd: 0.0000214, change24hPct: -6.8 };

test('the price panel credits the data source it printed', () => {
  const html = marketHtml(SNAPSHOT, 'sample', 'Data by Coingecko API (cached sample)');
  assert.match(html, /class="credit">Data by Coingecko API \(cached sample\)<\/span>/);
});

test('a live price keeps the live wording, not the sample one', () => {
  const html = marketHtml(SNAPSHOT, 'live', 'Data by Coingecko API');
  assert.match(html, /Data by Coingecko API<\/span>/);
  assert.doesNotMatch(html, /cached sample/);
});

test('the credit is escaped, because it is written into HTML', () => {
  const html = marketHtml(SNAPSHOT, 'live', 'Data by <script>bad</script>');
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /&lt;script&gt;/);
});

test('no attribution, no empty credit line', () => {
  const html = marketHtml(SNAPSHOT, 'live');
  assert.doesNotMatch(html, /class="credit"/);
});

test('the panel still prints the price and its change', () => {
  const html = marketHtml(SNAPSHOT, 'sample', 'Data by Coingecko API');
  assert.match(html, /0\.0000214/);
  assert.match(html, /−6\.80%/);
  assert.match(html, /<small>24h<\/small>/);
});

test('the level bar fills from wisdom, never from nothing', async () => {
  const { levelHtml } = await import('../collector/views.js');
  const on = (html) => (html.match(/class="on"/g) ?? []).length;
  assert.equal(on(levelHtml(3)), 3);
  assert.match(levelHtml(3), /level 3/);
  assert.equal(on(levelHtml(5)), 5, 'a five is a full bar');
  assert.equal(on(levelHtml(0)), 1, 'a missing or zero wisdom still shows one segment');
  assert.equal(on(levelHtml(undefined)), 1);
  assert.equal(on(levelHtml(9)), 5, 'and an impossible one stops at five');
});

test('a tile wears the place its familiar actually lives in', async () => {
  // The tile's tone and glyph come from the same rule the detail screen opens
  // with; when the biome became a range (2026-12-11) a class-only lookup would
  // have painted one colour over every place in it.
  const { shelfTileHtml } = await import('../collector/views.js');
  const { deriveHabitat } = await import('../vendor/core/habitat.js');
  const { deriveTraits } = await import('../vendor/core/traits.js');
  const { normaliseSnapshot } = await import('../vendor/core/snapshot.js');
  const asset = { id: 'bonk', name: 'Bonk', symbol: 'BONK', assetClass: 'onchain-token', priceUsd: 0.0000214, change24hPct: -6.8, capturedAt: '2026-12-08T18:00:00.000Z' };
  const biome = deriveHabitat(deriveTraits(normaliseSnapshot(asset))).biome;
  assert.match(shelfTileHtml(asset, {}), new RegExp(`--tone:var\\(--b-${biome}\\)`), `the tile names ${biome}`);
});
