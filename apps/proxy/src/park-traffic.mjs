const CACHE_MS = 60_000;
const RETRY_MS = 10_000;
const MAX_AGE_MS = 150_000;

async function fetchSample(rpcUrl, fetchImpl) {
  const response = await fetchImpl(rpcUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getRecentPerformanceSamples', params: [11] }),
    redirect: 'error',
    signal: AbortSignal.timeout(4_000),
  });
  if (!response.ok) return null;
  const body = await response.json();
  if (body?.error || !Array.isArray(body?.result) || body.result.length !== 11) return null;
  for (const [i, row] of body.result.entries()) {
    if (![row?.slot, row?.numSlots, row?.samplePeriodSecs].every(n => Number.isSafeInteger(n) && n > 0)) return null;
    if (i && row.slot >= body.result[i - 1].slot) return null;
  }
  const [{ slot, numSlots, samplePeriodSecs }, ...previous] = body.result;
  const slots = previous.reduce((sum, row) => sum + row.numSlots, 0);
  const seconds = previous.reduce((sum, row) => sum + row.samplePeriodSecs, 0);
  return { slot, slotMs: samplePeriodSecs * 1000 / numSlots, baselineSlotMs: seconds * 1000 / slots };
}

/** All park visitors share a single mainnet sample, independent of wallet reads. */
export function createParkTraffic({
  rpcUrl = process.env.ZOO_MAINNET_RPC_URL || 'https://api.mainnet-beta.solana.com',
  fetchImpl = globalThis.fetch,
  now = Date.now,
} = {}) {
  let latest;
  let refreshAt = 0;
  let pending;

  async function refresh() {
    const sample = await fetchSample(rpcUrl, fetchImpl).catch(() => null);
    const time = now();
    // Keep the last slot even after expiry so a stalled RPC cannot revive it.
    if (sample && (!latest || sample.slot > latest.slot)) {
      latest = { ...sample, sampledAt: time };
      refreshAt = time + CACHE_MS;
    } else {
      refreshAt = time + RETRY_MS;
    }
  }

  return async function readTraffic() {
    if (now() >= refreshAt) {
      pending ??= refresh().finally(() => { pending = undefined; });
      await pending;
    }
    return latest && now() - latest.sampledAt < MAX_AGE_MS ? latest : null;
  };
}
