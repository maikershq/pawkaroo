import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groupHistory, historyNotice, historyRow } from '../collector/habitat-history-panel.js';

const mint = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const since = '2026-12-12T10:00:00Z';
const asset = { key:mint, id:'usd-coin', name:'USD Coin', symbol:'USDC', since, everHeld:true };

test('only observed departures and returns get a Home notice', () => {
  const before = new Map([[mint,{...asset,status:'present'}]]);
  assert.equal(historyNotice(before,[{...asset,status:'zero'}]), 'USD Coin left the park.');
  assert.equal(historyNotice(new Map([[mint,{...asset,status:'closed'}]]),[{...asset,status:'present'}]), 'USD Coin returned to the park.');
  assert.equal(historyNotice(new Map(),[{...asset,status:'present'}]), '');
  assert.equal(historyNotice(before,[{...asset,status:'present'}]), '');
});

test('only observed residents can be away; an always-empty account retains a separate record after closure', () => {
  const rows = ['present','zero','closed','zeroOnly','closed'].map((status,i) => ({...asset,status,everHeld:i<3}));
  const groups = groupHistory(rows);
  assert.deepEqual(Object.values(groups).map(entries => entries.length), [1,2,2]);
  assert.match(historyRow(rows[1]), /Balance reached zero/);
  assert.match(historyRow(rows[2]), /No token account found/);
  assert.doesNotMatch(historyRow(rows[4]), /left|departed|returned/i);
});
test('cash amounts and dates belong to the observed asset; untrusted names stay text', () => {
  const html = historyRow({...asset,name:'<img onerror=x>',status:'present',lastReturnedAt:since}, {holding:{amountRaw:'10001',decimals:4}});
  assert.match(html,/1\.0001 USDC/);
  assert.match(html,/Returned/);
  assert.match(html,/&lt;img/);
  assert.doesNotMatch(html,/<img onerror/);
  assert.match(html,/href="#\/f\/usd-coin"/);
  assert.doesNotMatch(historyRow({...asset,status:'zeroOnly',everHeld:false}),/href="#\/f/);
});
