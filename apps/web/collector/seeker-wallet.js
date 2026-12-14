const CHAIN = 'solana:mainnet';
const CONNECT = 'standard:connect';
const DISCONNECT = 'standard:disconnect';
const EVENTS = 'standard:events';
const SIGN_AND_SEND = 'solana:signAndSendTransaction';
const LAST_WALLET = 'zoofolio:browser-wallet';
const NATIVE_LOGGED_OUT = 'zoofolio:native-wallet-logged-out';
const BROWSER_LOGGED_OUT = 'zoofolio:browser-wallet-logged-out';
const BASE58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const browser = globalThis.window;
const wallets = new Set();
const sessionListeners = new Set();
let activeSession;
let connectingWallet;
let browserRestore;
let walletOperationOpen = false;
let nativeCallId = 0;
const nativeCalls = new Map();
let authorizationGeneration = 0;
let nativeSessionBlocked = false;
let browserSessionBlocked = false;

if (browser) {
  const api = Object.freeze({
    register(...registered) {
      for (const wallet of registered) wallets.add(wallet);
      return () => {
        for (const wallet of registered) wallets.delete(wallet);
        if (browserRestore && !wallets.has(browserRestore.wallet)) cancelBrowserRestore();
        if (activeSession && !wallets.has(activeSession.wallet)) refreshBrowserSession(activeSession);
      };
    },
  });
  browser.addEventListener('wallet-standard:register-wallet', ({ detail }) => detail(api));
  browser.dispatchEvent(new CustomEvent('wallet-standard:app-ready', { detail: api }));
  browser.addEventListener('storage', event => {
    if (event.key === BROWSER_LOGGED_OUT && event.newValue === '1' && !nativeRuntime()) {
      // A suspended tab may receive this after another tab has reconnected.
      // Invalidate this page without rewriting the newer shared preference.
      clearLocalSession();
      browserSessionBlocked = true;
      for (const listener of sessionListeners) listener(null);
    }
  });
}

function failure(code, message) {
  return Object.assign(new Error(message), { code });
}

function nativeRuntime() {
  return Boolean(browser?.zoofolioWallet || browser?.Capacitor?.isNativePlatform?.());
}

function nativeCall(method, params = {}) {
  const channel = browser?.zoofolioWallet;
  if (browser?.location.origin !== 'https://localhost' || typeof channel?.postMessage !== 'function') {
    throw failure('WALLET_UNAVAILABLE', 'Wallet access is unavailable. Update Android System WebView and check that a compatible Solana mobile wallet is installed.');
  }
  channel.onmessage = ({ data }) => {
    const response = JSON.parse(data);
    const call = nativeCalls.get(response.id);
    if (!call) return;
    nativeCalls.delete(response.id);
    if (response.code) call.reject(failure(response.code, response.message));
    else call.resolve(response.result);
  };
  const id = String(++nativeCallId);
  return new Promise((resolve, reject) => {
    nativeCalls.set(id, { resolve, reject });
    try {
      channel.postMessage(JSON.stringify({ id, method, ...params }));
    } catch (error) {
      nativeCalls.delete(id);
      reject(error);
    }
  });
}

function rememberWallet(wallet) {
  try {
    if (wallet) browser.localStorage.setItem(LAST_WALLET, wallet.name);
    else browser.localStorage.removeItem(LAST_WALLET);
  } catch {
    // Private browsing can disable storage while wallet access still works.
  }
}

function lastWallet() {
  try {
    return browser.localStorage.getItem(LAST_WALLET);
  } catch {
    return null;
  }
}

function nativeSessionAllowed() {
  if (nativeSessionBlocked) return false;
  try {
    return browser.localStorage.getItem(NATIVE_LOGGED_OUT) !== '1';
  } catch {
    // A new private-browsing runtime has no persisted session to fence.
    return true;
  }
}

function setNativeSessionAllowed(allowed) {
  nativeSessionBlocked = !allowed;
  try {
    if (allowed) browser.localStorage.removeItem(NATIVE_LOGGED_OUT);
    else browser.localStorage.setItem(NATIVE_LOGGED_OUT, '1');
  } catch {
    // The generation still fences this running page when storage is unavailable.
  }
}

function browserSessionAllowed() {
  if (browserSessionBlocked) return false;
  try {
    return browser.localStorage.getItem(BROWSER_LOGGED_OUT) !== '1';
  } catch {
    // A new private-browsing runtime has no persisted session to fence.
    return true;
  }
}

function setBrowserSessionAllowed(allowed) {
  browserSessionBlocked = !allowed;
  try {
    if (allowed) browser.localStorage.removeItem(BROWSER_LOGGED_OUT);
    else browser.localStorage.setItem(BROWSER_LOGGED_OUT, '1');
  } catch {
    // The in-memory fence still blocks this runtime if stale storage remains readable.
  }
}

function clearLocalSession() {
  authorizationGeneration += 1;
  cancelBrowserRestore();
  clearBrowserSession();
}

function supportsMainnet(wallet) {
  return wallet.chains?.includes(CHAIN)
    && typeof wallet.features?.[CONNECT]?.connect === 'function'
    && typeof wallet.features?.[SIGN_AND_SEND]?.signAndSendTransaction === 'function';
}

function mainnetAccount(account) {
  return typeof account?.address === 'string'
    && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(account.address)
    && account.chains?.includes(CHAIN)
    && account.features?.includes(SIGN_AND_SEND);
}

function currentMainnetAccounts(wallet) {
  return wallets.has(wallet) && supportsMainnet(wallet) ? wallet.accounts?.filter(mainnetAccount) ?? [] : [];
}

function connectedAccount(wallet, accounts) {
  const current = currentMainnetAccounts(wallet);
  return accounts?.find(account => mainnetAccount(account) && current.some(({ address }) => address === account.address));
}

function clearBrowserSession() {
  const session = activeSession;
  activeSession = undefined;
  try {
    session?.unsubscribe?.();
  } catch {
    // A wallet can invalidate its event subscription before disconnecting.
  }
}

function refreshBrowserSession(session) {
  if (session !== activeSession) return;
  const account = currentMainnetAccounts(session.wallet)[0];
  if (account?.address === session.address) return;
  if (account) {
    session.address = account.address;
  } else {
    clearBrowserSession();
    rememberWallet(null);
  }
  for (const listener of sessionListeners) listener(account ? { address: account.address } : null);
}

function selectBrowserSession(wallet, account) {
  clearBrowserSession();
  const session = { wallet, address: account.address };
  activeSession = session;
  const events = wallet.features[EVENTS];
  if (typeof events?.on === 'function') {
    try {
      session.unsubscribe = events.on('change', () => {
        if (connectingWallet !== wallet) refreshBrowserSession(session);
      });
    } catch {
      // Some wallets advertise events but cannot subscribe in this browser.
    }
  }
  return { address: session.address };
}

export function onWalletSessionChange(listener) {
  sessionListeners.add(listener);
  return () => sessionListeners.delete(listener);
}

function cancelBrowserRestore() {
  browserRestore?.cancel();
  browserRestore = undefined;
}

function base58(bytes) {
  let value = 0n;
  for (const byte of bytes) value = value * 256n + BigInt(byte);
  let encoded = '';
  while (value > 0n) {
    encoded = BASE58[Number(value % 58n)] + encoded;
    value /= 58n;
  }
  for (const byte of bytes) {
    if (byte !== 0) break;
    encoded = '1' + encoded;
  }
  return encoded;
}

export function transactionBytes(transaction, address) {
  let bytes;
  try {
    bytes = Uint8Array.from(atob(transaction), character => character.charCodeAt(0));
  } catch {
    throw failure('WALLET_TRANSACTION', 'Invalid transaction encoding.');
  }
  const header = bytes[65] === 0x80 ? 66 : 65;
  if (bytes.length < 134 || bytes.length > 1232 || bytes[0] !== 1 || bytes[header] !== 1
      || bytes[header + 3] < 1 || bytes[header + 3] > 127
      || bytes.subarray(1, 65).some(byte => byte !== 0)) {
    throw failure('WALLET_TRANSACTION', 'Expected an unsigned Solana transaction with one wallet signer.');
  }
  if (base58(bytes.subarray(header + 4, header + 36)) !== address) throw accountChanged();
  return bytes;
}

function accountChanged() {
  return failure('WALLET_ACCOUNT_CHANGED', 'The transaction requires the connected wallet account. Reconnect your wallet and review again.');
}

function rejected(error) {
  return Number(error?.code) === 4001 || error?.name === 'AbortError'
    || /user (?:rejected|declined|cancelled|canceled)|request (?:rejected|declined|cancelled|canceled)/i.test(error?.message ?? '');
}

async function browserOperation(operation) {
  if (walletOperationOpen) throw failure('WALLET_BUSY', 'A wallet request is already open.');
  walletOperationOpen = true;
  try {
    return await operation();
  } finally {
    walletOperationOpen = false;
  }
}

async function connectBrowserWallet() {
  cancelBrowserRestore();
  const generation = authorizationGeneration;
  const compatible = Array.from(wallets).filter(supportsMainnet);
  const preferred = lastWallet();
  const wallet = compatible.find(candidate => candidate.name === preferred) ?? compatible[0];
  if (!wallet) throw failure('WALLET_UNAVAILABLE', 'Install a Solana Wallet Standard browser wallet that supports sending transactions.');
  const previous = activeSession;
  connectingWallet = wallet;
  try {
    let accounts;
    try {
      ({ accounts } = await wallet.features[CONNECT].connect());
    } catch (error) {
      if (rejected(error)) throw failure('WALLET_CANCELLED', 'Wallet connection cancelled.');
      throw failure('WALLET_FAILED', 'Could not connect to the Solana wallet.');
    }
    if (generation !== authorizationGeneration) {
      throw failure('WALLET_AUTHORIZATION', 'Reconnect your wallet to continue.');
    }
    const account = connectedAccount(wallet, accounts);
    if (!account) throw failure('WALLET_CHAIN', 'Choose a Solana mainnet account.');
    const session = selectBrowserSession(wallet, account);
    rememberWallet(wallet);
    setBrowserSessionAllowed(true);
    return session;
  } finally {
    connectingWallet = undefined;
    if (previous?.wallet === wallet) refreshBrowserSession(previous);
  }
}

export async function connectWallet() {
  if (!nativeRuntime()) return browserOperation(connectBrowserWallet);
  const generation = authorizationGeneration;
  const session = await nativeCall('connect');
  if (generation !== authorizationGeneration) {
    throw failure('WALLET_AUTHORIZATION', 'Reconnect your wallet to continue.');
  }
  setNativeSessionAllowed(true);
  return session;
}

export async function restoreWalletSession() {
  if (nativeRuntime()) {
    if (!nativeSessionAllowed()) return null;
    const generation = authorizationGeneration;
    try {
      const session = await nativeCall('restore');
      return generation === authorizationGeneration && nativeSessionAllowed() ? session : null;
    } catch (error) {
      if (error.code === 'WALLET_UNAVAILABLE') return null;
      throw error;
    }
  }
  if (!browserSessionAllowed()) return null;
  if (walletOperationOpen) return null;
  if (activeSession) {
    refreshBrowserSession(activeSession);
    return activeSession ? { address: activeSession.address } : null;
  }
  cancelBrowserRestore();
  const generation = authorizationGeneration;
  const preferred = lastWallet();
  const wallet = Array.from(wallets).find(candidate => candidate.name === preferred && supportsMainnet(candidate));
  if (!wallet) return null;
  const request = { wallet };
  const cancelled = new Promise(resolve => { request.cancel = () => resolve(null); });
  browserRestore = request;
  try {
    const result = await Promise.race([wallet.features[CONNECT].connect({ silent: true }), cancelled]);
    if (browserRestore !== request || generation !== authorizationGeneration || !browserSessionAllowed()) return null;
    const account = connectedAccount(wallet, result?.accounts);
    return account ? selectBrowserSession(wallet, account) : null;
  } catch {
    return null;
  } finally {
    if (browserRestore === request) browserRestore = undefined;
  }
}

export async function disconnectWallet() {
  const native = nativeRuntime();
  const wallet = activeSession?.wallet;
  clearLocalSession();
  rememberWallet(null);
  if (native) setNativeSessionAllowed(false);
  else setBrowserSessionAllowed(false);
  if (native) {
    void Promise.resolve().then(() => nativeCall('disconnect')).catch(() => {
      // Local logout has already completed; native authorization revocation is best effort.
    });
    return;
  }
  void Promise.resolve().then(() => wallet?.features[DISCONNECT]?.disconnect()).catch(() => {
    // Local logout has already completed; browser authorization revocation is best effort.
  });
}

async function sendNativeTransaction(address, transaction) {
  if (!nativeSessionAllowed()) {
    throw failure('WALLET_AUTHORIZATION', 'Connect your wallet first.');
  }
  return nativeCall('send', { address, transaction });
}

async function sendBrowserTransaction(address, bytes) {
  if (!browserSessionAllowed()) {
    throw failure('WALLET_AUTHORIZATION', 'Connect your wallet first.');
  }
  const wallet = activeSession?.wallet;
  if (!wallet || !wallets.has(wallet)) {
    throw failure('WALLET_AUTHORIZATION', 'Connect your wallet first.');
  }
  if (activeSession.address !== address) throw accountChanged();
  const account = currentMainnetAccounts(wallet).find(candidate => candidate.address === address);
  if (!account) throw accountChanged();
  const feature = wallet.features[SIGN_AND_SEND];
  const version = bytes[65] === 0x80 ? 0 : 'legacy';
  if (!feature.supportedTransactionVersions.includes(version)) {
    throw failure('WALLET_TRANSACTION', 'This wallet does not support the transaction format.');
  }
  try {
    const [result] = await feature.signAndSendTransaction({
      account,
      chain: CHAIN,
      transaction: bytes,
      options: { preflightCommitment: 'confirmed', skipPreflight: false },
    });
    if (result?.signature?.length !== 64) throw new Error('Invalid wallet signature');
    return { signature: base58(result.signature) };
  } catch (error) {
    if (rejected(error)) throw failure('WALLET_CANCELLED', 'Wallet request cancelled.');
    throw failure('WALLET_SEND_UNCERTAIN', 'The wallet did not confirm submission. Check wallet activity before retrying.');
  }
}

export async function sendWalletTransaction({ address, transaction }) {
  const bytes = transactionBytes(transaction, address);
  if (nativeRuntime()) return sendNativeTransaction(address, transaction);
  return browserOperation(() => sendBrowserTransaction(address, bytes));
}
