import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { canonicalJson } from '../../../packages/core/src/genome.js';
import { catalogueIdForMint } from '../../web/collector/asset-mints.js';
import {
  DISCOVERY_DESIGN_VERSION, legacyDiscoveryAnimalSheet, previousDiscoveryAnimalSheet,
} from '../../web/collector/discovery-animals.js';
import { buildDiscoveredFamiliar, discoveryLabel, discoverySeed, isDiscoveryMint } from '../../web/collector/discovery.js';
import { findFixture } from './store.js';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const LOOKUPS_PER_MINUTE = 12;
const MAX_PENDING_LOOKUPS = 5;
const RECORD_VERSION = 3;
const GENERATED_SOURCES = new Set(['curated', 'verified-metadata', 'mint-derived']);
const MINT_METADATA_SOURCES = new Set(['spl-token-metadata', 'metaplex']);
const COINGECKO_ID = /^[a-z0-9][a-z0-9-]{0,127}$/;
const DEFAULT_DIRECTORY = fileURLToPath(new URL('../../../target/park-discoveries/', import.meta.url));
const bundledLabels = JSON.parse(await readFile(new URL('../../web/collector/wallet-labels.json', import.meta.url), 'utf8'));

export function fixtureIdForMint(mint) {
  const id = catalogueIdForMint(mint);
  return id && findFixture(id) ? id : null;
}

async function readRecord(path) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

async function writeRecord(directory, filename, record) {
  await mkdir(directory, { recursive: true });
  const path = join(directory, filename);
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, `${JSON.stringify(record)}\n`, { flag: 'wx' });
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}

function identityLabels(data) {
  const name = discoveryLabel(data?.name, 64);
  const symbol = discoveryLabel(data?.symbol, 16)?.toUpperCase();
  return name && symbol && symbol.length <= 16 ? { name, symbol } : null;
}

function verifiedMetadata(data, mint, checkedAt) {
  const addresses = [data?.platforms?.solana, data?.detail_platforms?.solana?.contract_address];
  if (data?.asset_platform_id === 'solana') addresses.push(data.contract_address);
  const reportedAddresses = addresses.filter(Boolean);
  if (!reportedAddresses.length || reportedAddresses.some((address) => address !== mint)) return null;
  const labels = identityLabels(data);
  if (!labels || typeof data.id !== 'string' || !COINGECKO_ID.test(data.id)) return null;
  const image = data.image?.large ?? data.image?.small;
  return {
    mint, ...labels, source: 'coingecko', coingeckoId: data.id, checkedAt,
    image: typeof image === 'string' && /^https:\/\/coin-images\.coingecko\.com\//.test(image) ? image : null,
  };
}

function recordToken({ token, mint, metadataStatus }) {
  if (!token || metadataStatus !== 'verified' || (token.mint !== undefined && token.mint !== mint)) return null;
  const source = token.source ?? 'coingecko';
  return source === 'coingecko' || MINT_METADATA_SOURCES.has(source) ? { ...token, mint, source } : null;
}

function sheetHash(sheet) {
  // Use the JSON form so omitted fields and negative zero match the saved record.
  return createHash('sha256').update(canonicalJson(JSON.parse(JSON.stringify(sheet)))).digest('hex');
}

function isGeneratedSheet(record) {
  const { version, mint, sheet, generatedSheetHash } = record;
  if (sheet.designVersion !== undefined) {
    if (!Number.isInteger(sheet.designVersion) || sheet.designVersion > DISCOVERY_DESIGN_VERSION ||
        !GENERATED_SOURCES.has(sheet.visualIdentity?.source)) return false;
    if (generatedSheetHash) return sheetHash(sheet) === generatedSheetHash;
    if (sheet.designVersion === DISCOVERY_DESIGN_VERSION) return sheetHash(sheet) === sheetHash(generatedSheetFor(record));
    if (![3, 4].includes(sheet.designVersion)) return false;
    const token = recordToken(record);
    const prior = previousDiscoveryAnimalSheet(mint, discoverySeed(mint), token ? { ...token, verified: true } : undefined, sheet.designVersion);
    return sheetHash(sheet) === sheetHash(prior);
  }
  if (version === 1) {
    return sheet.name === 'Park familiar' &&
      (sheet.about === undefined || sheet.about === 'A young familiar shaped and painted from its Solana mint address.') &&
      isDeepStrictEqual(sheet.notes, ['The mint sets its palette, ears and proportions.']);
  }
  if (version !== 2) return false;
  // Untagged v2 sheets are generated only when they still match their original art.
  return sheetHash(sheet) === sheetHash(legacyDiscoveryAnimalSheet(mint, discoverySeed(mint)));
}

function generatedSheetFor(record) {
  return buildDiscoveredFamiliar({ mint: record.mint }, { token: recordToken(record) }).sheet;
}

function withGeneratedSheet(record) {
  const sheet = generatedSheetFor(record);
  return { ...record, version: RECORD_VERSION, sheet, generatedSheetHash: sheetHash(sheet) };
}

function retryAfter(value, now) {
  if (value && /^\d+$/.test(value)) {
    const seconds = Number(value);
    if (Number.isSafeInteger(seconds) && seconds <= Number.MAX_SAFE_INTEGER / 1000) return Math.max(MINUTE, seconds * 1000);
  }
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(MINUTE, date - now) : MINUTE;
}

export function createDiscoveries({
  directory = process.env.ZOO_DISCOVERY_DIR || DEFAULT_DIRECTORY,
  fetchImpl = globalThis.fetch,
  readMintIdentity = async (mint, options) => (await import('./mint-identity.mjs')).readMintIdentity(mint, options),
  baseUrl,
  now = Date.now,
  proKey = process.env.COINGECKO_API_KEY,
  demoKey = process.env.COINGECKO_DEMO_API_KEY,
} = {}) {
  const base = (baseUrl ?? process.env.COINGECKO_BASE_URL
    ?? (proKey ? 'https://pro-api.coingecko.com/api/v3' : 'https://api.coingecko.com/api/v3')).replace(/\/+$/, '');
  const headers = { accept: 'application/json' };
  if (proKey) headers['x-cg-pro-api-key'] = proKey;
  else if (demoKey) headers['x-cg-demo-api-key'] = demoKey;

  const records = new Map();
  const reads = new Map();
  const pending = new Map();
  const waiting = new Set();
  let queue = Promise.resolve();
  let backoffUntil;
  let calls = [];
  let wakeup;
  let draining = false;
  let closed = false;

  async function find(mint) {
    if (!isDiscoveryMint(mint)) return null;
    if (records.has(mint)) return records.get(mint);
    if (!reads.has(mint)) reads.set(mint, load(mint).finally(() => reads.delete(mint)));
    return reads.get(mint);
  }

  async function load(mint) {
    const record = await readRecord(join(directory, `${mint}.json`));
    if (![1, 2, RECORD_VERSION].includes(record?.version) || record.mint !== mint || record.sheet?.id !== mint) return null;
    if ((!record.generatedSheetHash || record.version !== RECORD_VERSION || record.sheet.designVersion !== DISCOVERY_DESIGN_VERSION) &&
        isGeneratedSheet(record)) {
      return save(withGeneratedSheet(record));
    }
    if (!records.has(mint)) records.set(mint, record);
    return records.get(mint);
  }

  async function save(record) {
    await writeRecord(directory, `${record.mint}.json`, record);
    records.set(record.mint, record);
    return record;
  }

  async function requestMetadata(mint) {
    try {
      const response = await fetchImpl(`${base}/coins/solana/contract/${mint}`, {
        headers, signal: AbortSignal.timeout(2200), redirect: 'error',
      });
      if (response.status === 404) return { status: 'unlisted', delay: DAY };
      if (response.status === 429) {
        const delay = retryAfter(response.headers.get('retry-after'), now());
        return { status: 'unavailable', delay, backoff: delay };
      }
      if (!response.ok) {
        const backoff = response.status === 401 || response.status === 403 ? 5 * MINUTE : 15_000;
        return { status: 'unavailable', delay: 5 * MINUTE, backoff };
      }
      const token = verifiedMetadata(await response.json(), mint, new Date(now()).toISOString());
      return token ? { status: 'verified', token, delay: 7 * DAY } : { status: 'unavailable', delay: 5 * MINUTE };
    } catch {
      return { status: 'unavailable', delay: 5 * MINUTE, backoff: 15_000 };
    }
  }

  async function requestMintMetadata(mint) {
    if (!readMintIdentity) return null;
    try {
      const identity = await readMintIdentity(mint, { signal: AbortSignal.timeout(4500) });
      if (identity?.mint !== mint || !MINT_METADATA_SOURCES.has(identity.source)) return null;
      const labels = identityLabels(identity);
      return labels ? { mint, ...labels, source: identity.source, checkedAt: new Date(now()).toISOString() } : null;
    } catch {
      return null;
    }
  }

  function delayUntilLookup(timestamp) {
    calls = calls.filter((time) => timestamp - time < MINUTE);
    const rateLimit = calls.length >= LOOKUPS_PER_MINUTE ? calls[0] + MINUTE : 0;
    const coinGeckoDelay = readMintIdentity ? 0 : (backoffUntil ?? 0) - timestamp;
    return Math.max(0, coinGeckoDelay, rateLimit - timestamp);
  }

  async function refresh(record) {
    if (backoffUntil === undefined) {
      const lastBackoff = await readRecord(join(directory, 'coingecko-backoff.json'));
      backoffUntil = lastBackoff?.until ?? 0;
    }
    const timestamp = now();
    if (closed || delayUntilLookup(timestamp)) return record;
    calls.push(timestamp);
    const result = timestamp < backoffUntil
      ? { status: 'unavailable', delay: Math.max(MINUTE, backoffUntil - timestamp) }
      : await requestMetadata(record.mint);
    if (closed) return record;
    if (result.backoff) {
      backoffUntil = now() + result.backoff;
      await writeRecord(directory, 'coingecko-backoff.json', { until: backoffUntil });
    }
    const mintToken = result.token ? null : await requestMintMetadata(record.mint);
    if (closed) return record;
    const previous = recordToken(record);
    // On-chain metadata reads may be temporarily unavailable even for an existing mint.
    const keepPrevious = result.status === 'unavailable' || (previous && previous.source !== 'coingecko');
    const token = result.token ?? mintToken ?? (keepPrevious ? previous : null);
    const updated = { ...record, token, retryAt: now() + result.delay, metadataStatus: token ? 'verified' : result.status };
    return save(isGeneratedSheet(record) ? withGeneratedSheet(updated) : updated);
  }

  function schedule(record) {
    if (pending.has(record.mint)) return pending.get(record.mint);
    const latest = records.get(record.mint) ?? record;
    if (closed || now() < latest.retryAt || pending.size >= MAX_PENDING_LOOKUPS) return latest;
    const work = queue.then(() => refresh(latest)).finally(() => pending.delete(record.mint));
    pending.set(record.mint, work);
    queue = work.catch(() => {});
    return work;
  }

  async function drain() {
    if (draining || closed) return;
    if (wakeup) {
      if (delayUntilLookup(now())) return;
      clearTimeout(wakeup);
      wakeup = undefined;
    }
    draining = true;
    try {
      while (waiting.size && !closed) {
        const mint = waiting.values().next().value;
        const record = records.get(mint);
        try {
          const updated = await schedule(record);
          if (updated !== record || now() < record.retryAt) {
            waiting.delete(mint);
            continue;
          }
        } catch {
          waiting.delete(mint);
          continue;
        }
        if (closed) break;
        const delay = delayUntilLookup(now());
        if (delay) {
          wakeup = setTimeout(() => {
            wakeup = undefined;
            void drain();
          }, Math.min(delay, 2_147_483_647));
          wakeup.unref();
          break;
        }
        await queue;
      }
    } finally {
      draining = false;
    }
  }

  async function observe(mints, checkedAt) {
    for (const mint of new Set(mints)) {
      if (!isDiscoveryMint(mint) || fixtureIdForMint(mint)) continue;
      const record = await find(mint) ?? await save(withGeneratedSheet({
        mint,
        discoveredAt: checkedAt ?? new Date(now()).toISOString(),
        metadataStatus: 'pending',
        token: null,
        retryAt: 0,
      }));
      if (record.retryAt <= now()) waiting.add(mint);
    }
    // Persist the whole holding set before looking up metadata in the background.
    void drain();
  }

  async function get(mint, { enrich = true } = {}) {
    const record = await find(mint);
    if (!record) return null;
    if (enrich && record.retryAt <= now()) {
      waiting.add(mint);
      void drain();
    }
    return buildDiscoveredFamiliar({ ...bundledLabels[mint], mint }, { ...record, token: recordToken(record) });
  }

  function metadata(mints) {
    const entries = [];
    for (const mint of mints) {
      const record = records.get(mint);
      const token = record && recordToken(record);
      if (token) entries.push([mint, token]);
    }
    return Object.fromEntries(entries);
  }

  function close() {
    closed = true;
    clearTimeout(wakeup);
  }

  return { observe, get, metadata, close };
}
