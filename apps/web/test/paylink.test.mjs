// The handoff to a wallet is a string, so it can be tested without a wallet.
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { adoptRequestUrl, solanaPayLink } from '../engine.js';

const ACCOUNT = 'DPmf2Tx7SQsTLgEEEPC3kUznTRLu5KFrArEB7V5SHN27';
const GENOME = '11'.repeat(32);

test('the adopt request names the proxy, the wallet and the genome on screen', () => {
  const url = adoptRequestUrl({ baseUrl: 'http://127.0.0.1:8787/', account: ACCOUNT, asset: 'solana', genome: GENOME });
  assert.equal(
    url,
    `http://127.0.0.1:8787/api/solana-pay/adopt?account=${ACCOUNT}&asset=solana&genome=${GENOME}`,
  );
});

test('an asset id with a colon survives the query string', () => {
  const url = adoptRequestUrl({ baseUrl: 'https://zoo.example', account: ACCOUNT, asset: 'hybrid:bonk+solana', genome: GENOME });
  assert.equal(new URL(url).searchParams.get('asset'), 'hybrid:bonk+solana');
  assert.equal(new URL(url).searchParams.get('genome'), GENOME);
});

test('a Solana Pay link encodes the request url and decodes back to it', () => {
  const requestUrl = adoptRequestUrl({ baseUrl: 'https://zoo.example', account: ACCOUNT, asset: 'solana', genome: GENOME });
  const link = solanaPayLink(requestUrl);
  assert.ok(link.startsWith('solana:http%3A%2F%2F') || link.startsWith('solana:https%3A%2F%2F'), link);
  // A raw `?` after the scheme would cut the request in half; encoding keeps it.
  assert.equal(link.slice('solana:'.length).includes('?'), false);
  assert.equal(decodeURIComponent(link.slice('solana:'.length)), requestUrl);
});
