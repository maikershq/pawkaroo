import { randomUUID } from 'node:crypto';
import { addressOf, base58Decode } from '../../../packages/core/src/tx.js';
import { fixtureIdForMint } from './discoveries.mjs';
import { TREASURY_VAULT, assertTreasuryDestination, treasuryTokenAccount } from './treasury-registry.ts';
import { parseWalletOwner, prepareWalletTransaction } from './wallet-transaction.mjs';

export const PLATFORM_FEE_BPS = 50;
const JUPITER_BUILD = 'https://api.jup.ag/swap/v2/build';
const JUPITER_SWAP = 'https://jup.ag/swap';
const JUPITER_PROGRAM = 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4';
const JUPITER_EVENT_AUTHORITY = 'D8cy77BBepLMngZx6ZukaTff5hCt1HrWyKk3Hnd9oitf';
const ROUTE_V2 = 'bb64facc31c4af14';
const SHARED_ROUTE_V2 = 'd19853937cfed8e9';
const SOL_MINT = 'So11111111111111111111111111111111111111112';
const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const PAYMENT_MINTS = new Set([SOL_MINT, USDC_MINT]);
const SYSTEM_PROGRAM = '11111111111111111111111111111111';
const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const TOKEN_2022_PROGRAM = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
const ASSOCIATED_TOKEN_PROGRAM = 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL';
const COMPUTE_BUDGET_PROGRAM = 'ComputeBudget111111111111111111111111111111';
const QUOTE_LIFETIME_MS = 30_000;
const MAX_ACTIVE_QUOTES = 512;
const MAX_U64 = (1n << 64n) - 1n;
const BPS_DENOMINATOR = 10_000n;

const fail = (status, message) => Object.assign(new Error(message), { status });
const providerError = (status, message) => Object.assign(fail(status, message), { fallbackUrl: JUPITER_SWAP });
const invalidRoute = () => providerError(502, 'Jupiter returned an unusable swap route. Request a new quote.');

function isPublicKey(value) {
  return typeof value === 'string'
    && value.length >= 32 && value.length <= 44
    && !/[^1-9A-HJ-NP-Za-km-z]/.test(value)
    && base58Decode(value).length === 32;
}

function requirePublicKey(value, name) {
  if (!isPublicKey(value)) throw fail(400, `${name} must be a Solana public key.`);
}

function parseAmount(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > 20 || /\D/.test(value)) return null;
  const amount = BigInt(value);
  return amount <= MAX_U64 ? amount : null;
}

function readSlippage(value) {
  const slippage = typeof value === 'string' && /^[0-9]{1,4}$/.test(value) ? Number(value) : value;
  if (!Number.isInteger(slippage) || slippage < 1 || slippage > 1500) {
    throw fail(400, 'slippageBps must be a whole number between 1 and 1500.');
  }
  return slippage;
}

function isInstruction(instruction, owner) {
  return isPublicKey(instruction?.programId)
    && typeof instruction.data === 'string'
    && Buffer.from(instruction.data, 'base64').toString('base64') === instruction.data
    && Array.isArray(instruction.accounts)
    && instruction.accounts.every((account) => isPublicKey(account?.pubkey)
      && typeof account.isSigner === 'boolean'
      && typeof account.isWritable === 'boolean'
      && (!account.isSigner || account.pubkey === owner));
}

const writable = (pubkey) => ({ pubkey, isSigner: false, isWritable: true });
const signer = (pubkey, isWritable = false) => ({ pubkey, isSigner: true, isWritable });
const readonly = (pubkey) => ({ pubkey, isSigner: false, isWritable: false });
const ata = (owner, mint, program) => addressOf([owner, program, mint].map(base58Decode), ASSOCIATED_TOKEN_PROGRAM);
const tokenProgramFor = (mint, program) => program === TOKEN_PROGRAM || (!PAYMENT_MINTS.has(mint) && program === TOKEN_2022_PROGRAM);

function accountMatches(account, expected) {
  return account?.pubkey === expected.pubkey && account.isSigner === expected.isSigner && account.isWritable === expected.isWritable;
}

function accountsMatch(actual, expected) {
  return actual.length === expected.length && expected.every((account, i) => accountMatches(actual[i], account));
}

function nativeFeeTransfer(owner, destination, lamports) {
  assertTreasuryDestination(destination);
  const data = Buffer.alloc(12);
  data.writeUInt32LE(2, 0);
  data.writeBigUInt64LE(lamports, 4);
  return {
    programId: SYSTEM_PROGRAM,
    accounts: [signer(owner, true), writable(destination)],
    data: data.toString('base64'),
  };
}

function assertSwapInstruction(route, { owner, inputMint, outputMint, inAmount, outAmount, slippageBps, feeBps = 0, feeAccount = null }) {
  const { accounts, data } = route.swapInstruction;
  const bytes = Buffer.from(data, 'base64');
  const discriminator = bytes.subarray(0, 8).toString('hex');
  const shared = discriminator === SHARED_ROUTE_V2;
  const offset = shared ? 9 : 8;
  // Exact-in V2 layouts from the deployed Jupiter Aggregator IDL. Both place
  // amounts and fee fields before the variable-length DEX route plan.
  if ((!shared && discriminator !== ROUTE_V2) || bytes.length <= offset + 26
    || bytes.readBigUInt64LE(offset) !== inAmount || bytes.readBigUInt64LE(offset + 8) !== outAmount
    || bytes.readUInt16LE(offset + 16) !== slippageBps
    || bytes.readUInt16LE(offset + 18) !== feeBps || bytes.readUInt16LE(offset + 20) !== 0
    || bytes.readUInt32LE(offset + 22) !== route.routePlan.length) throw invalidRoute();

  const sourceProgram = accounts[shared ? 8 : 5]?.pubkey;
  const destinationProgram = accounts[shared ? 9 : 6]?.pubkey;
  if (!tokenProgramFor(inputMint, sourceProgram) || !tokenProgramFor(outputMint, destinationProgram)) throw invalidRoute();
  const source = ata(owner, inputMint, sourceProgram);
  const destination = ata(owner, outputMint, destinationProgram);
  const eventAuthority = readonly(JUPITER_EVENT_AUTHORITY);
  const program = readonly(JUPITER_PROGRAM);
  const mintsAndPrograms = [inputMint, outputMint, sourceProgram, destinationProgram].map(readonly);
  const feeAccounts = feeAccount ? [writable(feeAccount)] : [];
  if (shared) {
    const id = bytes[8];
    const authority = addressOf(['authority', Uint8Array.of(id)], JUPITER_PROGRAM);
    const event = id < 16 && accounts[10]?.pubkey === authority ? readonly(authority) : eventAuthority;
    const expectedAccounts = [readonly(authority), signer(owner), writable(source),
      writable(ata(authority, inputMint, sourceProgram)), writable(ata(authority, outputMint, destinationProgram)),
      writable(destination), ...mintsAndPrograms, event, program, ...feeAccounts];
    if (!accountsMatch(accounts.slice(0, expectedAccounts.length), expectedAccounts)) throw invalidRoute();
  } else {
    const recipient = accounts[7]?.pubkey === destination ? writable(destination) : program;
    const expectedAccounts = [signer(owner), writable(source), writable(destination), ...mintsAndPrograms, recipient, eventAuthority, program, ...feeAccounts];
    if (!accountsMatch(accounts.slice(0, expectedAccounts.length), expectedAccounts)) throw invalidRoute();
  }
  return { source, destination, sourceProgram, destinationProgram };
}

function assertAncillaryInstructions(route, { owner, inputMint, outputMint, inAmount, source, destination, sourceProgram, destinationProgram }) {
  if (route.computeBudgetInstructions.length > 1 || route.otherInstructions.length !== 0) throw invalidRoute();
  for (const instruction of route.computeBudgetInstructions) {
    const data = Buffer.from(instruction.data, 'base64');
    if (instruction.programId !== COMPUTE_BUDGET_PROGRAM || instruction.accounts.length || data.length !== 9 || data[0] !== 3) throw invalidRoute();
  }

  const accountsToCreate = new Map([
    [source, [writable(source), readonly(owner), readonly(inputMint), readonly(SYSTEM_PROGRAM), readonly(sourceProgram)]],
    [destination, [writable(destination), readonly(owner), readonly(outputMint), readonly(SYSTEM_PROGRAM), readonly(destinationProgram)]],
  ]);
  let nativeFunding = false;
  let nativeSynced = false;
  for (const instruction of route.setupInstructions) {
    const { programId, accounts } = instruction;
    const data = Buffer.from(instruction.data, 'base64');
    if (programId === ASSOCIATED_TOKEN_PROGRAM) {
      const account = accounts[1]?.pubkey;
      const expected = accountsToCreate.get(account);
      if (instruction.data !== 'AQ==' || !expected || !accountsMatch(accounts, [signer(owner, true), ...expected])) throw invalidRoute();
      accountsToCreate.delete(account);
    } else if (inputMint === SOL_MINT && programId === SYSTEM_PROGRAM) {
      if (nativeFunding || data.length !== 12 || data.readUInt32LE(0) !== 2 || data.readBigUInt64LE(4) !== inAmount
        || !accountsMatch(accounts, [signer(owner, true), writable(source)])) throw invalidRoute();
      nativeFunding = true;
    } else if (inputMint === SOL_MINT && programId === TOKEN_PROGRAM) {
      if (!nativeFunding || nativeSynced || instruction.data !== 'EQ==' || !accountsMatch(accounts, [writable(source)])) throw invalidRoute();
      nativeSynced = true;
    } else {
      throw invalidRoute();
    }
  }
  if (inputMint === SOL_MINT && !nativeSynced) throw invalidRoute();

  const wrapped = inputMint === SOL_MINT ? source : outputMint === SOL_MINT ? destination : null;
  const cleanup = route.cleanupInstruction;
  if (wrapped) {
    const expectedAccounts = [writable(wrapped), writable(owner), signer(owner)];
    if (cleanup?.programId !== TOKEN_PROGRAM || cleanup.data !== 'CQ==' || !accountsMatch(cleanup.accounts, expectedAccounts)) throw invalidRoute();
  } else if (cleanup != null) {
    throw invalidRoute();
  }
}

function parseRoute(route, { owner, inputMint, outputMint, inAmount, slippageBps, feeBps = 0, feeAccount = null }) {
  const outAmount = parseAmount(route?.outAmount);
  const minOutAmount = parseAmount(route?.otherAmountThreshold);
  const impact = typeof route?.priceImpactPct === 'string' && route.priceImpactPct.trim()
    ? Number(route.priceImpactPct) * 100 : NaN;
  if (!route || route.inputMint !== inputMint || route.outputMint !== outputMint
    || route.inAmount !== inAmount || route.slippageBps !== slippageBps || route.swapMode !== 'ExactIn'
    || outAmount === null || outAmount === 0n || minOutAmount === null || minOutAmount === 0n
    || minOutAmount > outAmount || !Number.isFinite(impact)
    || !Array.isArray(route.routePlan) || route.routePlan.length === 0
    || route.swapInstruction?.programId !== JUPITER_PROGRAM || route.tipInstruction != null
    || route.transactionVersion !== 0 || !Array.isArray(route.computeBudgetInstructions)
    || !Array.isArray(route.setupInstructions) || !Array.isArray(route.otherInstructions)) {
    throw invalidRoute();
  }
  if (minOutAmount !== (outAmount * BigInt(10_000 - slippageBps) + 9_999n) / 10_000n) throw invalidRoute();

  const instructions = [
    ...route.computeBudgetInstructions,
    ...route.setupInstructions,
    route.swapInstruction,
    ...(route.cleanupInstruction == null ? [] : [route.cleanupInstruction]),
    ...route.otherInstructions,
  ];
  const tables = route.addressesByLookupTableAddress;
  if (tables != null && (typeof tables !== 'object' || Array.isArray(tables))) throw invalidRoute();

  const lookupTables = Object.keys(tables ?? {});
  if (!instructions.every((instruction) => isInstruction(instruction, owner)) || !lookupTables.every(isPublicKey)) throw invalidRoute();
  const swap = { owner, inputMint, outputMint, inAmount: BigInt(inAmount), outAmount, slippageBps, feeBps, feeAccount };
  assertAncillaryInstructions(route, { ...swap, ...assertSwapInstruction(route, swap) });

  return { outAmount: String(outAmount), minOutAmount: String(minOutAmount), priceImpactPct: String(impact), instructions, lookupTables };
}

export function createCaptureService({
  fetchImpl = globalThis.fetch,
  prepareTransaction = prepareWalletTransaction,
  now = Date.now,
  apiKey = process.env.JUPITER_API_KEY,
  isCaptureMint = (mint) => Boolean(fixtureIdForMint(mint)),
} = {}) {
  const quotes = new Map();

  async function quote({ owner, inputMint, outputMint, amount, slippageBps = 100 } = {}) {
    parseWalletOwner(owner);
    requirePublicKey(inputMint, 'inputMint');
    requirePublicKey(outputMint, 'outputMint');
    if (inputMint === outputMint) throw fail(400, 'Choose two different tokens to swap.');
    const rawAmount = parseAmount(amount);
    if (rawAmount === null || rawAmount === 0n) throw fail(400, 'amount must be a positive u64 string in base units.');
    const inAmount = String(rawAmount);
    const slippage = readSlippage(slippageBps);
    const paymentInput = PAYMENT_MINTS.has(inputMint);
    const paymentOutput = PAYMENT_MINTS.has(outputMint);
    const otherMint = paymentInput ? outputMint : inputMint;
    if ((!paymentInput && !paymentOutput) || (!PAYMENT_MINTS.has(otherMint) && !await isCaptureMint(otherMint))) {
      throw fail(422, 'Swap a supported token with SOL or USDC.');
    }

    const usesUsdcFee = inputMint === USDC_MINT || outputMint === USDC_MINT;
    const feeBpsBig = BigInt(PLATFORM_FEE_BPS);
    const usdcFeeAccount = usesUsdcFee ? treasuryTokenAccount('USDC') : null;
    assertTreasuryDestination(usesUsdcFee ? usdcFeeAccount : TREASURY_VAULT);
    const solInputFee = !usesUsdcFee && inputMint === SOL_MINT ? (rawAmount * feeBpsBig) / BPS_DENOMINATOR : 0n;
    const swapInAmount = String(rawAmount - solInputFee);

    const url = new URL(JUPITER_BUILD);
    const params = {
      taker: owner, inputMint, outputMint, amount: swapInAmount, slippageBps: String(slippage),
      // Leave space in the v0 packet for the memo, compute budget, and optional native SOL fee transfer.
      transactionVersion: '0', maxBytes: usesUsdcFee ? '1120' : '1080', wrapAndUnwrapSol: 'true',
    };
    if (usesUsdcFee) {
      params.platformFeeBps = String(PLATFORM_FEE_BPS);
      params.feeAccount = usdcFeeAccount;
    }
    url.search = new URLSearchParams(params);

    const headers = { accept: 'application/json' };
    if (apiKey) headers['x-api-key'] = apiKey;
    let response;
    try {
      response = await fetchImpl(url, { headers, redirect: 'error', signal: AbortSignal.timeout(8_000) });
    } catch {
      throw providerError(503, 'Jupiter is unavailable. Try again shortly.');
    }
    const route = await response.json().catch(() => null);
    if (response.status === 429) throw providerError(503, 'Jupiter is busy. Wait a few seconds and retry.');
    if (response.status === 401 || response.status === 403) {
      throw providerError(503, 'Jupiter declined access from the Pawkaroo proxy.');
    }
    if (response.status === 400 && route?.error === 'No routes found') {
      throw providerError(422, 'Jupiter found no swap route for this token pair and amount.');
    }
    if (!response.ok) throw providerError(502, 'Jupiter could not quote this swap.');

    const parsed = parseRoute(route, {
      owner, inputMint, outputMint, inAmount: swapInAmount, slippageBps: slippage,
      feeBps: usesUsdcFee ? PLATFORM_FEE_BPS : 0, feeAccount: usdcFeeAccount,
    });

    let outAmount = BigInt(parsed.outAmount);
    let minOutAmount = BigInt(parsed.minOutAmount);
    let platformFeeAmount;
    const instructions = [...parsed.instructions];
    if (usesUsdcFee) {
      platformFeeAmount = inputMint === USDC_MINT
        ? (rawAmount * feeBpsBig) / BPS_DENOMINATOR
        : (outAmount * feeBpsBig) / (BPS_DENOMINATOR - feeBpsBig);
    } else if (inputMint === SOL_MINT) {
      platformFeeAmount = solInputFee;
      if (platformFeeAmount > 0n) instructions.push(nativeFeeTransfer(owner, TREASURY_VAULT, platformFeeAmount));
    } else {
      platformFeeAmount = (minOutAmount * feeBpsBig) / BPS_DENOMINATOR;
      if (platformFeeAmount > 0n) {
        outAmount -= platformFeeAmount;
        minOutAmount -= platformFeeAmount;
        instructions.push(nativeFeeTransfer(owner, TREASURY_VAULT, platformFeeAmount));
      }
    }

    const issuedAt = now();
    for (const [id, entry] of quotes) {
      if (entry.expiresAt > issuedAt) break;
      quotes.delete(id);
    }
    if (quotes.size >= MAX_ACTIVE_QUOTES) quotes.delete(quotes.keys().next().value);
    const quoteId = randomUUID();
    const expiresAt = issuedAt + QUOTE_LIFETIME_MS;
    quotes.set(quoteId, { owner, expiresAt, instructions, lookupTables: parsed.lookupTables });
    return {
      quoteId, expiresAt, inputMint, outputMint, inAmount,
      outAmount: String(outAmount), minOutAmount: String(minOutAmount),
      slippageBps: slippage, priceImpactPct: parsed.priceImpactPct, provider: 'Jupiter',
      platformFeeBps: PLATFORM_FEE_BPS,
      platformFeeMint: usesUsdcFee ? USDC_MINT : SOL_MINT,
      platformFeeAmount: String(platformFeeAmount),
      platformFeeDestination: usesUsdcFee ? usdcFeeAccount : TREASURY_VAULT,
    };
  }

  async function build({ owner, quoteId } = {}) {
    parseWalletOwner(owner);
    if (typeof quoteId !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(quoteId)) {
      throw fail(400, 'A valid quoteId is required.');
    }
    const entry = quotes.get(quoteId);
    const expired = () => fail(410, 'This swap quote is no longer available. Request a new quote.');
    if (!entry || entry.owner !== owner || entry.expiresAt <= now()) throw expired();

    entry.preparation ??= Promise.resolve().then(() => prepareTransaction({
      owner, instructions: entry.instructions, lookupTables: entry.lookupTables, product: 'capture',
    })).catch((error) => {
      delete entry.preparation;
      throw error;
    });
    const prepared = await entry.preparation;
    if (entry.expiresAt <= now()) throw expired();
    return prepared;
  }

  return { quote, build };
}
