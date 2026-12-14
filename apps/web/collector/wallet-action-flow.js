import { SOL, walletBalancesPath } from './wallet-amount.js';

const signaturePattern = /^[1-9A-HJ-NP-Za-km-z]{64,88}$/;
const receiptKey = (owner) => `zoofolio:wallet-receipt:${owner}`;
const openReceipt = (receipt) => ['pending', 'uncertain'].includes(receipt?.status);
const fault = (code, message) => Object.assign(new Error(message), { code });
const raw = (amount) => /^\d+$/.test(amount ?? '');
const stoppedBeforeSend = new Set([
  'WALLET_UNAVAILABLE', 'WALLET_BUSY', 'WALLET_CANCELLED', 'WALLET_ACCOUNT_CHANGED',
  'WALLET_CHAIN', 'WALLET_AUTHORIZATION', 'WALLET_TRANSACTION',
]);

function availableStorage() {
  try { return globalThis.localStorage; } catch { return undefined; }
}

export function createWalletActionFlow({ getOwner, request, send, storage = availableStorage(), onChange, onConfirmed }) {
  const receipts = new Map();
  let state = { stage: 'form' };

  function latest(owner) {
    if (!owner) return null;
    try { return JSON.parse(storage?.getItem(receiptKey(owner)) ?? 'null') ?? receipts.get(owner) ?? null; }
    catch { return receipts.get(owner) ?? null; }
  }

  function save(owner, receipt) {
    receipts.set(owner, receipt);
    try { storage?.setItem(receiptKey(owner), JSON.stringify(receipt)); } catch { storage = null; }
  }

  function notify() { onChange?.(state); }

  function move(run, stage, changes = {}) {
    if (run !== state) return;
    Object.assign(run, changes, { stage });
    notify();
  }

  function restore(owner) {
    if (state.stage === 'signing') return false;
    if (state.stage === 'confirming' && state.receipt?.owner === owner) return true;
    const receipt = latest(owner);
    state = openReceipt(receipt) ? { stage: receipt.status, receipt } : { stage: 'form' };
    notify();
    return true;
  }

  function assertCurrent(run) {
    if (run.body.owner !== getOwner()) throw fault('WALLET_ACCOUNT_CHANGED', 'Wallet account changed. Review a new quote.');
    if (run.quote && Number(run.quote.expiresAt) <= Date.now()) {
      throw fault('QUOTE_EXPIRED', 'Quote expired. Request a fresh quote.');
    }
  }

  async function checkFunds(run, funds) {
    const required = new Map();
    const rent = run.build.estimatedRentLamports ?? run.quote?.estimatedRentLamports;
    const extra = BigInt(run.build.networkFeeLamports) + (raw(rent) ? BigInt(rent) : 0n);
    const items = [...funds, { mint: SOL, amount: extra, label: 'SOL for this transaction' }];
    for (const { mint, amount, label } of items) {
      required.set(mint, { amount: BigInt(amount) + (required.get(mint)?.amount ?? 0n), label });
    }
    const { balances } = await request(walletBalancesPath(run.body.owner, required.keys()));
    for (const [mint, { amount, label }] of required) {
      const available = balances.find((balance) => balance.mint === mint)?.amount;
      if (!raw(available)) throw fault('BALANCES_UNAVAILABLE', 'Wallet balance unavailable. Try again.');
      if (BigInt(available) < amount) throw fault('INSUFFICIENT_FUNDS', `Your wallet needs more ${label}.`);
    }
  }

  function begin(stage, mode, body) {
    if (state.stage !== 'form') return null;
    if (openReceipt(latest(body.owner))) { restore(body.owner); return null; }
    const run = state = { stage, mode, body };
    notify();
    return run;
  }

  async function prepare(mode, body, funds = []) {
    const run = begin('quoting', mode, body);
    if (!run) return;
    const endpoint = mode === 'capture' ? 'capture' : 'pool';
    try {
      assertCurrent(run);
      const quote = await request(`/api/wallet/${endpoint}/quote`, body);
      if (run !== state) return;
      if (!quote?.quoteId || !Number.isFinite(quote.expiresAt)) throw fault('QUOTE_INVALID', 'Quote unavailable. Try again.');
      if (mode === 'capture' && (quote.inputMint !== body.inputMint || quote.outputMint !== body.outputMint ||
        quote.inAmount !== body.amount || quote.slippageBps !== body.slippageBps || !raw(quote.outAmount) || !raw(quote.minOutAmount) ||
        (quote.platformFeeAmount != null && !raw(quote.platformFeeAmount)))) {
        throw fault('QUOTE_INVALID', 'Swap quote did not match your request. Try again.');
      }
      if (mode === 'breed' && Object.entries(body).some(([field, value]) => quote[field] !== value)) {
        throw fault('QUOTE_INVALID', 'Pool quote did not match your request. Try again.');
      }
      run.quote = quote;
      assertCurrent(run);
      move(run, 'building');
      const build = await request(`/api/wallet/${endpoint}/build`, { owner: body.owner, quoteId: quote.quoteId });
      if (run !== state) return;
      if (!build?.transaction || !raw(build.networkFeeLamports)) {
        throw fault('BUILD_INVALID', 'Transaction or network fee unavailable. Try again.');
      }
      run.build = build;
      const wrap = build.expectedWrapLamports ?? quote.expectedWrapLamports;
      const spends = mode === 'capture' ? funds : raw(wrap) ? [{ mint: SOL, amount: wrap, label: 'SOL to wrap' }] : [];
      await checkFunds(run, spends);
      assertCurrent(run);
      move(run, 'review');
    } catch (error) {
      move(run, 'form', { error });
    }
  }

  async function prepareBuild(mode, body, { path, validateBuild }) {
    const run = begin('building', mode, body);
    if (!run) return;
    try {
      assertCurrent(run);
      const build = await request(path, body);
      if (run !== state) return;
      assertCurrent(run);
      if (!build?.transaction || !raw(build.networkFeeLamports) ||
          (build.estimatedRentLamports != null && !raw(build.estimatedRentLamports)) ||
          !Number.isSafeInteger(build.lastValidBlockHeight) || build.lastValidBlockHeight <= 0) {
        throw fault('BUILD_INVALID', 'Transaction or network fee unavailable. Try again.');
      }
      validateBuild(build);
      run.build = build;
      await checkFunds(run, []);
      assertCurrent(run);
      move(run, 'review');
    } catch (error) {
      move(run, 'form', { error });
    }
  }

  async function approve() {
    if (state.stage !== 'review') return;
    const run = state;
    const owner = run.body.owner;
    const previous = latest(owner);
    if (openReceipt(previous)) { restore(owner); return; }
    try { assertCurrent(run); }
    catch (error) { move(run, 'form', { error }); return; }
    const receipt = { owner, mode: run.mode, status: 'uncertain', createdAt: Date.now() };
    if (run.body.action) receipt.action = run.body.action;
    if (Number.isSafeInteger(run.build.lastValidBlockHeight)) receipt.lastValidBlockHeight = run.build.lastValidBlockHeight;
    move(run, 'signing');
    save(owner, receipt);
    try {
      const result = await send({ address: owner, transaction: run.build.transaction });
      if (!signaturePattern.test(result?.signature ?? '')) throw fault('WALLET_SEND_UNCERTAIN', 'Wallet returned no transaction signature.');
      receipt.signature = result.signature;
      receipt.status = 'pending';
      save(owner, receipt);
      move(run, 'pending', { receipt });
    } catch (error) {
      if (!stoppedBeforeSend.has(error?.code)) {
        move(run, 'uncertain', { receipt });
      } else {
        save(owner, previous);
        move(run, 'form', { error });
      }
      return;
    }
    await poll();
  }

  async function poll() {
    const run = state;
    const receipt = run.receipt;
    if (run.stage !== 'pending' || !signaturePattern.test(receipt?.signature ?? '')) return;
    move(run, 'confirming', { checkFailed: false });
    let response;
    try {
      const query = new URLSearchParams({ signature: receipt.signature });
      if (receipt.lastValidBlockHeight) query.set('lastValidBlockHeight', receipt.lastValidBlockHeight);
      response = await request(`/api/wallet/confirmation?${query}`);
    } catch {
      move(run, 'pending', { checkFailed: true });
      return;
    }
    if (['confirmed', 'finalized', 'failed', 'expired'].includes(response?.status)) {
      receipt.status = response.status;
      save(receipt.owner, receipt);
      const confirmed = ['confirmed', 'finalized'].includes(receipt.status);
      move(run, confirmed ? 'confirmed' : receipt.status);
      if (confirmed) {
        try { await onConfirmed?.(receipt); } catch { /* Keep the network-confirmed receipt. */ }
      }
      return;
    }
    move(run, 'pending');
  }

  return { get state() { return state; }, latest, restore, prepare, prepareBuild, approve, poll };
}
