import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCharacterQueue } from '../baked/character-queue.js';

function setup() {
  const calls = [];
  const worker = { postMessage(sheet) { calls.push(sheet); }, terminate() { this.stopped = true; } };
  const writes = [];
  const queue = createCharacterQueue(() => worker, (sheet, payload) => writes.push([sheet, payload]));
  return { calls, writes, worker, queue };
}

test('reuses queued work by sheet identity and prioritises the selected sheet over speculation', async () => {
  const { calls, writes, worker, queue } = setup();
  const a = { id: 'a' }, b = { id: 'b' }, revised = { id: 'b' };
  const results = [queue.prepare(a), queue.prepare(b), queue.prepare(a), queue.prepare(revised, true)];
  assert.deepEqual(calls, [a]);
  worker.onmessage({ data: 1 });
  assert.equal(calls[1], revised);
  worker.onmessage({ data: 2 });
  worker.onmessage({ data: 3 });
  await Promise.all(results);
  assert.deepEqual(writes, [[a, 1], [revised, 2], [b, 3]]);
  queue.clear();
  assert.ok(worker.stopped);
});

test('unsupported or broken workers release every waiting visit to the synchronous renderer', async () => {
  const { worker, queue, writes } = setup();
  const a = queue.prepare({ id: 'a' });
  const b = queue.prepare({ id: 'b' });
  worker.onerror({ preventDefault() {} });
  await Promise.all([a, b]);
  assert.deepEqual(writes, []);
  assert.ok(worker.stopped);
  const unsupported = createCharacterQueue(() => { throw Error('unavailable'); }, assert.fail);
  await unsupported.prepare({ id: 'a' });
});

test('cancelling while a worker finishes prevents stale results crossing into a new visit', async () => {
  const { worker, queue, writes } = setup();
  const old = queue.prepare({ id: 'a' });
  const delayed = worker.onmessage;
  queue.clear();
  await old;
  delayed({ data: 1 });
  assert.deepEqual(writes, []);
});
