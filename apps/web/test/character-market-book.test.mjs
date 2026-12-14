import test from 'node:test';
import assert from 'node:assert/strict';
import { appearanceKey, createMarketBook } from '../collector/character-market-book.js';

const mint = 'So11111111111111111111111111111111111111112';
const time = Date.parse('2026-12-12T10:00:00Z');
const quote = {source:'coingecko', asOf:new Date(time).toISOString(), priceUsd:101};
const storage = () => { const data = new Map(); return {getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)}; };

test('native, wrapped, unknown and duplicate ticker identities never alias', () => {
  assert.equal(appearanceKey({id:'solana'}), 'solana');
  assert.equal(appearanceKey({id:'wrapped-solana',mint}), mint);
  assert.equal(appearanceKey({snapshot:{id:mint}}), mint);
  assert.equal(appearanceKey({id:'unknown',symbol:'SOL'}), null);
  assert.equal(appearanceKey({id:'1'.repeat(44)}), null);
});
test('coalesces requests, accepts only requested mints, saves usable quotes offline', async () => {
  const store = storage(); let release; const calls = []; let updates = 0;
  const book = createMarketBook({store,now:()=>time,fetchMarkets:async keys=>{calls.push(keys); await new Promise(r=>release=r); return {markets:{solana:quote,[mint]:quote}};},onChange:()=>updates++});
  const first = book.refresh(['solana','solana']); const second = book.refresh(['solana']);
  await Promise.resolve(); release(); await Promise.all([first,second]);
  assert.deepEqual(calls,[['solana']]); assert.equal(updates,1); assert.equal(book.get(mint),null);
  assert.equal(createMarketBook({store,now:()=>time}).get('solana').priceUsd,101);
  assert.equal(createMarketBook({store,now:()=>time+86_400_001}).get('solana'),null);
});
test('failed refresh and sparse batches preserve a dated quote until it expires', async () => {
  let tick = time; let attempt = 0;
  const book = createMarketBook({store:storage(),now:()=>tick,fetchMarkets:async()=>{attempt++; if(attempt===1)return {markets:{solana:quote}}; if(attempt===2)throw Error('offline'); return {markets:{}};}});
  await book.refresh(['solana']); tick += 360_000; await book.refresh(['solana']); await book.refresh(['solana']);
  assert.equal(attempt,2); assert.equal(book.get('solana').asOf,quote.asOf);
  tick += 360_000; await book.refresh(['solana']); assert.equal(book.get('solana').priceUsd,101);
  tick += 86_400_000; assert.equal(book.get('solana'),null);
});
