import assert from 'node:assert/strict';
import { test } from 'node:test';
import { appearanceFactsHtml } from '../collector/appearance-facts.js';
import { characterAppearance } from '../collector/character-appearance.js';

const checkedAt = '2026-12-12T10:00:00.000Z';
const now = Date.parse(checkedAt);

test('Asset Details explains the creature using the actual wallet and market inputs', () => {
  const holding = { amountRaw: '2500000000', decimals: 9, totalSupplyRaw: '1000000000000' };
  const market = {
    source: 'coingecko', asOf: '2026-12-12T09:30:00.000Z',
    priceUsd: 125, change24hPct: 3, totalVolumeUsd: 20, marketCapUsd: 100, circulatingSupply: 100,
  };
  const html = appearanceFactsHtml({ appearance: characterAppearance(holding, market, now), holding, market, checkedAt, connected: true, symbol: 'SOL' });
  assert.match(html, /Your wallet snapshot/);
  assert.match(html, /2\.5 SOL ÷ 100 SOL/);
  assert.match(html, /2\.5% of circulating supply/);
  assert.match(html, /Triple-cut gem/);
  assert.match(html, /125 USD per token/);
  assert.match(html, /Jade/);
  assert.match(html, /\+3% over 24 hours/);
  assert.match(html, /3 sparks/);
  assert.match(html, /20% from 24-hour volume ÷ market cap/);
  assert.match(html, /datetime="2026-12-12T09:30:00.000Z"/);
  assert.match(html, /href="https:\/\/www\.coingecko\.com\//);
});

test('a stale quote leaves an exact on-chain calculation and explains which snapshot was used', () => {
  const holding = { amountRaw: '1', decimals: 9, totalSupplyRaw: '18446744073709551615' };
  const market = { source: 'coingecko', asOf: '2026-12-10T09:30:00.000Z', priceUsd: 125, circulatingSupply: 10 };
  const html = appearanceFactsHtml({ appearance: characterAppearance(holding, market, now), holding, market, checkedAt, connected: false, symbol: 'EX' });
  assert.match(html, /Preview wallet snapshot/);
  assert.match(html, /datetime="2026-12-12T10:00:00.000Z"/);
  assert.match(html, /0\.000000001 EX ÷ 18,446,744,073\.709551615 EX/);
  assert.match(html, /5\.421E-18% of on-chain total supply/);
  assert.match(html, /No gem/);
  assert.match(html, /datetime="2026-12-10T09:30:00.000Z"/);
  assert.match(html, /outside the appearance window/);
  assert.doesNotMatch(html, /125 USD per token/);
});

test('missing inputs stay unknown and a valid small price stays positive', () => {
  const market = { source: 'coingecko', asOf: checkedAt, priceUsd: 0.0000000032 };
  const html = appearanceFactsHtml({ appearance: characterAppearance(null, market, now), market, connected: true });
  assert.match(html, /Wallet balance unavailable/);
  assert.match(html, /Single-cut gem/);
  assert.match(html, /3\.2E-9 USD per token/);
  assert.match(html, /Pearl/);
  assert.match(html, /24-hour price change unavailable/);
  assert.match(html, /24-hour volume or market cap unavailable/);
  assert.doesNotMatch(html, /0 USD per token|0% of|0% over/);
});

test('a holding with missing supply still shows the known amount and escapes the asset symbol', () => {
  const holding = { amountRaw: '250', decimals: 2 };
  const html = appearanceFactsHtml({ appearance: characterAppearance(holding, null, now), holding, symbol: '<img src=x>' });
  assert.match(html, /2\.5 &lt;img src=x&gt; in the wallet snapshot/);
  assert.match(html, /Supply unavailable/);
  assert.doesNotMatch(html, /<img|0% of/);
});
