import { randomBytes } from 'node:crypto';
import { isAddress } from '@solana/kit';
import { createKaminoAdapter, getPoolAvailability, poolError } from './kamino.mjs';

const MAX_AMOUNT = 18_446_744_073_709_551_615n;
const QUOTE_TTL_MS = 60_000;
const MAX_QUOTES = 300;
const LIVE_STATUSES = new Set(['LIVE', 'DEPRECATED']);
const DEX_NAMES = ['Orca', 'Raydium', 'Meteora'];

function address(value, label) {
  if (typeof value !== 'string' || !isAddress(value)) throw poolError(400, `Invalid ${label} address.`);
  return value;
}

function amount(value, label) {
  if (typeof value !== 'string' || !/^(?:0|[1-9]\d{0,19})$/.test(value) || BigInt(value) > MAX_AMOUNT) {
    throw poolError(400, `Invalid ${label}. Use a base-unit integer string.`);
  }
  return value;
}

function providerPool(pool) {
  return LIVE_STATUSES.has(pool?.status) && [pool.address, pool.tokenAMint, pool.tokenBMint, pool.shareMint]
    .every((value) => typeof value === 'string' && isAddress(value)) &&
    new Set([pool.tokenAMint, pool.tokenBMint, pool.shareMint]).size === 3;
}

function includesMint(pool, mint) {
  return pool.tokenAMint === mint || pool.tokenBMint === mint || pool.shareMint === mint;
}

function knownMetrics(pool, metrics) {
  return metrics?.tokenAMint === pool.tokenAMint && metrics.tokenBMint === pool.tokenBMint ? metrics : null;
}

function poolSymbol(value, mint) {
  if (mint === 'So11111111111111111111111111111111111111112') return 'WSOL';
  return typeof value === 'string' && /^[A-Za-z0-9._+\-]{1,32}$/.test(value) ? value : `${mint.slice(0, 4)}…${mint.slice(-4)}`;
}

function poolView(pool, strategy, shareBalance, metrics) {
  const { address: id, tokenAMint: mintA, tokenBMint: mintB, shareMint } = pool;
  const matches = strategy?.tokenAMint === mintA && strategy.tokenBMint === mintB && strategy.sharesMint === shareMint;
  const symbolA = poolSymbol(metrics?.tokenA, mintA);
  const symbolB = poolSymbol(metrics?.tokenB, mintB);
  const dex = matches ? DEX_NAMES[Number(strategy.strategyDex)] ?? null : null;
  const { canDeposit, canWithdraw } = getPoolAvailability(pool, strategy);
  return {
    id, name: [symbolA + ' / ' + symbolB, dex].filter(Boolean).join(' · '), provider: 'Kamino', dex,
    mintA, mintB, symbolA, symbolB,
    decimalsA: matches ? Number(strategy.tokenAMintDecimals) : null,
    decimalsB: matches ? Number(strategy.tokenBMintDecimals) : null,
    shareMint, shareDecimals: matches ? Number(strategy.sharesMintDecimals) : null,
    shareBalance: shareBalance?.toString() ?? null, url: `https://kamino.com/liquidity/${id}`,
    canDeposit, canWithdraw, execution: canDeposit || canWithdraw ? 'in-app' : 'external',
    tvlUsd: typeof metrics?.totalValueLocked === 'string' ? metrics.totalValueLocked : null,
  };
}

function comparePools(a, b) {
  const owned = (pool) => pool.shareBalance !== null && BigInt(pool.shareBalance) > 0n;
  return Number(owned(b)) - Number(owned(a)) || Number(b.canDeposit) - Number(a.canDeposit) || (Number(b.tvlUsd) || 0) - (Number(a.tvlUsd) || 0);
}

async function prepareTransaction(input) {
  const { prepareWalletTransaction } = await import('./wallet-transaction.mjs');
  return prepareWalletTransaction(input);
}

export function createPoolService({ adapter = createKaminoAdapter(), compile = prepareTransaction, now = Date.now } = {}) {
  const quotes = new Map();

  function pruneQuotes() {
    for (const [id, entry] of quotes) if (entry.quote.expiresAt <= now()) quotes.delete(id);
  }

  async function simulate(pool, input) {
    const prepared = await adapter.prepare(pool, input).catch((error) => {
      if (error?.status) throw error;
      throw poolError(502, 'Kamino could not prepare this liquidity vault. Open the vault on Kamino.');
    });
    const { instructions, lookupTables, simulationAccounts } = prepared;
    const { transaction, networkFeeLamports, lastValidBlockHeight, simulationAccounts: after } = await compile({
      owner: input.owner, instructions, lookupTables, simulationAccounts, product: 'breed',
    });
    return {
      amounts: prepared.measure(after),
      built: { transaction, networkFeeLamports, lastValidBlockHeight },
    };
  }

  async function list({ mint, owner }) {
    address(mint, 'mint');
    if (owner !== undefined && owner !== null) address(owner, 'wallet');
    const catalog = adapter.getCatalog();
    const matches = [...new Map((await catalog.pools).filter((pool) => providerPool(pool) &&
      includesMint(pool, mint) && (pool.status === 'LIVE' || owner))
      .map((pool) => [pool.address, pool])).values()];
    if (matches.length === 0) return { pools: [] };
    const [strategies, balances, metrics] = await Promise.all([
      adapter.readStrategies(matches.map((pool) => pool.address)).catch(() => []),
      owner ? adapter.readShares(owner, matches).catch(() => []) : [], catalog.metrics,
    ]);
    const pools = matches.flatMap((pool, index) => {
      if (pool.status === 'DEPRECATED' && !(balances[index] > 0n)) return [];
      return [poolView(pool, strategies[index], balances[index], knownMetrics(pool, metrics.get(pool.address)))];
    }).sort(comparePools);
    return { pools };
  }

  async function quote({ owner, poolId, mint, action, amountA, amountB, shares, slippageBps = 100 }) {
    address(owner, 'wallet');
    address(poolId, 'vault');
    address(mint, 'mint');
    if (!Number.isInteger(slippageBps) || slippageBps < 0 || slippageBps > 1_000) {
      throw poolError(400, 'Invalid quote tolerance. Use 0 to 1,000 basis points.');
    }
    const input = { owner, poolId, mint, action, slippageBps };
    if (action === 'deposit') {
      input.amountA = amount(amountA, 'token A amount');
      input.amountB = amount(amountB, 'token B amount');
      if (amountA === '0' && amountB === '0') throw poolError(400, 'Enter a positive deposit amount.');
    } else if (action === 'withdraw') {
      input.shares = amount(shares, 'share amount');
      if (shares === '0') throw poolError(400, 'Enter a positive share amount.');
    } else {
      throw poolError(400, 'Invalid liquidity action.');
    }
    const pool = (await adapter.getCatalog().pools).find((candidate) => providerPool(candidate) &&
      candidate.address === poolId && includesMint(candidate, mint));
    if (!pool) throw poolError(404, 'Kamino liquidity vault not found.');
    if (action === 'deposit' && pool.status !== 'LIVE') throw poolError(409, 'Kamino deposits are paused for this vault.');

    const { amounts } = await simulate(pool, input);
    const quoteId = randomBytes(16).toString('hex');
    const result = {
      ...input, ...amounts, quoteId, expiresAt: now() + QUOTE_TTL_MS,
      slippageProtected: false,
    };
    pruneQuotes();
    if (quotes.size >= MAX_QUOTES) quotes.delete(quotes.keys().next().value);
    quotes.set(quoteId, { pool, input, quote: { ...result } });
    return result;
  }

  async function build({ owner, quoteId }) {
    address(owner, 'wallet');
    if (typeof quoteId !== 'string' || !/^[a-f0-9]{32}$/.test(quoteId)) throw poolError(400, 'Invalid liquidity quote ID.');
    pruneQuotes();
    const entry = quotes.get(quoteId);
    if (entry?.input.owner !== owner) throw poolError(404, 'Liquidity quote expired or could not be found.');
    entry.build ??= (async () => {
      const { amounts, built } = await simulate(entry.pool, entry.input);
      if (entry.quote.expiresAt <= now()) throw poolError(409, 'Liquidity quote expired. Get a fresh quote.');
      const outputs = entry.input.action === 'deposit' ? ['expectedShares'] : ['expectedAmountA', 'expectedAmountB'];
      const tolerance = 10_000n - BigInt(entry.input.slippageBps);
      if (BigInt(amounts.expectedWrapLamports) > BigInt(entry.quote.expectedWrapLamports) || outputs.some((field) =>
        BigInt(amounts[field]) * 10_000n < BigInt(entry.quote[field]) * tolerance)) {
        throw poolError(409, 'The vault quote changed. Review a fresh quote before signing.');
      }
      return { ...built, ...amounts, expiresAt: entry.quote.expiresAt };
    })().catch((error) => {
      entry.build = undefined;
      throw error;
    });
    return entry.build;
  }

  return { list, quote, build };
}
