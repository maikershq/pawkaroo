import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, extname, join, normalize } from 'node:path';
import { mapLiveAsset } from '../../../packages/core/src/live.js';
import { serveAndroidDownload } from './android-download.mjs';
import { DEFAULT_PROGRAM_ID, transactionRequest } from './pay.mjs';
import { createCache } from './cache.js';
import { createBoostService } from './boosts.mjs';
import { createCosmeticService } from './cosmetics.mjs';
import { characterMarketAssets, createCharacterMarkets } from './character-markets.mjs';
import { createDiscoveries, fixtureIdForMint } from './discoveries.mjs';
import { createParkTraffic } from './park-traffic.mjs';
import { isDiscoveryMint } from '../../web/collector/discovery.js';
import {
  MOBILE_ORIGIN,
  WALLET_ENDPOINTS,
  createParkWalletReader,
  createRequestBudget,
  createWalletRoutes,
  parkWalletQuery,
} from './wallet-routes.mjs';
import {
  ATTRIBUTION,
  FIXTURE_ATTRIBUTION,
  arenaRoster,
  buildFamiliar,
  buildHybrid,
  replyForFamiliar,
  findFixture,
  listAssets,
} from './store.js';

const here = dirname(fileURLToPath(import.meta.url));
const webRoot = join(here, '..', '..', 'web');
// apps/mobile/capacitor.config.json uses the bundled Android WebView origin.
const MOBILE_READ_API = /^\/api\/(?:meta$|assets$|arena$|boosts$|cosmetics$|character-markets$|park-wallet$|park-traffic$|familiar\/|pet\/)/;
const CHARACTER_MARKETS_PATH = '/api/character-markets';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

const cache = createCache({ ttlMs: 60_000 });

function json(response, status, body, extraHeaders = {}) {
  const payload = JSON.stringify(body);
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload),
    'cache-control': 'no-store',
    ...extraHeaders,
  });
  response.end(payload);
}

function attributionFor(source) {
  return source === 'live' ? ATTRIBUTION : FIXTURE_ATTRIBUTION;
}

/**
 * Live mode is opt-in and never runs in tests: it needs both an explicit
 * ZOO_LIVE=1 and a key, so an accidental network call cannot make a test flaky.
 * The mapping itself lives in the core, where the tests can reach it.
 */
async function maybeLive(asset) {
  if (process.env.ZOO_LIVE !== '1' || !process.env.COINGECKO_API_KEY) return asset;
  const base = process.env.COINGECKO_BASE_URL ?? 'https://pro-api.coingecko.com/api/v3';
  const headers = { 'x-cg-pro-api-key': process.env.COINGECKO_API_KEY };
  const signal = AbortSignal.timeout(6000);
  try {
    const [coinResponse, chartResponse] = await Promise.all([
      fetch(`${base}/coins/${asset.coingeckoId}`, { headers, signal }),
      fetch(`${base}/coins/${asset.coingeckoId}/market_chart?vs_currency=usd&days=30`, { headers, signal }),
    ]);
    if (!coinResponse.ok) return asset;
    const payload = await coinResponse.json();
    const chart = chartResponse.ok ? await chartResponse.json() : null;
    return mapLiveAsset(payload, chart, asset);
  } catch {
    return asset;
  }
}

const mode = () => (process.env.ZOO_LIVE === '1' && process.env.COINGECKO_API_KEY ? 'live' : 'fixture');

async function serveStatic(pathname, response) {
  const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const safe = normalize(relative).replace(/^(\.\.(\/|\\|$))+/, '');
  const filePath = join(webRoot, safe);
  if (!filePath.startsWith(webRoot)) {
    json(response, 403, { error: 'forbidden' });
    return;
  }
  try {
    const file = await readFile(filePath);
    response.writeHead(200, {
      'content-type': MIME[extname(filePath)] ?? 'application/octet-stream',
      'cache-control': 'no-cache',
    });
    response.end(file);
  } catch {
    json(response, 404, { error: 'not found' });
  }
}

const rpcUrl = () => process.env.SOLANA_RPC_URL ?? 'https://api.devnet.solana.com';

/** Small body reader: a transaction request only ever carries one field. */
async function readJson(request, limit = 4096) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > limit) throw Object.assign(new Error('body too large'), { status: 413 });
    chunks.push(chunk);
  }
  if (!size) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw Object.assign(new Error('body is not json'), { status: 400 });
  }
}

/**
 * Solana Pay transaction requests. The wallet supplies `account` (POST body or
 * query string), this builds the adoption or breeding transaction for that
 * wallet, and the wallet signs it. Nothing secret is needed to build it.
 */
async function handlePay(kind, request, url, response) {
  const body = request.method === 'POST' ? await readJson(request) : {};
  const param = (name) => url.searchParams.get(name) ?? body[name] ?? undefined;
  const account = param('account');
  if (!account) {
    json(response, 400, { error: 'account is required, as the wallet supplies it' });
    return;
  }
  const result = await transactionRequest({
    kind,
    account,
    asset: param('asset'),
    genome: param('genome'),
    partner: param('partner'),
    partnerGenome: param('partnerGenome'),
    lineage: param('lineage'),
    genesisTokenAccount: param('genesis'),
    programId: process.env.ZOO_PROGRAM_ID ?? DEFAULT_PROGRAM_ID,
    rpcUrl: rpcUrl(),
  });
  json(response, 200, result, {
    'x-data-attribution': mode() === 'live' ? ATTRIBUTION : FIXTURE_ATTRIBUTION,
    'access-control-allow-origin': '*',
  });
}

async function handleFamiliar(id, response) {
  const fixture = findFixture(id);
  if (!fixture) {
    json(response, 404, { error: `unknown asset: ${id}` });
    return;
  }
  const cached = cache.get(`familiar:${mode()}:${id}`);
  if (cached.hit) {
    json(response, 200, cached.value, { 'x-cache': 'hit' });
    return;
  }
  const asset = await maybeLive(fixture);
  const familiar = buildFamiliar(asset);
  const body = {
    ...familiar,
    attribution: attributionFor(familiar.snapshot.source),
    meta: { mode: familiar.snapshot.source, cachedAt: new Date().toISOString() },
  };
  cache.set(`familiar:${mode()}:${id}`, body);
  json(response, 200, body, {
    'x-cache': 'miss',
    'x-data-attribution': body.attribution,
  });
}

export function createApp({ readHoldings, discoveries = createDiscoveries(), wallet, boosts, cosmetics, characterMarkets, parkTraffic } = {}) {
  const readWallet = createParkWalletReader({ readHoldings, discoveries });
  const readTraffic = createParkTraffic(parkTraffic);
  const readMarkets = createCharacterMarkets({ ...characterMarkets, discoveries });
  const isCaptureMint = async (mint) => Boolean(fixtureIdForMint(mint) || await discoveries.get(mint, { enrich: false }));
  const boostService = boosts ?? createBoostService({ isSupportedMint: isCaptureMint });
  const cosmeticService = cosmetics ?? createCosmeticService();
  const handleWalletRoute = createWalletRoutes({
    ...wallet, isCaptureMint, loadBoosts: async () => boostService, loadCosmetics: async () => cosmeticService,
  });
  const takeParkBudget = createRequestBudget();
  const takeParkRefreshBudget = createRequestBudget({ perClient: 12 });

  async function discoveredFamiliar(mint, options) {
    if (!isDiscoveryMint(mint)) return null;
    const saved = await discoveries.get(mint, options);
    if (saved) return saved;
    // A cold link may be the first visit. An owner scan can create a record.
    try {
      await readWallet();
    } catch {
      throw Object.assign(new Error('Could not refresh mainnet holdings.'), { status: 503 });
    }
    return discoveries.get(mint, options);
  }

  return createServer(async (request, response) => {
    try {
      const url = new URL(request.url ?? '/', 'http://localhost');
      const { pathname } = url;

      if (await serveAndroidDownload(pathname, request, response)) return;

      if (pathname.startsWith('/api/wallet/')) {
        await handleWalletRoute(request, response, url, json);
        return;
      }

      const payMatch = pathname.match(/^\/api\/solana-pay\/(adopt|breed)$/);
      if (payMatch) {
        if (request.method === 'OPTIONS') {
          response.writeHead(204, {
            'access-control-allow-origin': '*',
            'access-control-allow-methods': 'GET,POST,OPTIONS',
            'access-control-allow-headers': 'content-type',
          });
          response.end();
          return;
        }
        if (request.method !== 'GET' && request.method !== 'POST') {
          json(response, 405, { error: 'method not allowed' });
          return;
        }
        await handlePay(payMatch[1], request, url, response);
        return;
      }

      const marketsPreflight = pathname === CHARACTER_MARKETS_PATH && request.method === 'OPTIONS' && request.headers.origin === MOBILE_ORIGIN;
      if (request.method !== 'GET' && !marketsPreflight) {
        json(response, 405, { error: 'method not allowed' });
        return;
      }

      if (MOBILE_READ_API.test(pathname)) {
        response.setHeader('vary', 'Origin');
        if (request.headers.origin === MOBILE_ORIGIN) response.setHeader('access-control-allow-origin', MOBILE_ORIGIN);
      }

      if (marketsPreflight) {
        response.writeHead(204, { 'access-control-allow-methods': 'GET, OPTIONS' }).end();
        return;
      }

      if (pathname === CHARACTER_MARKETS_PATH) {
        const markets = await readMarkets(characterMarketAssets(url));
        json(response, 200, { markets }, Object.keys(markets).length ? { 'x-data-attribution': ATTRIBUTION } : {});
        return;
      }

      if (pathname === '/api/boosts') {
        await boostService.ready;
        json(response, 200, boostService.list());
        return;
      }

      if (pathname === '/api/cosmetics') {
        await cosmeticService.ready;
        json(response, 200, cosmeticService.catalog());
        return;
      }

      if (pathname === '/api/park-traffic') {
        const sample = await readTraffic();
        json(response, sample ? 200 : 503, sample ?? { error: 'Park traffic unavailable.' });
        return;
      }

      if (pathname === '/api/park-wallet') {
        const { owner, fresh } = parkWalletQuery(url);
        const release = fresh || url.searchParams.has('owner') ? takeParkBudget(request, response) : undefined;
        let releaseRefresh;
        try {
          if (fresh) releaseRefresh = takeParkRefreshBudget(request, response, owner);
          const snapshot = await readWallet(owner, { fresh });
          const metadata = discoveries.metadata(snapshot.mints);
          json(response, 200, Object.keys(metadata).length ? { ...snapshot, metadata } : snapshot);
        } finally {
          releaseRefresh?.();
          release?.();
        }
        return;
      }

      if (pathname === '/api/health') {
        json(response, 200, {
          ok: true,
          mode: mode(),
          attribution: ATTRIBUTION,
        });
        return;
      }

      if (pathname === '/api/meta') {
        json(response, 200, {
          app: 'pawkaroo',
          version: '0.1.0',
          mode: process.env.ZOO_LIVE === '1' && process.env.COINGECKO_API_KEY ? 'live' : 'fixture',
          attribution: process.env.ZOO_LIVE === '1' ? ATTRIBUTION : FIXTURE_ATTRIBUTION,
          endpoints: ['/api/health', '/api/meta', '/api/boosts', '/api/cosmetics', '/api/park-wallet', '/api/park-traffic', '/api/assets', '/api/arena', CHARACTER_MARKETS_PATH, '/api/familiar/:id', '/api/pet/:id', '/api/familiar/:id/reply?topic=', '/api/breed?a=&b=', '/api/solana-pay/adopt', '/api/solana-pay/breed', ...WALLET_ENDPOINTS],
        });
        return;
      }

      if (pathname === '/api/breed') {
        const first = url.searchParams.get('a') ?? '';
        const second = url.searchParams.get('b') ?? '';
        if (!first || !second) {
          json(response, 400, { error: 'two asset ids are required: /api/breed?a= solana&b=bonk' });
          return;
        }
        if (first === second) {
          json(response, 400, { error: 'a familiar cannot breed with itself' });
          return;
        }
        const key = `breed:${mode()}:${[first, second].sort().join('+')}`;
        const cached = cache.get(key);
        if (cached.hit) {
          json(response, 200, cached.value, { 'x-cache': 'hit' });
          return;
        }
        const hybrid = buildHybrid(first, second);
        const body = { ...hybrid, meta: { mode: hybrid.snapshot.source, cachedAt: new Date().toISOString() } };
        cache.set(key, body);
        json(response, 200, body, { 'x-cache': 'miss', 'x-data-attribution': hybrid.attribution });
        return;
      }

      // The anatomies are authored as sheets and validated by scripts/build-pets.mjs.
      // The phone downloads one per asset rather than shipping a mesh for each.
      const petMatch = pathname.match(/^\/api\/pet\/([^/]+)$/);
      if (petMatch) {
        const requested = decodeURIComponent(petMatch[1]);
        const id = fixtureIdForMint(requested) ?? requested;
        if (isDiscoveryMint(id)) {
          const familiar = await discoveredFamiliar(id, { enrich: false });
          if (familiar) {
            json(response, 200, familiar.sheet, { 'x-data-attribution': familiar.attribution });
            return;
          }
        } else if (/^[a-z0-9][a-z0-9-]*$/.test(id)) {
          try {
            const file = await readFile(join(webRoot, 'vendor', 'baked', 'characters', `${id}.character.json`));
            response.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=3600', 'x-data-attribution': ATTRIBUTION });
            response.end(file);
            return;
          } catch (error) {
            if (error.code !== 'ENOENT') throw error;
          }
        }
        json(response, 404, { error: `no bespoke anatomy for ${id}` });
        return;
      }

      if (pathname === '/api/assets') {
        const query = url.searchParams.get('q') ?? '';
        const items = listAssets(query);
        json(response, 200, { items, count: items.length, attribution: FIXTURE_ATTRIBUTION }, { 'x-data-attribution': FIXTURE_ATTRIBUTION });
        return;
      }

      if (pathname === '/api/arena') {
        json(response, 200, { ...arenaRoster(), attribution: FIXTURE_ATTRIBUTION }, { 'x-data-attribution': FIXTURE_ATTRIBUTION });
        return;
      }

      const familiarMatch = pathname.match(/^\/api\/familiar\/([^/]+)(\/reply)?$/);
      if (familiarMatch) {
        const requested = decodeURIComponent(familiarMatch[1]);
        const id = fixtureIdForMint(requested) ?? requested;
        if (isDiscoveryMint(id) && !findFixture(id)) {
          const familiar = await discoveredFamiliar(id);
          if (!familiar) {
            json(response, 404, { error: `unknown asset: ${id}` });
            return;
          }
          if (familiarMatch[2]) {
            const topic = url.searchParams.get('topic') ?? 'price';
            const { mint, metadataSource } = familiar.provenance;
            const text = topic === 'origin'
              ? `My mint was found in wallet holdings on Solana mainnet. ${familiar.sheet.lore}`
              : 'See Token information for available market data. A security score is unavailable for this mint.';
            const citations = metadataSource === 'coingecko' ? [{ label: 'CoinGecko token metadata', endpoint: `/coins/solana/contract/${mint}` }] : [];
            json(response, 200, { topic, text, citations, generatedFrom: familiar.provenance, attribution: familiar.attribution });
            return;
          }
          const cachedAt = familiar.provenance.metadataCheckedAt ?? familiar.provenance.discoveredAt;
          json(response, 200, { ...familiar, meta: { mode: 'discovered', cachedAt } }, { 'x-data-attribution': familiar.attribution });
          return;
        }
        if (familiarMatch[2]) {
          const fixture = findFixture(id);
          if (!fixture) {
            json(response, 404, { error: `unknown asset: ${id}` });
            return;
          }
          const topic = url.searchParams.get('topic') ?? 'price';
          const cached = cache.get(`familiar:${mode()}:${id}`);
          const familiar = cached.hit ? cached.value : buildFamiliar(await maybeLive(fixture));
          if (!cached.hit) cache.set(`familiar:${mode()}:${id}`, familiar);
          const reply = replyForFamiliar(familiar, topic);
          json(response, 200, { ...reply, attribution: attributionFor(familiar.snapshot.source) });
          return;
        }
        await handleFamiliar(id, response);
        return;
      }

      if (pathname.startsWith('/api/')) {
        json(response, 404, { error: 'unknown endpoint' });
        return;
      }

      await serveStatic(pathname, response);
    } catch (error) {
      if (response.headersSent || response.destroyed) {
        response.destroy();
        return;
      }
      const status = Number(error?.status) || 500;
      json(response, status, { error: error instanceof Error ? error.message : 'unexpected error' });
    }
  }).once('close', () => discoveries.close());
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const port = Number(process.env.PORT ?? 8787);
  createApp().listen(port, () => {
    const mode = process.env.ZOO_LIVE === '1' && process.env.COINGECKO_API_KEY ? 'live' : 'fixture';
    console.log(`pawkaroo proxy on http://localhost:${port} (${mode} data)`);
  });
}
