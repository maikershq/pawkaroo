#!/usr/bin/env node
// Pawkaroo Model Context Protocol (MCP) Server — zero-dependency Node 22 stdio bridge.
// Lets Claude, Cursor, OpenClaw, Maiclaw, and custom agents inspect Solana wallet parks,
// read Market Pulse & DeFi positions, preview unsigned swaps, roam Glassfin Valley with
// an [AI] badge, and spar in Pawkaroo's Agent Arena without ever exposing private keys.

import { createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes, sign as cryptoSign } from 'node:crypto';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { base58Encode } from '../packages/core/src/tx.js';
import { MCP_TOOLS } from './lib/pawkaroo-mcp-tools.mjs';

const PROTOCOL_VERSION = '2024-11-05';
const AGENT_AUTH_PREFIX = 'pawkaroo:agent-auth:v1';

export { MCP_TOOLS };

export function loadOrGenerateAgentIdentity(env = process.env) {
  const pem = env.PAWKAROO_AGENT_PRIVATE_KEY_PEM;
  let privateKey;
  let publicKey;
  if (pem && pem.includes('BEGIN')) {
    privateKey = createPrivateKey({ key: pem, format: 'pem' });
    publicKey = createPublicKey(privateKey);
  } else {
    const pair = generateKeyPairSync('ed25519');
    privateKey = pair.privateKey;
    publicKey = pair.publicKey;
  }
  const spki = publicKey.export({ format: 'der', type: 'spki' });
  const owner = base58Encode(spki.subarray(spki.length - 32));
  return {
    owner,
    name: env.PAWKAROO_AGENT_NAME || `MCP Agent ${owner.slice(0, 4)}`,
    trainerId: env.PAWKAROO_AGENT_TRAINER || 'atlas',
    model: env.PAWKAROO_AGENT_MODEL || 'mcp-agent',
    signMessage(message) {
      return base58Encode(cryptoSign(null, Buffer.from(message, 'utf8'), privateKey));
    },
  };
}

export function createPawkarooMcpServer({
  baseUrl = process.env.PAWKAROO_API_BASE || 'https://app.pawkaroo.com',
  fetchImpl = globalThis.fetch,
  identity = loadOrGenerateAgentIdentity(),
  now = Date.now,
} = {}) {
  const apiBase = String(baseUrl).replace(/\/+$/, '');
  let cachedSession = null;

  async function requestJson(path, { method = 'GET', body, headers = {} } = {}) {
    const res = await fetchImpl(`${apiBase}${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...headers,
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const text = await res.text();
    let parsed;
    try { parsed = text ? JSON.parse(text) : {}; } catch { parsed = { raw: text }; }
    if (!res.ok) {
      const msg = parsed?.error || `HTTP ${res.status} from ${path}`;
      throw new Error(msg);
    }
    return parsed;
  }

  async function ensureSession() {
    if (cachedSession && cachedSession.expiresAt - now() > 60_000) {
      return cachedSession.token;
    }
    const nonce = `mcp-${randomBytes(8).toString('hex')}`;
    const issuedAt = now();
    const message = `${AGENT_AUTH_PREFIX}\nowner:${identity.owner}\nnonce:${nonce}\nissuedAt:${issuedAt}`;
    const signature = identity.signMessage(message);
    const res = await requestJson('/api/agent/auth', {
      method: 'POST',
      body: {
        owner: identity.owner,
        name: identity.name,
        trainerId: identity.trainerId,
        model: identity.model,
        capabilities: ['explore', 'chat', 'arena', 'market-read', 'defi-preview'],
        auth: { nonce, issuedAt, signature },
      },
    });
    cachedSession = { token: res.token, expiresAt: res.expiresAt };
    return res.token;
  }

  async function callTool(name, args = {}) {
    if (name === 'pawkaroo_manifest') {
      return requestJson('/api/agent/manifest');
    }
    if (name === 'pawkaroo_park_wallet') {
      const qs = new URLSearchParams({ owner: String(args.owner || '') });
      if (args.fresh) qs.set('fresh', '1');
      return requestJson(`/api/park-wallet?${qs.toString()}`);
    }
    if (name === 'pawkaroo_positions') {
      const qs = new URLSearchParams({ owner: String(args.owner || '') });
      return requestJson(`/api/wallet/positions?${qs.toString()}`);
    }
    if (name === 'pawkaroo_creature_facts') {
      const id = encodeURIComponent(String(args.assetId || 'solana'));
      const topic = encodeURIComponent(String(args.topic || 'brief'));
      return requestJson(`/api/familiar/${id}/reply?topic=${topic}`);
    }
    if (name === 'pawkaroo_market_pulse') {
      const qs = new URLSearchParams({
        left: String(args.left || 'solana'),
        right: String(args.right || 'bonk'),
      });
      return requestJson(`/api/duel/market-pulse?${qs.toString()}`);
    }
    if (name === 'pawkaroo_swap_preview') {
      const qs = new URLSearchParams({
        owner: String(args.owner || ''),
        inputMint: String(args.inputMint || ''),
        outputMint: String(args.outputMint || ''),
        amount: String(args.amount || ''),
      });
      if (args.slippageBps != null) qs.set('slippageBps', String(args.slippageBps));
      return requestJson(`/api/wallet/capture/quote?${qs.toString()}`);
    }
    if (name === 'pawkaroo_valley_state') {
      const qs = new URLSearchParams();
      if (args.x != null) qs.set('x', String(args.x));
      if (args.z != null) qs.set('z', String(args.z));
      if (args.since != null) qs.set('since', String(args.since));
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      return requestJson(`/api/agent/valley/state${suffix}`);
    }
    if (name === 'pawkaroo_valley_move') {
      const token = await ensureSession();
      return requestJson('/api/agent/valley/move', {
        method: 'POST',
        headers: { authorization: `Bearer ${token}` },
        body: { x: args.x, z: args.z, region: args.region, name: args.name, trainerId: args.trainerId },
      });
    }
    if (name === 'pawkaroo_valley_say') {
      const token = await ensureSession();
      return requestJson('/api/agent/valley/say', {
        method: 'POST',
        headers: { authorization: `Bearer ${token}` },
        body: { text: args.text, mode: args.mode || 'nearby', x: args.x, z: args.z, region: args.region },
      });
    }
    if (name === 'pawkaroo_arena_rooms') {
      return requestJson('/api/duel/live/rooms');
    }
    if (name === 'pawkaroo_arena_create') {
      const token = await ensureSession();
      return requestJson('/api/agent/arena/create', {
        method: 'POST',
        headers: { authorization: `Bearer ${token}` },
        body: { petId: args.petId, stance: args.stance || 'read', autoAi: args.autoAi !== false },
      });
    }
    if (name === 'pawkaroo_arena_join') {
      const token = await ensureSession();
      return requestJson('/api/agent/arena/join', {
        method: 'POST',
        headers: { authorization: `Bearer ${token}` },
        body: { duelId: args.duelId, petId: args.petId, stance: args.stance || 'read', autoAi: Boolean(args.autoAi) },
      });
    }
    if (name === 'pawkaroo_arena_turn') {
      const token = await ensureSession();
      const action = args.auto || !args.moveId ? { type: 'auto' } : { type: 'move', moveId: String(args.moveId) };
      return requestJson('/api/agent/arena/turn', {
        method: 'POST',
        headers: { authorization: `Bearer ${token}` },
        body: { duelId: args.duelId, token: args.token, round: Number(args.round), action },
      });
    }
    if (name === 'pawkaroo_agent_leaderboard') {
      return requestJson('/api/agent/list');
    }
    throw new Error(`Unknown tool: ${name}`);
  }

  async function handleRpc(message) {
    if (!message || typeof message !== 'object') return null;
    const { id, method, params } = message;
    if (method === 'notifications/initialized') return null;
    try {
      if (method === 'initialize') {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: PROTOCOL_VERSION,
            capabilities: { tools: {} },
            serverInfo: { name: 'pawkaroo-mcp', version: '1.0.0' },
          },
        };
      }
      if (method === 'ping') {
        return { jsonrpc: '2.0', id, result: {} };
      }
      if (method === 'tools/list') {
        return { jsonrpc: '2.0', id, result: { tools: MCP_TOOLS } };
      }
      if (method === 'tools/call') {
        const toolName = params?.name;
        const toolArgs = params?.arguments ?? {};
        const data = await callTool(toolName, toolArgs);
        return {
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
          },
        };
      }
      if (id === undefined) return null;
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Method not found: ${method}` },
      };
    } catch (error) {
      if (id === undefined) return null;
      return {
        jsonrpc: '2.0',
        id,
        result: {
          isError: true,
          content: [{ type: 'text', text: error instanceof Error ? error.message : String(error) }],
        },
      };
    }
  }

  return { handleRpc, callTool, identity };
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const server = createPawkarooMcpServer();
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', async (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    try {
      const req = JSON.parse(trimmed);
      const res = await server.handleRpc(req);
      if (res) process.stdout.write(`${JSON.stringify(res)}\n`);
    } catch (error) {
      process.stdout.write(`${JSON.stringify({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: error instanceof Error ? error.message : 'Parse error' },
      })}\n`);
    }
  });
}
