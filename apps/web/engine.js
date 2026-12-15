// One data interface for the shell, two backends.
//
// When the proxy answers, the app reads it: live CoinGecko data when a key is
// configured, fixtures otherwise. When it does not — the Android build, a static
// host, a file opened from disk — the same functions are answered by the vendored
// core in ./local-engine.js. The UI never branches on which one it got; it only
// labels the origin.

import * as local from './local-engine.js';
import { fetchWalletMints, HOME_WALLET } from './collector/wallet-holdings.js';
import { recoverSkr } from './collector/skr-recovery.js';

const base = () => {
  const packaged = globalThis.Capacitor?.isNativePlatform?.() || globalThis.location?.origin === 'https://localhost';
  const defaultBase = packaged ? 'https://pawkaroo.maikers.com' : '';
  try {
    return localStorage.getItem('zoofolio:api') || defaultBase;
  } catch {
    return defaultBase;
  }
};

async function api(path, signal) {
  const response = await fetch(`${base()}${path}`, { headers: { accept: 'application/json' }, signal });
  if (!response.ok) throw new Error(`${path} -> ${response.status}`);
  return response.json();
}

let available = null;
let lastProbe = 0;
let probeBase;

/** Probe once: is a proxy reachable from this page? */
export async function usingApi() {
  if (available === null || probeBase !== base() || (!available && Date.now() - lastProbe > 60_000)) {
    lastProbe = Date.now();
    probeBase = base();
    try {
      await api('/api/meta', AbortSignal.timeout(2500));
      available = true;
    } catch {
      available = false;
    }
  }
  return available;
}

const withApi = async (path, fallback) => {
  if (await usingApi()) {
    try {
      return { ...(await api(path, AbortSignal.timeout(8000))), origin: 'api' };
    } catch {
      // A proxy that answered the probe but not this call falls back rather than
      // showing an error: the embedded engine can always render the same object.
    }
  }
  return { ...(await fallback()), origin: 'embedded' };
};

/** The static app reads mainnet directly; a hosted park can use its operator's RPC. */
export async function parkWallet(owner = HOME_WALLET, { fresh = false } = {}) {
  if (await usingApi()) {
    try {
      const query = new URLSearchParams();
      if (owner !== HOME_WALLET) query.set('owner', owner);
      if (fresh) query.set('fresh', '1');
      const path = query.size ? `/api/park-wallet?${query}` : '/api/park-wallet';
      const snapshot = await api(path, AbortSignal.timeout(15_000));
      if (snapshot.owner === owner) {
        if (snapshot.stakingStatus === 'unavailable') {
          // A partial scan has a one-second cache. Retry once on the same
          // service without spending another manual refresh or sending the
          // owner to the direct RPC. Keep verified tokens if it still fails.
          await new Promise(resolve => setTimeout(resolve, 1100));
          query.delete('fresh');
          const retry = await api(query.size ? `/api/park-wallet?${query}` : '/api/park-wallet',
            AbortSignal.timeout(4500)).catch(() => null);
          if (retry?.owner === owner && retry.stakingStatus === 'complete' &&
              Date.parse(retry.checkedAt) >= Date.parse(snapshot.checkedAt)) return retry;
        }
        return snapshot;
      }
    } catch {
      // The public read path also works with an older or temporarily unavailable proxy.
    }
  }
  return recoverSkr({ owner, ...await fetchWalletMints(owner) });
}

export const meta = () => withApi('/api/meta', () => local.meta());

export const parkTraffic = () => api('/api/park-traffic', AbortSignal.timeout(6000));

export async function boosts() {
  try {
    return await api('/api/boosts', AbortSignal.timeout(6000));
  } catch {
    return { tiers: [], active: [] };
  }
}

export async function cosmetics() {
  try {
    return await api('/api/cosmetics', AbortSignal.timeout(6000));
  } catch {
    return { items: [] };
  }
}

export function characterMarkets(keys) {
  const query = new URLSearchParams({ assets: keys.join(',') });
  return api(`/api/character-markets?${query}`, AbortSignal.timeout(10_000));
}

export const assets = (query = '') =>
  withApi(`/api/assets?q=${encodeURIComponent(query)}`, async () => {
    const items = await local.assets(query);
    return { items, count: items.length, attribution: local.FIXTURE_ATTRIBUTION };
  });

/**
 * The arena roster is not the park catalogue: it is every token the public
 * Solana lists publish, whether or not a bespoke anatomy has been drawn for it.
 * The same request works offline from the bundled file.
 */
export async function arena() {
  if (await usingApi()) {
    try {
      // The full roster is a few megabytes. Give it longer than a familiar call
      // so a phone on a slow connection does not fall back to an empty pen.
      return { ...(await api('/api/arena', AbortSignal.timeout(20_000))), origin: 'api' };
    } catch {
      // A proxy that answered the probe but not this call falls back to the bundle.
    }
  }
  return { ...(await local.arena()), origin: 'embedded' };
}

export const familiar = (id) =>
  withApi(`/api/familiar/${encodeURIComponent(id)}`, () => local.familiar(id));

export const reply = (id, topic) =>
  withApi(
    `/api/familiar/${encodeURIComponent(id)}/reply?topic=${encodeURIComponent(topic)}`,
    () => local.reply(id, topic),
  );

export const breed = (a, b) =>
  withApi(`/api/breed?a=${encodeURIComponent(a)}&b=${encodeURIComponent(b)}`, () => local.breed(a, b));

// --- the link a wallet opens -------------------------------------------------
//
// Solana Pay hands the work to the wallet: the link names a URL, the wallet
// fetches it, gets a transaction with its own account as payer, signs it and
// sends it. Neither the app nor the proxy ever sees a secret key.

/** The adopt request the wallet will call, with the genome the screen shows. */
export function adoptRequestUrl({ baseUrl, account, asset, genome }) {
  const clean = String(baseUrl || base() || globalThis.location?.origin || '').replace(/\/+$/, '');
  const params = new URLSearchParams({ account, asset, genome });
  return `${clean}/api/solana-pay/adopt?${params.toString()}`;
}

/** A Solana Pay link. The request URL is encoded so its `?` survives the scheme. */
export function solanaPayLink(requestUrl) {
  return `solana:${encodeURIComponent(requestUrl)}`;
}

/** Wallet builds always use the trusted public backend or their same-origin web deployment. */
export async function walletRequest(path, body) {
  if (!path.startsWith('/api/wallet/') || path.includes('..')) throw new Error('Invalid wallet operation.');
  const native = globalThis.Capacitor?.isNativePlatform?.() || location.origin === 'https://localhost';
  const origin = native || location.protocol === 'file:' ? 'https://pawkaroo.maikers.com' : location.origin;
  const response = await fetch(origin + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: body === undefined ? { accept: 'application/json' } : { accept: 'application/json', 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(45_000),
    cache: 'no-store',
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(typeof result.error === 'string' ? result.error : 'Wallet service unavailable.'), { code: result.code, status: response.status, handoffUrl: result.fallbackUrl || result.handoffUrl });
  return result;
}
