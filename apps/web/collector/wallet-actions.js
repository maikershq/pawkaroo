import { escapeHtml as esc } from './type.js';
import { createWalletActionFlow } from './wallet-action-flow.js';
import { fromRawAmount, isMint, SOL, toRawAmount, USDC, walletBalancesPath } from './wallet-amount.js';
import {
  JUPITER_JLP_MINT, JUPITER_JLP_POOL_URL, canUseJupiterJlp, cash, changeSelection,
  jupiterJlpTrade, liquidityForm, positive, reviewLabel, swapFeeRows, tradeForm, tradePair,
} from './wallet-forms.js';

export { JUPITER_JLP_MINT, JUPITER_JLP_POOL_URL, canUseJupiterJlp, jupiterJlpTrade };

const JUPITER_URL = 'https://jup.ag/swap';
const known = { ...cash, [JUPITER_JLP_MINT]: { symbol: 'JLP', decimals: 6 } };
const shortAddress = (address) => `${address.slice(0, 5)}…${address.slice(-5)}`;
const percent = new Intl.NumberFormat(undefined, { maximumSignificantDigits: 3 });
const explorer = (signature) => `https://explorer.solana.com/tx/${encodeURIComponent(signature)}`;
const button = (label, action, primary = false, disabled = false) =>
  `<button type="button" class="wa-button${primary ? ' wa-primary' : ''}" data-wa="${action}" ${disabled ? 'disabled' : ''}>${label}</button>`;
const link = (url, label) => `<a class="wa-link" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${label} ↗</a>`;
const tradeValue = (amount, decimals, symbol) => `${fromRawAmount(amount, decimals) ?? 'Unavailable'} ${symbol}`;
const row = (label, value) => `<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`;

function safePoolLink(value) {
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && ['kamino.com', 'app.kamino.finance', 'kamino.finance'].includes(url.host)) return url.href;
  } catch { /* Missing or invalid operator URL. */ }
  return null;
}

function errorText(error) {
  const known = {
    WALLET_UNAVAILABLE: 'On Android, install a compatible Solana mobile wallet and update Android System WebView. In a browser, connect a Wallet Standard wallet.',
    WALLET_BUSY: 'Your wallet is already processing a request.',
    WALLET_CANCELLED: 'Wallet request declined. Get a fresh quote to try again.',
    WALLET_ACCOUNT_CHANGED: 'Wallet account changed. Check the selected account and get a new quote.',
    WALLET_CHAIN: 'Select Solana mainnet in your wallet.',
    WALLET_AUTHORIZATION: 'Your wallet could not authorize this request. Reconnect in your wallet.',
    WALLET_TRANSACTION: 'Wallet could not open this transaction. Get a fresh quote.',
    WALLET_FAILED: 'Wallet could not send the transaction. Check your wallet before trying again.',
    NO_ROUTE: 'Jupiter found no swap route for this pair and amount.',
    QUOTE_EXPIRED: 'Quote expired. Request a fresh quote.',
    QUOTE_STALE: 'Quote expired. Request a fresh quote.',
    INSUFFICIENT_BALANCE: 'Your wallet balance is too low for this transaction.',
  };
  if (globalThis.navigator?.onLine === false || error instanceof TypeError && /fetch|network/i.test(error.message)) {
    return 'Connection unavailable. Go online and try again.';
  }
  return known[error?.code] ?? error?.message ?? 'Request unavailable. Try again.';
}

function review(state, session, token, pool) {
  const { mode, body, quote, build } = state;
  const jupiterJlp = session.mode === 'pools' && session.poolProvider === 'jupiter';
  let rows;
  let mints;
  let summary = '';
  let operation;
  const estimated = { ...quote, ...build };
  if (mode === 'capture') {
    const input = token(body.inputMint);
    const output = token(body.outputMint);
    const fee = swapFeeRows(quote, token);
    operation = `${input.symbol} → ${output.symbol}`;
    rows = row('Pay', tradeValue(quote.inAmount, input.decimals, input.symbol)) +
      row('Estimated receive', tradeValue(quote.outAmount, output.decimals, output.symbol)) +
      row('Minimum receive', tradeValue(quote.minOutAmount, output.decimals, output.symbol)) +
      fee.summaryRow +
      row('Slippage limit', `${body.slippageBps / 100}%`) +
      row('Price impact', quote.priceImpactPct == null ? 'Unavailable' : `${percent.format(quote.priceImpactPct)}%`);
    mints = row(`${input.symbol} mint`, body.inputMint) + row(`${output.symbol} mint`, body.outputMint) + fee.accountRow;
  } else {
    const { decimalsA, decimalsB, symbolA, symbolB, shareMint, shareDecimals } = pool;
    operation = `${body.action === 'withdraw' ? 'Remove' : 'Add'} liquidity · ${pool.name}`;
    rows = body.action === 'withdraw'
      ? row('Shares to burn', tradeValue(body.shares, shareDecimals, 'shares')) +
        row(`Estimated ${symbolA} out`, tradeValue(estimated.expectedAmountA, decimalsA, symbolA)) +
        row(`Estimated ${symbolB} out`, tradeValue(estimated.expectedAmountB, decimalsB, symbolB))
      : row(`${symbolA} deposit cap`, tradeValue(body.amountA, decimalsA, symbolA)) +
        row(`${symbolB} deposit cap`, tradeValue(body.amountB, decimalsB, symbolB)) +
        row(`Estimated ${symbolA} used`, tradeValue(estimated.expectedAmountA, decimalsA, symbolA)) +
        row(`Estimated ${symbolB} used`, tradeValue(estimated.expectedAmountB, decimalsB, symbolB)) +
        row('Estimated shares', tradeValue(estimated.expectedShares, shareDecimals, 'shares'));
    if (positive(estimated.expectedWrapLamports)) rows += row('SOL to wrap', tradeValue(estimated.expectedWrapLamports, 9, 'SOL'));
    if (Number.isInteger(estimated.protocolWithdrawalFeeBps)) {
      rows += row('Protocol withdrawal fee', `${estimated.protocolWithdrawalFeeBps / 100}%`);
    }
    summary = '<p class="wa-note">Pool estimates can change before execution. This transaction has no on-chain minimum for what you receive.</p>';
    mints = row('Pool address', pool.id) + row(`${symbolA} mint`, pool.mintA) + row(`${symbolB} mint`, pool.mintB) + row('Share mint', shareMint);
  }
  return `<p class="wa-pair">${esc(operation)}</p>
    <dl class="wa-summary">${rows}${row('Network fee', tradeValue(build.networkFeeLamports, 9, 'SOL'))}
      ${positive(estimated.estimatedRentLamports) ? row('Estimated account rent', tradeValue(estimated.estimatedRentLamports, 9, 'SOL')) : ''}
      ${row('Provider', quote.provider ?? (mode === 'capture' ? 'Jupiter' : pool.provider))}</dl>
    ${estimated.estimatedRentLamports == null ? '<p class="wa-expiry">Creating token accounts can require additional SOL.</p>' : ''}
    ${jupiterJlp ? '<p class="wa-note">Buy or sell JLP through Jupiter Swap. Direct mint and burn are available on Jupiter’s pool page.</p>' : ''}${summary}<details><summary>Accounts and token mints</summary><dl class="wa-summary wa-mints">${row('Signing account', body.owner)}${mints}</dl></details>
    <p class="wa-expiry" data-wa-expiry></p>
    <div class="wa-options">${button('Edit amounts', 'edit')}${button('Approve in wallet', 'approve', true)}</div>`;
}

function receiptView(state) {
  const { stage, receipt, checkFailed } = state;
  const status = {
    confirming: ['Checking confirmation…', 'Submitted to Solana. Waiting for the network to confirm.'],
    pending: ['Confirmation pending', checkFailed ? 'Confirmation is temporarily unavailable. Check again before submitting another transaction.' : 'Submitted to Solana. Waiting for the network to confirm.'],
    confirmed: ['Transaction confirmed', receipt?.action === 'withdraw' ? 'Your withdrawal was confirmed on Solana.' : 'Your transaction was confirmed on Solana.'],
    failed: ['Transaction failed', 'Solana reported a failed transaction. You can review a new quote.'],
    expired: ['Transaction expired', 'This transaction expired without a confirmation. You can review a new quote.'],
    uncertain: ['Send status unknown', 'The wallet returned no signature. Check recent activity in your wallet before making another trade.'],
  }[stage];
  const done = ['confirmed', 'failed', 'expired'].includes(stage);
  return `<div class="wa-receipt" role="status"><h3>${status[0]}</h3><p>${status[1]}</p></div>
    ${receipt.signature ? `<code class="wa-signature">${esc(receipt.signature)}</code>${link(explorer(receipt.signature), 'View in Solana Explorer')}` : ''}
    ${stage === 'pending' ? button('Check confirmation', 'poll', true) : ''}
    ${done ? button(stage === 'confirmed' ? 'Done' : 'Start a new quote', stage === 'confirmed' ? 'close' : 'edit', true) : ''}`;
}

export function mountWalletActions({ getOwner, connect, send, assetMint, request, onConfirmed }) {
  const dialog = document.createElement('dialog');
  dialog.className = 'wallet-actions';
  dialog.setAttribute('aria-labelledby', 'wallet-action-title');
  dialog.innerHTML = `<section class="wa-panel">
    <header class="wa-header"><div><h2 id="wallet-action-title" tabindex="-1"></h2><p></p></div>
      <button type="button" class="wa-close" data-wa="close" aria-label="Close wallet actions">×</button></header>
    <div class="wa-content"></div></section>`;
  document.body.append(dialog);
  const title = dialog.querySelector('h2');
  const content = dialog.querySelector('.wa-content');
  let session;
  let opener;
  let timer;
  let polls = 0;
  let previousStage;
  const flow = createWalletActionFlow({ getOwner, send, request, onConfirmed, onChange: render });
  const selectedPool = () => session?.pools?.find(({ id }) => id === session.poolId);
  const token = (mint) => ({
    symbol: known[mint]?.symbol ?? session.asset.symbol ?? shortAddress(mint),
    decimals: session.balances?.get(mint)?.decimals ?? known[mint]?.decimals,
    amount: session.balances?.get(mint)?.amount,
  });

  function render() {
    clearTimeout(timer);
    if (!session || !dialog.open) return;
    const state = flow.state;
    if (state.stage !== 'signing' && session.owner && session.owner !== getOwner()) { accountChanged(); return; }
    const focused = document.activeElement;
    const pool = selectedPool();
    const showingReceipt = state.receipt && ['confirming', 'pending', 'confirmed', 'failed', 'expired', 'uncertain'].includes(state.stage);
    const swapping = session.mode === 'swap';
    const symbol = known[session.mint]?.symbol ?? (session.asset.symbol || session.asset.name || 'token');
    const adopting = swapping && !session.reverse && (session.adopt || (session.loaded && !positive(session.balances?.get(session.mint)?.amount)));
    const heading = swapping ? (adopting ? `Adopt ${symbol}` : `Pouch trade · ${symbol}`) : `Oasis Pool · ${symbol}`;
    title.textContent = showingReceipt ? 'Wallet transaction' : state.stage === 'review' ? reviewLabel(session) : heading;
    const owner = session.owner;
    const network = state.stage === 'form'
      ? (swapping ? 'Swap via Jupiter · Solana mainnet' : 'Liquidity pools · Solana mainnet')
      : 'Solana mainnet';
    dialog.querySelector('.wa-header p').innerHTML = owner ? `${network} · <bdi>${esc(shortAddress(owner))}</bdi>` : network;
    dialog.querySelector('.wa-close').disabled = state.stage === 'signing';
    const error = session.error ?? state.error;
    const alert = error ? `<p class="wa-error" role="alert">${esc(errorText(error))}</p>` : '';
    const poolUrl = safePoolLink(error?.fallbackUrl ?? error?.handoffUrl ?? pool?.url);
    const handoff = session.mode === 'pools' && session.poolProvider === 'kamino' && poolUrl ? link(poolUrl, 'Open pool on Kamino') : '';
    const jupiter = session.mode === 'swap' && (['WALLET_UNAVAILABLE', 'NO_ROUTE'].includes(error?.code) ||
      error?.fallbackUrl === JUPITER_URL || error?.handoffUrl === JUPITER_URL);
    const jlpPool = session.mode === 'pools' && canUseJupiterJlp(session.mint) ? link(JUPITER_JLP_POOL_URL, 'Open official Jupiter JLP pool') : '';
    if (showingReceipt) {
      content.innerHTML = receiptView(state);
      if (state.stage === 'pending' && polls < 4) {
        timer = setTimeout(() => { polls += 1; void flow.poll(); }, 2000 * (polls + 1));
      }
    } else if (!isMint(session.mint)) {
      content.innerHTML = '<p>This familiar has no Solana token mint.</p>';
    } else if (!owner) {
      content.innerHTML = `${alert}<p>Connect your wallet to ${session.mode === 'swap' ? (adopting ? 'adopt or swap this token' : 'trade this token') : 'use Oasis Pools for this token'}.</p>
        ${button(session.loading ? 'Connecting…' : 'Connect wallet', 'connect', true, session.loading)}${jupiter ? link(JUPITER_URL, 'Open Jupiter') : ''}${jlpPool}`;
    } else if (session.loading) {
      content.innerHTML = '<p role="status">Loading wallet details…</p>';
    } else if (['quoting', 'building', 'signing'].includes(state.stage)) {
      content.innerHTML = `<p role="status">${{ quoting: 'Getting a live quote…', building: 'Preparing transaction and checking fees…', signing: 'Review and approve this transaction in your wallet.' }[state.stage]}</p>`;
    } else if (state.stage === 'review') {
      content.innerHTML = review(state, session, token, pool);
      tickQuote();
    } else if (!session.loaded) {
      content.innerHTML = `${alert}${button('Retry wallet details', 'load', true)}${handoff}${jlpPool}`;
    } else {
      const jupiterJlp = !swapping && session.poolProvider === 'jupiter' && canUseJupiterJlp(session.mint);
      const canQuote = swapping || (jupiterJlp ? !session.jupiterLoading && !session.jupiterError && session.balances
        : !session.kaminoLoading && !session.kaminoError && pool && (session.poolAction === 'withdraw' ? pool.canWithdraw !== false && positive(pool.shareBalance) : pool.canDeposit !== false));
      const retry = (jupiterJlp ? session.jupiterError : session.kaminoError) ? button('Retry wallet details', 'load') : '';
      const latest = flow.latest(owner);
      content.innerHTML = `<form>${alert}${swapping ? tradeForm(session, token) : liquidityForm(session, pool, token)}
        ${canQuote ? `<button class="wa-button wa-primary" type="submit">${reviewLabel(session)}</button>` : ''}
        ${retry}${handoff}${jupiter ? link(JUPITER_URL, 'Open Jupiter') : ''}${jupiterJlp && session.jupiterError ? jlpPool : ''}
        ${latest?.signature ? link(explorer(latest.signature), 'Latest transaction') : ''}</form>`;
    }
    if (state.stage !== previousStage && !['pending', 'confirming'].includes(state.stage)) {
      dialog.scrollTop = 0;
      title.focus({ preventScroll: true });
    } else if (focused?.name && !focused.isConnected) {
      const selector = focused.type === 'radio' ? '[name="poolProvider"]:checked' : `[name="${CSS.escape(focused.name)}"]`;
      content.querySelector(selector)?.focus({ preventScroll: true });
    }
    previousStage = state.stage;
  }

  function tickQuote() {
    const seconds = Math.max(0, Math.ceil((flow.state.quote.expiresAt - Date.now()) / 1000));
    content.querySelector('[data-wa-expiry]').textContent = seconds ? `Quote expires in ${seconds}s` : 'Quote expired. Edit amounts to get a new quote.';
    content.querySelector('[data-wa="approve"]').disabled = seconds === 0;
    if (seconds) timer = setTimeout(tickQuote, 250);
  }

  function setPool(active, pool) {
    active.poolId = pool?.id;
    active.poolAction = pool && pool.canWithdraw !== false && positive(pool.shareBalance) ? 'withdraw' : 'deposit';
  }

  async function balances(owner, mint) {
    const data = await request(walletBalancesPath(owner, [SOL, USDC, mint]));
    return new Map(data.balances.map(balance => [balance.mint, balance]));
  }

  // A slow provider must never block the other one or interrupt its amount field.
  async function loadProvider(active, provider) {
    const jupiter = provider === 'jupiter';
    if (jupiter && !canUseJupiterJlp(active.mint)) return;
    if (active[provider + 'Loading']) return;
    active[provider + 'Loading'] = true;
    active[provider + 'Error'] = null;
    try {
      if (jupiter) {
        active.balances = await balances(active.owner, JUPITER_JLP_MINT);
      } else {
        const query = new URLSearchParams({ mint: active.mint, owner: active.owner });
        const { pools } = await request(`/api/wallet/pools?${query}`);
        active.pools = pools;
        setPool(active, pools[0]);
      }
    } catch (error) {
      active[provider + 'Error'] = error;
    } finally {
      active[provider + 'Loading'] = false;
      if (session === active && active.poolProvider === provider) render();
    }
  }

  async function load() {
    const active = session;
    if (!active?.owner || !isMint(active.mint) || active.loading) return;
    active.error = null;
    if (active.mode === 'pools') {
      const providers = active.loaded ? [active.poolProvider] : ['kamino', 'jupiter'];
      active.loaded = true;
      for (const provider of providers) void loadProvider(active, provider);
      render();
      return;
    }
    active.loading = true;
    render();
    try {
      active.balances = await balances(active.owner, active.mint);
      if (!Number.isInteger(active.balances.get(active.mint)?.decimals) && !cash[active.mint]) {
        throw new Error('Token precision unavailable. Refresh wallet details.');
      }
      active.reverse = positive(active.balances.get(active.mint)?.amount);
      active.loaded = true;
    } catch (error) { active.error = error; }
    finally {
      active.loading = false;
      if (session === active) render();
    }
  }

  function activateOwner(owner) {
    session = {
      ...session, owner, loading: false, loaded: false, balances: null, pools: null, error: null,
      kaminoError: null, jupiterError: null, kaminoLoading: false, jupiterLoading: false, draft: { slippageBps: '50' },
    };
    polls = 0;
    flow.restore(owner);
    void load();
  }

  function accountChanged() {
    const owner = getOwner();
    if (!session || session.owner === owner || flow.state.stage === 'signing') return;
    activateOwner(owner);
  }

  async function connectAccount() {
    const active = session;
    if (!active || active.loading) return;
    active.loading = true;
    active.error = null;
    render();
    try {
      const { address } = await connect();
      if (session === active) activateOwner(address);
    } catch (error) {
      if (session === active) {
        active.error = error;
        active.loading = false;
        render();
      }
    }
  }

  function quote(form) {
    if (!session?.loaded || flow.state.stage !== 'form') return;
    if (getOwner() !== session.owner) { accountChanged(); return; }
    const values = new FormData(form);
    const owner = session.owner;
    session.error = null;
    try {
      if (session.mode === 'swap') {
        const [inputMint, outputMint] = tradePair(session);
        const input = token(inputMint);
        const amount = toRawAmount(values.get('amount'), input.decimals);
        void flow.prepare('capture', { owner, inputMint, outputMint, amount, slippageBps: Number(values.get('slippageBps')) },
          [{ mint: inputMint, amount, label: input.symbol }]);
      } else if (session.poolProvider === 'jupiter' && canUseJupiterJlp(session.mint)) {
        if (session.jupiterLoading || session.jupiterError || !session.balances) return;
        const trade = jupiterJlpTrade(session.jupiterAction, session.jupiterCashMint);
        const input = token(trade.inputMint);
        const amount = toRawAmount(values.get('amount'), input.decimals);
        void flow.prepare('capture', { owner, inputMint: trade.inputMint, outputMint: trade.outputMint, amount, slippageBps: Number(values.get('slippageBps')) },
          [{ mint: trade.inputMint, amount, label: input.symbol }]);
      } else {
        const pool = selectedPool();
        if (!pool || session.kaminoLoading || session.kaminoError) return;
        const action = session.poolAction;
        const body = { owner, mint: session.mint, poolId: pool.id, action };
        if (action === 'withdraw') {
          body.shares = toRawAmount(values.get('shares'), pool.shareDecimals);
          void flow.prepare('breed', body);
        } else {
          body.amountA = toRawAmount(values.get('amountA'), pool.decimalsA, { allowZero: true });
          body.amountB = toRawAmount(values.get('amountB'), pool.decimalsB, { allowZero: true });
          if (body.amountA === '0' && body.amountB === '0') throw new RangeError('Enter at least one deposit amount.');
          void flow.prepare('breed', body);
        }
      }
    } catch (error) { session.error = error; render(); }
  }

  function close() {
    if (!session && !dialog.open) return true;
    if (flow.state.stage === 'signing') return false;
    clearTimeout(timer);
    session = null;
    flow.restore(null);
    if (dialog.open) dialog.close();
    if (opener?.isConnected) opener.focus({ preventScroll: true });
    opener = null;
    return true;
  }

  dialog.addEventListener('cancel', (event) => { event.preventDefault(); close(); });
  dialog.addEventListener('input', ({ target }) => {
    if (session && ['amount', 'amountA', 'amountB', 'shares', 'slippageBps'].includes(target.name)) {
      session.draft[target.name] = target.value;
    }
  });
  dialog.addEventListener('change', ({ target }) => {
    if (!session || !['cashMint', 'poolId', 'poolAction', 'poolProvider', 'jupiterAction', 'jupiterCashMint'].includes(target.name)) return;
    changeSelection(session, target.name, target.value);
    if (target.name === 'poolId') setPool(session, selectedPool());
    flow.restore(session.owner);
    content.querySelector(target.name === 'poolProvider' ? '[name="poolProvider"]:checked' : `[name="${target.name}"]`)?.focus({ preventScroll: true });
  });
  dialog.addEventListener('submit', (event) => { event.preventDefault(); quote(event.target); });
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) { close(); return; }
    const action = event.target.closest('[data-wa]')?.dataset.wa;
    if (action === 'close') close();
    if (action === 'connect') void connectAccount();
    if (action === 'load') void load();
    if (action === 'edit') flow.restore(session.owner);
    if (action === 'approve') void flow.approve();
    if (action === 'poll') void flow.poll();
    if (action === 'reverse') {
      changeSelection(session, 'reverse', !session.reverse);
      flow.restore(session.owner);
      content.querySelector('[name="amount"]')?.focus();
    }
  });

  function open(mode, asset, { adopt = false } = {}) {
    if (!['swap', 'pools'].includes(mode) || flow.state.stage === 'signing') return false;
    const mint = assetMint(asset);
    if (!dialog.open) {
      opener = document.activeElement;
      dialog.showModal();
    }
    previousStage = null;
    session = { mode, asset, mint, adopt: Boolean(adopt), cashMint: mint === SOL ? USDC : SOL, reverse: false,
      poolProvider: mint === JUPITER_JLP_MINT ? 'jupiter' : 'kamino',
      jupiterAction: mint === JUPITER_JLP_MINT ? 'sell' : 'buy', jupiterCashMint: mint === SOL ? SOL : USDC };
    activateOwner(getOwner());
    return true;
  }

  return { open, close, accountChanged };
}
