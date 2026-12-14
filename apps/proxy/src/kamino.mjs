import { DEFAULT_PUBLIC_KEY, Kamino, WRAPPED_SOL_MINT, getAssociatedTokenAddress } from '@kamino-finance/kliquidity-sdk';
import { getWhirlpoolStrategyDecoder, WHIRLPOOL_STRATEGY_DISCRIMINATOR } from '@kamino-finance/kliquidity-sdk/dist/@codegen/kliquidity/accounts/whirlpoolStrategy.js';
import { createDefaultRpcTransport, createNoopSigner, createSolanaRpcFromTransport, isSignerRole, isWritableRole } from '@solana/kit';
import { getTransferSolInstruction } from '@solana-program/system';
import { TOKEN_PROGRAM_ADDRESS, getCreateAssociatedTokenIdempotentInstruction, getSyncNativeInstruction, getTokenDecoder } from '@solana-program/token';
import Decimal from 'decimal.js';

const TOKEN_2022_PROGRAM = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
const API = 'https://api.kamino.finance';
const STRATEGY_STATUS = { live: 2, deprecated: 3 };
const CATALOG_TTL_MS = 90_000;
const RPC_TIMEOUT_MS = 8_000;
const TOKEN_ACCOUNT_BATCH = 100;
const tokenDecoder = getTokenDecoder();
const strategyDecoder = getWhirlpoolStrategyDecoder();
const strategyDiscriminator = Buffer.from(WHIRLPOOL_STRATEGY_DISCRIMINATOR);

export function poolError(status, message) {
  return Object.assign(new Error(message), { status, statusCode: status });
}

function readTokenAmount(account, { owner, mint, program }) {
  if (account === null) return 0n;
  if (account?.owner !== program || account.data?.[1] !== 'base64') {
    throw poolError(502, 'Solana returned an invalid token account.');
  }
  const token = tokenDecoder.decode(Buffer.from(account.data[0], 'base64'));
  if (token.owner !== owner || token.mint !== mint) {
    throw poolError(502, 'Solana returned an unexpected token account.');
  }
  return token.amount;
}

function tokenProgram(program) {
  return program === DEFAULT_PUBLIC_KEY ? TOKEN_PROGRAM_ADDRESS : program;
}

function matchesStrategy(pool, state) {
  return state?.tokenAMint === pool.tokenAMint && state.tokenBMint === pool.tokenBMint && state.sharesMint === pool.shareMint;
}

function supportsStrategy(state) {
  return [0n, 1n, 2n].includes(state.strategyDex) && [state.tokenATokenProgram, state.tokenBTokenProgram]
    .map(tokenProgram).every((program) => program === TOKEN_PROGRAM_ADDRESS || program === TOKEN_2022_PROGRAM);
}

function kaminoInstruction(instruction) {
  return {
    programId: instruction.programAddress,
    accounts: (instruction.accounts ?? []).map(({ address, role }) => ({
      pubkey: address,
      isSigner: isSignerRole(role),
      isWritable: isWritableRole(role),
    })),
    data: Buffer.from(instruction.data ?? []).toString('base64'),
  };
}

function uiAmount(amount, decimals) {
  return new Decimal(amount).div(Decimal.pow(10, decimals));
}

function estimateNewAccountRent(accounts, existing, simulated, tokenAmounts) {
  let total = 0n;
  for (const [index, account] of accounts.entries()) {
    if (existing[index]) continue;
    const lamports = simulated[index].lamports;
    if (!Number.isSafeInteger(lamports) || lamports < 0) return null;
    const balance = account.mint === WRAPPED_SOL_MINT ? tokenAmounts[index] : 0n;
    if (BigInt(lamports) < balance) return null;
    total += BigInt(lamports) - balance;
  }
  return total.toString();
}

export function createKaminoAdapter({
  fetchImpl = globalThis.fetch,
  rpcUrl = process.env.ZOO_MAINNET_RPC_URL || 'https://api.mainnet-beta.solana.com',
} = {}) {
  const transport = createDefaultRpcTransport({ url: rpcUrl });
  const rpc = createSolanaRpcFromTransport((request) => {
    const timeout = AbortSignal.timeout(RPC_TIMEOUT_MS);
    return transport({ ...request, signal: request.signal ? AbortSignal.any([request.signal, timeout]) : timeout });
  });
  const logger = { info() {}, warn() {}, error() {}, debug() {}, log() {} };
  const kamino = new Kamino('mainnet-beta', rpc, undefined, undefined, undefined, undefined, undefined, undefined, undefined, logger);
  let catalog;

  async function getApi(path) {
    const response = await fetchImpl(`${API}${path}`, { signal: AbortSignal.timeout(RPC_TIMEOUT_MS) });
    if (!response.ok) throw poolError(502, 'Kamino’s liquidity catalog is unavailable.');
    const data = await response.json();
    if (!Array.isArray(data)) throw poolError(502, 'Kamino returned an invalid liquidity catalog.');
    return data;
  }

  function getCatalog() {
    if (!catalog || Date.now() >= catalog.expiresAt) {
      const current = {
        expiresAt: Date.now() + CATALOG_TTL_MS,
        pools: Promise.all([
          getApi('/strategies?env=mainnet-beta&status=LIVE'),
          getApi('/strategies?env=mainnet-beta&status=DEPRECATED').catch(() => []),
        ]).then(([live, deprecated]) => [...live, ...deprecated]).catch(() => {
          if (catalog === current) catalog = undefined;
          throw poolError(502, 'Kamino’s liquidity catalog is unavailable.');
        }),
        metrics: getApi('/strategies/metrics?env=mainnet-beta&status=LIVE')
          .then((rows) => new Map(rows.map((row) => [row?.strategy, row]))).catch(() => new Map()),
      };
      catalog = current;
    }
    return catalog;
  }

  async function readAccounts(addresses) {
    const batches = [];
    for (let offset = 0; offset < addresses.length; offset += TOKEN_ACCOUNT_BATCH) {
      batches.push(rpc.getMultipleAccounts(addresses.slice(offset, offset + TOKEN_ACCOUNT_BATCH), {
        commitment: 'confirmed', encoding: 'base64',
      }).send());
    }
    return (await Promise.all(batches)).flatMap(({ value }) => value);
  }

  async function readStrategies(addresses) {
    const accounts = await readAccounts(addresses);
    return accounts.map((account) => {
      if (account?.owner !== kamino.getProgramID() || account.data?.[1] !== 'base64') return null;
      const bytes = Buffer.from(account.data[0], 'base64');
      if (!bytes.subarray(0, strategyDiscriminator.length).equals(strategyDiscriminator)) return null;
      return strategyDecoder.decode(bytes);
    });
  }

  async function tokenAccount(owner, mint, program = TOKEN_PROGRAM_ADDRESS) {
    const address = await getAssociatedTokenAddress(mint, owner, program);
    return { address, owner, mint, program };
  }

  async function readShares(owner, pools) {
    const shares = await Promise.all(pools.map(({ shareMint }) => tokenAccount(owner, shareMint)));
    const accounts = await readAccounts(shares.map(({ address }) => address));
    return accounts.map((account, index) => readTokenAmount(account, shares[index]));
  }

  async function prepare(pool, { owner, action, amountA, amountB, shares }) {
    const [strategy] = await readStrategies([pool.address]);
    if (!matchesStrategy(pool, strategy) || !supportsStrategy(strategy)) {
      throw poolError(409, 'This liquidity vault cannot be prepared in Pawkaroo. Open the vault on Kamino.');
    }
    if (action === 'deposit' && (strategy.depositBlocked || strategy.creationStatus !== STRATEGY_STATUS.live)) {
      throw poolError(409, 'Kamino deposits are paused for this vault.');
    }
    if (action === 'withdraw' && (strategy.withdrawBlocked || !Object.values(STRATEGY_STATUS).includes(strategy.creationStatus))) {
      throw poolError(409, 'Kamino withdrawals are paused for this vault.');
    }

    const signer = createNoopSigner(owner);
    const strategyWithAddress = { address: pool.address, strategy };
    const accounts = await Promise.all([
      tokenAccount(owner, strategy.tokenAMint, tokenProgram(strategy.tokenATokenProgram)),
      tokenAccount(owner, strategy.tokenBMint, tokenProgram(strategy.tokenBTokenProgram)),
      tokenAccount(owner, strategy.sharesMint),
    ]);
    const simulationAccounts = accounts.map(({ address }) => address);
    const existing = await readAccounts(simulationAccounts);
    const before = existing.map((account, index) => readTokenAmount(account, accounts[index]));
    const instructions = [];
    for (const [index, account] of accounts.entries()) {
      if (!existing[index]) instructions.push(getCreateAssociatedTokenIdempotentInstruction({
        payer: signer, owner, mint: account.mint, ata: account.address, tokenProgram: account.program,
      }));
    }

    const wrapped = [0n, 0n];
    if (action === 'deposit') {
      const maxima = [BigInt(amountA), BigInt(amountB)];
      for (const [index, maximum] of maxima.entries()) {
        const account = accounts[index];
        if (maximum <= before[index]) continue;
        if (account.mint !== WRAPPED_SOL_MINT) {
          throw poolError(422, 'The wallet’s associated token account cannot cover a deposit amount.');
        }
        wrapped[index] = maximum - before[index];
        instructions.push(
          getTransferSolInstruction({ source: signer, destination: account.address, amount: wrapped[index] }),
          getSyncNativeInstruction({ account: account.address }),
        );
      }
      instructions.push(await kamino.deposit(strategyWithAddress,
        uiAmount(amountA, strategy.tokenAMintDecimals.toString()),
        uiAmount(amountB, strategy.tokenBMintDecimals.toString()), signer));
    } else {
      if (BigInt(shares) > before[2]) throw poolError(422, 'The wallet does not hold enough available vault shares.');
      const amount = uiAmount(shares, strategy.sharesMintDecimals.toString());
      const withdraw = await kamino.withdrawShares(strategyWithAddress, amount, signer);
      instructions.push(...withdraw.prerequisiteIxs, withdraw.withdrawIx);
    }

    const lookupTables = strategy.strategyLookupTable === DEFAULT_PUBLIC_KEY ? [] : [strategy.strategyLookupTable];
    return {
      instructions: instructions.map(kaminoInstruction), lookupTables, simulationAccounts,
      measure(after) {
        if (!Array.isArray(after) || after.length !== accounts.length || after.some((account) => !account)) {
          throw poolError(502, 'Solana did not return the simulated vault balances.');
        }
        const afterAmounts = after.map((account, index) => readTokenAmount(account, accounts[index]));
        const deltas = afterAmounts.map((value, index) => value - before[index]);
        const costs = {
          expectedWrapLamports: (wrapped[0] + wrapped[1]).toString(),
          estimatedRentLamports: estimateNewAccountRent(accounts, existing, after, afterAmounts),
        };
        if (action === 'deposit') {
          const spentA = wrapped[0] - deltas[0];
          const spentB = wrapped[1] - deltas[1];
          if (deltas[2] <= 0n || spentA < 0n || spentB < 0n || spentA > BigInt(amountA) || spentB > BigInt(amountB)) {
            throw poolError(422, 'Kamino did not simulate a deposit within the requested amounts.');
          }
          return { expectedShares: deltas[2].toString(), expectedAmountA: spentA.toString(), expectedAmountB: spentB.toString(), ...costs };
        }
        if (deltas[2] !== -BigInt(shares) || deltas[0] < 0n || deltas[1] < 0n || deltas[0] + deltas[1] === 0n) {
          throw poolError(422, 'Kamino did not simulate a withdrawal for the requested shares.');
        }
        const protocolWithdrawalFeeBps = strategy.withdrawFee <= 10_000n ? Number(strategy.withdrawFee) : null;
        return { expectedAmountA: deltas[0].toString(), expectedAmountB: deltas[1].toString(), protocolWithdrawalFeeBps, ...costs };
      },
    };
  }

  return { getCatalog, readStrategies, readShares, prepare };
}

export function getPoolAvailability(pool, strategy) {
  if (!matchesStrategy(pool, strategy) || !supportsStrategy(strategy)) return { canDeposit: false, canWithdraw: false };
  return {
    canDeposit: pool.status === 'LIVE' && strategy.creationStatus === STRATEGY_STATUS.live && !strategy.depositBlocked,
    canWithdraw: Object.values(STRATEGY_STATUS).includes(strategy.creationStatus) && !strategy.withdrawBlocked,
  };
}
