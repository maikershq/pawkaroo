import { escapeHtml as esc } from './type.js';
import { fromRawAmount, SOL, USDC } from './wallet-amount.js';

export const JUPITER_JLP_MINT = '27G8MtK7VtTcCHkpASjSDdkWWYfoqT6ggEuKidVJidD4';
export const JUPITER_JLP_POOL_URL = 'https://jup.ag/perps/jlp-earn';
export const cash = { [SOL]: { symbol: 'SOL', decimals: 9 }, [USDC]: { symbol: 'USDC', decimals: 6 } };

export const positive = (amount) => /^\d+$/.test(amount ?? '') && BigInt(amount) > 0n;
const option = (value, label, active) => `<option value="${esc(value)}" ${value === active ? 'selected' : ''}>${esc(label)}</option>`;

export function canUseJupiterJlp(mint) {
  return [SOL, USDC, JUPITER_JLP_MINT].includes(mint);
}

export function jupiterJlpTrade(action, cashMint) {
  if (!['buy', 'sell'].includes(action) || ![SOL, USDC].includes(cashMint)) return null;
  return action === 'buy'
    ? { inputMint: cashMint, outputMint: JUPITER_JLP_MINT }
    : { inputMint: JUPITER_JLP_MINT, outputMint: cashMint };
}

function field(name, label, value, helper = '') {
  return `<label class="wa-field"><span>${esc(label)}</span>
    <input name="${name}" inputmode="decimal" type="text" autocomplete="off" spellcheck="false" maxlength="280" placeholder="0.00" value="${esc(value)}">
    ${helper ? `<small>${esc(helper)}</small>` : ''}</label>`;
}

export function tradePair(session) {
  return session.reverse ? [session.mint, session.cashMint] : [session.cashMint, session.mint];
}

// A numeric draft belongs to one pair and one action. Slippage is unitless.
export function changeSelection(session, field, value) {
  session[field] = value;
  session.draft = { slippageBps: session.draft.slippageBps ?? '50' };
  session.error = null;
}

export function reviewLabel(session) {
  if (session.mode === 'swap') return 'Review swap';
  if (session.poolProvider === 'jupiter') {
    return session.jupiterAction === 'buy' ? 'Review JLP purchase' : 'Review JLP sale';
  }
  return session.poolAction === 'withdraw' ? 'Review withdrawal' : 'Review deposit';
}

function slippage(session) {
  const values = [25, 50, 100].map(bps => option(String(bps), `${bps / 100}%`, session.draft.slippageBps));
  return `<label class="wa-inline"><span>Wiggle room</span><select name="slippageBps" aria-label="Wiggle room (slippage limit)">${values.join('')}</select></label>`;
}

export function tradeForm(session, token) {
  const [payMint, receiveMint] = tradePair(session);
  const input = token(payMint);
  const output = token(receiveMint);
  const balance = fromRawAmount(input.amount, input.decimals);
  const options = Object.keys(cash).filter(mint => mint !== session.mint);
  const currency = (mint, item, label) => {
    if (mint !== session.cashMint || options.length === 1) return `<bdi class="wa-unit">${esc(item.symbol)}</bdi>`;
    return `<select name="cashMint" aria-label="${label} token">${options.map(id => option(id, cash[id].symbol, mint)).join('')}</select>`;
  };
  return `<div class="wa-fields">
    <div class="wa-swap">
      <div class="wa-leg">
        <label for="wa-amount">You pay</label>
        <div class="wa-amount">
          <input id="wa-amount" name="amount" type="text" inputmode="decimal" autocomplete="off" spellcheck="false"
            maxlength="280" placeholder="0.00" aria-label="You pay in ${esc(input.symbol)}" aria-describedby="wa-available" value="${esc(session.draft.amount ?? '')}">
          ${currency(payMint, input, 'Payment')}
        </div>
        <small id="wa-available">${balance === null ? 'Balance unavailable' : `Available ${esc(balance)} ${esc(input.symbol)}`}</small>
      </div>
      <button class="wa-flip" type="button" data-wa="reverse" aria-label="Reverse swap direction">
        <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M7 3v17l-4-4M17 21V4l4 4"/></svg>
      </button>
      <div class="wa-leg wa-receive">
        <span>You receive</span>
        <div class="wa-amount">
          <small>See estimate in review</small>${currency(receiveMint, output, 'Receive')}
        </div>
      </div>
    </div>
    ${slippage(session)}
  </div>`;
}

function poolForm(session, pool, access) {
  if (session.kaminoLoading) return `<div class="wa-fields">${access}<p role="status">Loading Kamino pools…</p></div>`;
  if (session.kaminoError) return `<div class="wa-fields">${access}<p class="wa-error" role="alert">Couldn’t load Kamino pools. Try again.</p></div>`;
  if (!pool) return `<div class="wa-fields">${access}<p>No matching Kamino pools for this token.</p></div>`;
  const shares = fromRawAmount(pool.shareBalance, pool.shareDecimals);
  const canWithdraw = pool.canWithdraw !== false && positive(pool.shareBalance);
  const select = `<label class="wa-field"><span>Oasis pool</span><select name="poolId">${session.pools.map((item) => option(item.id, item.name, pool.id)).join('')}</select></label>`;
  const position = shares === null ? '' : `<p class="wa-pair">Your spot · ${esc(shares)} pond shares</p>`;
  if (pool.canDeposit === false && !canWithdraw) {
    return `<div class="wa-fields">${access}${select}${position}<p class="wa-note">In-app liquidity actions are unavailable for this wallet and pool.</p></div>`;
  }
  return `<div class="wa-fields">${access}${select}${position}
    <label class="wa-field"><span>Action</span><select name="poolAction">
      <option value="deposit" ${session.poolAction === 'deposit' ? 'selected' : ''} ${pool.canDeposit === false ? 'disabled' : ''}>Dive in (add liquidity)</option>
      <option value="withdraw" ${session.poolAction === 'withdraw' ? 'selected' : ''} ${canWithdraw ? '' : 'disabled'}>Hop out (remove liquidity)</option>
    </select></label>
    ${session.poolAction === 'withdraw'
    ? field('shares', 'Pond shares to redeem', session.draft.shares, shares === null ? '' : `Available ${shares} pond shares`)
    : field('amountA', `${pool.symbolA} maximum`, session.draft.amountA) + field('amountB', `${pool.symbolB} maximum`, session.draft.amountB)}
    <p class="wa-note">Pool values can change. Review the estimated amounts and fees before you sign.</p>
  </div>`;
}

function jupiterJlpForm(session, token, access) {
  if (session.jupiterLoading) return `<div class="wa-fields">${access}<p role="status">Loading JLP balances…</p></div>`;
  if (session.jupiterError) return `<div class="wa-fields">${access}<p class="wa-error" role="alert">Your JLP trading balances could not load. Retry wallet details.</p></div>`;
  const action = session.jupiterAction;
  const trade = jupiterJlpTrade(action, session.jupiterCashMint);
  const input = token(trade.inputMint);
  const output = token(trade.outputMint);
  const balance = fromRawAmount(input.amount, input.decimals);
  return `<div class="wa-fields">${access}
    <label class="wa-field"><span>Action</span><select name="jupiterAction">
      ${option('buy', 'Join JLP Pool (buy shares)', action)}
      ${option('sell', 'Leave JLP Pool (sell shares)', action)}
    </select></label>
    <label class="wa-field"><span>${action === 'buy' ? 'Pay with' : 'Receive in'}</span><select name="jupiterCashMint">${Object.keys(cash).map((mint) => option(mint, cash[mint].symbol, session.jupiterCashMint)).join('')}</select></label>
    ${field('amount', action === 'buy' ? `Amount to pay · ${input.symbol}` : 'JLP shares to sell', session.draft.amount, balance === null ? '' : `Available ${balance} ${input.symbol}`)}
    <p class="wa-pair">You receive <strong>${esc(output.symbol)}</strong></p>
    ${slippage(session)}
    <p class="wa-note">This swaps JLP shares through Jupiter. To mint or burn shares, use <a href="${JUPITER_JLP_POOL_URL}" target="_blank" rel="noopener noreferrer">Jupiter’s pool page ↗</a>.</p>
  </div>`;
}

export function swapFeeRows(quote, token) {
  if (!Number.isInteger(quote?.platformFeeBps) || quote.platformFeeBps <= 0 || !/^\d+$/.test(quote.platformFeeAmount ?? '')) {
    return { summaryRow: '', accountRow: '' };
  }
  const unit = token(quote.platformFeeMint);
  const amount = fromRawAmount(quote.platformFeeAmount, unit.decimals);
  const pct = `${quote.platformFeeBps / 100}%`;
  const value = amount === null ? pct : `${amount} ${unit.symbol} (${pct})`;
  return {
    summaryRow: `<div><dt>Pawkaroo fee</dt><dd>${esc(value)}</dd></div>`,
    accountRow: quote.platformFeeDestination
      ? `<div><dt>Treasury fee account</dt><dd>${esc(quote.platformFeeDestination)}</dd></div>` : '',
  };
}

export function swapButtonLabel({ absent, connected, swappable } = {}) {
  return absent && connected && swappable ? 'Adopt' : 'Pouch trade';
}

export function parkInvitePrompt({ symbol, absent, connected, swappable } = {}) {
  if (!absent || !connected || !swappable) return '';
  const label = symbol ? `${symbol}` : 'this token';
  return `Not in your park yet. Adopt ${label} with a quick swap to bring this creature and its habitat home.`;
}

export function liquidityForm(session, pool, token) {
  const eligible = canUseJupiterJlp(session.mint);
  const provider = eligible ? `<div class="wa-providers" role="radiogroup" aria-label="Liquidity provider">
    ${[['kamino', 'Kamino'], ['jupiter', 'Jupiter JLP']].map(([value, name]) =>
      `<label><input type="radio" name="poolProvider" value="${value}" ${session.poolProvider === value ? 'checked' : ''}><span>${name}</span></label>`).join('')}
  </div>` : '<p class="wa-pair">Kamino</p>';
  return session.poolProvider === 'jupiter' && eligible
    ? jupiterJlpForm(session, token, provider) : poolForm(session, pool, provider);
}
