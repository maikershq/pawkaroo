import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SOL, USDC } from '../collector/wallet-amount.js';
import { changeSelection, liquidityForm, parkInvitePrompt, reviewLabel, swapButtonLabel, swapFeeRows, tradeForm, tradePair } from '../collector/wallet-forms.js';

const mint = '2DMMamkkxQ6zDMBtkFp8KH7FoWzBMBA1CGTYwom4QH6Z';
const token = id => ({ symbol: id === SOL ? 'SOL' : id === USDC ? 'USDC' : '<Rare>', decimals: 6, amount: '1234500' });
const swap = () => ({ mode: 'swap', mint, cashMint: SOL, reverse: false, draft: { amount: '1.2', slippageBps: '25' } });
const pools = () => ({ ...swap(), mode: 'pools', mint: SOL, poolProvider: 'kamino', poolAction: 'deposit',
  jupiterAction: 'buy', jupiterCashMint: USDC, pools: [] });

test('swap names both sides, shows the available input and exposes direction without provider jargon', () => {
  const session = swap();
  assert.deepEqual(tradePair(session), [SOL, mint]);
  const html = tradeForm(session, token);
  assert.match(html, /You pay[\s\S]*1\.2345 SOL[\s\S]*You receive[\s\S]*&lt;Rare&gt;/);
  assert.doesNotMatch(html, /<Rare>|Capture|Breed/);
  assert.match(html, /Wiggle room[\s\S]*aria-label="Wiggle room \(slippage limit\)"/);
  assert.match(html, /aria-label="Reverse swap direction"/);
  assert.equal(reviewLabel(session), 'Review swap');
  changeSelection(session, 'reverse', true);
  assert.deepEqual(tradePair(session), [mint, SOL]);
  assert.match(tradeForm(session, token), /1\.2345 &lt;Rare&gt;[\s\S]*You receive[\s\S]*SOL/);
  assert.equal(session.draft.amount, undefined);
  assert.equal(session.draft.slippageBps, '25');
});

test('changing the token, provider, or liquidity action never reuses a previous amount', () => {
  for (const [field, next] of Object.entries({ cashMint: USDC, poolProvider: 'jupiter', jupiterAction: 'sell', jupiterCashMint: SOL, poolAction: 'withdraw' })) {
    const session = pools();
    session.draft.amountA = '100';
    session.draft.shares = '200';
    changeSelection(session, field, next);
    assert.equal(session[field], next);
    assert.deepEqual(session.draft, { slippageBps: '25' });
  }
});

test('the only counter-token for native SOL is USDC, with no redundant selector', () => {
  const html = tradeForm({ ...swap(), mint: SOL, cashMint: USDC }, token);
  assert.match(html, /USDC/);
  assert.doesNotMatch(html, /name="cashMint"/);
});

test('Kamino and JLP stay distinct even when one provider fails or has no matching pools', () => {
  const session = pools();
  const empty = liquidityForm(session, null, token);
  assert.match(empty, /Kamino/);
  assert.match(empty, /Jupiter JLP/);
  assert.doesNotMatch(empty, /jup\.ag/);
  assert.match(empty, /No matching/);
  session.kaminoError = Error();
  assert.match(liquidityForm(session, null, token), /role="alert"/);
  changeSelection(session, 'poolProvider', 'jupiter');
  assert.match(liquidityForm(session, null, token), /Join JLP Pool \(buy shares\)[\s\S]*jup\.ag/);
  assert.equal(reviewLabel(session), 'Review JLP purchase');
  changeSelection(session, 'jupiterAction', 'sell');
  assert.equal(reviewLabel(session), 'Review JLP sale');
  assert.doesNotMatch(liquidityForm({ ...pools(), mint }, null, token), /Jupiter JLP|jup\.ag/);
});

test('slow pool discovery does not block the other provider or present a false empty state', () => {
  const session = { ...pools(), kaminoLoading: true };
  const waiting = liquidityForm(session, null, token);
  assert.match(waiting, /Jupiter JLP[\s\S]*role="status"[\s\S]*Loading Kamino/);
  assert.doesNotMatch(waiting, /No matching/);
  changeSelection(session, 'poolProvider', 'jupiter');
  assert.match(liquidityForm(session, null, token), /Join JLP Pool \(buy shares\)/);
  session.jupiterLoading = true;
  assert.match(liquidityForm(session, null, token), /Loading JLP/);
  assert.doesNotMatch(liquidityForm(session, null, token), /name="amount"/);
});

test('liquidity reviews distinguish adding tokens from redeeming existing shares', () => {
  const pool = { id: 'a', name: 'SOL / USDC', shareDecimals: 6, shareBalance: '1000000', symbolA: 'SOL', symbolB: 'USDC' };
  const session = { ...pools(), pools: [pool] };
  const depositHtml = liquidityForm(session, pool, token);
  assert.match(depositHtml, /Oasis pool[\s\S]*Dive in \(add liquidity\)[\s\S]*SOL[\s\S]*name="amountA"[\s\S]*USDC[\s\S]*name="amountB"/);
  assert.equal(reviewLabel(session), 'Review deposit');
  changeSelection(session, 'poolAction', 'withdraw');
  const withdrawHtml = liquidityForm(session, pool, token);
  assert.match(withdrawHtml, /Hop out \(remove liquidity\)[\s\S]*Pond shares to redeem[\s\S]*name="shares"/);
  assert.equal(reviewLabel(session), 'Review withdrawal');
});

test('swap fee disclosure renders the Pawkaroo fee and treasury destination explicitly', () => {
  const quote = {
    platformFeeBps: 50,
    platformFeeMint: USDC,
    platformFeeAmount: '50000',
    platformFeeDestination: 'BDEuqU9Ma7ksXvp4Hmtec3occdAMCoUoF44Sxzbk86WN',
  };
  const { summaryRow, accountRow } = swapFeeRows(quote, token);
  assert.match(summaryRow, /Pawkaroo fee[\s\S]*0\.05 USDC \(0\.5%\)/);
  assert.match(accountRow, /Treasury fee account[\s\S]*BDEuqU9Ma7ksXvp4Hmtec3occdAMCoUoF44Sxzbk86WN/);
  assert.deepEqual(swapFeeRows({}, token), { summaryRow: '', accountRow: '' });
});

test('park invite prompt and Adopt button appear only for supported unowned tokens when a wallet is connected', () => {
  assert.match(parkInvitePrompt({ symbol: 'BONK', absent: true, connected: true, swappable: true }), /Not in your park yet[\s\S]*Adopt BONK[\s\S]*swap/);
  assert.equal(parkInvitePrompt({ symbol: 'BONK', absent: false, connected: true, swappable: true }), '');
  assert.equal(parkInvitePrompt({ symbol: 'BONK', absent: true, connected: false, swappable: true }), '');
  assert.equal(parkInvitePrompt({ symbol: 'BONK', absent: true, connected: true, swappable: false }), '');
  assert.equal(swapButtonLabel({ absent: true, connected: true, swappable: true }), 'Adopt');
  assert.equal(swapButtonLabel({ absent: false, connected: true, swappable: true }), 'Pouch trade');
  assert.equal(swapButtonLabel({ absent: true, connected: false, swappable: true }), 'Pouch trade');
  assert.equal(swapButtonLabel({ absent: true, connected: true, swappable: false }), 'Pouch trade');
});
