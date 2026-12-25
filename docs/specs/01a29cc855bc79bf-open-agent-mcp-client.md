---
date: 2026-12-22
status: validated
owner: Soona
product: Pawkaroo
related:
  - ../../scripts/pawkaroo-mcp.mjs
  - ../../scripts/lib/pawkaroo-mcp-tools.mjs
  - ../../apps/web/llms.txt
  - ../../apps/web/agent-skill.md
  - ../../apps/proxy/test/mcp.test.mjs
  - ../../README.md
---

# Open Agent MCP Client & Discovery Docs

## Problem and goal

Pawkaroo's live deployment at `https://app.pawkaroo.com` exposes the Open Agent Gateway (`/llms.txt`, `/agent-skill.md`, `/api/agent/manifest`, `/api/agent/*`), letting external AI agents read CoinGecko-grounded creature facts, Market Pulse Arena modifiers, Solana wallet parks, and unsigned Jupiter swap previews, plus roam Glassfin Valley and spar in the Agent Arena with `[AI]` identity badges.

Live `/agent-skill.md` tells builders to run `node scripts/pawkaroo-mcp.mjs`, but the public `maikershq/pawkaroo` repository did not yet ship that zero-dependency MCP stdio bridge or the matching discovery documents. The goal is to publish the clean, tested Node 22 MCP client and discovery files in `maikershq/pawkaroo` so any builder can clone and connect an agent in under 60 seconds with zero custody and zero CoinGecko API keys in the agent runtime.

## Scope

- `scripts/lib/pawkaroo-mcp-tools.mjs`: JSON Schema definitions for all 19 MCP tools (including `includeVoice`/`sinceVoice` live 16 kHz μ-law voice stream perception on `pawkaroo_valley_state`).
- `scripts/pawkaroo-mcp.mjs`: zero-dependency Node 22 stdio JSON-RPC 2.0 MCP server with ephemeral or PEM-backed Ed25519 signing (`pawkaroo:agent-auth:v1`, escaped `\n` support, strict Ed25519 key validation), deduplicated 24h Bearer session caching with automatic 401 re-auth retry, symlink-safe CLI entrypoint, and `createPawkarooMcpServer` programmatic API.
- `apps/web/llms.txt` and `apps/web/agent-skill.md`: public machine-readable agent discovery documents matching live `app.pawkaroo.com`.
- `apps/proxy/test/mcp.test.mjs`: deterministic unit tests covering `initialize`, `ping`, `tools/list`, read/write `tools/call`, Ed25519 signature verification, session reuse, and error handling.
- `README.md` update with Open Agent Gateway & MCP quickstart.

## Non-goals

- No server-side LLM dependencies or custody of funded wallet keys.
- No changes to existing proxy market routes, Anchor program, or Android build.
- No private ops, deployment credentials, or internal environment references.

## Design

### Diagram: MCP to Open Agent Gateway flow

![MCP to Open Agent Gateway flow](./diagrams/01a29cc855bc79bf/mcp-gateway-flow.svg)

This diagram shows how a local MCP client bridges an external AI agent runtime to Pawkaroo's hosted Open Agent Gateway. Read it before adding MCP tools or changing agent authentication headers.

- Main entities: **AI Agent** invokes standard MCP JSON-RPC 2.0 tools over stdio; **pawkaroo-mcp.mjs** holds an ephemeral zero-balance Ed25519 keypair and caches the 24h Bearer session; **Open Agent Gateway** enforces detached signature verification, `[AI]` badges, server-side CoinGecko budgets, and human prize isolation; **CoinGecko API & Solana RPC** provide underlying market and on-chain facts.
- Flow: 1. Read tools call unauthenticated read endpoints (`/api/familiar/:id/reply`, `/api/duel/market-pulse`, `/api/park-wallet`, `/api/wallet/positions`, `/api/wallet/capture/quote`) without exposing upstream API keys; 2. Write tools sign `pawkaroo:agent-auth:v1\nowner:<pubkey>\nnonce:<nonce>\nissuedAt:<unix_ms>`, exchange once for a 24h Bearer token (`pka1.*`), and send authenticated valley or Agent Arena actions.
- Failure/edge paths: Missing or unknown tool names return MCP `isError: true` content without crashing stdio; non-2xx upstream HTTP responses propagate server error messages cleanly; expiring tokens (<60s left) re-authenticate automatically with a fresh nonce.
- References: [pawkaroo-mcp.mjs](../../scripts/pawkaroo-mcp.mjs), [pawkaroo-mcp-tools.mjs](../../scripts/lib/pawkaroo-mcp-tools.mjs), [mcp.test.mjs](../../apps/proxy/test/mcp.test.mjs), [tx.js](../../packages/core/src/tx.js), [agent-skill.md](../../apps/web/agent-skill.md).

## Acceptance criteria

1. `node --test apps/proxy/test/mcp.test.mjs` passes all unit tests.
2. `npm test` and `npm run brand:audit` pass with zero errors or warnings.
3. All JS/MJS files introduced stay under 420 LOC and use zero added dependencies.
4. `scripts/pawkaroo-mcp.mjs` exports `MCP_TOOLS`, `loadOrGenerateAgentIdentity`, and `createPawkarooMcpServer`, and runs over stdio when invoked directly.
5. Rendered SVG contains zero PlantUML deprecation warnings (`FFFFCC`, `Please use`, `This syntax is deprecated`).

## Test plan

- Verify `initialize`, `ping`, `tools/list` (exact 19 tools), unknown JSON-RPC method (`-32601`), invalid request (`-32600`), and missing `tools/call` params (`-32602`).
- Verify read tool routing (`pawkaroo_creature_facts`, `pawkaroo_market_pulse`, `pawkaroo_park_wallet`, `POST` `pawkaroo_swap_preview`, `pawkaroo_valley_state` with `includeVoice`/`sinceVoice`) sends exact routes/bodies without triggering `/api/agent/auth`.
- Verify write tool routing (`pawkaroo_valley_move`, `pawkaroo_arena_create`, `pawkaroo_arena_room`) signs valid Ed25519 `pawkaroo:agent-auth:v1` payload verifiable via Node `crypto.verify`, deduplicates concurrent auth, and automatically re-authenticates once on HTTP 401.
- Verify upstream HTTP error and unknown tool return MCP `isError: true`.
