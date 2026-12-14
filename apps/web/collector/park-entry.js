import { mountGathering } from './entry-gathering.js';
import { setParkDisplay } from './park-display.js';

function connectionMessage(error) {
  if (error?.code === 'WALLET_CANCELLED' || error?.name === 'AbortError') {
    return 'Connection cancelled. Try again.';
  }
  if (error?.code === 'WALLET_CHAIN') return 'Choose a Solana mainnet account and try again.';
  if (error?.code === 'WALLET_UNAVAILABLE' && error.message) return error.message;
  return 'Couldn’t open your wallet. Unlock it and try again.';
}

/** Present the launch and connection states. The app admits a verified account with enter(). */
export function mountParkEntry({ root, onConnect }) {
  const splash = root.querySelector('[data-entry-splash]');
  const panel = root.querySelector('[data-entry-connect]');
  const button = root.querySelector('[data-connect-wallet]');
  const status = root.querySelector('[data-entry-status]');
  const clearing = root.querySelector('.entry-clearing');
  const gathering = clearing && mountGathering(clearing);
  let state;
  let attempt = 0;

  function show(next, message = '') {
    state = next;
    root.dataset.entryState = next;
    root.hidden = next === 'inside';
    splash.hidden = next !== 'restoring';
    panel.hidden = next === 'inside' || next === 'restoring';
    button.disabled = next !== 'ready';
    button.textContent = next === 'connecting' ? 'Waiting for wallet…' : next === 'opening' ? 'Entering your park…' : 'Connect wallet';
    status.textContent = message;
    gathering?.setVisible(!root.hidden, next === 'ready');
    setParkDisplay(next === 'ready' || next === 'connecting' || next === 'opening' ? 'connect' : 'home');
  }

  function requireWallet(message = '') {
    attempt++;
    show('ready', message);
    button.focus({ preventScroll: true });
  }

  button.addEventListener('click', async () => {
    if (state !== 'ready') return;
    const ticket = ++attempt;
    show('connecting', 'Confirm in your wallet.');
    try {
      await onConnect();
      if (ticket === attempt) show('opening');
    } catch (error) {
      if (ticket === attempt) requireWallet(connectionMessage(error));
    }
  });

  function restoring() {
    attempt++;
    show('restoring');
  }
  restoring();
  return {
    restoring,
    requireWallet,
    enter() {
      attempt++;
      show('inside');
    },
  };
}
