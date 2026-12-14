import assert from 'node:assert/strict';
import test from 'node:test';
import { characterAppearance, GEM_TIERS, MOMENTUM_COLORS } from '../collector/character-appearance.js';
import { habitatMapSvg, habitatRoomArt } from '../collector/views.js';

const now = Date.parse('2026-12-12T12:00:00Z');
const holding = { amountRaw: '1000000', decimals: 6, totalSupplyRaw: '1000000000000000' };
const quote = {
  source: 'coingecko', asOf: '2026-12-12T10:00:00.000Z', circulatingSupply: 100000000,
  priceUsd: 2, change24hPct: 3, totalVolumeUsd: 25000000, marketCapUsd: 100000000,
};

test('circulating supply gives fractional wallet shares and bounded scales', () => {
  const tiny = characterAppearance(holding, quote, now);
  const large = characterAppearance({ ...holding, amountRaw: '99999999999999' }, quote, now);
  assert.equal(tiny.sharePct, 0.000001);
  assert.equal(tiny.supplyBasis, 'circulating');
  assert.equal(tiny.scale, 1.025);
  assert.equal(large.scale, 1.14);
  for (const trait of ['gemTier', 'gemColor', 'sparks', 'momentum']) assert.equal(tiny[trait], large[trait]);
});

test('on-chain supply preserves one raw unit of a u64 and backs up bad circulating data', () => {
  const oneRawUnit = { amountRaw: '1', decimals: 9, totalSupplyRaw: '18446744073709551615' };
  const appearance = characterAppearance(oneRawUnit, { ...quote, circulatingSupply: 0 }, now);
  assert.equal(appearance.supplyBasis, 'onchain');
  assert.equal(appearance.sharePct, 100 / 2 ** 64);
  assert.equal(appearance.scale, .91);
  const inconsistent = characterAppearance({ ...holding, amountRaw: '2000000' }, { ...quote, circulatingSupply: 1 }, now);
  assert.equal(inconsistent.supplyBasis, 'onchain');
  assert.equal(inconsistent.sharePct, 2e-7);
});

test('absent holdings, invalid amounts and impossible supplies do not invent a share', () => {
  for (const input of [undefined, {}, { ...holding, decimals: -1 }, { ...holding, amountRaw: '1e6' },
    { ...holding, totalSupplyRaw: '1' }, { ...holding, totalSupplyRaw: '18446744073709551616' }]) {
    const appearance = characterAppearance(input, null, now);
    assert.equal(appearance.scale, 1);
    assert.equal(appearance.sharePct, null);
    assert.equal(appearance.supplyBasis, null);
  }
  const zero = characterAppearance({ ...holding, amountRaw: '0' }, null, now);
  assert.equal(zero.sharePct, 0);
  assert.equal(zero.scale, 1);
});

test('unverified, stale, future and malformed market quotes produce no market traits', () => {
  for (const override of [
    { source: 'catalogue' }, { asOf: null }, { asOf: '2026-12-12' },
    { asOf: '2026-12-11T11:59:59.999Z' }, { asOf: '2026-12-12T12:00:00.001Z' },
  ]) {
    const appearance = characterAppearance(holding, { ...quote, ...override }, now);
    assert.equal(appearance.supplyBasis, 'onchain');
    assert.equal(appearance.gemTier, 0);
    assert.equal(appearance.momentum, null);
    assert.equal(appearance.sparks, 0);
    assert.equal(appearance.marketAsOf, null);
  }
  const invalidDate = characterAppearance(holding, { ...quote, asOf: '2026-02-30T10:00:00Z' }, Date.parse('2026-03-02T12:00:00Z'));
  assert.equal(invalidDate.marketAsOf, null);
  const exactDay = characterAppearance(holding, { ...quote, asOf: '2026-12-11T13:00:00+01:00' }, now);
  assert.equal(exactDay.gemTier, 2);
});

test('unit price sets cuts, change sets color, and volume divided by market cap sets sparks', () => {
  const cases = [
    [.999, -2, 0, 'Single-cut', 'down', 0],
    [1, 0, .1, 'Double-cut', 'flat', 1],
    [99.99, -1.99, 5, 'Double-cut', 'flat', 2],
    [100, 2, 20, 'Triple-cut', 'up', 3],
  ];
  for (const [priceUsd, change24hPct, totalVolumeUsd, cut, momentum, sparks] of cases) {
    const result = characterAppearance(holding, { ...quote, priceUsd, change24hPct, totalVolumeUsd, marketCapUsd: 100 }, now);
    assert.equal(GEM_TIERS[result.gemTier].name, cut);
    assert.equal(result.gemColor, MOMENTUM_COLORS[momentum]);
    assert.equal(result.momentum, momentum);
    assert.equal(result.sparks, sparks);
  }
  const missingChange = characterAppearance(holding, { ...quote, change24hPct: null, marketCapUsd: 0 }, now);
  assert.equal(missingChange.gemColor, '#d9e8ed');
  assert.equal(missingChange.turnoverPct, null);
  const missingPrice = characterAppearance(holding, { ...quote, priceUsd: '2', change24hPct: null }, now);
  assert.equal(missingPrice.gemTier, 0);
  assert.equal(missingPrice.sparks, 3);
});

test('the Home charm moves inside the swimmer actor above its mask and preserves link targets', () => {
  const resident = { id: 'usd-coin', name: 'USD Coin', symbol: 'USDC' };
  const room = { biome: 'sea', motion: 'swim', resident };
  const render = input => habitatMapSvg([input]) + habitatRoomArt(input, { x: 0, y: 0 }).marker;
  const original = render(room);
  const appearance = characterAppearance(holding, quote, now);
  const styled = render({ ...room, resident: { ...resident, appearance } });
  assert.match(styled, /class="park-critter"[\s\S]*mask="url\(#park-swim-surface\)"[\s\S]*<\/svg><\/g>\s*<g class="park-ornament" pointer-events="none"/);
  assert.match(styled, /class="park-gem" data-gem-tier="2"/);
  assert.equal([...styled.matchAll(/class="park-spark"/g)].length, 3);
  assert.doesNotMatch(original, /class="park-ornament"/);
  assert.equal(styled.match(/<a class="habitat-link"[^>]+>/)?.[0], original.match(/<a class="habitat-link"[^>]+>/)?.[0]);
  assert.equal(styled.match(/<polygon class="habitat-floor"[^>]+>/)?.[0], original.match(/<polygon class="habitat-floor"[^>]+>/)?.[0]);
  const width = (map) => Number(map.match(/mask="url\(#park-swim-surface\)"[^>]*><svg[^>]* width="([\d.]+)"/)?.[1]);
  assert.ok(width(styled) > width(original));
});
