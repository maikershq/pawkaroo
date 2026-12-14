import {
  MAX_SUPPLY_MINTS, MINT_SLICE, SUPPLY_TIMEOUT_MS, fetchNativeSupply, mintSupplyRaw,
} from '../../web/collector/wallet-holdings.js';

const MAX_ACTIVE_MINT_READS = 8;
const nativeSupplyByConnection = new WeakMap();
let activeMintReads = 0;

function nativeSupply(connection, commitment) {
  if (!connection.rpcEndpoint) return undefined;
  let cache = nativeSupplyByConnection.get(connection);
  if (!cache) {
    cache = new Map();
    nativeSupplyByConnection.set(connection, cache);
  }
  const cached = cache.get(commitment);
  if (cached?.expiresAt > Date.now()) return cached.result;
  const entry = {
    expiresAt: Infinity,
    result: fetchNativeSupply(connection.rpcEndpoint, globalThis.fetch, AbortSignal.timeout(SUPPLY_TIMEOUT_MS), commitment)
      .catch(() => undefined)
      .then((supply) => {
        entry.expiresAt = Date.now() + (supply ? 60_000 : 15_000);
        return supply;
      }),
  };
  cache.set(commitment, entry);
  return entry.result;
}

async function mintSupplies(connection, publicKey, commitment, balances) {
  const entries = [...balances.entries()].filter(([, balance]) => balance?.amount > 0n).slice(0, MAX_SUPPLY_MINTS);
  const supplies = new Map();
  if (!entries.length || !connection.getMultipleAccountsInfo || activeMintReads >= MAX_ACTIVE_MINT_READS) return supplies;
  activeMintReads++;
  try {
    const accounts = await connection.getMultipleAccountsInfo(entries.map(([mint]) => publicKey(mint)), {
      commitment, dataSlice: MINT_SLICE,
    });
    if (!Array.isArray(accounts) || accounts.length !== entries.length) return supplies;
    for (const [index, account] of accounts.entries()) {
      const [mint, balance] = entries[index];
      const supply = mintSupplyRaw(account, account?.data, balance);
      if (supply) supplies.set(mint, supply);
    }
  } catch {
    // Amounts stay usable when the RPC cannot answer a supply lookup.
  } finally {
    activeMintReads--;
  }
  return supplies;
}

export async function parkSupplies(connection, publicKey, commitment, lamports, balances) {
  const result = { supplies: new Map(), solSupply: undefined };
  let timer;
  const deadline = new Promise((resolve) => { timer = setTimeout(resolve, SUPPLY_TIMEOUT_MS); });
  try {
    await Promise.race([deadline, Promise.all([
      mintSupplies(connection, publicKey, commitment, balances).then((supplies) => { result.supplies = supplies; }),
      Promise.resolve(Number.isSafeInteger(lamports) && lamports > 0 ? nativeSupply(connection, commitment) : undefined)
        .then((supply) => { result.solSupply = supply; }),
    ])]);
    return { ...result };
  } finally {
    clearTimeout(timer);
  }
}
