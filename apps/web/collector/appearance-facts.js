import { GEM_TIERS } from './character-appearance.js';
import { escapeHtml } from './type.js';
import { fromRawAmount } from './wallet-amount.js';

const integer = new Intl.NumberFormat();
const number = new Intl.NumberFormat(undefined, { maximumSignificantDigits: 8 });
const scientific = new Intl.NumberFormat(undefined, { notation: 'scientific', maximumSignificantDigits: 4 });
const decimal = integer.formatToParts(1.5).find(({ type }) => type === 'decimal').value;
const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' });
const colours = { up: 'Jade', flat: 'Honey', down: 'Plum' };

function displayNumber(value) {
  return (value !== 0 && Math.abs(value) < 1e-8 ? scientific : number).format(value);
}

function displayAmount(raw, decimals) {
  const value = typeof raw === 'string' ? fromRawAmount(raw, decimals) : null;
  if (value === null) return null;
  const [whole, fraction] = value.split('.');
  return integer.format(BigInt(whole)) + (fraction ? `${decimal}${fraction}` : '');
}

function timeMarkup(value) {
  const time = typeof value === 'string' ? Date.parse(value) : NaN;
  if (!Number.isFinite(time)) return '';
  return `<time datetime="${new Date(time).toISOString()}">${date.format(time)} UTC</time>`;
}

function row(label, value, explanation) {
  return `<div><dt>${label}</dt><dd><strong>${value}</strong><span>${explanation}</span></dd></div>`;
}

function sizeDetails(appearance, holding, market, units) {
  const amount = displayAmount(holding?.amountRaw, holding?.decimals);
  const scale = Math.round(((appearance.scale ?? 1) - 1) * 1000) / 10;
  const size = scale === 0 ? 'Base size' : `${scale > 0 ? '+' : ''}${displayNumber(scale)}% vs. baseline`;
  const basis = appearance.supplyBasis;
  const circulating = basis === 'circulating';
  const supply = circulating && Number.isFinite(market?.circulatingSupply) ? displayNumber(market.circulatingSupply)
    : basis === 'onchain' ? displayAmount(holding?.totalSupplyRaw, holding?.decimals) : null;
  if (amount === null) return row('Size', size, 'Wallet balance unavailable. Size uses the balance divided by supply.');
  if (supply === null || !Number.isFinite(appearance.sharePct)) {
    return row('Size', size, `${amount}${units} in the wallet snapshot. Supply unavailable for the size calculation.`);
  }
  const source = circulating ? 'circulating supply' : 'on-chain total supply';
  return row('Size', size, `${amount}${units} ÷ ${supply}${units} · ${displayNumber(appearance.sharePct)}% of ${source}.`);
}

export function appearanceFactsHtml({ appearance = {}, holding, market, checkedAt, connected = false, symbol } = {}) {
  const walletTime = timeMarkup(checkedAt);
  const marketTime = timeMarkup(appearance.marketAsOf);
  const unusedQuoteTime = !marketTime && market?.source === 'coingecko' ? timeMarkup(market.asOf) : '';
  const quote = marketTime ? ` market data as of ${marketTime}`
    : unusedQuoteTime ? ` quote from ${unusedQuoteTime} is outside the appearance window` : ' market data unavailable';
  const walletLabel = connected ? 'Your wallet snapshot' : 'Preview wallet snapshot';
  const units = symbol ? ` ${escapeHtml(symbol)}` : '';
  const gem = GEM_TIERS[appearance.gemTier];
  const price = gem && Number.isFinite(appearance.priceUsd) ? `${displayNumber(appearance.priceUsd)} USD per token.` : 'USD price per token unavailable.';
  const move = appearance.change24hPct;
  const colour = Number.isFinite(move) ? `${move > 0 ? '+' : ''}${displayNumber(move)}% over 24 hours.` : '24-hour price change unavailable.';
  const sparks = appearance.sparks === 1 ? '1 spark' : appearance.sparks > 1 ? `${appearance.sparks} sparks` : 'No sparks';
  const turnover = Number.isFinite(appearance.turnoverPct) ? `${displayNumber(appearance.turnoverPct)}% from 24-hour volume ÷ market cap.` : '24-hour volume or market cap unavailable.';

  return `<p class="appearance-source">${walletLabel}${walletTime ? ` from ${walletTime}` : ' · Check time unavailable'}</p>
    <dl class="appearance-list">
      ${sizeDetails(appearance, holding, market, units)}
      ${row('Gem cut', gem ? `${gem.name} gem` : 'No gem', price)}
      ${row('Gem color', gem ? colours[appearance.momentum] ?? 'Pearl' : 'No gem color', colour)}
      ${row('Sparks', sparks, turnover)}
    </dl>
    <p class="appearance-source"><a href="https://www.coingecko.com/" target="_blank" rel="noopener noreferrer">CoinGecko</a>${quote}</p>`;
}
