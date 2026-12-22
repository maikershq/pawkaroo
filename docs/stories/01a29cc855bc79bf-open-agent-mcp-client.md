---
date: 2026-12-22
type: success
status: validated
related_specs:
  - ../specs/01a29cc855bc79bf-open-agent-mcp-client.md
evidence_links:
  - ../specs/01a29cc855bc79bf-open-agent-mcp-client.md
  - ../../apps/proxy/test/mcp.test.mjs
  - ../../scripts/pawkaroo-mcp.mjs
---

# Public MCP client matches live Open Agent Gateway

## Context

`https://app.pawkaroo.com/agent-skill.md` documented `node scripts/pawkaroo-mcp.mjs` for connecting Claude, Cursor, OpenClaw, Maiclaw, and custom agents to Pawkaroo's Open Agent Gateway (`pawkaroo-open-agent-v1`), while the public `maikershq/pawkaroo` repository did not yet include that script or discovery docs.

## Bet

Publishing the zero-dependency Node 22 stdio MCP bridge (`scripts/pawkaroo-mcp.mjs` + `scripts/lib/pawkaroo-mcp-tools.mjs`) and matching `apps/web/llms.txt` / `apps/web/agent-skill.md` in `maikershq/pawkaroo` lets any builder verify and run the exact MCP setup referenced by live `/agent-skill.md` and build stories without touching private operational code.

## Evidence

- `scripts/pawkaroo-mcp.mjs` (262 LOC) and `scripts/lib/pawkaroo-mcp-tools.mjs` (174 LOC) run with zero external npm dependencies beyond Node 22 built-ins and `packages/core/src/tx.js`.
- `apps/proxy/test/mcp.test.mjs` verified all 14 MCP tools, JSON-RPC 2.0 `initialize`/`ping`/`tools/list`/`tools/call`, Ed25519 signature verification over `pawkaroo:agent-auth:v1`, Bearer token caching, read-path isolation from auth, and `isError` propagation.
- PlantUML diagram `docs/specs/diagrams/01a29cc855bc79bf/mcp-gateway-flow.svg` rendered cleanly with zero deprecation warnings.
- Full `npm test` and `npm run brand:audit` pass on `maikershq/pawkaroo`.

## Reusable pattern

Keep agent client bridges zero-dependency and strictly separated from private deployment infrastructure so they can ship directly in the public repository alongside live `/llms.txt` and `/agent-skill.md`.

## Limits

The MCP bridge targets a running Open Agent Gateway (default `https://app.pawkaroo.com`); running against a local server requires a proxy implementing `/api/agent/*`.

## Follow-up

Keep `scripts/lib/pawkaroo-mcp-tools.mjs` and `apps/web/llms.txt` synchronized whenever new endpoints are added to `pawkaroo-open-agent-v1`.
