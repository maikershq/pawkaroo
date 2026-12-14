import assert from 'node:assert/strict';
import { test } from 'node:test';
import { projectParkSnapshot } from '../collector/park-holding-snapshot.js';
import { parseRoute } from '../collector/routes.js';

const skr = 'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3';
const mint = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const last = [{ key: skr, status: 'present' }, { key: mint, status: 'zero' }];
const observed = { nativeSol: true, mints: [], zeroMints: [mint], stakingStatus: 'unavailable', checkedAt:'2026-12-12T10:00:00Z' };

test('current map keeps uncertain staked SKR but releases a verified zero balance', () => {
  const map = projectParkSnapshot(observed, last);
  assert.deepEqual(map.mints, [skr]);
  assert.ok(map.nativeSol);
  assert.deepEqual(observed.mints, []);
  assert.deepEqual(projectParkSnapshot({...observed, stakingStatus:'complete'}, []).mints, []);
});
test('old or cached reads cannot resurrect departed residents once the journal has newer evidence', () => {
  const stale = {...observed, nativeSol:true, mints:[mint], holdings:{[mint]:{amountRaw:'300',decimals:4}}, stakingStatus:'complete'};
  const projected = projectParkSnapshot(stale, last, {historyOnly:true, asOf:'2026-12-12T11:00:00Z'});
  assert.deepEqual(projected.mints,[skr]); assert.equal(projected.nativeSol,false);
  assert.equal(projected.checkedAt,'2026-12-12T11:00:00Z');
  assert.deepEqual(projected.holdings,{});
});
test('legacy positive-only scan can add residents without removing previously known holdings', () => {
  const snapshot = {nativeSol:false, mints:[mint]};
  const history = [{key:'solana',status:'present'},{key:mint,status:'present'}];
  const map = projectParkSnapshot(snapshot,history);
  assert.ok(map.nativeSol); assert.deepEqual(map.mints,[mint]);
});
test('habitat history has a Home route for Android Back', () => {
  assert.deepEqual(parseRoute('#/home/history'),{name:'home',biome:null,history:true});
});

test('a carried stake and a second ambiguous account reconcile independently', () => {
  const raw = {...observed, mints:[skr], carriedMints:[skr], zeroMints:[], unverifiedMints:[mint]};
  assert.deepEqual(projectParkSnapshot(raw,[{key:mint,status:'present'}]).mints,[mint]);
});
