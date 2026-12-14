import {
  HOME_WALLET, addTokenBalance, formatHoldings, positiveBalanceMints, tokenBalanceEvidence,
} from '../../web/collector/wallet-holdings.js';
import { addressOf, base58Decode, base58Encode } from '../../../packages/core/src/tx.js';
import { parkSupplies } from './park-quantities.mjs';
import { SKR_MINT, buildSkrTransaction, getSkrPosition } from './skr-staking.mjs';

export const MOBILE_ORIGIN = 'https://localhost';
// Both public addresses of the web app. The original host stays for links
// already in the wild and for the installed app; app.pawkaroo.com is the
// address the brand uses now.
const WEB_ORIGINS = new Set(['https://zoofolio.maikers.com', 'https://app.pawkaroo.com']);
const LOOPBACK_ADDR = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const TOKEN = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const TOKEN_2022 = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
const ASSOCIATED_TOKEN = 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL';
const NATIVE_SOL = 'So11111111111111111111111111111111111111112';
const INVALID_BASE58 = /[^1-9A-HJ-NP-Za-km-z]/;
const MINUTE = 60_000;
const PARTIAL_PARK_TTL = 1000;
const PARK_CACHE_SIZE = 128;
const MAX_CACHED_MINTS = 1024;
const MAX_ACTIVE_PARK_READS = 8;
const MAX_DISCOVERIES_PER_READ = 128;
const MAX_DISCOVERIES_PER_HOUR = 512;
const MAX_TRACKED_DISCOVERIES = 4096;
const BODY_LIMIT = 4096;
const MAX_BALANCE_MINTS = 16;
const EXPIRY_LOOKBACK_BLOCKS = 100;
const U64_MAX = (1n << 64n) - 1n;
const FALLBACK_SWAP = 'https://jup.ag/swap';
const SKR_ACTIONS = new Set(['stake', 'unstake', 'cancel', 'withdraw']);
const methods = new Map([
  ['/api/wallet/capture/quote', 'POST'],
  ['/api/wallet/capture/build', 'POST'],
  ['/api/wallet/pools', 'GET'],
  ['/api/wallet/pool/quote', 'POST'],
  ['/api/wallet/pool/build', 'POST'],
  ['/api/wallet/balances', 'GET'],
  ['/api/wallet/confirmation', 'GET'],
  ['/api/wallet/skr/position', 'GET'],
  ['/api/wallet/skr/build', 'POST'],
  ['/api/wallet/boost/build', 'POST'],
  ['/api/wallet/boost/confirm', 'POST'],
  ['/api/wallet/cosmetics', 'GET'],
  ['/api/wallet/cosmetic/build', 'POST'],
  ['/api/wallet/cosmetic/confirm', 'POST'],
]);
export const WALLET_ENDPOINTS = [...methods.keys()];
const problem = (status, message) => Object.assign(new Error(message), { status });

function allowsWalletOrigin(request, origin) {
  if (origin === MOBILE_ORIGIN || WEB_ORIGINS.has(origin)) return true;
  const { host } = request.headers;
  const { localAddress, remoteAddress } = request.socket;
  return /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/i.test(host ?? '') &&
    origin === `http://${host}` && LOOPBACK_ADDR.has(localAddress) && LOOPBACK_ADDR.has(remoteAddress);
}

function isCanonical(value, bytes, maxLength) {
  if (typeof value !== 'string' || value.length < bytes || value.length > maxLength || INVALID_BASE58.test(value)) return false;
  const decoded = base58Decode(value);
  return decoded.length === bytes && base58Encode(decoded) === value;
}

function walletAddress(value, label) {
  if (!isCanonical(value, 32, 44)) throw problem(400, `${label} must be a canonical Solana address.`);
  return value;
}

function singleParam(url, name, fallback) {
  const values = url.searchParams.getAll(name);
  if (values.length > 1) throw problem(400, `${name} must appear once.`);
  return values[0] ?? fallback;
}
const ownerParam = (url, fallback) => walletAddress(singleParam(url, 'owner', fallback), 'owner');

export function createRequestBudget({ now = Date.now, perClient = 120, total = 600, maxActive = 16 } = {}) {
  const clients = new Map();
  let windowEnds = 0;
  let calls = 0;
  let active = 0;
  return (request, response, client = request.socket.remoteAddress) => {
    const time = now();
    if (time >= windowEnds) {
      clients.clear();
      windowEnds = time + MINUTE;
      calls = 0;
    }
    const count = clients.get(client) ?? 0;
    if (active >= maxActive || calls >= total || count >= perClient) {
      const retry = active >= maxActive ? 1 : Math.max(1, Math.ceil((windowEnds - time) / 1000));
      response.setHeader('retry-after', retry);
      throw problem(429, 'Wallet requests are busy. Try again shortly.');
    }
    clients.set(client, count + 1);
    calls++;
    active++;
    return () => { active--; };
  };
}

export async function readParkHoldings(owner, { fresh }, { loadRpc = loadMainnetRpc, readSkr = getSkrPosition } = {}) {
  const commitment = owner === HOME_WALLET && !fresh ? 'finalized' : 'confirmed';
  const { connection, publicKey } = await loadRpc();
  const address = publicKey(owner);
  const [lamports, replies, skr] = await Promise.all([
    connection.getBalance(address, commitment), ownedTokenAccounts(connection, address, publicKey, commitment),
    Promise.resolve().then(() => readSkr({ owner, connection })).catch(() => null),
  ]);
  if (!Number.isInteger(lamports) || lamports < 0) throw new Error('Invalid RPC balance response.');
  const balances = new Map();
  let skrAta;
  let parsedSkrAta = 0n;
  for (const { address: tokenAddress, program, info } of tokenRows(replies, owner)) {
    const { mint, tokenAmount } = info;
    const amount = rawAmount(tokenAmount.amount);
    if (!balances.has(mint) && !isCanonical(mint, 32, 44)) continue;
    const decimals = mint === SKR_MINT && (program !== TOKEN || tokenAmount.decimals !== 6) ? undefined : tokenAmount.decimals;
    addTokenBalance(balances, mint, program, decimals, amount);
    if (mint === SKR_MINT && program === TOKEN && amount > 0n) {
      skrAta ??= addressOf([base58Decode(owner), base58Decode(TOKEN), base58Decode(SKR_MINT)], ASSOCIATED_TOKEN);
      if (tokenAddress === skrAta) parsedSkrAta += amount;
    }
  }
  const mints = positiveBalanceMints(balances);
  let stakingStatus = 'complete';
  try {
    const { walletRaw, activeRaw, coolingRaw, withdrawableRaw, decimals = 6 } = skr;
    if (decimals !== 6) throw new Error('Invalid SKR decimals.');
    const [wallet, active, cooling, withdrawable] = [walletRaw, activeRaw, coolingRaw, withdrawableRaw].map(rawAmount);
    const skrBalance = balances.get(SKR_MINT);
    if (skrBalance === null) throw new Error('Invalid SKR token account.');
    const positionAmount = wallet + active + cooling + withdrawable;
    if (positionAmount > 0n) mints.add(SKR_MINT);
    if (skrBalance || positionAmount > 0n) {
      // The position includes the ATA from the stake read. Keep other liquid
      // accounts and replace the separately read ATA with that slot's balance.
      const amount = (skrBalance?.amount ?? 0n) - parsedSkrAta + positionAmount;
      balances.set(SKR_MINT, { program: TOKEN, decimals, amount });
    }
  } catch {
    stakingStatus = 'unavailable';
    balances.delete(SKR_MINT);
  }
  const { supplies, solSupply } = await parkSupplies(connection, publicKey, commitment, lamports, balances);
  return {
    mints: [...mints].sort(), ...tokenBalanceEvidence(balances, mints),
    nativeSol: lamports > 0, checkedAt: new Date().toISOString(), stakingStatus,
    holdings: formatHoldings(lamports, balances, supplies, solSupply),
  };
}

export function createParkWalletReader({ readHoldings = readParkHoldings, discoveries, now = Date.now }) {
  const snapshots = new Map();
  const pending = new Map();
  const observed = new Set();
  let observation = Promise.resolve();
  let hourEnds = 0;
  let discoveriesThisHour = 0;
  function observe(owner, holdings) {
    // Serialize observations so concurrent owners agree on a mint's first sighting.
    const job = observation.then(async () => {
      if (owner === HOME_WALLET) {
        await discoveries.observe(holdings.mints, holdings.checkedAt);
        return;
      }
      const time = now();
      if (time >= hourEnds) {
        hourEnds = time + 60 * MINUTE;
        discoveriesThisHour = 0;
      }
      const capacity = Math.min(MAX_DISCOVERIES_PER_READ, MAX_DISCOVERIES_PER_HOUR - discoveriesThisHour);
      const unseen = holdings.mints.filter((mint) => !observed.has(mint)).slice(0, capacity);
      if (unseen.length === 0) return;
      await discoveries.observe(unseen, holdings.checkedAt);
      discoveriesThisHour += unseen.length;
      for (const mint of unseen) {
        if (observed.size >= MAX_TRACKED_DISCOVERIES) observed.delete(observed.keys().next().value);
        observed.add(mint);
      }
    });
    observation = job.catch(() => {});
    return job;
  }

  return async function readWallet(owner = HOME_WALLET, { fresh = false } = {}) {
    if (pending.has(owner)) return pending.get(owner);
    const saved = snapshots.get(owner);
    if (!fresh && saved?.expiresAt > now()) return saved.holdings;
    const home = owner === HOME_WALLET;
    if (!home && pending.size - Number(pending.has(HOME_WALLET)) >= MAX_ACTIVE_PARK_READS) {
      throw problem(429, 'Wallet requests are busy. Try again shortly.');
    }
    const request = Promise.resolve().then(async () => {
      let holdings;
      let skrSeenAt;
      try {
        const { mints, zeroMints, unverifiedMints, ...raw } =
          await readHoldings(owner, { endpoint: process.env.ZOO_MAINNET_RPC_URL || undefined, fresh });
        const verified = home ? [...mints] : [...new Set(mints.filter((mint) => isCanonical(mint, 32, 44)))];
        holdings = { ...raw, mints: verified, owner };
        if (raw.stakingStatus === 'complete' && verified.includes(SKR_MINT)) skrSeenAt = now();
        if (raw.stakingStatus === 'unavailable' && saved?.skrSeenAt !== undefined && now() - saved.skrSeenAt < MINUTE) {
          skrSeenAt = saved.skrSeenAt;
          if (!verified.includes(SKR_MINT)) {
            verified.push(SKR_MINT);
            verified.sort();
            holdings.carriedMints = [SKR_MINT];
          }
        }
        const present = new Set(verified);
        const unverified = new Set(Array.isArray(unverifiedMints) ? unverifiedMints.filter((mint) =>
          mint !== SKR_MINT && !present.has(mint) && isCanonical(mint, 32, 44),
        ) : []);
        if (unverified.size) holdings.unverifiedMints = [...unverified].sort();
        if (Array.isArray(zeroMints)) {
          holdings.zeroMints = [...new Set(zeroMints.filter((mint) =>
            isCanonical(mint, 32, 44) && !present.has(mint) && !unverified.has(mint) &&
            (mint !== SKR_MINT || raw.stakingStatus === 'complete'),
          ))].sort();
        }
        await observe(owner, holdings);
      } catch {
        throw problem(503, 'Could not refresh mainnet holdings.');
      }
      snapshots.delete(owner);
      const mintCount = holdings.mints.length + (holdings.zeroMints?.length ?? 0) + (holdings.unverifiedMints?.length ?? 0);
      if (home || mintCount <= MAX_CACHED_MINTS) {
        if (!home && snapshots.size - Number(snapshots.has(HOME_WALLET)) >= PARK_CACHE_SIZE) {
          snapshots.delete([...snapshots.keys()].find((key) => key !== HOME_WALLET));
        }
        const ttl = holdings.stakingStatus === 'unavailable' ? PARTIAL_PARK_TTL : home ? MINUTE : 5000;
        snapshots.set(owner, { holdings, skrSeenAt, expiresAt: now() + ttl });
      }
      return holdings;
    }).finally(() => pending.delete(owner));
    pending.set(owner, request);
    return request;
  };
}

export function parkWalletQuery(url) {
  const fresh = singleParam(url, 'fresh', '0');
  if (fresh !== '0' && fresh !== '1') throw problem(400, 'fresh must be 0 or 1.');
  return { owner: ownerParam(url, HOME_WALLET), fresh: fresh === '1' };
}

async function readWalletBody(request) {
  if (Number(request.headers['content-length']) > BODY_LIMIT) throw problem(413, 'Wallet request body is too large.');
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers['content-type'] ?? '')) {
    throw problem(415, 'Wallet requests require application/json.');
  }
  const chunks = [];
  let size = 0;
  const iterator = request.iterator({ destroyOnReturn: false });
  let timeout;
  const deadline = new Promise((_, reject) => {
    timeout = setTimeout(() => reject(problem(408, 'Wallet request body took too long.')), 5000);
    timeout.unref();
  });
  try {
    for (;;) {
      const { value, done } = await Promise.race([iterator.next(), deadline]);
      if (done) break;
      size += value.length;
      if (size > BODY_LIMIT) throw problem(413, 'Wallet request body is too large.');
      chunks.push(value);
    }
  } finally {
    clearTimeout(timeout);
    // The error response closes the socket if the iterator is still waiting.
    void iterator.return().catch(() => {});
  }
  let parsed;
  try {
    parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
  } catch {
    throw problem(400, 'Wallet request body contains invalid JSON.');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw problem(400, 'Wallet request body must be a JSON object.');
  }
  walletAddress(parsed.owner, 'owner');
  return parsed;
}

let verifiedRpc;

function loadMainnetRpc() {
  const endpoint = process.env.ZOO_MAINNET_RPC_URL;
  const time = Date.now();
  if (verifiedRpc?.endpoint === endpoint && verifiedRpc?.expiresAt > time) return verifiedRpc.connection;
  const entry = {
    endpoint,
    expiresAt: time + MINUTE,
    connection: Promise.all([import('./wallet-transaction.mjs'), import('@solana/web3.js')])
      .then(async ([{ getMainnetConnection }, { PublicKey }]) => ({
        connection: await getMainnetConnection(),
        publicKey: (value) => new PublicKey(value),
      })).catch((error) => {
        if (verifiedRpc === entry) verifiedRpc = undefined;
        throw error;
      }),
  };
  verifiedRpc = entry;
  return entry.connection;
}

async function rpcRead(loadRpc, read) {
  try {
    return await read(await loadRpc());
  } catch (error) {
    const unavailable = [429, 503].includes(error?.status) || /\b429\b/.test(error?.message ?? '') ||
      error?.name === 'TimeoutError' || error?.name === 'AbortError';
    throw problem(unavailable ? 503 : 502, 'Solana mainnet RPC is unavailable.');
  }
}

function rawAmount(amount) {
  if (typeof amount !== 'string' || !amount.length || amount.length > 20 || /\D/.test(amount)) throw new Error('Invalid token account amount.');
  const value = BigInt(amount);
  if (value > U64_MAX) throw new Error('Invalid token account amount.');
  return value;
}

function ownedTokenAccounts(connection, owner, publicKey, commitment = 'confirmed') {
  return Promise.all([TOKEN, TOKEN_2022].map((program) => connection.getParsedTokenAccountsByOwner(
    owner, { programId: publicKey(program) }, commitment,
  )));
}

function* tokenRows(replies, owner) {
  for (const [index, reply] of replies.entries()) {
    if (!Array.isArray(reply.value)) throw new Error('Invalid RPC token account response.');
    const program = index === 0 ? TOKEN : TOKEN_2022;
    for (const { account, pubkey } of reply.value) {
      const parsed = account?.data?.parsed;
      const info = parsed?.info;
      if (account?.owner?.toString() !== program || parsed?.type !== 'account' || info?.owner !== owner ||
          typeof info.mint !== 'string' || typeof info.tokenAmount?.amount !== 'string') {
        throw new Error('Invalid RPC token account.');
      }
      yield { address: pubkey?.toString(), program, info };
    }
  }
}

function balanceMints(url) {
  const list = (singleParam(url, 'mints') ?? '').split(',');
  if (list.length > MAX_BALANCE_MINTS) throw problem(400, `Request at most ${MAX_BALANCE_MINTS} mints.`);
  return [...new Set(list.map((mint) => walletAddress(mint, 'mint')))];
}

async function balancesFor(url, loadRpc) {
  const owner = ownerParam(url);
  const mints = balanceMints(url);
  const tokens = mints.filter((mint) => mint !== NATIVE_SOL);
  const balances = await rpcRead(loadRpc, async ({ connection, publicKey }) => {
    const address = publicKey(owner);
    const commitment = 'confirmed';
    const [lamports, mintReply, holdings] = await Promise.all([
      mints.includes(NATIVE_SOL) ? connection.getBalance(address, commitment) : 0,
      tokens.length ? connection.getMultipleParsedAccounts(tokens.map(publicKey), { commitment }) : { value: [] },
      tokens.length ? ownedTokenAccounts(connection, address, publicKey) : [],
    ]);
    if (!Number.isSafeInteger(lamports) || lamports < 0 ||
        !Array.isArray(mintReply.value) || mintReply.value.length !== tokens.length) {
      throw new Error('Invalid RPC balance response.');
    }
    const byMint = new Map([[NATIVE_SOL, { mint: NATIVE_SOL, decimals: 9, amount: BigInt(lamports) }]]);
    for (const [index, account] of mintReply.value.entries()) {
      const program = account?.owner?.toString();
      const parsed = account?.data?.parsed;
      if ((program !== TOKEN && program !== TOKEN_2022) || parsed?.type !== 'mint') continue;
      const decimals = parsed.info?.decimals;
      if (!Number.isInteger(decimals) || decimals < 0 || decimals > 255) throw new Error('Invalid mint decimals.');
      const mint = tokens[index];
      byMint.set(mint, { mint, program, decimals, amount: 0n });
    }
    for (const { program, info } of tokenRows(holdings, owner)) {
      const balance = byMint.get(info.mint);
      // Wrapped SOL in a token account is distinct from spendable SOL.
      if (!balance?.program) continue;
      if (balance.program !== program || info.tokenAmount.decimals !== balance.decimals) {
        throw new Error('Invalid RPC token account.');
      }
      balance.amount += rawAmount(info.tokenAmount.amount);
    }
    return mints.map((mint) => byMint.get(mint));
  });

  if (balances.some((balance) => !balance)) throw problem(422, 'Requested address is not an SPL token mint.');
  return { balances: balances.map(({ mint, amount, decimals }) => ({ mint, amount: amount.toString(), decimals })) };
}

async function confirmationFor(url, loadRpc) {
  const signature = singleParam(url, 'signature');
  if (!isCanonical(signature, 64, 88)) throw problem(400, 'Expected a canonical Solana signature.');
  const requestedHeight = singleParam(url, 'lastValidBlockHeight');
  const lastValidHeight = Number(requestedHeight);
  if (requestedHeight !== undefined &&
      (!Number.isSafeInteger(lastValidHeight) || lastValidHeight <= 0 || String(lastValidHeight) !== requestedHeight)) {
    throw problem(400, 'lastValidBlockHeight must be a positive integer.');
  }
  return rpcRead(loadRpc, async ({ connection }) => {
    const { value } = await connection.getSignatureStatuses([signature], { searchTransactionHistory: true });
    if (!Array.isArray(value) || value.length !== 1) throw new Error('Invalid RPC signature response.');
    const entry = value[0];
    if (entry !== null) {
      const status = entry.confirmationStatus ?? (entry.confirmations === null ? 'finalized' : 'processed');
      if (status === 'confirmed' || status === 'finalized') return { status: entry.err == null ? status : 'failed' };
      return { status: 'pending' };
    }
    if (requestedHeight === undefined) return { status: 'pending' };
    const height = await connection.getBlockHeight('finalized');
    if (!Number.isSafeInteger(height) || height < 0) throw new Error('Invalid RPC block height.');
    // Older signatures can fall out of the node's history. A negative lookup
    // only establishes expiry while the transaction was valid recently.
    if (height <= lastValidHeight || height - lastValidHeight > EXPIRY_LOOKBACK_BLOCKS) return { status: 'pending' };
    const transaction = await connection.getTransaction(signature, { commitment: 'finalized', maxSupportedTransactionVersion: 0 });
    if (transaction === null) return { status: 'expired' };
    if (!transaction.meta || !('err' in transaction.meta)) return { status: 'pending' };
    return { status: transaction.meta.err == null ? 'finalized' : 'failed' };
  });
}

function skrBuildInput({ owner, guardian, action, amountRaw }) {
  if (!SKR_ACTIONS.has(action)) throw problem(400, 'Unknown SKR staking action.');
  const input = { owner, guardian: walletAddress(guardian, 'guardian'), action };
  if (action === 'cancel' || action === 'withdraw') {
    if (amountRaw !== undefined) throw problem(400, 'This action applies to the whole unstaking amount.');
    return input;
  }
  try {
    const amount = rawAmount(amountRaw);
    if (amount <= 0n || String(amount) !== amountRaw) throw new Error('Invalid staking amount.');
  } catch {
    throw problem(400, 'amountRaw must be a positive integer in SKR base units.');
  }
  return { ...input, amountRaw };
}

export function createWalletRoutes({
  isCaptureMint,
  loadCapture = async (options) => (await import('./capture.mjs')).createCaptureService(options),
  loadPools = async () => (await import('./pools.mjs')).createPoolService(),
  loadBoosts,
  loadCosmetics,
  loadRpc = loadMainnetRpc,
  readSkr = getSkrPosition,
  buildSkr = buildSkrTransaction,
  ...limits
} = {}) {
  const takeBudget = createRequestBudget(limits);
  let capture;
  let pool;
  const captureService = () => capture ??= Promise.resolve().then(() => loadCapture({ isCaptureMint })).catch((error) => {
    capture = undefined;
    throw error;
  });
  const poolService = () => pool ??= Promise.resolve().then(loadPools).catch((error) => {
    pool = undefined;
    throw error;
  });

  async function handle(path, request, url) {
    if (path === '/api/wallet/balances') return balancesFor(url, loadRpc);
    if (path === '/api/wallet/confirmation') return confirmationFor(url, loadRpc);
    if (path === '/api/wallet/skr/position') return readSkr({ owner: ownerParam(url) });
    if (path === '/api/wallet/cosmetics') {
      if (!loadCosmetics) throw problem(503, 'Cosmetics service unavailable.');
      const cosmetics = await loadCosmetics();
      await cosmetics.ready;
      return cosmetics.entitlementsFor(ownerParam(url));
    }
    if (path === '/api/wallet/pools') {
      const mint = walletAddress(singleParam(url, 'mint'), 'mint');
      const owner = ownerParam(url);
      return (await poolService()).list({ mint, owner });
    }
    const body = await readWalletBody(request);
    if (path === '/api/wallet/skr/build') return buildSkr(skrBuildInput(body));
    if (path === '/api/wallet/boost/build' || path === '/api/wallet/boost/confirm') {
      if (!loadBoosts) throw problem(503, 'Boost service unavailable.');
      const boosts = await loadBoosts();
      return path.endsWith('/build') ? boosts.build(body) : boosts.confirm(body);
    }
    if (path === '/api/wallet/cosmetic/build' || path === '/api/wallet/cosmetic/confirm') {
      if (!loadCosmetics) throw problem(503, 'Cosmetics service unavailable.');
      const cosmetics = await loadCosmetics();
      return path.endsWith('/build') ? cosmetics.build(body) : cosmetics.confirm(body);
    }
    const service = await (path.startsWith('/api/wallet/capture/') ? captureService() : poolService());
    return path.endsWith('/quote') ? service.quote(body) : service.build(body);
  }

  return async function handleWalletRoute(request, response, url, json) {
    response.setHeader('vary', 'Origin');
    const origin = request.headers.origin;
    const allowed = allowsWalletOrigin(request, origin);
    if (allowed) response.setHeader('access-control-allow-origin', origin);
    const method = methods.get(url.pathname);
    let release;
    try {
      if (!method) throw problem(404, 'Unknown wallet endpoint.');
      if (origin !== undefined && !allowed) throw problem(403, 'Wallet origin is not allowed.');
      response.setHeader('allow', `${method}, OPTIONS`);
      if (request.method === 'OPTIONS') {
        const requested = request.headers['access-control-request-method'];
        if (requested && requested !== method) throw problem(405, 'Method not allowed.');
        response.writeHead(204, {
          'access-control-allow-methods': `${method}, OPTIONS`,
          'access-control-allow-headers': 'content-type',
          'access-control-max-age': '600',
        });
        response.end();
        return;
      }
      if (request.method !== method) throw problem(405, 'Method not allowed.');
      release = takeBudget(request, response);
      const result = await handle(url.pathname, request, url);
      const status = url.pathname.endsWith('/confirm') && result?.status === 'pending' ? 202 : 200;
      json(response, status, result);
    } catch (error) {
      const knownStatus = Number.isInteger(error?.status) && ((error.status >= 400 && error.status < 500) || [502, 503, 504].includes(error.status));
      const status = knownStatus ? error.status : 500;
      const body = { error: knownStatus ? error.message : 'Wallet request failed.' };
      if (error?.fallbackUrl === FALLBACK_SWAP) body.fallbackUrl = FALLBACK_SWAP;
      if (!request.complete) response.setHeader('connection', 'close');
      if (!response.destroyed) json(response, status, body);
    } finally {
      release?.();
    }
  };
}
