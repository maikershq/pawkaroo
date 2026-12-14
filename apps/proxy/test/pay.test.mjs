// The HTTP surface of the Solana Pay transaction requests, with a stub RPC.

import { strict as assert } from 'node:assert';
import { createServer } from 'node:http';
import { after, before, test } from 'node:test';
import { createApp } from '../src/server.mjs';
import { base58Decode } from '../../../packages/core/src/tx.js';

let rpc;
let rpcUrl;
let proxy;
let proxyUrl;

const BLOCKHASH = 'EkSnNWid2cvwEVnVx9aBqawnmiCNiDgp3gUdkDPTKN1N';
const ACCOUNT = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU';
const GENOME = '11'.repeat(32);

before(async () => {
  rpc = createServer((request, response) => {
    const chunks = [];
    request.on('data', (chunk) => chunks.push(chunk));
    request.on('end', () => {
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      response.writeHead(200, { 'content-type': 'application/json' });
      if (body.method === 'getLatestBlockhash') {
        response.end(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { context: { slot: 1 }, value: { blockhash: BLOCKHASH, lastValidBlockHeight: 100 } } }));
        return;
      }
      response.end(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: null }));
    });
  });
  await new Promise((resolve) => rpc.listen(0, '127.0.0.1', resolve));
  rpcUrl = `http://127.0.0.1:${rpc.address().port}`;

  process.env.SOLANA_RPC_URL = rpcUrl;
  delete process.env.ZOO_LIVE;
  delete process.env.COINGECKO_API_KEY;

  proxy = createApp();
  await new Promise((resolve) => proxy.listen(0, '127.0.0.1', resolve));
  proxyUrl = `http://127.0.0.1:${proxy.address().port}`;
});

after(async () => {
  delete process.env.SOLANA_RPC_URL;
  await new Promise((resolve) => proxy.close(resolve));
  await new Promise((resolve) => rpc.close(resolve));
});

test('a GET with an account returns a base64 transaction and a message', async () => {
  const response = await fetch(`${proxyUrl}/api/solana-pay/adopt?account=${ACCOUNT}&asset=solana&genome=${GENOME}`);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.match(body.transaction, /^[A-Za-z0-9+/]+={0,2}$/);
  assert.match(body.message, /Adopt solana/);

  const bytes = Buffer.from(body.transaction, 'base64');
  assert.equal(bytes[0], 1, 'one signature slot, filled by the wallet');
  // The program id is among the account keys.
  assert.ok(bytes.includes(Buffer.from(base58Decode('Ae1yt83QUomgBYHDR8GTrgVbVpZddNGf52zqgNSHqwmz'))), 'the program id is an account');
  assert.equal(bytes.length, 420);
});

test('a POST body carries the account, as the Solana Pay spec has it', async () => {
  const response = await fetch(`${proxyUrl}/api/solana-pay/adopt?asset=bonk&genome=${GENOME}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ account: ACCOUNT }),
  });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.match(body.message, /Adopt bonk/);
});

test('a breeding request builds against the parent derived from the account', async () => {
  const query = new URLSearchParams({
    account: ACCOUNT,
    asset: 'hybrid:bonk+solana',
    genome: '22'.repeat(32),
    lineage: '33'.repeat(32),
    partner: 'bonk',
    partnerGenome: '44'.repeat(32),
  });
  const response = await fetch(`${proxyUrl}/api/solana-pay/breed?${query}`);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.match(body.message, /Breed with bonk/);
  assert.ok(Buffer.from(body.transaction, 'base64').length > 400);
});

test('the genesis tier is opt-in by passing its token account', async () => {
  const open = await (await fetch(`${proxyUrl}/api/solana-pay/adopt?account=${ACCOUNT}&asset=solana&genome=${GENOME}`)).json();
  const tiered = await (await fetch(`${proxyUrl}/api/solana-pay/adopt?account=${ACCOUNT}&asset=solana&genome=${GENOME}&genesis=${ACCOUNT}`)).json();
  assert.notEqual(open.transaction, tiered.transaction);
  assert.equal(Buffer.from(tiered.transaction, 'base64').length > 400, true);
});

test('missing or malformed accounts are refused with a reason', async () => {
  const missing = await fetch(`${proxyUrl}/api/solana-pay/adopt`);
  assert.equal(missing.status, 400);
  assert.match((await missing.json()).error, /account is required/);

  const malformed = await fetch(`${proxyUrl}/api/solana-pay/adopt?account=not-a-key`);
  assert.equal(malformed.status, 400);
  assert.match((await malformed.json()).error, /not base58|not a public key|genome/);
});

test('an unreachable rpc is a bad gateway, not a crash', async () => {
  process.env.SOLANA_RPC_URL = 'http://127.0.0.1:1';
  try {
    const response = await fetch(`${proxyUrl}/api/solana-pay/adopt?account=${ACCOUNT}&asset=solana&genome=${GENOME}`);
    assert.equal(response.status, 502);
  } finally {
    process.env.SOLANA_RPC_URL = rpcUrl;
  }
});

test('the endpoint list advertises the new routes', async () => {
  const meta = await (await fetch(`${proxyUrl}/api/meta`)).json();
  assert.ok(meta.endpoints.includes('/api/solana-pay/adopt'));
  assert.ok(meta.endpoints.includes('/api/solana-pay/breed'));
});
