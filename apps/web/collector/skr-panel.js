import { transactionBytes } from './seeker-wallet.js';
import { escapeHtml as esc } from './type.js';
import { createWalletActionFlow } from './wallet-action-flow.js';
import { fromRawAmount, isMint, toRawAmount } from './wallet-amount.js';

export const SKR_MINT = 'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3';
const SKR_DECIMALS = 6;
const formActions = {
  stake: 'Tuck in (stake)',
  unstake: 'Wake up (unstake)',
  withdraw: 'Bring home (withdraw)',
  cancel: 'Stay tucked (cancel unstake)',
};
const reviewActions = { stake: 'Stake', unstake: 'Unstake', withdraw: 'Withdraw', cancel: 'Cancel unstake' };
const raw = (value) => typeof value === 'string' && /^\d{1,20}$/.test(value) && BigInt(value) <= (1n << 64n) - 1n;
const positive = (value) => raw(value) && BigInt(value) > 0n;
const skr = (value) => `${fromRawAmount(value, SKR_DECIMALS)} SKR`;
const sol = (value) => `${fromRawAmount(value, 9)} SOL`;
const shortAddress = (address) => `${address.slice(0, 5)}…${address.slice(-5)}`;
const row = (label, value) => `<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`;
const button = (label, action, primary = false, disabled = false) =>
  `<button type="button" class="wa-button${primary ? ' wa-primary' : ''}" data-skr="${action}" ${disabled ? 'disabled' : ''}>${label}</button>`;
const link = (href, label) => `<a class="wa-link" href="${href}" target="_blank" rel="noopener noreferrer">${label} ↗</a>`;
const dashboard = link('https://stake.solanamobile.com/', 'Open Solana Mobile staking');

function readPosition(position) {
  if (position?.mint !== SKR_MINT || position.decimals !== SKR_DECIMALS ||
      !Number.isSafeInteger(position.cooldownSeconds) || position.cooldownSeconds <= 0 ||
      !['walletRaw', 'minimumStakeRaw', 'activeRaw', 'coolingRaw', 'withdrawableRaw'].every((key) => raw(position[key])) ||
      !Array.isArray(position.guardians) || !Array.isArray(position.positions) ||
      !position.guardians.every((guardian) => isMint(guardian?.address) && typeof guardian.active === 'boolean') ||
      !position.positions.every((item) => position.guardians.some(({ address }) => address === item?.guardian) &&
        ['activeRaw', 'coolingRaw', 'withdrawableRaw'].every((key) => raw(item[key])))) {
    throw new Error('SKR staking details are unavailable. Refresh to try again.');
  }
  return position;
}

function limitsFor(position, guardian) {
  const holding = position.positions.find((item) => item.guardian === guardian.address);
  return {
    stake: guardian.active && positive(position.walletRaw) && BigInt(position.walletRaw) >= BigInt(position.minimumStakeRaw) ? position.walletRaw : '0',
    unstake: positive(holding?.withdrawableRaw) ? '0' : holding?.activeRaw ?? '0',
    withdraw: holding?.withdrawableRaw ?? '0',
    cancel: holding?.coolingRaw ?? '0',
  };
}

function validateBuild(build, body, expectedAmount) {
  if (build.action !== body.action || build.guardian !== body.guardian || !positive(build.amountRaw) ||
      (body.action !== 'unstake' && BigInt(build.amountRaw) !== BigInt(expectedAmount))) {
    throw new Error('Transaction details changed. Refresh your SKR position and review again.');
  }
  transactionBytes(build.transaction, body.owner);
}

function unlockMessage(position) {
  if (!positive(position?.coolingRaw) || !Number.isSafeInteger(position.unlockAt)) return '';
  const date = new Date(position.unlockAt);
  if (!Number.isFinite(date.getTime())) return '';
  return `<p class="wa-note">Withdrawal opens <time datetime="${date.toISOString()}">${esc(date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }))}</time>.</p>`;
}

function formView(session) {
  const { position, amount, action, guardian } = session;
  const name = (item) => item.name || shortAddress(item.address);
  const selected = position.guardians.find(({ address }) => address === guardian);
  const limits = selected ? limitsFor(position, selected) : {};
  const holding = position.positions.find((item) => item.guardian === guardian);
  const max = limits[action];
  const editable = ['stake', 'unstake'].includes(action);
  const options = Object.entries(formActions).map(([key, label]) =>
    `<option value="${key}" ${key === action ? 'selected' : ''} ${positive(limits[key]) ? '' : 'disabled'}>${label}</option>`).join('');
  const guardianOptions = position.guardians.map((item) =>
    `<option value="${esc(item.address)}" ${item === selected ? 'selected' : ''}>${esc(name(item))}</option>`).join('');
  const rows = row('In wallet', skr(position.walletRaw)) + row('Nested', skr(position.activeRaw)) +
    row('Resting', skr(position.coolingRaw)) + row('Ready to bring home', skr(position.withdrawableRaw));
  const notice = positive(limits.cancel) && action === 'unstake'
    ? '<p class="wa-note">This adds to your resting balance and restarts its cooldown.</p>' : '';
  const input = !positive(max) ? '' : editable ? `<div class="skr-amount">
    <label class="wa-field"><span>Amount (SKR)</span>
      <input name="amount" type="text" inputmode="decimal" maxlength="28" autocomplete="off" placeholder="0.00" value="${esc(amount)}" aria-describedby="skr-amount-limit">
    </label>${button('Max', 'max')}</div>
    <p class="skr-detail" id="skr-amount-limit">Available ${esc(skr(max))}${action === 'stake' && positive(position.minimumStakeRaw) ? ` · Minimum ${esc(skr(position.minimumStakeRaw))}` : ''}</p>`
    : `<p class="wa-pair">${esc(formActions[action])} · ${esc(skr(max))}</p>`;
  return `<dl class="skr-balances" aria-label="SKR balances">${rows}</dl>
    ${guardianOptions ? `<label class="wa-field"><span>Guardian</span><select name="guardian">${guardianOptions}</select></label>` : ''}
    ${unlockMessage(holding)}
    ${positive(max) ? `<label class="wa-field"><span>Action</span><select name="action">${options}</select></label>${input}${notice}
      <button class="wa-button wa-primary" type="submit">Review transaction</button>`
    : '<p>No staking actions are available for this position.</p>'}
    <button class="skr-refresh" type="button" data-skr="load">Refresh position</button>`;
}

function reviewView({ body, build }, position) {
  const guardian = position.guardians.find(({ address }) => address === body.guardian);
  const commission = guardian.commissionBps;
  const hours = position.cooldownSeconds / 3600;
  const cooldown = Number.isInteger(hours) ? `${hours} hours` : 'the cooldown period';
  const cooling = position.positions.find((item) => item.guardian === body.guardian)?.coolingRaw;
  const fullBalance = ['withdraw', 'cancel'].includes(body.action);
  const note = {
    stake: 'This will delegate SKR from your wallet to the selected Guardian.',
    unstake: positive(cooling)
      ? `This adds to your cooling balance and restarts its cooldown. You can withdraw after ${cooldown}.`
      : `This SKR stops earning rewards immediately. You can withdraw after ${cooldown}.`,
    withdraw: 'When this transaction runs, it will withdraw the full balance that is ready to withdraw from this Guardian.',
    cancel: 'When this transaction runs, it will restake the full cooling balance with the same Guardian.',
  }[body.action];
  return `<h3>Review ${esc(reviewActions[body.action].toLowerCase())}</h3>
    <dl class="wa-summary">${row(body.action === 'stake' ? 'Amount' : 'Estimated amount', skr(build.amountRaw))}
    ${row('Guardian', guardian.name || shortAddress(body.guardian))}
    ${body.action === 'stake' && Number.isInteger(commission) && commission >= 0 && commission <= 10000 ? row('Guardian commission', `${commission / 100}%`) : ''}
    ${row('Network fee', sol(build.networkFeeLamports))}
    ${positive(build.estimatedRentLamports) ? row('Estimated account rent', sol(build.estimatedRentLamports)) : ''}</dl>
    ${build.estimatedRentLamports == null && ['stake', 'withdraw'].includes(body.action) ? '<p class="skr-detail">Creating accounts may require additional SOL.</p>' : ''}
    <p class="wa-note">${esc(note)}${fullBalance ? ' The estimate comes from a simulation. Another wallet action can change the balance before this transaction runs.' : ''}</p>
    <details><summary>Accounts and token mint</summary><dl class="wa-summary wa-mints">
      ${row('Signing account', body.owner)}${row('Guardian address', body.guardian)}${row('SKR mint', SKR_MINT)}
    </dl></details>
    <div class="wa-options">${button('Edit', 'edit')}${button('Approve in wallet', 'approve', true)}</div>`;
}

const receiptMessages = {
  pending: ['Confirmation pending', 'Check again before submitting another transaction.'],
  confirming: ['Checking confirmation…', 'Waiting for Solana to confirm the transaction.'],
  confirmed: ['Transaction confirmed', 'Solana confirmed your transaction.'],
  failed: ['Transaction failed', 'Solana reported a failed transaction. You can review a new transaction.'],
  expired: ['Transaction expired', 'The transaction expired before confirmation. You can review a new transaction.'],
  uncertain: ['Send status unknown', 'Check recent activity in your wallet before making another transaction.'],
};

function receiptView(stage, receipt) {
  const [title, detail] = receiptMessages[stage];
  return `<div class="wa-receipt"><h3>${title}</h3><p>${detail}</p></div>
    ${receipt.signature ? link(`https://explorer.solana.com/tx/${encodeURIComponent(receipt.signature)}`, 'View in Solana Explorer') : ''}
    ${stage === 'pending' ? button('Check confirmation', 'poll', true) : ''}
    ${['confirmed', 'failed', 'expired'].includes(stage) ? button('Back to Nest SKR', 'load', true) : ''}`;
}

function errorText(error) {
  if (error?.code === 'WALLET_CANCELLED') return 'Wallet request cancelled. Try again.';
  if (globalThis.navigator?.onLine === false) return 'Connection unavailable. Go online and try again.';
  return error?.message ?? 'SKR staking is unavailable. Try again.';
}

export function mountSkrPanel({ dialog, getAccount, connect, request, signAndSend, onConfirmed }) {
  const doc = dialog.ownerDocument;
  const getOwner = () => {
    const account = getAccount();
    return typeof account === 'string' ? account : account?.address ?? null;
  };
  dialog.classList.add('wallet-actions', 'skr-panel');
  dialog.setAttribute('aria-labelledby', 'skr-panel-title');
  dialog.innerHTML = `<section class="wa-panel">
    <header class="wa-header"><div><h2 id="skr-panel-title" tabindex="-1">Nest SKR</h2><p></p></div>
      <button type="button" class="wa-close" data-skr="close" aria-label="Close Nest SKR">×</button></header>
    <div class="wa-content"></div><p class="skr-live" role="status" aria-atomic="true"></p>
  </section>`;

  const title = dialog.querySelector('h2');
  const accountLabel = dialog.querySelector('.wa-header p');
  const closeButton = dialog.querySelector('.wa-close');
  const content = dialog.querySelector('.wa-content');
  const live = dialog.querySelector('.skr-live');
  const flow = createWalletActionFlow({ getOwner, request, send: signAndSend, onChange: render, onConfirmed });
  let session;
  let opener;
  let previousStage;
  let timer;
  let polls = 0;

  function render() {
    clearTimeout(timer);
    if (!session || !dialog.open) return;
    const { stage, receipt, error } = flow.state;
    if (session.owner !== getOwner() && stage !== 'signing') { accountChanged(); return; }
    const focused = doc.activeElement;
    const alert = session.error || error ? `<p class="wa-error" role="alert">${esc(errorText(session.error || error))}</p>` : '';
    accountLabel.textContent = session.owner ? `SKR staking · Solana mainnet · ${shortAddress(session.owner)}` : 'SKR staking · Solana mainnet';
    closeButton.disabled = stage === 'signing';
    let markup;
    let status = '';
    if (receipt && receiptMessages[stage]) {
      [status] = receiptMessages[stage];
      markup = receiptView(stage, receipt);
      if (stage === 'pending' && polls < 4) {
        timer = setTimeout(() => { polls += 1; void flow.poll(); }, 2000 * (polls + 1));
      }
    } else if (!session.owner) {
      markup = `${alert}<p>Connect your wallet to Nest SKR (manage SKR staking).</p>${button(session.loading ? 'Connecting…' : 'Connect wallet', 'connect', true, session.loading)}`;
    } else if (['building', 'signing'].includes(stage) || session.loading) {
      status = { building: 'Preparing the transaction and checking fees…', signing: 'Review and approve this transaction in your wallet.' }[stage] ?? 'Loading SKR balances…';
      markup = `<p>${status}</p>`;
    } else if (!session.position) {
      markup = `${alert}${button('Retry staking details', 'load', true)}`;
    } else if (stage === 'review') {
      status = 'Transaction ready for review.';
      markup = reviewView(flow.state, session.position);
    } else {
      markup = `<form>${alert}${formView(session)}</form>`;
    }
    content.innerHTML = markup + (stage === 'signing' ? '' : dashboard);
    if (live.textContent !== status) live.textContent = status;
    if (stage !== previousStage && !['pending', 'confirming'].includes(stage)) title.focus({ preventScroll: true });
    else if (['action', 'guardian', 'amount'].includes(focused?.name) && !focused.isConnected) {
      content.querySelector(`[name="${focused.name}"]`)?.focus({ preventScroll: true });
    }
    previousStage = stage;
  }

  function selectGuardian(address) {
    const { position, action } = session;
    const guardian = position.guardians.find((item) => item.address === address);
    const limits = guardian ? limitsFor(position, guardian) : {};
    session.guardian = guardian?.address;
    session.action = positive(limits[action]) ? action : ['withdraw', 'stake', 'unstake', 'cancel'].find((key) => positive(limits[key]));
    session.amount = '';
  }

  async function load() {
    const active = session;
    if (!active?.owner || active.loading) return;
    active.loading = true;
    active.error = null;
    flow.restore(active.owner);
    try {
      const position = await request(`/api/wallet/skr/position?${new URLSearchParams({ owner: active.owner })}`);
      if (active !== session || active.owner !== getOwner()) return;
      active.position = readPosition(position);
      const { guardians } = position;
      const manageable = guardians.find((guardian) => Object.values(limitsFor(position, guardian)).some(positive));
      const selected = guardians.find((guardian) => guardian.address === active.guardian);
      selectGuardian((selected ?? manageable ?? guardians[0])?.address);
    } catch (error) {
      active.position = null;
      active.error = error;
    } finally {
      active.loading = false;
      if (active === session) render();
    }
  }

  function activateOwner(owner) {
    session = { owner };
    polls = 0;
    if (owner) void load();
    else flow.restore(owner);
  }

  function accountChanged() {
    const owner = getOwner();
    if (session && session.owner !== owner && flow.state.stage !== 'signing') activateOwner(owner);
  }

  async function connectAccount() {
    const active = session;
    if (!active || active.loading) return;
    active.loading = true;
    active.error = null;
    render();
    try {
      await connect();
      if (active === session && !getOwner()) throw new Error('Wallet did not connect. Try again.');
      accountChanged();
    } catch (error) {
      if (active === session) {
        active.loading = false;
        active.error = error;
        render();
      }
    }
  }

  function prepare() {
    if (flow.state.stage !== 'form' || !session?.position || session.loading) return;
    if (session.owner !== getOwner()) { accountChanged(); return; }
    const { position, guardian, action, owner, amount } = session;
    const selected = position.guardians.find(({ address }) => address === guardian);
    if (!selected) return;
    const max = limitsFor(position, selected)[action];
    if (!positive(max)) return;
    session.error = null;
    try {
      const body = { owner, guardian, action };
      if (['stake', 'unstake'].includes(action)) {
        body.amountRaw = toRawAmount(amount, SKR_DECIMALS);
        if (BigInt(body.amountRaw) > BigInt(max)) throw new RangeError(`Available amount is ${skr(max)}.`);
        if (action === 'stake' && BigInt(body.amountRaw) < BigInt(position.minimumStakeRaw)) {
          throw new RangeError(`Minimum stake is ${skr(position.minimumStakeRaw)}.`);
        }
      }
      void flow.prepareBuild('skr', body, { path: '/api/wallet/skr/build', validateBuild: (build) => validateBuild(build, body, body.amountRaw ?? max) });
    } catch (error) { session.error = error; render(); }
  }

  function clear() {
    clearTimeout(timer);
    session = null;
    flow.restore(null);
    if (opener?.isConnected) opener.focus({ preventScroll: true });
    opener = null;
  }

  function close() {
    if (flow.state.stage === 'signing') return false;
    if (dialog.open) dialog.close();
    clear();
    return true;
  }

  dialog.addEventListener('cancel', (event) => { event.preventDefault(); close(); });
  dialog.addEventListener('close', () => { if (!dialog.open && session) clear(); });
  dialog.addEventListener('input', ({ target }) => {
    if (session && target.name === 'amount') session.amount = target.value;
  });
  dialog.addEventListener('change', ({ target }) => {
    if (!session?.position || flow.state.stage !== 'form' || !['guardian', 'action'].includes(target.name)) return;
    if (target.name === 'guardian') selectGuardian(target.value);
    else { session.action = target.value; session.amount = ''; }
    session.error = null;
    flow.restore(session.owner);
  });
  dialog.addEventListener('submit', (event) => { event.preventDefault(); prepare(); });
  dialog.addEventListener('click', ({ target }) => {
    if (target === dialog) { close(); return; }
    const action = target.closest('[data-skr]')?.dataset.skr;
    if (action === 'close') close();
    if (action === 'connect') void connectAccount();
    if (action === 'load') void load();
    if (action === 'edit' && session) flow.restore(session.owner);
    if (action === 'approve') void flow.approve();
    if (action === 'poll') void flow.poll();
    if (action === 'max' && session?.position) {
      const input = content.querySelector('[name="amount"]');
      const guardian = session.position.guardians.find(({ address }) => address === session.guardian);
      if (input && guardian) {
        session.amount = input.value = fromRawAmount(limitsFor(session.position, guardian)[session.action], SKR_DECIMALS);
        input.focus();
      }
    }
  });

  function open(trigger = doc.activeElement) {
    if (flow.state.stage === 'signing') return false;
    if (!dialog.open) {
      opener = trigger;
      dialog.showModal();
    }
    previousStage = null;
    activateOwner(getOwner());
    return true;
  }

  return { open, close, accountChanged };
}
