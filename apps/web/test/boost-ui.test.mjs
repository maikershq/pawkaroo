import assert from 'node:assert/strict';
import { test } from 'node:test';
import { boostBannerHtml, shelfTileHtml, sortWithBoosts } from '../collector/views.js';

const bonk = { id: 'bonk', name: 'Bonk', symbol: 'BONK', assetClass: 'memecoin', priceUsd: 0.00002, change24hPct: 5 };
const sol = { id: 'solana', name: 'Solana', symbol: 'SOL', assetClass: 'coin', priceUsd: 150, change24hPct: 1 };
const usdc = { id: 'usd-coin', name: 'USD Coin', symbol: 'USDC', assetClass: 'stablecoin', priceUsd: 1, change24hPct: 0 };

test('sortWithBoosts pins active boosted assets by weight descending while keeping organic order below', () => {
  const boosts = new Map([
    ['usd-coin', { mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', weight: 1, expiresAt: 500 }],
    ['bonk', { mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263', weight: 10, expiresAt: 400 }],
  ]);
  const ordered = sortWithBoosts([sol, usdc, bonk], (asset) => boosts.get(asset.id));
  assert.deepEqual(ordered.map((item) => item.id), ['bonk', 'usd-coin', 'solana']);
});

test('shelfTileHtml renders an explicit Boosted badge only when a boost is active', () => {
  const plain = shelfTileHtml(bonk);
  assert.doesNotMatch(plain, /boost-tag|data-boosted/);
  const boosted = shelfTileHtml(bonk, { boost: { tier: 'featured', weight: 3, expiresAt: Date.now() + 60_000 } });
  assert.match(boosted, /data-boosted="true"/);
  assert.match(boosted, /<span class="boost-tag">Boosted<\/span>/);
});

test('boostBannerHtml escapes community taglines and reports boost tier', () => {
  assert.equal(boostBannerHtml(null), '');
  const html = boostBannerHtml({ tier: 'crown', weight: 10, tagline: '<script>alert(1)</script>Pack leader', expiresAt: Date.UTC(2026, 11, 20, 12, 0) });
  assert.match(html, /Boosted in Wildlife/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;Pack leader/);
  assert.doesNotMatch(html, /<script>/);
});
