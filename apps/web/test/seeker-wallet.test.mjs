import test from 'node:test';
import assert from 'node:assert/strict';
import { base58Encode } from '../../../packages/core/src/tx.js';

const publicKey = new Uint8Array(32).fill(7);
const address = base58Encode(publicKey);
const signature = new Uint8Array(64).fill(9);
const bytes = Buffer.alloc(134);
bytes[0] = 1;
bytes[65] = 1;
bytes[68] = 1;
Buffer.from(publicKey).copy(bytes, 69);
const transaction = bytes.toString('base64');
const chain = 'solana:mainnet';
const send = 'solana:signAndSendTransaction';
const lastWallet = 'zoofolio:browser-wallet';
const mainnet = { address, publicKey, chains: [chain], features: [send] };
const otherKey = new Uint8Array(32).fill(8);
const other = { ...mainnet, address: base58Encode(otherKey), publicKey: otherKey };

function fakeWindow(t, origin) {
  const window = Object.assign(new EventTarget(), {
    location: { origin },
    localStorage: new Map(),
  });
  window.localStorage.getItem = key => window.localStorage.get(key);
  window.localStorage.setItem = (key, value) => window.localStorage.set(key, value);
  window.localStorage.removeItem = key => window.localStorage.delete(key);
  globalThis.window = window;
  t.after(() => { delete globalThis.window; });
  return window;
}

function storageEvent(key, newValue) {
  const event = new Event('storage');
  Object.defineProperties(event, {
    key: { value: key },
    newValue: { value: newValue },
  });
  return event;
}

test('native wallet methods pass reviewed bytes through the localhost-only bridge', async t => {
  const window = fakeWindow(t, 'https://localhost');
  const requests = [];
  window.zoofolioWallet = {
    postMessage(payload) {
      const request = JSON.parse(payload);
      requests.push(request);
      const result = request.method === 'send' ? { signature: base58Encode(signature) } : { address };
      this.onmessage({ data: JSON.stringify({ id: request.id, result }) });
    },
  };
  const wallet = await import('../collector/seeker-wallet.js?native');
  assert.deepEqual(await wallet.restoreWalletSession(), { address });
  assert.deepEqual(await wallet.connectWallet(), { address });
  assert.deepEqual(await wallet.sendWalletTransaction({ address, transaction }), { signature: base58Encode(signature) });
  assert.deepEqual(requests[2], { id: '3', method: 'send', address, transaction });
  await wallet.disconnectWallet();
  await assert.rejects(wallet.sendWalletTransaction({ address: '11111111111111111111111111111111', transaction }),
    { code: 'WALLET_ACCOUNT_CHANGED' });
  assert.deepEqual(requests.map(request => request.method), ['restore', 'connect', 'send', 'disconnect']);
  window.location.origin = 'https://example.test';
  await assert.rejects(wallet.connectWallet(), { code: 'WALLET_UNAVAILABLE' });
  assert.equal(requests.length, 4);
});

test('native logout fences delayed restore and failed revocation until an explicit reconnect', async t => {
  const window = fakeWindow(t, 'https://localhost');
  const requests = [];
  let restore;
  window.zoofolioWallet = {
    postMessage(payload) {
      const request = JSON.parse(payload);
      requests.push(request);
      if (request.method === 'restore') {
        if (!restore) {
          restore = result => this.onmessage({ data: JSON.stringify({ id: request.id, result }) });
        } else {
          this.onmessage({ data: JSON.stringify({ id: request.id, result: { address } }) });
        }
      } else if (request.method === 'connect') {
        this.onmessage({ data: JSON.stringify({ id: request.id, result: { address } }) });
      }
      // Disconnect intentionally never responds: Android revocation can fail or stall.
    },
  };
  const wallet = await import('../collector/seeker-wallet.js?native-local-logout');
  const restoring = wallet.restoreWalletSession();
  await wallet.disconnectWallet();
  await Promise.resolve();
  assert.deepEqual(requests.map(request => request.method), ['restore', 'disconnect']);
  assert.equal(window.localStorage.getItem('zoofolio:native-wallet-logged-out'), '1');
  restore({ address });
  assert.equal(await restoring, null);
  await assert.rejects(wallet.sendWalletTransaction({ address, transaction }), { code: 'WALLET_AUTHORIZATION' });

  const reloaded = await import('../collector/seeker-wallet.js?native-local-logout-reload');
  assert.equal(await reloaded.restoreWalletSession(), null);
  assert.equal(requests.length, 2);
  assert.deepEqual(await wallet.connectWallet(), { address });
  assert.equal(window.localStorage.getItem('zoofolio:native-wallet-logged-out'), undefined);
  assert.deepEqual(await wallet.restoreWalletSession(), { address });
});

test('native logout remains fenced when storage cannot record the logout', async t => {
  const window = fakeWindow(t, 'https://localhost');
  const requests = [];
  window.zoofolioWallet = {
    postMessage(payload) {
      const request = JSON.parse(payload);
      requests.push(request);
      this.onmessage({ data: JSON.stringify({ id: request.id, result: { address } }) });
    },
  };
  const wallet = await import('../collector/seeker-wallet.js?native-storage-failure');
  window.localStorage.setItem = () => { throw new Error('Storage disabled'); };
  await wallet.disconnectWallet();
  await Promise.resolve();
  assert.equal(await wallet.restoreWalletSession(), null);
  await assert.rejects(wallet.sendWalletTransaction({ address, transaction }), { code: 'WALLET_AUTHORIZATION' });
  assert.deepEqual(requests.map(request => request.method), ['disconnect']);
});

test('browser Wallet Standard checks the account and forwards only approved mainnet sends', async t => {
  const window = fakeWindow(t, 'https://zoofolio.maikers.com');
  const account = mainnet;
  const calls = [];
  const provider = {
    name: 'Test Solana Wallet',
    chains: [chain],
    accounts: [account],
    features: {
      'standard:connect': { connect: options => {
        calls.push(options);
        return { accounts: [account] };
      } },
      'standard:disconnect': { disconnect: () => { calls.push('disconnect'); } },
      [send]: {
        supportedTransactionVersions: ['legacy'],
        signAndSendTransaction: request => {
          calls.push(request);
          return [{ signature }];
        },
      },
    },
  };
  window.addEventListener('wallet-standard:app-ready', ({ detail }) => detail.register(provider));
  const wallet = await import('../collector/seeker-wallet.js?browser');
  assert.equal(await wallet.restoreWalletSession(), null);
  assert.deepEqual(await wallet.connectWallet(), { address });
  assert.deepEqual(await wallet.restoreWalletSession(), { address });
  assert.deepEqual(calls, [undefined]);
  assert.deepEqual(await wallet.sendWalletTransaction({ address, transaction }), { signature: base58Encode(signature) });
  assert.equal(calls[1].chain, chain);
  assert.equal(calls[1].account, account);
  assert.deepEqual(Buffer.from(calls[1].transaction), bytes);
  let accept;
  provider.features[send].signAndSendTransaction = () => new Promise(resolve => { accept = resolve; });
  const pending = wallet.sendWalletTransaction({ address, transaction });
  await assert.rejects(wallet.sendWalletTransaction({ address, transaction }), { code: 'WALLET_BUSY' });
  accept([{ signature }]);
  assert.deepEqual(await pending, { signature: base58Encode(signature) });
  provider.features[send].signAndSendTransaction = () => { throw Object.assign(new Error('User rejected'), { code: 4001 }); };
  await assert.rejects(wallet.sendWalletTransaction({ address, transaction }), { code: 'WALLET_CANCELLED' });
  provider.features[send].signAndSendTransaction = () => { throw new Error('RPC disconnected'); };
  await assert.rejects(wallet.sendWalletTransaction({ address, transaction }), { code: 'WALLET_SEND_UNCERTAIN' });
  provider.accounts = [];
  await assert.rejects(wallet.sendWalletTransaction({ address, transaction }), { code: 'WALLET_ACCOUNT_CHANGED' });
  await wallet.disconnectWallet();
  assert.equal(calls.at(-1), 'disconnect');
  assert.equal(await wallet.restoreWalletSession(), null);
});

function eventWallet(name, accounts) {
  const listeners = new Set();
  const provider = {
    name,
    accounts,
    chains: [chain],
    features: {
      'standard:connect': { connect: () => changeAccounts(provider.accounts) },
      'standard:disconnect': { disconnect: () => changeAccounts([]) },
      'standard:events': { on(event, listener) {
        assert.equal(event, 'change');
        listeners.add(listener);
        return () => listeners.delete(listener);
      } },
      [send]: { supportedTransactionVersions: ['legacy'], signAndSendTransaction: () => [{ signature }] },
    },
  };
  function changeAccounts(accounts) {
    provider.accounts = accounts;
    for (const listener of listeners) listener({ accounts });
    return { accounts };
  }
  return { provider, listeners, changeAccounts };
}

test('silent restore requires a remembered provider and an authorized mainnet signing account', async t => {
  const window = fakeWindow(t, 'https://zoofolio.maikers.com');
  const { provider, listeners, changeAccounts } = eventWallet('Saved wallet', [mainnet]);
  const { provider: unrelated } = eventWallet('Unrelated wallet', [other]);
  const calls = [];
  provider.features['standard:connect'].connect = options => {
    calls.push(options);
    return { accounts: [] };
  };
  window.localStorage.setItem(lastWallet, provider.name);
  window.addEventListener('wallet-standard:app-ready', ({ detail }) => detail.register(unrelated, provider));
  const wallet = await import('../collector/seeker-wallet.js?saved');
  const changes = [];
  wallet.onWalletSessionChange(session => changes.push(session));
  assert.equal(await wallet.restoreWalletSession(), null);
  assert.equal(listeners.size, 0);
  provider.features['standard:connect'].connect = () => { throw new Error('Rejected'); };
  assert.equal(await wallet.restoreWalletSession(), null);
  provider.features['standard:connect'].connect = () => ({ accounts: [other] });
  assert.equal(await wallet.restoreWalletSession(), null);
  provider.features['standard:connect'].connect = options => {
    calls.push(options);
    return changeAccounts([{ ...other, chains: ['solana:devnet'] }, { ...other, features: [] }, mainnet]);
  };
  assert.deepEqual(await wallet.restoreWalletSession(), { address });
  assert.deepEqual(calls, [{ silent: true }, { silent: true }]);
  assert.equal(listeners.size, 1);
  assert.deepEqual(changes, []);
});

test('browser session follows the active provider and ignores callbacks from replaced or revoked sessions', async t => {
  const window = fakeWindow(t, 'https://zoofolio.maikers.com');
  const first = eventWallet('First wallet', [mainnet]);
  const second = eventWallet('Second wallet', [other]);
  let removeSecond;
  window.addEventListener('wallet-standard:app-ready', ({ detail }) => {
    detail.register(first.provider);
    removeSecond = detail.register(second.provider);
  });
  const wallet = await import('../collector/seeker-wallet.js?events');
  const changes = [];
  const stop = wallet.onWalletSessionChange(session => changes.push(session));
  assert.deepEqual(await wallet.connectWallet(), { address });
  assert.equal(first.listeners.size, 1);
  const [stale] = first.listeners;
  second.changeAccounts([mainnet]);
  first.changeAccounts([mainnet]);
  assert.deepEqual(changes, []);
  first.changeAccounts([{ ...other, features: [] }, other, mainnet]);
  assert.deepEqual(changes, [{ address: other.address }]);
  await assert.rejects(wallet.sendWalletTransaction({ address, transaction }), { code: 'WALLET_ACCOUNT_CHANGED' });

  first.provider.features['standard:connect'].connect = () => first.changeAccounts([mainnet]);
  assert.deepEqual(await wallet.connectWallet(), { address });
  assert.deepEqual(changes, [{ address: other.address }]);
  assert.equal(first.listeners.size, 1);
  window.localStorage.setItem(lastWallet, second.provider.name);
  assert.deepEqual(await wallet.connectWallet(), { address });
  assert.equal(first.listeners.size, 0);
  assert.equal(second.listeners.size, 1);
  first.changeAccounts([other]);
  stale({ accounts: [other] });
  assert.deepEqual(changes, [{ address: other.address }]);

  const [removed] = second.listeners;
  removeSecond();
  assert.deepEqual(changes, [{ address: other.address }, null]);
  assert.equal(second.listeners.size, 0);
  assert.equal(window.localStorage.getItem(lastWallet), undefined);
  removed({ accounts: [mainnet] });
  assert.equal(changes.length, 2);
  await assert.rejects(wallet.sendWalletTransaction({ address, transaction }), { code: 'WALLET_AUTHORIZATION' });
  assert.deepEqual(await wallet.connectWallet(), { address });
  const [disconnecting] = first.listeners;
  await wallet.disconnectWallet();
  disconnecting({ accounts: [] });
  assert.equal(first.listeners.size, 0);
  assert.equal(changes.length, 2);

  assert.deepEqual(await wallet.connectWallet(), { address });
  first.changeAccounts([{ ...mainnet, chains: ['solana:devnet'] }]);
  assert.deepEqual(changes, [{ address: other.address }, null, null]);
  assert.equal(first.listeners.size, 0);
  stop();
});

test('interactive connect supersedes a pending silent restore and ignores its eventual result', async t => {
  const window = fakeWindow(t, 'https://zoofolio.maikers.com');
  const { provider, listeners, changeAccounts } = eventWallet('Slow wallet', [mainnet]);
  let completeRestore;
  provider.features['standard:connect'].connect = options => options?.silent
    ? new Promise(resolve => { completeRestore = resolve; })
    : changeAccounts([other, mainnet]);
  window.localStorage.setItem(lastWallet, provider.name);
  window.addEventListener('wallet-standard:app-ready', ({ detail }) => detail.register(provider));
  const wallet = await import('../collector/seeker-wallet.js?slow');
  const changes = [];
  wallet.onWalletSessionChange(session => changes.push(session));
  const restoring = wallet.restoreWalletSession();
  assert.deepEqual(await wallet.connectWallet(), { address: other.address });
  assert.equal(await restoring, null);
  completeRestore({ accounts: [mainnet] });
  await Promise.resolve();
  assert.equal(listeners.size, 1);
  assert.deepEqual(await wallet.restoreWalletSession(), { address: other.address });
  assert.deepEqual(changes, []);
});

test('disconnect cancels in-flight restore and an interactive rejection cannot reactivate it', async t => {
  const window = fakeWindow(t, 'https://zoofolio.maikers.com');
  const { provider, listeners } = eventWallet('Slow wallet', [mainnet]);
  let completeRestore;
  provider.features['standard:connect'].connect = options => {
    if (options?.silent) return new Promise(resolve => { completeRestore = resolve; });
    throw Object.assign(new Error('User rejected'), { code: 4001 });
  };
  window.localStorage.setItem(lastWallet, provider.name);
  window.addEventListener('wallet-standard:app-ready', ({ detail }) => detail.register(provider));
  const wallet = await import('../collector/seeker-wallet.js?cancel');
  let restoring = wallet.restoreWalletSession();
  await assert.rejects(wallet.connectWallet(), { code: 'WALLET_CANCELLED' });
  completeRestore({ accounts: [mainnet] });
  assert.equal(await restoring, null);
  restoring = wallet.restoreWalletSession();
  await wallet.disconnectWallet();
  completeRestore({ accounts: [mainnet] });
  assert.equal(await restoring, null);
  assert.equal(await wallet.restoreWalletSession(), null);
  assert.equal(listeners.size, 0);
});

test('browser disconnect completes locally when the wallet rejects disconnect', async t => {
  const window = fakeWindow(t, 'https://zoofolio.maikers.com');
  const { provider, listeners } = eventWallet('Test wallet', [mainnet]);
  let disconnects = 0;
  provider.features['standard:disconnect'].disconnect = async () => {
    disconnects += 1;
    throw new Error('Wallet did not revoke authorization');
  };
  window.addEventListener('wallet-standard:app-ready', ({ detail }) => detail.register(provider));
  const wallet = await import('../collector/seeker-wallet.js?disconnect-failed');
  assert.deepEqual(await wallet.connectWallet(), { address });
  await wallet.disconnectWallet();
  assert.equal(disconnects, 1);
  assert.equal(listeners.size, 0);
  assert.equal(await wallet.restoreWalletSession(), null);
  await assert.rejects(wallet.sendWalletTransaction({ address, transaction }), { code: 'WALLET_AUTHORIZATION' });
});

test('browser logout returns before delayed deauthorization and permits explicit reconnect', async t => {
  const window = fakeWindow(t, 'https://zoofolio.maikers.com');
  const { provider, listeners } = eventWallet('Slow disconnect wallet', [mainnet]);
  let rejectDisconnect;
  let disconnects = 0;
  provider.features['standard:disconnect'].disconnect = () => {
    disconnects += 1;
    return new Promise((resolve, reject) => { rejectDisconnect = reject; });
  };
  window.addEventListener('wallet-standard:app-ready', ({ detail }) => detail.register(provider));
  const wallet = await import('../collector/seeker-wallet.js?disconnect-delayed');
  assert.deepEqual(await wallet.connectWallet(), { address });
  await wallet.disconnectWallet();
  await Promise.resolve();
  assert.equal(disconnects, 1);
  assert.equal(listeners.size, 0);
  assert.equal(await wallet.restoreWalletSession(), null);
  await assert.rejects(wallet.sendWalletTransaction({ address, transaction }), { code: 'WALLET_AUTHORIZATION' });
  assert.deepEqual(await wallet.connectWallet(), { address });
  rejectDisconnect(new Error('Wallet declined disconnect'));
  await Promise.resolve();
  assert.deepEqual(await wallet.restoreWalletSession(), { address });
});

test('browser logout fences stale remembered wallets when removing storage fails', async t => {
  const window = fakeWindow(t, 'https://zoofolio.maikers.com');
  const { provider } = eventWallet('Stale remembered wallet', [mainnet]);
  provider.features['standard:disconnect'].disconnect = () => {};
  window.addEventListener('wallet-standard:app-ready', ({ detail }) => detail.register(provider));
  const wallet = await import('../collector/seeker-wallet.js?stale-browser-storage');
  assert.deepEqual(await wallet.connectWallet(), { address });
  const removeItem = window.localStorage.removeItem;
  window.localStorage.removeItem = key => {
    if (key === lastWallet) throw new Error('Storage remove failed');
    removeItem(key);
  };
  await wallet.disconnectWallet();
  assert.equal(window.localStorage.getItem(lastWallet), provider.name);
  assert.equal(window.localStorage.getItem('zoofolio:browser-wallet-logged-out'), '1');
  const reloaded = await import('../collector/seeker-wallet.js?stale-browser-storage-reload');
  assert.equal(await reloaded.restoreWalletSession(), null);
  assert.deepEqual(await reloaded.connectWallet(), { address });
  assert.equal(window.localStorage.getItem('zoofolio:browser-wallet-logged-out'), undefined);
});

test('a logout storage event clears another tab and fences a late silent restore', async t => {
  const window = fakeWindow(t, 'https://zoofolio.maikers.com');
  const { provider } = eventWallet('Shared wallet', [mainnet]);
  let completeRestore;
  provider.features['standard:connect'].connect = options => options?.silent
    ? new Promise(resolve => { completeRestore = resolve; })
    : { accounts: [mainnet] };
  window.localStorage.setItem(lastWallet, provider.name);
  window.addEventListener('wallet-standard:app-ready', ({ detail }) => detail.register(provider));
  const wallet = await import('../collector/seeker-wallet.js?storage-event');
  const changes = [];
  wallet.onWalletSessionChange(session => changes.push(session));
  const restoring = wallet.restoreWalletSession();
  window.dispatchEvent(storageEvent('zoofolio:browser-wallet-logged-out', '1'));
  completeRestore({ accounts: [mainnet] });
  assert.equal(await restoring, null);
  assert.deepEqual(changes, [null]);
  assert.equal(window.localStorage.getItem(lastWallet), provider.name, 'delayed events must preserve later explicit connections in other tabs');
  assert.equal(window.localStorage.getItem('zoofolio:browser-wallet-logged-out'), undefined);
  await assert.rejects(wallet.sendWalletTransaction({ address, transaction }), { code: 'WALLET_AUTHORIZATION' });
});
