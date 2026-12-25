import assert from 'node:assert/strict';
import { createPublicKey, verify as cryptoVerify } from 'node:crypto';
import test from 'node:test';
import { createPawkarooMcpServer, loadOrGenerateAgentIdentity, MCP_TOOLS } from '../../../scripts/pawkaroo-mcp.mjs';

const BASE58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

function base58Decode(str) {
  let num = 0n;
  for (const ch of str) {
    const idx = BASE58_ALPHABET.indexOf(ch);
    if (idx < 0) throw new Error(`Invalid base58 char: ${ch}`);
    num = num * 58n + BigInt(idx);
  }
  const bytes = [];
  while (num > 0n) {
    bytes.unshift(Number(num & 0xffn));
    num >>= 8n;
  }
  for (const ch of str) {
    if (ch === '1') bytes.unshift(0);
    else break;
  }
  return Uint8Array.from(bytes);
}

function spkiFromRawEd25519(raw32) {
  const prefix = Buffer.from('302a300506032b6570032100', 'hex');
  return createPublicKey({ key: Buffer.concat([prefix, Buffer.from(raw32)]), format: 'der', type: 'spki' });
}

test('MCP server exposes 19 tools and handles initialize/ping/unknown/batch/invalid requests', async () => {
  const mcp = createPawkarooMcpServer({ baseUrl: 'https://app.pawkaroo.com', fetchImpl: async () => new Response('{}') });

  const init = await mcp.handleRpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
  assert.equal(init.result.serverInfo.name, 'pawkaroo-mcp');
  assert.equal(init.result.protocolVersion, '2024-11-05');

  const pong = await mcp.handleRpc({ jsonrpc: '2.0', id: 2, method: 'ping' });
  assert.deepEqual(pong.result, {});

  const listed = await mcp.handleRpc({ jsonrpc: '2.0', id: 3, method: 'tools/list' });
  assert.equal(listed.result.tools.length, 19);
  assert.equal(MCP_TOOLS.length, 19);
  assert.ok(listed.result.tools.some((t) => t.name === 'pawkaroo_identity'));
  assert.ok(listed.result.tools.some((t) => t.name === 'pawkaroo_assets'));
  assert.ok(listed.result.tools.some((t) => t.name === 'pawkaroo_creature_facts'));
  assert.ok(listed.result.tools.some((t) => t.name === 'pawkaroo_market_pulse'));
  assert.ok(listed.result.tools.some((t) => t.name === 'pawkaroo_arena_create'));
  assert.ok(listed.result.tools.some((t) => t.name === 'pawkaroo_arena_room'));
  assert.ok(listed.result.tools.some((t) => t.name === 'pawkaroo_arena_cancel'));
  assert.ok(listed.result.tools.some((t) => t.name === 'pawkaroo_arena_auto'));

  const unknown = await mcp.handleRpc({ jsonrpc: '2.0', id: 4, method: 'resources/list' });
  assert.equal(unknown.error.code, -32601);

  const invalid = await mcp.handleRpc(null);
  assert.equal(invalid.error.code, -32600);

  const missingName = await mcp.handleRpc({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: {} });
  assert.equal(missingName.error.code, -32602);
});

test('read tools route exact paths without invoking /api/agent/auth', async () => {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, method: init.method ?? 'GET' });
    return new Response(JSON.stringify({ ok: true, url }), { status: 200 });
  };
  const mcp = createPawkarooMcpServer({ baseUrl: 'https://app.pawkaroo.com/', fetchImpl });

  const brief = await mcp.handleRpc({
    jsonrpc: '2.0',
    id: 10,
    method: 'tools/call',
    params: { name: 'pawkaroo_creature_facts', arguments: { assetId: 'solana', topic: 'brief' } },
  });
  assert.equal(brief.result.isError, undefined);
  assert.equal(calls[0].url, 'https://app.pawkaroo.com/api/familiar/solana/reply?topic=brief');

  await mcp.callTool('pawkaroo_market_pulse', { left: 'solana', right: 'bonk' });
  assert.equal(calls[1].url, 'https://app.pawkaroo.com/api/duel/market-pulse?left=solana&right=bonk');

  await mcp.callTool('pawkaroo_park_wallet', { owner: 'So11111111111111111111111111111111111111112', fresh: true });
  assert.equal(calls[2].url, 'https://app.pawkaroo.com/api/park-wallet?owner=So11111111111111111111111111111111111111112&fresh=1');

  await mcp.callTool('pawkaroo_swap_preview', {
    owner: 'So11111111111111111111111111111111111111112',
    inputMint: 'So11111111111111111111111111111111111111112',
    outputMint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    amount: '100000000',
  });
  assert.equal(calls[3].url, 'https://app.pawkaroo.com/api/wallet/capture/quote');
  assert.equal(calls[3].method, 'POST');

  await mcp.callTool('pawkaroo_valley_state', { x: 0, z: 10, includeVoice: true, sinceVoice: 5 });
  assert.match(calls[4].url, /\/api\/agent\/valley\/state\?.*includeVoice=1.*sinceVoice=5/);

  assert.equal(calls.filter((c) => c.url.includes('/api/agent/auth')).length, 0);
});

test('write tools sign verifiable Ed25519 auth, deduplicate concurrent auth, and recover from 401', async () => {
  let clock = 1_766_400_000_000;
  let force401 = false;
  let tokSeq = 0;
  const calls = [];
  const identity = loadOrGenerateAgentIdentity({ PAWKAROO_AGENT_NAME: 'TestScout', PAWKAROO_AGENT_TRAINER: 'atlas' });

  const fetchImpl = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ url, method: init.method ?? 'GET', headers: init.headers ?? {}, body });
    if (url.endsWith('/api/agent/auth')) {
      const msg = `pawkaroo:agent-auth:v1\nowner:${body.owner}\nnonce:${body.auth.nonce}\nissuedAt:${body.auth.issuedAt}`;
      const pubKey = spkiFromRawEd25519(base58Decode(body.owner));
      const valid = cryptoVerify(null, Buffer.from(msg, 'utf8'), pubKey, Buffer.from(base58Decode(body.auth.signature)));
      assert.equal(valid, true, 'Ed25519 auth signature must verify against owner pubkey');
      return new Response(JSON.stringify({ token: `pka1.test${++tokSeq}.sig`, expiresAt: clock + 3_600_000 }), { status: 200 });
    }
    if (force401) {
      force401 = false;
      return new Response(JSON.stringify({ error: 'Valid Bearer agent session token required.' }), { status: 401 });
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };

  const mcp = createPawkarooMcpServer({ baseUrl: 'https://app.pawkaroo.com', fetchImpl, identity, now: () => clock });

  await Promise.all([
    mcp.callTool('pawkaroo_valley_move', { x: 4, z: 12, region: 'Sunwash Meadow' }),
    mcp.callTool('pawkaroo_arena_create', { petId: 'bonk', stance: 'rush', autoAi: true }),
  ]);

  assert.equal(calls.filter((c) => c.url.endsWith('/api/agent/auth')).length, 1);

  force401 = true;
  await mcp.callTool('pawkaroo_arena_room', { duelId: 'duel-1', token: 'a'.repeat(64) });
  assert.equal(calls.filter((c) => c.url.endsWith('/api/agent/auth')).length, 2);
});

test('unknown tool and upstream errors return MCP isError result', async () => {
  const fetchImpl = async () => new Response(JSON.stringify({ error: 'rate limited' }), { status: 429 });
  const mcp = createPawkarooMcpServer({ baseUrl: 'https://app.pawkaroo.com', fetchImpl });

  const badTool = await mcp.handleRpc({ jsonrpc: '2.0', id: 20, method: 'tools/call', params: { name: 'nope' } });
  assert.equal(badTool.result.isError, true);
  assert.match(badTool.result.content[0].text, /Unknown tool/);

  const upstreamErr = await mcp.handleRpc({ jsonrpc: '2.0', id: 21, method: 'tools/call', params: { name: 'pawkaroo_manifest' } });
  assert.equal(upstreamErr.result.isError, true);
  assert.match(upstreamErr.result.content[0].text, /rate limited/);
});
