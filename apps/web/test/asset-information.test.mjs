import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assetInformationHtml, walletRowBalance } from '../collector/asset-information.js';
import { SKR_MINT } from '../collector/skr-panel.js';
import { SOL, USDC } from '../collector/wallet-amount.js';

const asset = { id: 'usd-coin', name: 'USD Coin', symbol: 'USDC' };
const checkedAt = '2024-12-01T04:05:00.000Z';
const asOf = new Date(Date.now() - 3_600_000).toISOString();
const quote = {
  source: 'coingecko', asOf, priceUsd: 1, change24hPct: -1.5, rank: 7, marketCapUsd: 2_500_000,
  fdvUsd: 3_000_000, low24hUsd: .9, high24hUsd: 1.03, totalVolumeUsd: 500_000, circulatingSupply: 2_500_000,
  totalSupply: 3_000_000, maxSupply: 5_000_000, athUsd: 1.5, athAt: '2021-11-06T00:00:00.000Z',
  atlUsd: .8, atlAt: '2022-10-04T00:00:00.000Z',
};

test('overview dates and values independent observations and defaults advanced info closed', () => {
  const html = assetInformationHtml({ asset, checkedAt, market: quote, connected: true,
    holding: { amountRaw: '2500000', decimals: 6, totalSupplyRaw: '3000000000000' } });
  const [overview, advanced] = html.split('<details class="asset-advanced">');
  assert.ok(advanced);
  assert.match(overview, /Token price.*USD/);
  assert.match(overview, /<strong>\$1<\/strong>/);
  assert.match(overview, /href="https:\/\/www.coingecko.com\/"/);
  assert.ok(overview.includes(`datetime="${asOf}"`));
  assert.ok(overview.includes(`datetime="${checkedAt}"`));
  assert.match(overview, /Wallet balance/);
  assert.match(overview, /Est\. value \$2\.5 USD/);
  assert.match(advanced, /<summary>Advanced info<\/summary>/);
  assert.ok(advanced.includes(`data-copy-mint="${USDC}"`));
  assert.ok(advanced.includes(`https://explorer.solana.com/address/${USDC}`));
  assert.match(advanced, /data-mint-copy-status role="status"/);
  assert.match(advanced, /<dt>Wallet base units<\/dt><dd>2500000<\/dd>/);
  assert.match(advanced, /<dt>Decimals<\/dt><dd>6<\/dd>/);
  assert.match(advanced, /<dt>On-chain supply base units<\/dt><dd>3000000000000<\/dd>/);
  for (const label of ['Market rank', 'Market cap', 'Fully diluted valuation', '24h volume', '24h range',
    'Circulating supply', 'Total supply', 'Max supply', 'All-time high', 'All-time low']) {
    assert.ok(advanced.includes(`<dt>${label}</dt>`), label);
  }
  assert.match(advanced, /<dt>24h turnover<\/dt><dd>20%/);
  assert.ok(advanced.includes(`datetime="${quote.athAt}"`));
  assert.ok(advanced.includes(`datetime="${quote.atlAt}"`));
});

test('native SOL and wrapped SOL have separate exact identities', () => {
  const native = assetInformationHtml({ asset: { id: 'solana', name: 'Solana', symbol: 'SOL' },
    checkedAt, holding: { amountRaw: '1', decimals: 9 } });
  const wrapped = assetInformationHtml({ asset: { id: 'wrapped-solana', name: 'Wrapped SOL', symbol: 'SOL' } });
  assert.match(native, /<dd>Native SOL<\/dd>/);
  assert.match(native, /<dt>Wallet base units<\/dt><dd>1<span class="asset-info-note">Lamports/);
  assert.doesNotMatch(native, /data-copy-mint|explorer\.solana/);
  assert.match(wrapped, /<dd>Wrapped SOL<\/dd>/);
  assert.ok(wrapped.includes(`data-copy-mint="${SOL}"`));
});

test('long balances stay readable with exact token amounts under Advanced info', () => {
  const html = assetInformationHtml({ asset, checkedAt, market: { ...quote, change24hPct: 1.51665 },
    holding: { amountRaw: '13631847362651', decimals: 6 } });
  const [overview, advanced] = html.split('<details class="asset-advanced">');
  assert.match(overview, /≈13\.63M <bdi>USDC/);
  assert.match(overview, /\+1\.52% · 24h/);
  assert.match(advanced, /<dt>Exact balance<\/dt><dd>13,631,847\.362651 <bdi>USDC/);
  assert.match(advanced, /1\.51665%/);
  const dust = assetInformationHtml({ asset, market: { ...quote, change24hPct: -.000001 },
    holding: { amountRaw: '1', decimals: 18 } });
  assert.doesNotMatch(dust, /-0%|≈0 <bdi>/);
  assert.match(dust, /0\.000000000000000001 <bdi>USDC/);
});

test('preserves exact discovered mint and safe markup for network-provided labels', () => {
  const html = assetInformationHtml({ asset: { id: SKR_MINT, mint: SKR_MINT, name: '<img src=x>', symbol: 'A&B' },
    checkedAt, holding: { amountRaw: '1', decimals: 6 } });
  assert.ok(html.includes(`data-copy-mint="${SKR_MINT}"`));
  assert.match(html, /Preview balance/);
  assert.match(html, /&lt;img src=x&gt;/);
  assert.match(html, /A&amp;B/);
  assert.doesNotMatch(html, /<img /);
  assert.match(html, /Includes liquid, staked, cooling and withdrawable SKR/);
  const malformed = assetInformationHtml({ asset: { ...asset, mint: 'z'.repeat(44) } });
  assert.doesNotMatch(malformed, /data-copy-mint|explorer\.solana/);
});

test('distinguishes confirmed zero, empty, unverified and unknown holdings', () => {
  const record = { key: USDC, status: 'zero', since: '2024-11-20T00:00:00Z' };
  assert.match(assetInformationHtml({ asset, checkedAt, record }), /<strong>0 <bdi>USDC/);
  assert.match(assetInformationHtml({ asset, checkedAt, absent: true }), /No token account found/);
  assert.match(assetInformationHtml({ asset, checkedAt, record: { ...record, status: 'closed' } }), /No token account found/);
  const partial = assetInformationHtml({ asset, checkedAt, record, unverified: true, market: quote });
  assert.match(partial, /Unverified/);
  assert.doesNotMatch(partial, /<strong>0 |Est\. value|Wallet base units/);
  const unknown = assetInformationHtml({ asset, checkedAt, market: quote });
  assert.match(unknown, /<strong>Unavailable<\/strong>/);
  assert.doesNotMatch(unknown, /<strong>0 |Est\. value|Wallet base units/);
});

test('labels dated quotes and previews without deriving a current wallet estimate', () => {
  const asOf = '2024-09-10T02:03:00.000Z';
  const holding = { amountRaw: '1', decimals: 6 };
  const stale = assetInformationHtml({ asset, holding, market: { ...quote, asOf } });
  assert.match(stale, /Previous .*CoinGecko<\/a> quote/);
  const advanced = stale.split('<h3>Market data</h3>')[1];
  assert.match(advanced, /Previous CoinGecko quote/);
  assert.ok(advanced.includes(`datetime="${asOf}"`));
  assert.ok(stale.includes(`datetime="${asOf}"`));
  assert.doesNotMatch(stale, /Est\. value/);
  const fixture = assetInformationHtml({ asset, holding,
    familiar: { snapshot: { ...asset, priceUsd: 1.2, change24hPct: -2, capturedAt: asOf, source: 'fixture' } } });
  assert.match(fixture, /Catalogue sample/);
  assert.match(fixture.split('<h3>Market data</h3>')[1], /Catalogue sample/);
  assert.ok(fixture.includes(`datetime="${asOf}"`));
  assert.doesNotMatch(fixture, /Est\. value|CoinGecko/);
});

test('keeps dust nonzero and preserves partial market facts without fabricating turnover', () => {
  const html = assetInformationHtml({ asset, checkedAt, holding: { amountRaw: '1', decimals: 9 },
    market: { asOf, source: 'coingecko', priceUsd: .000001, marketCapUsd: 5, totalVolumeUsd: null, high24hUsd: .000015 } });
  assert.match(html, /<strong>\$0\.000001<\/strong>/);
  assert.match(html, /Est\. value \$1e-15 USD/);
  assert.match(html, /<dt>24h high<\/dt>/);
  assert.doesNotMatch(html, /24h (turnover|volume|range)|All-time high|Max supply/);
});

test('Wallet shows actual units and distinguishes unavailable or unverified holdings', () => {
  const holdings = { [USDC]: { amountRaw: '2500000', decimals: 6 }, solana: { amountRaw: '3000000001' } };
  assert.equal(walletRowBalance(asset, { holdings }), '2.5');
  assert.equal(walletRowBalance({ id: 'solana' }, { holdings }), '3.000000001');
  assert.equal(walletRowBalance(asset, { holdings: {} }), 'Unavailable');
  assert.equal(walletRowBalance(asset, { holdings, unverifiedMints: [USDC] }), 'Unverified');
  assert.equal(walletRowBalance(asset, { holdings, carriedMints: [USDC] }), 'Unverified');
  const stake = { id: SKR_MINT, mint: SKR_MINT };
  holdings[SKR_MINT] = { amountRaw: '1000001', decimals: 6 };
  assert.equal(walletRowBalance(stake, { holdings, stakingStatus: 'unavailable' }), 'Unverified');
  assert.match(walletRowBalance(stake, { holdings, stakingStatus: 'complete' }), /1\.000001.*Includes stake/);
});
