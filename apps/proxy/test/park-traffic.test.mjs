import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { createParkTraffic } from '../src/park-traffic.mjs';
import { createApp } from '../src/server.mjs';

const NOW = Date.parse('2026-12-12T10:00:00Z');
const sample = { slot: 900, numSlots: 150, samplePeriodSecs: 60 };
const snapshot = { slot: 900, slotMs: 400, baselineSlotMs: 400, sampledAt: NOW };
const history = Array.from({ length: 10 }, (_, i) => ({ ...sample, slot: sample.slot - i - 1 }));
const rpc = (fields = {}) => Response.json({ result: [{ ...sample, ...fields }, ...history] });

test('slot speed compares the newest window to ten earlier windows weighted by duration', async () => {
  const recent = { ...sample, numSlots: 276 };
  const previous = history.map((row, i) => ({ ...row, numSlots: i ? 280 : 135, samplePeriodSecs: i ? 60 : 30 }));
  const read = createParkTraffic({ now: () => NOW, fetchImpl: async () => Response.json({ result: [recent, ...previous] }) });
  assert.deepEqual(await read(), { ...snapshot, slotMs: 60_000 / 276, baselineSlotMs: 570_000 / 2655 });
});

test('one RPC call serves concurrent reads and the following minute', async () => {
  let time = NOW;
  let calls = 0;
  const read = createParkTraffic({
    now: () => time,
    fetchImpl: async () => ++calls === 1 ? rpc() : rpc({ slot: 1041, numSlots: 141 }),
  });
  assert.deepEqual(await Promise.all([read(), read()]), [snapshot, snapshot]);
  time += 59_999;
  assert.deepEqual(await read(), snapshot);
  assert.equal(calls, 1);
  time++;
  assert.deepEqual(await read(), { ...snapshot, slot: 1041, slotMs: 60_000 / 141, sampledAt: time });
  assert.equal(calls, 2);
});

test('invalid samples, RPC errors and malformed responses cannot set a speed', async () => {
  for (const response of [
    Response.json({ result: [sample] }), Response.json({ result: [sample, ...history.slice().reverse()] }),
    rpc({ slot: 0 }), rpc({ slot: 2 ** 53 }), rpc({ numSlots: 0 }), rpc({ numSlots: '150' }),
    rpc({ samplePeriodSecs: -1 }), rpc({ samplePeriodSecs: null }), rpc({ numSlots: 1.5 }),
    Response.json({ result: [] }), Response.json({ result: [sample], error: { code: -1 } }),
    Response.json({ result: [sample] }, { status: 429 }), new Response('bad json'),
  ]) {
    const read = createParkTraffic({ fetchImpl: async () => response });
    assert.equal(await read(), null);
  }
});

test('failed reads back off briefly, then recover with a fresh sample', async () => {
  let time = NOW;
  let calls = 0;
  const read = createParkTraffic({
    now: () => time,
    fetchImpl: async () => {
      if (++calls === 1) throw new Error('RPC offline');
      return rpc();
    },
  });
  assert.equal(await read(), null);
  time += 9_999;
  assert.equal(await read(), null);
  assert.equal(calls, 1);
  time++;
  assert.deepEqual(await read(), { ...snapshot, sampledAt: time });
  assert.equal(calls, 2);
});

test('failures and repeated or older slots cannot extend or revive a stale sample', async () => {
  let time = NOW;
  let response = rpc();
  const read = createParkTraffic({ now: () => time, fetchImpl: async () => response });
  assert.deepEqual(await read(), snapshot);
  time += 60_000;
  response = new Response('', { status: 503 });
  assert.deepEqual(await read(), snapshot);
  time += 10_000;
  response = rpc({ numSlots: 99 });
  assert.deepEqual(await read(), snapshot);
  time = NOW + 149_999;
  response = rpc({ slot: 899 });
  assert.deepEqual(await read(), snapshot);
  time++;
  assert.equal(await read(), null);
  time += 60_000;
  response = rpc();
  assert.equal(await read(), null);
  time += 60_000;
  response = rpc({ slot: 901 });
  assert.deepEqual(await read(), { ...snapshot, slot: 901, sampledAt: time });
});

async function serve(t, fetchImpl) {
  const app = createApp({ parkTraffic: { rpcUrl: 'https://rpc.test', now: () => NOW, fetchImpl } });
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  t.after(() => new Promise((resolve) => app.close(resolve)));
  return `http://127.0.0.1:${app.address().port}/api`;
}

test('park traffic is a mobile-readable GET with a fixed, wallet-independent RPC request', async (t) => {
  const calls = [];
  const base = await serve(t, async (url, options) => {
    calls.push({ url, options });
    return rpc({ numTransactions: 2000 });
  });
  const meta = await (await fetch(`${base}/meta`)).json();
  assert.ok(meta.endpoints.includes('/api/park-traffic'));
  assert.equal((await fetch(`${base}/park-traffic`, { method: 'POST' })).status, 405);
  assert.equal(calls.length, 0);
  const response = await fetch(`${base}/park-traffic?owner=test&rpcUrl=other`, { headers: { origin: 'https://localhost' } });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('access-control-allow-origin'), 'https://localhost');
  assert.deepEqual(await response.json(), snapshot);
  assert.equal(calls.length, 1);
  const [{ url, options }] = calls;
  assert.equal(url, 'https://rpc.test');
  assert.equal(options.method, 'POST');
  assert.ok(options.signal instanceof AbortSignal);
  assert.deepEqual(JSON.parse(options.body), { jsonrpc: '2.0', id: 1, method: 'getRecentPerformanceSamples', params: [11] });
});

test('unavailable traffic returns a generic 503 without upstream details', async (t) => {
  const base = await serve(t, async () => { throw new Error('private upstream details'); });
  const response = await fetch(`${base}/park-traffic`);
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: 'Park traffic unavailable.' });
});
