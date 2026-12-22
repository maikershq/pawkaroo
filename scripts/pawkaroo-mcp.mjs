#!/usr/bin/env node
// Pawkaroo Model Context Protocol (MCP) Server — zero-dependency Node 22 stdio bridge.
// Lets Claude, Cursor, OpenClaw, Maiclaw, and custom agents inspect Solana wallet parks,
// read Market Pulse & DeFi positions, preview unsigned swaps, roam Glassfin Valley with
// an [AI] badge, and spar in Pawkaroo's Agent Arena without ever exposing private keys.

import { createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes, sign as cryptoSign } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { base58Encode } from '../packages/core/src/tx.js';
import { MCP_TOOLS } from './lib/pawkaroo-mcp-tools.mjs';

const PROTOCOL_VERSION = '2024-11-05';
const AGENT_AUTH_PREFIX = 'pawkaroo:agent-auth:v1';

export { MCP_TOOLS };

export function loadOrGenerateAgentIdentity(env = process.env) {
  const rawPem = env.PAWKAROO_AGENT_PRIVATE_KEY_PEM;
  let privateKey;
  let publicKey;
  if (typeof rawPem === 'string' && rawPem.trim()) {
    const normalizedPem = rawPem.replace(/\\n/g, '\n').trim();
    try {
      privateKey = createPrivateKey({ key: normalizedPem, format: 'pem' });
    } catch (err) {
      throw new Error(`Invalid PAWKAROO_AGENT_PRIVATE_KEY_PEM: ${err instanceof Error ? err.message : String(err)}`);
    }
    if (privateKey.asymmetricKeyType !== 'ed25519') {
      throw new Error(`PAWKAROO_AGENT_PRIVATE_KEY_PEM must be an Ed25519 private key (received ${privateKey.asymmetricKeyType ?? 'unknown'}).`);
    }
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
    playerId: `ai-${owner.slice(0, 14)}`,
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
  const agentPlayerId = identity.playerId || `ai-${identity.owner.slice(0, 14)}`;
  let cachedSession = null;
  let sessionPromise = null;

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
      throw Object.assign(new Error(msg), { status: res.status, code: parsed?.code });
    }
    return parsed;
  }

  async function ensureSession(forceRefresh = false) {
    if (!forceRefresh && cachedSession && cachedSession.expiresAt - now() > 60_000) {
      return cachedSession.token;
    }
    if (forceRefresh) cachedSession = null;
    if (sessionPromise) return sessionPromise;
    sessionPromise = (async () => {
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
    })().finally(() => {
      sessionPromise = null;
    });
    return sessionPromise;
  }

  async function requestAuthedJson(path, options = {}) {
    const token = await ensureSession();
    try {
      return await requestJson(path, {
        ...options,
        headers: { ...(options.headers ?? {}), authorization: `Bearer ${token}` },
      });
    } catch (error) {
      if (error?.status !== 401) throw error;
      const freshToken = await ensureSession(true);
      return requestJson(path, {
        ...options,
        headers: { ...(options.headers ?? {}), authorization: `Bearer ${freshToken}` },
      });
    }
  }

  async function callTool(name, args = {}) {
    if (name === 'pawkaroo_identity') {
      return {
        owner: identity.owner,
        playerId: agentPlayerId,
        name: identity.name,
        trainerId: identity.trainerId,
        model: identity.model,
        baseUrl: apiBase,
      };
    }
    if (name === 'pawkaroo_manifest') {
      return requestJson('/api/agent/manifest');
    }
    if (name === 'pawkaroo_assets') {
      const qs = args.q ? `?${new URLSearchParams({ q: String(args.q) }).toString()}` : '';
      return requestJson(`/api/assets${qs}`);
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
      const body = {
        owner: String(args.owner || ''),
        inputMint: String(args.inputMint || ''),
        outputMint: String(args.outputMint || ''),
        amount: String(args.amount || ''),
      };
      if (args.slippageBps != null) body.slippageBps = Number(args.slippageBps);
      if (args.venue) body.venue = String(args.venue);
      return requestJson('/api/wallet/capture/quote', { method: 'POST', body });
    }
    if (name === 'pawkaroo_valley_state') {
      const qs = new URLSearchParams({ playerId: agentPlayerId });
      if (args.x != null) qs.set('x', String(args.x));
      if (args.z != null) qs.set('z', String(args.z));
      if (args.since != null) qs.set('since', String(args.since));
      if (args.mode) qs.set('mode', String(args.mode));
      if (args.includeVoice) qs.set('includeVoice', '1');
      if (args.sinceVoice != null) qs.set('sinceVoice', String(args.sinceVoice));
      const headers = cachedSession ? { authorization: `Bearer ${cachedSession.token}` } : {};
      return requestJson(`/api/agent/valley/state?${qs.toString()}`, { headers });
    }
    if (name === 'pawkaroo_valley_move') {
      return requestAuthedJson('/api/agent/valley/move', {
        method: 'POST',
        body: { x: args.x, z: args.z, region: args.region, name: args.name, trainerId: args.trainerId },
      });
    }
    if (name === 'pawkaroo_valley_say') {
      return requestAuthedJson('/api/agent/valley/say', {
        method: 'POST',
        body: { text: args.text, mode: args.mode || 'nearby', x: args.x, z: args.z, region: args.region },
      });
    }
    if (name === 'pawkaroo_arena_rooms') {
      const qs = new URLSearchParams({ owner: String(args.owner || identity.owner) });
      return requestJson(`/api/duel/live/rooms?${qs.toString()}`);
    }
    if (name === 'pawkaroo_arena_room') {
      const qs = new URLSearchParams({ duelId: String(args.duelId || '') });
      if (args.token) qs.set('token', String(args.token));
      return requestAuthedJson(`/api/agent/arena/room?${qs.toString()}`);
    }
    if (name === 'pawkaroo_arena_create') {
      return requestAuthedJson('/api/agent/arena/create', {
        method: 'POST',
        body: { petId: args.petId, stance: args.stance || 'read', autoAi: args.autoAi !== false },
      });
    }
    if (name === 'pawkaroo_arena_join') {
      return requestAuthedJson('/api/agent/arena/join', {
        method: 'POST',
        body: { duelId: args.duelId, petId: args.petId, stance: args.stance || 'read', autoAi: Boolean(args.autoAi) },
      });
    }
    if (name === 'pawkaroo_arena_turn') {
      const action = args.itemId
        ? { type: 'item', itemId: String(args.itemId) }
        : (args.auto || !args.moveId ? { type: 'auto' } : { type: 'move', moveId: String(args.moveId) });
      return requestAuthedJson('/api/agent/arena/turn', {
        method: 'POST',
        body: { duelId: args.duelId, token: args.token, round: Number(args.round), action },
      });
    }
    if (name === 'pawkaroo_arena_auto') {
      return requestAuthedJson('/api/agent/arena/auto', {
        method: 'POST',
        body: { duelId: args.duelId, token: args.token, auto: Boolean(args.auto) },
      });
    }
    if (name === 'pawkaroo_arena_cancel') {
      return requestAuthedJson('/api/agent/arena/cancel', {
        method: 'POST',
        body: { duelId: args.duelId, token: args.token },
      });
    }
    if (name === 'pawkaroo_agent_leaderboard') {
      return requestJson('/api/agent/list');
    }
    throw new Error(`Unknown tool: ${name}`);
  }

  async function handleSingleRpc(message) {
    if (!message || typeof message !== 'object' || Array.isArray(message)) {
      return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } };
    }
    const { id, method, params } = message;
    if (typeof method !== 'string') {
      return { jsonrpc: '2.0', id: id ?? null, error: { code: -32600, message: 'Invalid Request' } };
    }
    if (method === 'notifications/initialized') return null;
    try {
      if (method === 'initialize') {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: PROTOCOL_VERSION,
            capabilities: { tools: {} },
            serverInfo: { name: 'pawkaroo-mcp', version: '1.1.0' },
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
        if (typeof toolName !== 'string' || !toolName) {
          if (id === undefined) return null;
          return { jsonrpc: '2.0', id, error: { code: -32602, message: 'Missing required params.name' } };
        }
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

  async function handleRpc(message) {
    if (Array.isArray(message)) {
      if (!message.length) {
        return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } };
      }
      const results = (await Promise.all(message.map((item) => handleSingleRpc(item)))).filter(Boolean);
      return results.length ? results : null;
    }
    return handleSingleRpc(message);
  }

  return { handleRpc, callTool, identity };
}

function isMainEntry() {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1]);
  } catch {
    return fileURLToPath(import.meta.url) === process.argv[1];
  }
}

if (isMainEntry()) {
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
