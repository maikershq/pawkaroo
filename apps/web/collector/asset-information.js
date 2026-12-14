import { characterAppearance } from './character-appearance.js';
import { appearanceKey } from './character-market-book.js';
import { money } from './model.js';
import { SKR_MINT } from './skr-panel.js';
import { escapeHtml as esc } from './type.js';
import { fromRawAmount, SOL } from './wallet-amount.js';

const integer = new Intl.NumberFormat();
const number = new Intl.NumberFormat(undefined, { maximumSignificantDigits: 8 });
const scientific = new Intl.NumberFormat(undefined, { notation: 'scientific', maximumSignificantDigits: 4 });
const compact = new Intl.NumberFormat(undefined, { notation: 'compact', maximumSignificantDigits: 4 });
const daily = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
const decimal = integer.formatToParts(1.5).find(({ type }) => type === 'decimal').value;
const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' });
const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' });
const clockTime = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'UTC' });
const unsigned = (value) => Number.isFinite(value) && value >= 0;
const rawUnits = (value) => typeof value === 'string' && /^\d{1,20}$/.test(value) && BigInt(value) <= 18446744073709551615n;
const stamp = (value) => typeof value === 'string' ? Date.parse(value) : NaN;

function displayNumber(value) {
  return (value !== 0 && Math.abs(value) < 1e-8 ? scientific : number).format(value);
}

function time(value, dateOnly = false) {
  const timestamp = stamp(value);
  if (!Number.isFinite(timestamp)) return '';
  const label = dateOnly ? date.format(timestamp) : `${dateTime.format(timestamp)} UTC`;
  const iso = new Date(timestamp).toISOString();
  const today = !dateOnly && iso.slice(0, 10) === new Date().toISOString().slice(0, 10);
  return `<time datetime="${iso}" title="${esc(label)}">${today ? esc(clockTime.format(timestamp)) + ' UTC' : esc(label)}</time>`;
}

function units(value, symbol) {
  const [whole, fraction] = value.split('.');
  const amount = integer.format(BigInt(whole)) + (fraction ? `${decimal}${fraction}` : '');
  return `${esc(amount)}${symbol ? ` <bdi>${esc(symbol)}</bdi>` : ''}`;
}

function balanceSummary(amount, symbol) {
  const value = Number(amount);
  const format = value < .000001 || value >= 1e15 ? scientific : compact;
  return `≈${esc(format.format(value))}${symbol ? ` <bdi>${esc(symbol)}</bdi>` : ''}`;
}

// The collection and asset detail must agree when a scan is incomplete.
export function unverifiedBalance(snapshot, key) {
  return Boolean(snapshot?.unverifiedMints?.includes(key) || snapshot?.carriedMints?.includes(key)
    || (snapshot && key === SKR_MINT && snapshot.stakingStatus !== 'complete'));
}

export function walletRowBalance(asset, snapshot) {
  const key = appearanceKey(asset);
  if (unverifiedBalance(snapshot, key)) return 'Unverified';
  const holding = snapshot?.holdings?.[key];
  if (!rawUnits(holding?.amountRaw)) return 'Unavailable';
  const amount = fromRawAmount(holding.amountRaw, key === 'solana' ? 9 : holding.decimals);
  if (amount === null) return 'Unavailable';
  const formatted = amount.length > 12 ? balanceSummary(amount) : units(amount);
  return key === SKR_MINT ? `${formatted}<small>Includes stake</small>` : formatted;
}

function fact(label, value, note = '') {
  if (value === null || value === undefined || value === '') return '';
  return `<div><dt>${label}</dt><dd>${value}${note ? `<span class="asset-info-note">${note}</span>` : ''}</dd></div>`;
}

function usd(value) {
  return unsigned(value) ? esc(money(value)) : null;
}

function priceObservation(market, snapshot, key, appearance) {
  if (market?.source === 'coingecko' && stamp(market.asOf) <= Date.now()) {
    const current = appearance.marketAsOf === market.asOf;
    return { data: market, asOf: market.asOf, label: current ? 'CoinGecko' : 'Previous CoinGecko quote', current };
  }
  const snapshotMatches = appearanceKey(snapshot) === key;
  if (snapshotMatches && ['live', 'fixture'].includes(snapshot?.source) && time(snapshot.capturedAt) && usd(snapshot.priceUsd) !== null) {
    return { data: snapshot, asOf: snapshot.capturedAt, label: snapshot.source === 'fixture' ? 'Catalogue sample' : 'Previous catalogue quote' };
  }
  return null;
}

function marketFacts(market, turnover) {
  const count = (value) => unsigned(value) ? esc(displayNumber(value)) : null;
  const pct = (value) => unsigned(value) ? `${esc(displayNumber(value))}%` : null;
  const low = usd(market.low24hUsd);
  const high = usd(market.high24hUsd);
  return [
    fact('Market rank', Number.isInteger(market.rank) && market.rank > 0 ? `#${esc(integer.format(market.rank))}` : null),
    fact('Market cap', usd(market.marketCapUsd)),
    fact('Fully diluted valuation', usd(market.fdvUsd)),
    fact('24h volume', usd(market.totalVolumeUsd)),
    fact('24h turnover', pct(turnover), 'Volume ÷ market cap'),
    low && high ? fact('24h range', `${low} – ${high}`) : fact('24h low', low) + fact('24h high', high),
    fact('Circulating supply', count(market.circulatingSupply)),
    fact('Total supply', count(market.totalSupply)),
    fact('Max supply', count(market.maxSupply)),
    fact('All-time high', usd(market.athUsd), time(market.athAt, true)),
    fact('All-time low', usd(market.atlUsd), time(market.atlAt, true)),
  ].join('');
}

/** Render wallet and market observations with independent sources and dates. */
export function assetInformationHtml({ asset, familiar, holding, market, appearance = characterAppearance(holding, market),
  checkedAt, connected = false, record, unverified = false, absent = false } = {}) {
  const entry = asset?.snapshot ?? asset ?? familiar?.snapshot;
  const snapshot = familiar?.snapshot ?? entry;
  const key = appearanceKey(entry);
  const native = key === 'solana';
  const mint = native ? null : key;
  const symbol = entry?.symbol ?? snapshot?.symbol;

  const walletTime = time(checkedAt);
  const currentRecord = !unverified && Boolean(walletTime) && record?.key === key;
  const verifiedAbsent = !unverified && Boolean(walletTime) && absent;
  const zero = (currentRecord && ['zero', 'zeroOnly'].includes(record.status)) || (native && verifiedAbsent);
  const raw = !unverified && rawUnits(holding?.amountRaw) ? holding.amountRaw : zero ? '0' : null;
  const decimals = native ? 9 : holding?.decimals;
  const amount = fromRawAmount(raw, decimals) ?? (raw === '0' ? '0' : null);
  const supply = !unverified && rawUnits(holding?.totalSupplyRaw) ? fromRawAmount(holding.totalSupplyRaw, decimals) : null;
  const balance = amount !== null ? units(amount, symbol)
    : unverified ? 'Unverified' : verifiedAbsent || (currentRecord && record.status === 'closed') ? 'No token account found' : 'Unavailable';
  const abbreviate = amount !== null && amount.length > 12;
  const scope = amount !== null && mint === SKR_MINT ? 'Includes liquid, staked, cooling and withdrawable SKR.' : '';

  const quote = priceObservation(market, entry?.id === snapshot?.id ? snapshot : null, key, appearance);
  const price = quote?.data.priceUsd;
  const change = quote?.data.change24hPct;
  const changeTone = change > 0 ? 'up' : change < 0 ? 'down' : 'flat';
  const validChange = Number.isFinite(change) && change >= -100;
  const changeLabel = validChange
    ? `${change > 0 ? '+' : ''}${esc(Math.abs(change) < .01 ? displayNumber(change) : daily.format(change))}% · 24h` : '';
  const positionUsd = quote?.current && price > 0 && amount !== null ? Number(amount) * price : null;
  const position = positionUsd === 0 && amount !== '0' ? '&lt;$0.00000001' : usd(positionUsd);
  const quoteTime = time(quote?.asOf);
  const linkedSource = quote?.label.replace('CoinGecko',
    '<a href="https://www.coingecko.com/" target="_blank" rel="noopener noreferrer">CoinGecko</a>');
  const turnover = market?.marketCapUsd > 0 && unsigned(market.totalVolumeUsd) ? market.totalVolumeUsd / market.marketCapUsd * 100 : null;
  const advancedMarket = (validChange ? fact('24h change', `${esc(displayNumber(change))}%`) : '') +
    (market?.source === 'coingecko' && quote?.data === market ? marketFacts(market, turnover) : '');

  const assetType = native ? 'Native SOL' : mint === SOL ? 'Wrapped SOL' : mint ? 'Solana token' : '';
  const onchain = [
    fact('Exact balance', abbreviate ? balance : null),
    fact('Wallet base units', raw, native ? 'Lamports' : ''),
    fact('Decimals', Number.isInteger(decimals) && decimals >= 0 && decimals <= 255 && !unverified ? decimals : null),
    fact('On-chain total supply', supply === null ? null : units(supply, symbol)),
    fact('On-chain supply base units', supply === null ? null : holding.totalSupplyRaw, native ? 'Lamports' : ''),
  ].join('');

  return `
    <dl class="asset-info-summary">
      <div>
        <dt>Token price <small>USD</small></dt>
        <dd>
          <strong>${usd(price) ?? 'Unavailable'}</strong>
          ${changeLabel ? `<span class="asset-info-change ${changeTone}">${changeLabel}</span>` : ''}
          ${quoteTime ? `<span class="asset-info-note">${linkedSource} · ${quoteTime}</span>` : ''}
        </dd>
      </div>
      <div>
        <dt>${connected ? 'Wallet balance' : 'Preview balance'}</dt>
        <dd>
          <strong>${abbreviate ? balanceSummary(amount, symbol) : balance}</strong>
          ${position ? `<span class="asset-info-value">Est. value ${position} USD</span>` : ''}
          ${walletTime ? `<span class="asset-info-note">Scanned · ${walletTime}</span>` : ''}
          ${scope ? `<span class="asset-info-note">${scope}</span>` : ''}
        </dd>
      </div>
    </dl>
    <details class="asset-advanced">
      <summary>Advanced info</summary>
      <div class="asset-info-groups">
        <div>
          <h3>Token identity</h3>
          <dl class="asset-info-facts">
            ${fact('Name', entry?.name ? `<bdi>${esc(entry.name)}</bdi>` : null)}
            ${fact('Ticker', symbol ? `<bdi>${esc(symbol)}</bdi>` : null)}
            ${fact('Network', key ? 'Solana mainnet' : 'Unavailable')}
            ${fact('Asset type', assetType)}
            ${mint ? `<div class="asset-info-mint">
              <dt>Mint address</dt><dd>
                <code>${mint}</code>
                <div class="asset-info-actions">
                  <button type="button" data-copy-mint="${mint}">Copy mint</button>
                  <a href="https://explorer.solana.com/address/${mint}" target="_blank" rel="noopener noreferrer">Solana Explorer</a>
                </div>
                <span class="asset-info-note" data-mint-copy-status role="status"></span>
              </dd>
            </div>` : ''}
          </dl>
        </div>
        ${onchain ? `<div><h3>On-chain details</h3><dl class="asset-info-facts">${onchain}</dl></div>` : ''}
        <div>
          <h3>Market data</h3>
          ${advancedMarket ? `<span class="asset-info-note">${quote.label} · ${quoteTime}</span>
            <dl class="asset-info-facts">${advancedMarket}</dl>` : '<p class="asset-info-note">Detailed market data unavailable.</p>'}
        </div>
      </div>
    </details>`;
}

/** Leave the wallet buttons mounted and focused while balances and quotes refresh. */
export function mountAssetInformation(panel) {
  const summary = panel.querySelector('#asset-summary');
  const extra = panel.querySelector('#asset-extra');
  let previous;
  return {
    clear() {
      panel.hidden = true;
      summary.replaceChildren();
      extra.replaceChildren();
      previous = null;
    },
    render(facts) {
      const markup = assetInformationHtml(facts);
      if (previous === markup) return;
      const active = panel.ownerDocument.activeElement;
      const expanded = extra.querySelector('details')?.open === true;
      let restore;
      if (summary.contains(active) || extra.contains(active)) {
        if (active.matches('[data-copy-mint]')) restore = '[data-copy-mint]';
        if (active.matches('summary')) restore = 'summary';
        if (active.matches('a[href]')) restore = 'a[href="' + CSS.escape(active.getAttribute('href')) + '"]';
      }
      const template = panel.ownerDocument.createElement('template');
      template.innerHTML = markup;
      summary.replaceChildren(template.content.querySelector('.asset-info-summary'));
      const disclosure = template.content.querySelector('.asset-advanced');
      disclosure.open = expanded;
      extra.replaceChildren(disclosure);
      previous = markup;
      panel.hidden = false;
      if (restore) panel.querySelector(restore)?.focus({ preventScroll: true });
    },
  };
}
