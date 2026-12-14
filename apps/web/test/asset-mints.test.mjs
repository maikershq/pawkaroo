import test from 'node:test';
import assert from 'node:assert/strict';
import { catalogueIdForMint } from '../collector/asset-mints.js';

const BONK = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const USDT = 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB';
const WRAPPED_SOL = 'So11111111111111111111111111111111111111112';
const WRAPPED_SOL_2022 = '9pan9bMn5HatX4EJdBwg9VgCa7Uz5HL8N1m5D3NdXejP';
const SOLANA_XAUT = 'AymATz4TCL9sWNEEV9Kvyz45CHVhDZ6kUgjTJPzLpU9P';

test('official mints resolve by exact address', () => {
  for (const [mint, id] of [[BONK, 'bonk'], [USDC, 'usd-coin'], [USDT, 'tether'], [WRAPPED_SOL, 'wrapped-solana'], [SOLANA_XAUT, 'tether-gold-tokens']]) {
    assert.equal(catalogueIdForMint(mint), id);
  }
  for (const fake of ['USDC', USDC.toLowerCase(), 'fake']) assert.ok(!catalogueIdForMint(fake));
});

test('Token-2022 wrapped SOL follows exact-mint discovery', () => {
  assert.equal(catalogueIdForMint(WRAPPED_SOL_2022), undefined);
});
