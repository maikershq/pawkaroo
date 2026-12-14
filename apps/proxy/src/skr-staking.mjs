import { Connection, PublicKey, SystemProgram, SYSVAR_CLOCK_PUBKEY } from '@solana/web3.js';
import { getMainnetConnection, parseWalletOwner, prepareWalletTransaction } from './wallet-transaction.mjs';

export const SKR_MINT = 'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3';

const PROGRAM = new PublicKey('SKRskrmtL83pcL4YqLWt6iPefDqwXQWHSw9S9vz94BZ');
const MINT = new PublicKey(SKR_MINT);
const TOKEN = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
const ATA_PROGRAM = new PublicKey('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL');
const SYSVAR_OWNER = new PublicKey('Sysvar1111111111111111111111111111111111111');
const OFFICIAL_GUARDIAN = 'DPJ58trLsF9yPrBa2pk6UaRkvqW8hWUYjawe788WBuqr';
const PUBLIC_MAINNET_RPC = 'https://api.mainnet-beta.solana.com';
const REGISTRY_RPC = 'https://docs-demo.solana-mainnet.quiknode.pro/';
const COMMITMENT = 'confirmed';
const GUARDIAN_CACHE_MS = 60_000;
const DECIMALS = 6;
const SHARE_PRICE_SCALE = 1_000_000_000n;
const U64_MAX = (1n << 64n) - 1n;
const MAX_TIMESTAMP_SECONDS = BigInt(Math.floor(Number.MAX_SAFE_INTEGER / 1000));

// Anchor discriminators, Borsh offsets and instruction account order from the
// deployed mainnet IDL account 4aAEUKCcju9iAEAgdeaNz4RC7sCPv63q5g714nw4QY68.
const STAKE_CONFIG_DISCRIMINATOR = Buffer.from('ee972b030b973fb0', 'hex');
const GUARDIAN_DISCRIMINATOR = Buffer.from('85eeffd6d70bbd17', 'hex');
const USER_STAKE_DISCRIMINATOR = Buffer.from('6635a36b098a5799', 'hex');
const [CONFIG, CONFIG_BUMP] = pda('stake_config');
const [VAULT] = pda('stake_vault');
const [EVENT_AUTHORITY] = pda('__event_authority');
let guardianCache;

function pda(seed, ...keys) {
  return PublicKey.findProgramAddressSync([Buffer.from(seed), ...keys.map((key) => key.toBuffer())], PROGRAM);
}

function associatedTokenAccount(owner) {
  return PublicKey.findProgramAddressSync([owner.toBuffer(), TOKEN.toBuffer(), MINT.toBuffer()], ATA_PROGRAM)[0];
}

function failure(status, message) {
  return Object.assign(new Error(message), { status });
}

function invalidAccount(label) {
  return failure(503, `Solana mainnet returned an invalid SKR ${label} account. Try again shortly.`);
}

function parseAddress(value, label) {
  if (typeof value === 'string' && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value)) {
    try {
      const key = new PublicKey(value);
      if (key.toBase58() === value) return key;
    } catch {
      // The decoded address must be exactly 32 bytes.
    }
  }
  throw failure(400, `Invalid ${label} address.`);
}

async function rpcRead(operation) {
  try {
    return await operation();
  } catch (error) {
    if (/\b429\b|too many requests|rate[- ]limit/i.test(error?.message ?? '')) {
      throw failure(429, 'Solana mainnet RPC rate limit reached. Try again shortly.');
    }
    throw failure(503, 'Solana mainnet could not read SKR staking data. Try again shortly.');
  }
}

function accountData(account, owner, size, label, discriminator) {
  if (account?.executable !== false || !(account.owner instanceof PublicKey) || !account.owner.equals(owner) || !Buffer.isBuffer(account.data) ||
    account.data.length < size || (discriminator && !account.data.subarray(0, 8).equals(discriminator))) {
    throw invalidAccount(label);
  }
  return account.data;
}

function u128(data, offset) {
  return data.readBigUInt64LE(offset) | (data.readBigUInt64LE(offset + 8) << 64n);
}

function keyAt(data, offset) {
  return new PublicKey(data.subarray(offset, offset + 32));
}

function uninitialized(account) {
  return account === null || (account?.executable === false && account.owner instanceof PublicKey &&
    account.owner.equals(SystemProgram.programId) && Buffer.isBuffer(account.data) && account.data.length === 0);
}

function readConfig(account) {
  const data = accountData(account, PROGRAM, 193, 'configuration', STAKE_CONFIG_DISCRIMINATOR);
  const vault = keyAt(data, 73);
  const minimumStake = data.readBigUInt64LE(105);
  const cooldown = data.readBigUInt64LE(113);
  const sharePrice = u128(data, 137);
  if (data[8] !== CONFIG_BUMP || !keyAt(data, 41).equals(MINT) || !vault.equals(VAULT) ||
    cooldown > MAX_TIMESTAMP_SECONDS || cooldown === 0n || sharePrice === 0n) {
    throw invalidAccount('configuration');
  }
  return { vault, minimumStake, cooldown, sharePrice };
}

function readGuardian(key, account) {
  const data = accountData(account, PROGRAM, 188, 'guardian', GUARDIAN_DISCRIMINATOR);
  const [expected, bump] = pda('guardian_pool', CONFIG, keyAt(data, 40));
  const commissionBps = data.readUInt16LE(168);
  const active = data[171] === 1;
  const deregisteredSharePrice = u128(data, 172);
  if (!expected.equals(key) || !keyAt(data, 8).equals(CONFIG) || data[170] !== bump || commissionBps > 10_000 ||
    data[171] > 1 || (!active && deregisteredSharePrice === 0n)) throw invalidAccount('guardian');
  const address = key.toBase58();
  const name = address === OFFICIAL_GUARDIAN ? 'Solana Mobile' : `${address.slice(0, 6)}…${address.slice(-4)}`;
  return { address, name, active, commissionBps, deregisteredSharePrice };
}

function readStake(account, owner, guardian, bump) {
  if (uninitialized(account)) return { shares: 0n, pending: 0n, unstakeTimestamp: 0n };
  const data = accountData(account, PROGRAM, 169, 'position', USER_STAKE_DISCRIMINATOR);
  if (data[8] !== bump || !keyAt(data, 9).equals(CONFIG) || !keyAt(data, 41).equals(owner) ||
    !keyAt(data, 73).equals(guardian)) throw invalidAccount('position');
  return { shares: u128(data, 105), pending: data.readBigUInt64LE(153), unstakeTimestamp: data.readBigInt64LE(161) };
}

function readWalletAmount(account, owner) {
  if (uninitialized(account)) return 0n;
  const data = accountData(account, TOKEN, 165, 'wallet token');
  if (!keyAt(data, 0).equals(MINT) || !keyAt(data, 32).equals(owner) || (data[108] !== 1 && data[108] !== 2)) {
    throw invalidAccount('wallet token');
  }
  return data.readBigUInt64LE(64);
}

function readMint(account) {
  const data = accountData(account, TOKEN, 82, 'mint');
  if (data[44] !== DECIMALS || data[45] !== 1) throw invalidAccount('mint');
}

function pendingState(stake, cooldown, now) {
  if (stake.pending === 0n) return { cooling: 0n, withdrawable: 0n, unlockAt: null };
  const unlockSeconds = stake.unstakeTimestamp + cooldown;
  const unlockAt = Number(unlockSeconds * 1000n);
  if (stake.unstakeTimestamp <= 0n || !Number.isSafeInteger(unlockAt)) throw invalidAccount('position');
  if (now >= unlockSeconds) return { cooling: 0n, withdrawable: stake.pending, unlockAt };
  return { cooling: stake.pending, withdrawable: 0n, unlockAt };
}

function positionState(stake, config, guardian, now) {
  const price = guardian.active ? config.sharePrice : guardian.deregisteredSharePrice;
  return { price, active: stake.shares * price / SHARE_PRICE_SCALE, ...pendingState(stake, config.cooldown, now) };
}

async function readAccounts(rpc, keys, minContextSlot = 0, retryBehind = false) {
  const read = () => rpc.getMultipleAccountsInfoAndContext(keys, { commitment: COMMITMENT, minContextSlot });
  const result = await rpcRead(async () => {
    try { return await read(); }
    catch (error) {
      if (!retryBehind || error?.code !== -32016) throw error;
      // The registry can come from a node one slot ahead. Keep the same
      // minimum slot so a retry cannot quietly read an older position.
      await new Promise(resolve => setTimeout(resolve, 450));
      return read();
    }
  });
  if (!Array.isArray(result?.value) || result.value.length !== keys.length || !Number.isSafeInteger(result.context?.slot) ||
    result.context.slot < minContextSlot) throw failure(503, 'Solana mainnet returned incomplete SKR account data.');
  return result;
}

function readSnapshot([configAccount, mint, clock, ata], owner) {
  const config = readConfig(configAccount);
  readMint(mint);
  const now = accountData(clock, SYSVAR_OWNER, 40, 'clock').readBigInt64LE(32);
  if (now <= 0n) throw invalidAccount('clock');
  return { config, now, walletAmount: readWalletAmount(ata, owner) };
}

async function scanGuardians(rpc) {
  const listed = await rpc.getProgramAccounts(PROGRAM, {
    commitment: 'finalized',
    withContext: true,
    filters: [
      { memcmp: { offset: 0, bytes: GUARDIAN_DISCRIMINATOR.toString('base64'), encoding: 'base64' } },
      { memcmp: { offset: 8, bytes: CONFIG.toBase58() } },
    ],
    dataSlice: { offset: 0, length: 0 },
  });
  if (!Array.isArray(listed?.value) || !listed.value.length || !Number.isSafeInteger(listed.context?.slot) ||
    listed.context.slot < 0) throw failure(503, 'Solana mainnet returned no SKR guardian registry data. Try again shortly.');
  const keys = [...new Map(listed.value.map(({ pubkey }) => [pubkey.toBase58(), pubkey])).values()];
  keys.sort((a, b) => a.toBase58().localeCompare(b.toBase58()));
  return { keys, slot: listed.context.slot };
}

function registryConnection(endpoint) {
  return new Connection(endpoint, {
    disableRetryOnRateLimit: true,
    fetch: (url, init) => globalThis.fetch(url, { ...init, signal: AbortSignal.timeout(4_000) }),
  });
}

async function loadGuardianRegistry(rpc, alternate) {
  const endpoint = rpc.rpcEndpoint;
  const read = () => rpcRead(async () => {
    try {
      return await scanGuardians(rpc);
    } catch (error) {
      const needsIndex = /indexed requests require|account secondary indexes|getProgramAccounts.*disabled|method not found/i;
      const limited = error?.code === 429 || /\b429\b|too many requests|rate[- ]limit/i.test(error?.message ?? '');
      if (!endpoint || !(limited || needsIndex.test(error?.message ?? ''))) throw error;
      // Only public registry keys leave the primary. Wallet addresses,
      // balances and all transaction reads stay on the configured RPC.
      const backup = endpoint.replace(/\/$/, '') === PUBLIC_MAINNET_RPC ? REGISTRY_RPC : PUBLIC_MAINNET_RPC;
      const publicRpc = await getMainnetConnection({ connection: alternate(backup) });
      return scanGuardians(publicRpc);
    }
  });
  if (!endpoint) return read();
  if (guardianCache?.endpoint === endpoint && guardianCache.expires > Date.now()) return guardianCache.result;
  const entry = { endpoint, expires: Infinity, result: read() };
  guardianCache = entry;
  entry.result.then(() => {
    entry.expires = Date.now() + GUARDIAN_CACHE_MS;
  }, () => {
    if (guardianCache === entry) guardianCache = undefined;
  });
  return entry.result;
}

export async function getSkrPosition({ owner, connection }, { registryConnection: alternate = registryConnection } = {}) {
  const ownerKey = parseAddress(owner, 'Solana wallet');
  const rpc = await getMainnetConnection({ connection });
  const { keys: guardianKeys, slot: registrySlot } = await loadGuardianRegistry(rpc, alternate);
  const sharedKeys = [CONFIG, MINT, SYSVAR_CLOCK_PUBKEY, associatedTokenAccount(ownerKey)];
  const totals = { active: 0n, cooling: 0n, withdrawable: 0n };
  const guardians = [];
  const positions = [];
  let slot = registrySlot;
  let snapshot;
  // Four shared accounts plus two accounts per guardian, under the RPC's 100-account limit.
  for (let offset = 0; offset < guardianKeys.length; offset += 48) {
    const batch = guardianKeys.slice(offset, offset + 48).map((key) => {
      const [stake, bump] = pda('user_stake', CONFIG, ownerKey, key);
      return { key, stake, bump };
    });
    const result = await readAccounts(rpc, [...sharedKeys, ...batch.flatMap(({ key, stake }) => [key, stake])], slot, true);
    slot = result.context.slot;
    snapshot = readSnapshot(result.value, ownerKey);
    const { config, now } = snapshot;
    for (const [index, { key, bump }] of batch.entries()) {
      const guardian = readGuardian(key, result.value[4 + index * 2]);
      const { address, name, active, commissionBps } = guardian;
      guardians.push({ address, name, active, commissionBps });
      const stake = readStake(result.value[5 + index * 2], ownerKey, key, bump);
      if (stake.shares === 0n && stake.pending === 0n) continue;
      const amounts = positionState(stake, config, guardian, now);
      totals.active += amounts.active;
      totals.cooling += amounts.cooling;
      totals.withdrawable += amounts.withdrawable;
      positions.push({
        guardian: address,
        activeRaw: amounts.active.toString(),
        coolingRaw: amounts.cooling.toString(),
        withdrawableRaw: amounts.withdrawable.toString(),
        unlockAt: amounts.unlockAt,
      });
    }
  }
  return {
    mint: SKR_MINT,
    decimals: DECIMALS,
    cooldownSeconds: Number(snapshot.config.cooldown),
    minimumStakeRaw: snapshot.config.minimumStake.toString(),
    walletRaw: snapshot.walletAmount.toString(),
    activeRaw: totals.active.toString(),
    coolingRaw: totals.cooling.toString(),
    withdrawableRaw: totals.withdrawable.toString(),
    guardians,
    positions,
  };
}

function meta(key, { writable = false, signer = false } = {}) {
  return { pubkey: key.toBase58(), isWritable: writable, isSigner: signer };
}

function writable(key) {
  return meta(key, { writable: true });
}

function instruction(program, accounts, data) {
  return { programId: program.toBase58(), accounts, data: data.toString('base64') };
}

function stakeInstruction(action, { owner, guardian, userStake, ata, vault, argument }) {
  const common = [writable(userStake), writable(CONFIG)];
  const cpiEvent = [meta(EVENT_AUTHORITY), meta(PROGRAM)];
  if (action === 'stake') {
    const data = Buffer.alloc(16);
    Buffer.from('ceb0ca12c8d1b36c', 'hex').copy(data);
    data.writeBigUInt64LE(argument, 8);
    return instruction(PROGRAM, [
      ...common, writable(guardian), meta(owner, { writable: true, signer: true }), meta(owner), writable(ata),
      writable(vault), meta(MINT), meta(TOKEN), meta(SystemProgram.programId), ...cpiEvent,
    ], data);
  }
  if (action === 'withdraw') {
    return instruction(PROGRAM, [
      ...common, writable(owner), writable(vault), writable(ata), meta(TOKEN), ...cpiEvent,
    ], Buffer.from('b712469c946da122', 'hex'));
  }
  const shareAccounts = [...common, writable(guardian), meta(owner, { signer: true }), meta(vault)];
  if (action === 'cancel') {
    return instruction(PROGRAM, [...shareAccounts, ...cpiEvent], Buffer.from('404135e37d9903a7', 'hex'));
  }
  const data = Buffer.alloc(24);
  Buffer.from('5a5f6b2acd7c32e1', 'hex').copy(data);
  data.writeBigUInt64LE(argument & U64_MAX, 8);
  data.writeBigUInt64LE(argument >> 64n, 16);
  return instruction(PROGRAM, [...shareAccounts, meta(MINT), ...cpiEvent], data);
}

function createWithdrawalAccount(owner, ata) {
  return instruction(ATA_PROGRAM, [
    meta(owner, { writable: true, signer: true }), writable(ata), meta(owner), meta(MINT), meta(SystemProgram.programId), meta(TOKEN),
  ], Buffer.from([1]));
}

function rawAmount(action, value) {
  if (action === 'withdraw' || action === 'cancel') {
    if (value !== undefined) throw failure(400, 'This action applies to the full pending SKR amount.');
    return null;
  }
  if (action !== 'stake' && action !== 'unstake') throw failure(400, 'Invalid SKR staking action.');
  if (typeof value !== 'string' || !/^[1-9]\d{0,19}$/.test(value) || BigInt(value) > U64_MAX) {
    throw failure(400, 'Enter a positive SKR amount as a base-unit integer string.');
  }
  return BigInt(value);
}

function stakeTerms(action, raw, { config, guardian, position, stake, walletAmount }) {
  if (action === 'stake') {
    if (!guardian.active) throw failure(409, 'This SKR guardian has stopped accepting new stakes.');
    if (raw < config.minimumStake) throw failure(422, 'The amount is below the SKR staking minimum.');
    if (raw > walletAmount) throw failure(422, 'The SKR amount exceeds your wallet balance.');
    return { argument: raw, amount: raw };
  }
  if (action === 'cancel') {
    if (!position.cooling) throw failure(409, 'Only an SKR unstake in cooldown can be canceled.');
    return { amount: position.cooling };
  }
  if (action === 'withdraw') {
    if (!position.withdrawable) throw failure(409, 'There is no SKR ready to withdraw from this guardian.');
    return { amount: position.withdrawable };
  }
  if (position.withdrawable) throw failure(409, 'Withdraw your completed SKR unstake before starting another.');
  if (raw > position.active) throw failure(422, 'The SKR amount exceeds your active stake with this guardian.');
  // Burn all shares when unstaking the full displayed balance. For a partial
  // unstake, prefer a share count that converts to the requested raw amount.
  const estimate = (raw * SHARE_PRICE_SCALE + position.price - 1n) / position.price;
  const partial = estimate * position.price / SHARE_PRICE_SCALE > raw ? estimate - 1n : estimate;
  const shares = raw === position.active ? stake.shares : partial;
  if (shares * position.price / SHARE_PRICE_SCALE === 0n) throw failure(422, 'The SKR unstake amount is too small.');
  return { argument: shares };
}

function simulatedAccount(account, owner) {
  if (account?.owner !== owner.toBase58() || !Array.isArray(account.data) || account.data[1] !== 'base64' ||
    typeof account.data[0] !== 'string' || !Number.isSafeInteger(account.lamports) || account.lamports < 0) {
    throw invalidAccount('simulated');
  }
  return { ...account, owner, data: Buffer.from(account.data[0], 'base64') };
}

function changedPosition() {
  return failure(409, 'Your SKR stake changed. Refresh your position and prepare again.');
}

export async function buildSkrTransaction({ owner, guardian, action, amountRaw }, {
  connection, compile = prepareWalletTransaction,
} = {}) {
  const ownerKey = parseWalletOwner(owner);
  const guardianAddress = parseAddress(guardian, 'SKR guardian');
  const raw = rawAmount(action, amountRaw);
  const rpc = await getMainnetConnection({ connection });
  const ata = associatedTokenAccount(ownerKey);
  const [userStake, bump] = pda('user_stake', CONFIG, ownerKey, guardianAddress);
  const result = await readAccounts(rpc, [CONFIG, MINT, SYSVAR_CLOCK_PUBKEY, ata, guardianAddress, userStake]);
  const [, , , walletAccount, guardianAccount, stakeAccount] = result.value;
  if (!(guardianAccount?.owner instanceof PublicKey) || !guardianAccount.owner.equals(PROGRAM)) {
    throw failure(404, 'SKR guardian not found.');
  }
  const { config, now, walletAmount } = readSnapshot(result.value, ownerKey);
  const pool = readGuardian(guardianAddress, guardianAccount);
  const stake = readStake(stakeAccount, ownerKey, guardianAddress, bump);
  const position = positionState(stake, config, pool, now);
  const { argument, amount } = stakeTerms(action, raw, { config, guardian: pool, stake, position, walletAmount });
  const actions = [stakeInstruction(action, { owner: ownerKey, guardian: guardianAddress, userStake, ata, vault: config.vault, argument })];
  if (action === 'withdraw') actions.unshift(createWithdrawalAccount(ownerKey, ata));
  const createsStake = action === 'stake' && uninitialized(stakeAccount);
  const createsAta = action === 'withdraw' && uninitialized(walletAccount);
  const requestedAccounts = [];
  if (createsStake || action !== 'stake') requestedAccounts.push(userStake);
  if (action === 'cancel') requestedAccounts.push(CONFIG);
  if (action === 'withdraw') requestedAccounts.push(ata);
  const { simulationAccounts, simulationContextSlot, ...prepared } = await compile({
    owner,
    instructions: actions,
    product: 'skr',
    minContextSlot: result.context.slot,
    ...(requestedAccounts.length ? { simulationAccounts: requestedAccounts.map((key) => key.toBase58()) } : {}),
  }, { connection: rpc });
  let affected = amount;
  let rent = 0;
  if (requestedAccounts.length) {
    const rawSimulatedStake = simulationAccounts?.[0];
    const simulatedStakeAccount = action === 'withdraw' && rawSimulatedStake === null
      ? null : simulatedAccount(rawSimulatedStake, PROGRAM);
    const after = readStake(simulatedStakeAccount, ownerKey, guardianAddress, bump);
    if (action === 'unstake') {
      if (after.shares !== stake.shares - argument || after.pending <= stake.pending) throw changedPosition();
      affected = after.pending - stake.pending;
    } else if (action === 'cancel') {
      const afterConfig = readConfig(simulatedAccount(simulationAccounts?.[1], PROGRAM));
      const price = pool.active ? afterConfig.sharePrice : pool.deregisteredSharePrice;
      const restored = stake.pending * SHARE_PRICE_SCALE / price;
      if (after.pending !== 0n || after.shares !== stake.shares + restored) throw changedPosition();
    } else if (action === 'withdraw') {
      const simulatedAta = simulatedAccount(simulationAccounts?.[1], TOKEN);
      const received = readWalletAmount(simulatedAta, ownerKey) - walletAmount;
      if (after.pending !== 0n || after.shares !== stake.shares || received !== amount) throw changedPosition();
      if (createsAta) rent = Math.max(0, simulatedAta.lamports - (walletAccount?.lamports ?? 0));
    } else {
      rent = Math.max(0, simulatedStakeAccount.lamports - (stakeAccount?.lamports ?? 0));
    }
  }
  if (action === 'cancel' || action === 'withdraw') {
    if (!Number.isSafeInteger(simulationContextSlot) || simulationContextSlot < result.context.slot) {
      throw failure(503, 'Solana mainnet returned an invalid SKR simulation context.');
    }
    // Both instructions act on all pending SKR. A concurrent unstake may change
    // the pending amount without visibly changing the simulated final balance.
    const latest = await readAccounts(rpc, [userStake, ata], simulationContextSlot);
    const [latestStake, latestWallet] = latest.value;
    const current = readStake(latestStake, ownerKey, guardianAddress, bump);
    if (current.shares !== stake.shares || current.pending !== stake.pending || current.unstakeTimestamp !== stake.unstakeTimestamp ||
      (action === 'withdraw' && readWalletAmount(latestWallet, ownerKey) !== walletAmount)) throw changedPosition();
  }
  return { ...prepared, action, guardian, amountRaw: affected.toString(), estimatedRentLamports: String(rent) };
}
