import { escapeHtml as esc } from './type.js';
import { fromRawAmount } from './wallet-amount.js';

const DEFAULT_ITEMS = [
  { id: 'card-gold-foil', name: 'Gold Prism card finish', description: '24k gilded foil finish and clean JPEG export for every Collector Card.', amountUsdc: '5', grants: ['card-gold-foil'] },
  { id: 'card-obsidian-holo', name: 'Obsidian Holo card finish', description: 'Dark iridescent holo prism finish and clean JPEG export for every Collector Card.', amountUsdc: '5', grants: ['card-obsidian-holo'] },
  { id: 'park-crown-charm', name: 'Supporter Crown charm', description: 'Toggleable golden crown ornament above your park familiars. Pure visual flair.', amountUsdc: '10', grants: ['park-crown-charm'] },
  { id: 'collector-bundle', name: 'Collector Bundle (All 3)', description: 'Gold Prism card, Obsidian Holo card, and Supporter Crown charm (save 5 USDC).', amountUsdc: '15', grants: ['card-gold-foil', 'card-obsidian-holo', 'park-crown-charm'] },
];

const explorer = (sig) => `https://explorer.solana.com/tx/${encodeURIComponent(sig)}`;
const row = (label, value) => `<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`;
const pendingKey = (owner) => `pawkaroo:cosmetic-pending:${owner}`;

function readPending(owner) {
  if (!owner) return null;
  try {
    const raw = globalThis.localStorage?.getItem(pendingKey(owner));
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed?.orderId && parsed?.signature ? parsed : null;
  } catch { return null; }
}

function savePending(owner, entry) {
  if (!owner) return;
  try {
    if (entry) globalThis.localStorage?.setItem(pendingKey(owner), JSON.stringify(entry));
    else globalThis.localStorage?.removeItem(pendingKey(owner));
  } catch { /* Storage unavailable. */ }
}

export function mountCosmeticPanel({ getOwner, connect, send, request, getCatalog, getUnlocked, onUnlocked }) {
  const dialog = document.createElement('dialog');
  dialog.className = 'wallet-actions';
  dialog.id = 'cosmetic-panel';
  dialog.setAttribute('aria-labelledby', 'cosmetic-panel-title');
  dialog.innerHTML = `<section class="wa-panel">
    <header class="wa-header"><div><h2 id="cosmetic-panel-title" tabindex="-1">Collector cosmetics</h2><p>Solana mainnet · USDC · Non-P2W</p></div>
      <button type="button" class="wa-close" data-cp="close" aria-label="Close cosmetics shop">×</button></header>
    <div class="wa-content"></div></section>`;
  document.body.append(dialog);

  const content = dialog.querySelector('.wa-content');
  const closeBtn = dialog.querySelector('.wa-close');
  let session = null;
  let timer;

  const catalog = () => {
    const list = getCatalog?.();
    return Array.isArray(list) && list.length ? list : DEFAULT_ITEMS;
  };
  const owned = () => new Set(getUnlocked?.() ?? []);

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
    if (!session.owner) {
      content.innerHTML = `${alert}<p>Connect your wallet to unlock digital card finishes and park charms with USDC.</p>
        <button type="button" class="wa-button wa-primary" data-cp="connect">Connect wallet</button>`;
      return;
    }
    if (session.stage === 'building' || session.stage === 'signing' || session.stage === 'confirming') {
      const msg = {
        building: 'Preparing and simulating USDC checkout…',
        signing: 'Review and approve this USDC payment in your wallet.',
        confirming: 'Verifying mainnet USDC payment and unlocking item…',
      }[session.stage];
      content.innerHTML = `<p role="status">${msg}</p>`;
      return;
    }
    if (session.stage === 'review') {
      const b = session.built;
      content.innerHTML = `${alert}<p class="wa-pair">${esc(b.name)}</p>
        <dl class="wa-summary">
          ${row('Amount', `${b.amountUsdc} USDC`)}
          ${row('Network fee', `${fromRawAmount(b.networkFeeLamports, 9) ?? 'Unavailable'} SOL`)}
          ${row('Binding', 'Permanent for connected wallet')}
        </dl>
        <details><summary>Treasury destination and order</summary>
          <dl class="wa-summary wa-mints">${row('Treasury USDC', b.destination)}${row('Order reference', b.orderId)}</dl>
        </details>
        <p class="wa-note">Digital cosmetics add visual flair only and confer zero gameplay or stat advantage. Sales are final once confirmed on Solana.</p>
        <div class="wa-options">
          <button type="button" class="wa-button" data-cp="catalog">Back</button>
          <button type="button" class="wa-button wa-primary" data-cp="approve">Approve in wallet</button>
        </div>`;
      return;
    }
    if (session.stage === 'pending') {
      content.innerHTML = `<div class="wa-receipt" role="status"><h3>Waiting for confirmation</h3>
        <p>Submitted to Solana mainnet. Pawkaroo unlocks your item once USDC settlement is verified.</p></div>
        <code class="wa-signature">${esc(session.signature)}</code>
        <a class="wa-link" href="${esc(explorer(session.signature))}" target="_blank" rel="noopener noreferrer">View in Solana Explorer ↗</a>
        <button type="button" class="wa-button wa-primary" data-cp="poll">Verify payment now</button>`;
      return;
    }
    if (session.stage === 'confirmed') {
      content.innerHTML = `<div class="wa-receipt" role="status"><h3>Unlocked</h3>
        <p>${esc(session.built?.name || 'Cosmetic')} is now unlocked for your wallet.</p></div>
        <code class="wa-signature">${esc(session.signature)}</code>
        <a class="wa-link" href="${esc(explorer(session.signature))}" target="_blank" rel="noopener noreferrer">View in Solana Explorer ↗</a>
        <button type="button" class="wa-button wa-primary" data-cp="close">Done</button>`;
      return;
    }
    const unlocked = owned();
    const cards = catalog().map((item) => {
      const hasAll = (item.grants ?? [item.id]).every((g) => unlocked.has(g));
      return `<div class="wa-cosmetic-card">
        <div class="wa-cosmetic-head"><strong>${esc(item.name)}</strong><span>${hasAll ? 'Owned' : `${esc(item.amountUsdc)} USDC`}</span></div>
        <p class="wa-note">${esc(item.description)}</p>
        ${hasAll
          ? '<button type="button" class="wa-button" disabled>Unlocked</button>'
          : `<button type="button" class="wa-button wa-primary" data-cp="buy" data-item="${esc(item.id)}">Unlock · ${esc(item.amountUsdc)} USDC</button>`}
      </div>`;
    }).join('');
    content.innerHTML = `${alert}<p class="wa-note">Preview Gold Prism and Obsidian Holo live on any creature’s Collector Card before unlocking.</p>
      <div class="wa-fields">${cards}</div>`;
  }

  async function startCheckout(itemId) {
    if (!session?.owner) return;
    session.error = null;
    session.stage = 'building';
    render();
    try {
      session.built = await request('/api/wallet/cosmetic/build', { owner: session.owner, itemId });
      session.stage = 'review';
    } catch (error) {
      session.error = error?.message || 'Could not prepare checkout.';
      session.stage = 'catalog';
    }
    render();
  }

  async function verify(attempt = 0) {
    if (!session?.signature || !session.built) return;
    session.stage = 'confirming';
    session.error = null;
    render();
    try {
      const result = await request('/api/wallet/cosmetic/confirm', {
        owner: session.owner, orderId: session.built.orderId, signature: session.signature,
      });
      if (result.status === 'confirmed') {
        savePending(session.owner, null);
        session.stage = 'confirmed';
        render();
        await onUnlocked?.(result.unlocked);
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
        orderId: session.built.orderId, signature: result.signature,
        built: { orderId: session.built.orderId, name: session.built.name },
      });
      await verify(0);
    } catch (error) {
      session.error = error?.message || 'Wallet payment was cancelled.';
      session.stage = 'review';
      render();
    }
  }

  dialog.addEventListener('cancel', (event) => { event.preventDefault(); close(); });
  dialog.addEventListener('click', async (event) => {
    if (event.target === dialog) { close(); return; }
    const trigger = event.target.closest('[data-cp]');
    const action = trigger?.dataset.cp;
    if (action === 'close') close();
    if (action === 'catalog') { session.stage = 'catalog'; session.error = null; render(); }
    if (action === 'buy') void startCheckout(trigger.dataset.item);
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
    open(preselectItemId = null) {
      const owner = getOwner();
      const saved = readPending(owner);
      session = saved
        ? { owner, stage: 'pending', error: null, built: saved.built ?? { orderId: saved.orderId }, signature: saved.signature }
        : { owner, stage: 'catalog', error: null, built: null, signature: null };
      if (!dialog.open) dialog.showModal();
      if (saved) {
        render();
        void verify(0);
      } else if (preselectItemId && session.owner && !owned().has(preselectItemId)) {
        void startCheckout(preselectItemId);
      } else {
        render();
      }
      return true;
    },
    accountChanged() {
      if (!session || session.stage === 'signing') return;
      session.owner = getOwner();
      session.stage = 'catalog';
      session.built = null;
      render();
    },
    close,
  };
}
