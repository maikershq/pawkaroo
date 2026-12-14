import { escapeHtml as esc } from './type.js';
import { fromRawAmount, isMint } from './wallet-amount.js';

const DEFAULT_TIERS = [
  { id: 'spotlight', name: 'Spotlight', amountUsdc: '15', durationHours: 24, weight: 1 },
  { id: 'featured', name: 'Featured', amountUsdc: '75', durationHours: 168, weight: 3 },
  { id: 'crown', name: 'Park Crown', amountUsdc: '250', durationHours: 720, weight: 10 },
];

const durationLabel = (hours) => (hours >= 24 ? `${hours / 24}d` : `${hours}h`);
const explorer = (sig) => `https://explorer.solana.com/tx/${encodeURIComponent(sig)}`;
const row = (label, value) => `<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`;
const pendingKey = (owner) => `pawkaroo:boost-pending:${owner}`;

function readPending(owner) {
  if (!owner) return null;
  try {
    const raw = globalThis.localStorage?.getItem(pendingKey(owner));
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed?.orderId && parsed?.signature && parsed?.mint ? parsed : null;
  } catch { return null; }
}

function savePending(owner, entry) {
  if (!owner) return;
  try {
    if (entry) globalThis.localStorage?.setItem(pendingKey(owner), JSON.stringify(entry));
    else globalThis.localStorage?.removeItem(pendingKey(owner));
  } catch { /* Storage unavailable. */ }
}

export function mountBoostPanel({ getOwner, connect, send, request, getTiers, onBoosted }) {
  const dialog = document.createElement('dialog');
  dialog.className = 'wallet-actions';
  dialog.id = 'boost-panel';
  dialog.setAttribute('aria-labelledby', 'boost-panel-title');
  dialog.innerHTML = `<section class="wa-panel">
    <header class="wa-header"><div><h2 id="boost-panel-title" tabindex="-1">Rally in Wildlife</h2><p>Wildlife boost · Solana mainnet · USDC</p></div>
      <button type="button" class="wa-close" data-bp="close" aria-label="Close rally dialog">×</button></header>
    <div class="wa-content"></div></section>`;
  document.body.append(dialog);

  const content = dialog.querySelector('.wa-content');
  const closeBtn = dialog.querySelector('.wa-close');
  let session = null;
  let timer;

  const tiers = () => {
    const list = getTiers?.();
    return Array.isArray(list) && list.length ? list : DEFAULT_TIERS;
  };

  function close() {
    if (session?.stage === 'signing') return false;
    clearTimeout(timer);
    session = null;
    if (dialog.open) dialog.close();
    return true;
  }

  function render() {
    clearTimeout(timer);
    if (!session || !dialog.open) return;
    closeBtn.disabled = session.stage === 'signing';
    const alert = session.error ? `<p class="wa-error" role="alert">${esc(session.error)}</p>` : '';
    const symbol = session.asset?.symbol || session.asset?.name || 'token';
    if (!session.owner) {
      content.innerHTML = `${alert}<p>Connect your wallet to rally ${esc(symbol)} in Wildlife using USDC.</p>
        <button type="button" class="wa-button wa-primary" data-bp="connect">Connect wallet</button>`;
      return;
    }
    if (session.stage === 'building' || session.stage === 'signing' || session.stage === 'confirming') {
      const msg = {
        building: 'Preparing and simulating USDC transfer…',
        signing: 'Review and approve this USDC payment in your wallet.',
        confirming: 'Verifying mainnet USDC payment and memo…',
      }[session.stage];
      content.innerHTML = `<p role="status">${msg}</p>`;
      return;
    }
    if (session.stage === 'review') {
      const b = session.built;
      content.innerHTML = `${alert}<p class="wa-pair">Boost ${esc(symbol)} · ${esc(session.tierSpec.name)}</p>
        <dl class="wa-summary">
          ${row('Amount', `${b.amountUsdc} USDC`)}
          ${row('Duration', `${durationLabel(b.durationHours)} · +${b.weight}x rank`)}
          ${row('Network fee', `${fromRawAmount(b.networkFeeLamports, 9) ?? 'Unavailable'} SOL`)}
          ${session.tagline ? row('Community note', session.tagline) : ''}
        </dl>
        <details><summary>Treasury destination and order</summary>
          <dl class="wa-summary wa-mints">${row('Treasury USDC', b.destination)}${row('Order reference', b.orderId)}${row('Token mint', session.mint)}</dl>
        </details>
        <p class="wa-note">Paid placements are clearly labelled Boosted in Wildlife. Sales are final once confirmed on Solana.</p>
        <div class="wa-options">
          <button type="button" class="wa-button" data-bp="edit">Edit</button>
          <button type="button" class="wa-button wa-primary" data-bp="approve">Approve in wallet</button>
        </div>`;
      return;
    }
    if (session.stage === 'pending') {
      content.innerHTML = `<div class="wa-receipt" role="status"><h3>Waiting for confirmation</h3>
        <p>Submitted to Solana mainnet. Pawkaroo activates the boost once USDC settlement is verified.</p></div>
        <code class="wa-signature">${esc(session.signature)}</code>
        <a class="wa-link" href="${esc(explorer(session.signature))}" target="_blank" rel="noopener noreferrer">View in Solana Explorer ↗</a>
        <button type="button" class="wa-button wa-primary" data-bp="poll">Verify payment now</button>`;
      return;
    }
    if (session.stage === 'confirmed') {
      content.innerHTML = `<div class="wa-receipt" role="status"><h3>Boost active</h3>
        <p>${esc(symbol)} is now featured as Boosted in Wildlife.</p></div>
        <code class="wa-signature">${esc(session.signature)}</code>
        <a class="wa-link" href="${esc(explorer(session.signature))}" target="_blank" rel="noopener noreferrer">View in Solana Explorer ↗</a>
        <button type="button" class="wa-button wa-primary" data-bp="close">Done</button>`;
      return;
    }
    const list = tiers();
    content.innerHTML = `<form>${alert}
      <p class="wa-note">Rally fans around ${esc(symbol)} and pin it to the top of Wildlife with a custom tagline. Paid with mainnet USDC.</p>
      <div class="wa-fields">
        <label class="wa-field"><span>Rally tier</span>
          <select name="tier">${list.map((t) =>
            `<option value="${esc(t.id)}" ${t.id === session.tier ? 'selected' : ''}>${esc(t.name)} · ${esc(t.amountUsdc)} USDC (${durationLabel(t.durationHours)}, ${t.weight}x)</option>`).join('')}</select>
        </label>
        <label class="wa-field"><span>Community rally note (plain text, no links)</span>
          <input name="tagline" type="text" maxlength="100" autocomplete="off" placeholder="Short community tagline…" value="${esc(session.tagline)}">
        </label>
      </div>
      <button type="submit" class="wa-button wa-primary">Review USDC payment</button>
    </form>`;
  }

  async function prepare(form) {
    const data = new FormData(form);
    const tier = String(data.get('tier') || 'spotlight');
    const tagline = String(data.get('tagline') || '').trim();
    const spec = tiers().find((item) => item.id === tier) ?? tiers()[0];
    session.tier = spec.id;
    session.tierSpec = spec;
    session.tagline = tagline;
    session.error = null;
    session.stage = 'building';
    render();
    try {
      session.built = await request('/api/wallet/boost/build', {
        owner: session.owner, mint: session.mint, tier: spec.id, tagline,
      });
      session.stage = 'review';
    } catch (error) {
      session.error = error?.message || 'Could not prepare boost payment.';
      session.stage = 'form';
    }
    render();
  }

  async function verify(attempt = 0) {
    if (!session?.signature || !session.built) return;
    session.stage = 'confirming';
    session.error = null;
    render();
    try {
      const result = await request('/api/wallet/boost/confirm', {
        owner: session.owner, orderId: session.built.orderId, signature: session.signature,
      });
      if (result.status === 'confirmed') {
        savePending(session.owner, null);
        session.stage = 'confirmed';
        render();
        await onBoosted?.(result.boost);
        return;
      }
      session.stage = 'pending';
      render();
      if (attempt < 5) timer = setTimeout(() => void verify(attempt + 1), 2500 * (attempt + 1));
    } catch (error) {
      if ([400, 404, 409, 410, 422].includes(error?.status)) savePending(session.owner, null);
      session.error = error?.message || 'Could not verify payment.';
      session.stage = 'pending';
      render();
    }
  }

  async function approve() {
    if (!session?.built || session.stage !== 'review') return;
    session.stage = 'signing';
    session.error = null;
    render();
    try {
      const result = await send({ address: session.owner, transaction: session.built.transaction });
      if (!result?.signature) throw new Error('Wallet returned no transaction signature.');
      session.signature = result.signature;
      savePending(session.owner, {
        orderId: session.built.orderId, signature: result.signature, mint: session.mint,
        tier: session.tier, built: { orderId: session.built.orderId },
      });
      await verify(0);
    } catch (error) {
      session.error = error?.message || 'Wallet payment was cancelled.';
      session.stage = 'review';
      render();
    }
  }

  dialog.addEventListener('cancel', (event) => { event.preventDefault(); close(); });
  dialog.addEventListener('submit', (event) => { event.preventDefault(); void prepare(event.target); });
  dialog.addEventListener('click', async (event) => {
    if (event.target === dialog) { close(); return; }
    const action = event.target.closest('[data-bp]')?.dataset.bp;
    if (action === 'close') close();
    if (action === 'edit') { session.stage = 'form'; session.error = null; render(); }
    if (action === 'approve') void approve();
    if (action === 'poll') void verify(0);
    if (action === 'connect') {
      try {
        const account = await connect();
        if (session && account?.address) { session.owner = account.address; session.error = null; render(); }
      } catch (error) {
        if (session) { session.error = error?.message || 'Could not connect wallet.'; render(); }
      }
    }
  });

  return {
    open(asset, mint) {
      if (!isMint(mint)) return false;
      const owner = getOwner();
      const saved = readPending(owner);
      const resume = saved && saved.mint === mint;
      session = {
        asset, mint, owner,
        tier: resume ? (saved.tier || 'spotlight') : 'spotlight',
        tagline: '',
        stage: resume ? 'pending' : 'form',
        error: null,
        built: resume ? (saved.built ?? { orderId: saved.orderId }) : null,
        signature: resume ? saved.signature : null,
      };
      if (!dialog.open) dialog.showModal();
      render();
      if (resume) void verify(0);
      return true;
    },
    accountChanged() {
      if (!session || session.stage === 'signing') return;
      session.owner = getOwner();
      session.stage = 'form';
      session.built = null;
      render();
    },
    close,
  };
}
