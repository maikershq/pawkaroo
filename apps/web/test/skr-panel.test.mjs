import assert from 'node:assert/strict';
import { test } from 'node:test';
import { base58Encode } from '../../../packages/core/src/tx.js';
import { mountSkrPanel, SKR_MINT } from '../collector/skr-panel.js';
import { SOL } from '../collector/wallet-amount.js';

const publicKey = new Uint8Array(32).fill(7);
const address = base58Encode(publicKey);
const otherAddress = base58Encode(new Uint8Array(32).fill(8));
const guardian = 'G'.repeat(43);
const signature = '2'.repeat(88);
const bytes = Buffer.alloc(134);
bytes[0] = 1;
bytes[65] = 1;
bytes[68] = 1;
Buffer.from(publicKey).copy(bytes, 69);
const transaction = bytes.toString('base64');
const position = {
  mint: SKR_MINT, decimals: 6, cooldownSeconds: 172800, minimumStakeRaw: '1000000', walletRaw: '21000000',
  activeRaw: '7000000', coolingRaw: '0', withdrawableRaw: '0',
  guardians: [{ address: guardian, name: 'Guardian One', active: true }],
  positions: [{ guardian, activeRaw: '7000000', coolingRaw: '0', withdrawableRaw: '0', unlockAt: null }],
};
const flush = () => new Promise(setImmediate);

function dialogFixture() {
  const content = {};
  const opener = { isConnected: true, focus() { this.focused = true; } };
  const elements = new Map([
    ['.wa-content', content], ['h2', { focus() {} }], ['.wa-header p', {}], ['.wa-close', {}], ['.skr-live', {}],
  ]);
  const handlers = new Map();
  const dialog = {
    ownerDocument: { activeElement: opener }, classList: { add() {} }, setAttribute() {},
    querySelector: (selector) => elements.get(selector),
    addEventListener: (type, handler) => handlers.set(type, handler),
    showModal() { this.open = true; },
    close() { this.open = false; },
  };
  function fire(type, target) { handlers.get(type)({ target, preventDefault() {} }); }
  return {
    dialog, opener, content,
    click: (skr) => fire('click', { closest: () => ({ dataset: { skr } }) }),
    input: (value) => fire('input', { name: 'amount', value }),
    select: (name, value) => fire('change', { name, value }),
    submit: () => fire('submit'),
  };
}

function setup(t, overrides = () => ({})) {
  const fixture = dialogFixture();
  let account = { address };
  let result = 'pending';
  const calls = [];
  const api = {
    dialog: fixture.dialog, getAccount: () => account,
    connect: async () => { account = { address }; },
    signAndSend: async (value) => { calls.push(['sign', value]); return { signature }; },
    onConfirmed: (receipt) => { calls.push(['confirmed', receipt]); },
    request: async (path, body) => {
      calls.push([path, body]);
      if (path.includes('/position?')) return position;
      if (path.endsWith('/build')) return {
        transaction, action: body.action, guardian: body.guardian, amountRaw: body.amountRaw ?? '2000000',
        networkFeeLamports: '5000', estimatedRentLamports: '100', lastValidBlockHeight: 12345,
      };
      if (path.includes('/balances?')) return { balances: [{ mint: SOL, amount: '5100' }] };
      return { status: result };
    },
  };
  const panel = mountSkrPanel({ ...api, ...overrides(api, calls) });
  t.after(() => panel.close());
  return {
    ...fixture, panel, calls, setResult: (value) => { result = value; },
    changeAccount: (owner) => { account = owner === null ? null : { address: owner }; panel.accountChanged(); },
  };
}

test('SKR review checks exact decimal amounts and fees, then signs once and waits for confirmation', async (t) => {
  const { panel, content, calls, input, submit, click, setResult } = setup(t);
  panel.open();
  await flush();
  assert.match(content.innerHTML, /In wallet.*21 SKR[\s\S]*Nested.*7 SKR[\s\S]*Tuck in \(stake\)/s);
  input('1.0000001');
  submit();
  assert.match(content.innerHTML, /no more than 6 decimal places/);
  assert.equal(calls.length, 1);
  input('1,000001');
  submit();
  await flush();
  assert.deepEqual(calls[1], ['/api/wallet/skr/build', { owner: address, guardian, action: 'stake', amountRaw: '1000001' }]);
  assert.match(calls[2][0], /balances\?/);
  assert.match(content.innerHTML, /Review stake/);
  assert.match(content.innerHTML, /0\.000005 SOL.*0\.0000001 SOL/s);
  assert.equal(calls.length, 3);

  click('approve');
  click('approve');
  await flush();
  assert.match(content.innerHTML, /Confirmation pending/);
  assert.deepEqual(calls.filter(([path]) => path === 'sign'), [['sign', { address, transaction }]]);
  assert.ok(calls.every(([path]) => path !== 'confirmed'));
  panel.close();
  panel.open();
  await flush();
  assert.match(content.innerHTML, /Confirmation pending/);
  submit();
  assert.equal(calls.filter(([path]) => path.endsWith('/build')).length, 1);
  setResult('finalized');
  click('poll');
  await flush();
  assert.match(content.innerHTML, /Transaction confirmed/);
  assert.match(calls.find(([path]) => path.includes('/confirmation?'))[0], /lastValidBlockHeight=12345/);
  assert.equal(calls.find(([path]) => path === 'confirmed')[1].signature, signature);
});

test('changing accounts drops an in-flight build and validates the next unsigned signer', async (t) => {
  let release;
  const { panel, content, input, submit, click, calls, changeAccount } = setup(t, (api) => ({
    request: (path, body) => {
      if (path.endsWith('/build') && body.owner === address) {
        return new Promise((resolve) => { release = () => resolve(api.request(path, body)); });
      }
      return api.request(path, body);
    },
  }));
  panel.open();
  await flush();
  input('2');
  submit();
  changeAccount(otherAddress);
  await flush();
  release();
  await flush();
  assert.doesNotMatch(content.innerHTML, /Approve in wallet/);
  assert.equal(calls.filter(([path]) => path.includes('/position?')).length, 2);
  assert.equal(calls.filter(([path]) => path.includes('/balances?')).length, 0);

  input('2');
  submit();
  await flush();
  assert.match(content.innerHTML, /transaction requires the connected wallet account/);
  click('approve');
  assert.ok(calls.every(([path]) => path !== 'sign'));
});

test('full cooled withdrawals omit an amount and a wallet decline requires a fresh review', async (t) => {
  const { panel, calls, content, submit, click, opener } = setup(t, (api) => ({
    request: (path, body) => {
      if (!path.includes('/position?')) return api.request(path, body);
      return { ...position, withdrawableRaw: '2000000', positions: [{ ...position.positions[0], withdrawableRaw: '2000000' }] };
    },
    signAndSend: async (value) => {
      await api.signAndSend(value);
      throw Object.assign(new Error('Declined'), { code: 'WALLET_CANCELLED' });
    },
  }));
  panel.open(opener);
  await flush();
  assert.match(content.innerHTML, /Bring home \(withdraw\) · 2 SKR/);
  assert.match(content.innerHTML, /value="unstake"\s+disabled/);
  submit();
  await flush();
  assert.deepEqual(calls[0], ['/api/wallet/skr/build', { owner: address, guardian, action: 'withdraw' }]);
  assert.match(content.innerHTML, /Review withdraw/);
  assert.match(content.innerHTML, /<dt>Estimated amount<\/dt><dd>2 SKR<\/dd>/);
  assert.match(content.innerHTML, /When this transaction runs, it will withdraw the full balance.*estimate comes from a simulation.*Another wallet action can change the balance/);
  click('approve');
  await flush();
  assert.match(content.innerHTML, /Wallet request cancelled/);
  click('approve');
  assert.equal(calls.filter(([path]) => path === 'sign').length, 1);
  submit();
  await flush();
  assert.equal(calls.filter(([path]) => path.endsWith('/build')).length, 2);
  assert.match(content.innerHTML, /Approve in wallet/);
  panel.close();
  assert.equal(opener.focused, true);
});

test('a different Guardian can cancel its cooling amount without a typed amount', async (t) => {
  const coolingGuardian = 'H'.repeat(43);
  const { panel, calls, content, submit, select } = setup(t, (api) => ({
    request: (path, body) => {
      if (!path.includes('/position?')) return api.request(path, body);
      return {
        ...position, coolingRaw: '2000000',
        guardians: [...position.guardians, { address: coolingGuardian, name: 'Guardian Two', active: false }],
        positions: [...position.positions, {
          guardian: coolingGuardian, activeRaw: '0', coolingRaw: '2000000', withdrawableRaw: '0', unlockAt: Date.now() + 3600000,
        }],
      };
    },
  }));
  panel.open();
  await flush();
  select('guardian', coolingGuardian);
  assert.match(content.innerHTML, /Stay tucked \(cancel unstake\) · 2 SKR/);
  assert.match(content.innerHTML, /<time datetime=/);
  submit();
  await flush();
  assert.deepEqual(calls[0], ['/api/wallet/skr/build', { owner: address, guardian: coolingGuardian, action: 'cancel' }]);
  assert.match(content.innerHTML, /Review cancel unstake/);
  assert.match(content.innerHTML, /restake the full cooling balance/);
});
