import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PublicKey, SYSVAR_CLOCK_PUBKEY } from '@solana/web3.js';
import { buildSkrTransaction, getSkrPosition, SKR_MINT } from '../src/skr-staking.mjs';

const owner = new PublicKey('7ytz8nC61oANn6mtJG7ZaQZEieP4ZkqeeB6A7XzcNS1r');
const program = new PublicKey('SKRskrmtL83pcL4YqLWt6iPefDqwXQWHSw9S9vz94BZ');
const config = new PublicKey('4HQy82s9CHTv1GsYKnANHMiHfhcqesYkK6sB3RDSYyqw');
const vault = new PublicKey('8isViKbwhuhFhsv2t8vaFL74pKCqaFPQXo1KkeQwZbB8');
const guardian = new PublicKey('DPJ58trLsF9yPrBa2pk6UaRkvqW8hWUYjawe788WBuqr');
const mint = new PublicKey(SKR_MINT);
const token = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
const associatedTokenProgram = new PublicKey('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL');
const [ata] = PublicKey.findProgramAddressSync([owner, token, mint].map((key) => key.toBuffer()), associatedTokenProgram);
const [eventAuthority] = PublicKey.findProgramAddressSync([Buffer.from('__event_authority')], program);
const sysvar = new PublicKey('Sysvar1111111111111111111111111111111111111');
const genesis = '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d';
const now = 1_800_000_000n;
const slot = 30;

function account(owner, size, discriminator) {
  const data = Buffer.alloc(size);
  if (discriminator) Buffer.from(discriminator, 'hex').copy(data);
  return { owner, data, executable: false, lamports: 2_067_120 };
}

function stakeAddress(wallet, pool) {
  return PublicKey.findProgramAddressSync([
    Buffer.from('user_stake'), ...[config, wallet, pool].map((key) => key.toBuffer()),
  ], program);
}

function stakeAccount(pool, { shares, pending, since }) {
  const value = account(program, 169, '6635a36b098a5799');
  value.data[8] = stakeAddress(owner, pool)[1];
  config.toBuffer().copy(value.data, 9);
  owner.toBuffer().copy(value.data, 41);
  pool.toBuffer().copy(value.data, 73);
  value.data.writeBigUInt64LE(shares, 105);
  value.data.writeBigUInt64LE(pending, 153);
  value.data.writeBigInt64LE(since, 161);
  return value;
}

function tokenAccount(amount = 123_456_789n) {
  const holding = account(token, 165);
  mint.toBuffer().copy(holding.data);
  owner.toBuffer().copy(holding.data, 32);
  holding.data.writeBigUInt64LE(amount, 64);
  holding.data[108] = 1;
  return holding;
}

function guardianAccount(operator, { active, price = 0n }) {
  const [key, bump] = PublicKey.findProgramAddressSync([
    Buffer.from('guardian_pool'), config.toBuffer(), operator.toBuffer(),
  ], program);
  const value = account(program, 188, '85eeffd6d70bbd17');
  config.toBuffer().copy(value.data, 8);
  operator.toBuffer().copy(value.data, 40);
  value.data[170] = bump;
  value.data[171] = Number(active);
  value.data.writeBigUInt64LE(price, 172);
  return [key, value];
}

function fixture({ shares = 1_000_003n, pending = 0n, since = 0n, missingAta = false, missingStake = false } = {}) {
  const settings = account(program, 193, 'ee972b030b973fb0');
  settings.data[8] = 255;
  mint.toBuffer().copy(settings.data, 41);
  vault.toBuffer().copy(settings.data, 73);
  settings.data.writeBigUInt64LE(1_000_000n, 105);
  settings.data.writeBigUInt64LE(60n, 113);
  settings.data.writeBigUInt64LE(1_500_000_000n, 137);
  const clock = account(sysvar, 40);
  clock.data.writeBigInt64LE(now, 32);
  const mintAccount = account(token, 82);
  mintAccount.data[44] = 6;
  mintAccount.data[45] = 1;
  const [pool, poolAccount] = guardianAccount(new PublicKey('SKRGdBwzb1AtFW2chhBnZpGFnFLj6Mi7HM7iwjXALvw'), { active: true });
  assert.ok(pool.equals(guardian));
  const [stake] = stakeAddress(owner, guardian);
  const accounts = new Map([
    [config.toBase58(), settings], [SYSVAR_CLOCK_PUBKEY.toBase58(), clock], [SKR_MINT, mintAccount],
    [guardian.toBase58(), poolAccount],
  ]);
  if (!missingAta) accounts.set(ata.toBase58(), tokenAccount());
  if (!missingStake) accounts.set(stake.toBase58(), stakeAccount(guardian, { shares, pending, since }));
  const guardians = [{ pubkey: guardian }];
  const connection = {
    getGenesisHash: async () => genesis,
    getProgramAccounts: async (key, options) => {
      assert.ok(key.equals(program));
      assert.equal(options.filters[1].memcmp.bytes, config.toBase58());
      assert.equal(options.withContext, true);
      return { context: { slot: slot - 1 }, value: guardians };
    },
    getMultipleAccountsInfoAndContext: async (keys) => ({
      context: { slot }, value: keys.map((key) => accounts.get(key.toBase58()) ?? null),
    }),
  };
  return { accounts, connection, guardians, stake };
}

test('reads exact position totals, wallet balance, and the on-chain cooldown boundary', async () => {
  const { accounts, connection, guardians } = fixture({ pending: 2_000_002n, since: now - 60n });
  const [inactive, inactiveAccount] = guardianAccount(token, { active: false, price: 2_000_000_000n });
  const [secondStake] = stakeAddress(owner, inactive);
  accounts.set(inactive.toBase58(), inactiveAccount);
  accounts.set(secondStake.toBase58(), stakeAccount(inactive, { shares: 11n, pending: 7n, since: now - 59n }));
  guardians.push({ pubkey: inactive });

  const position = await getSkrPosition({ owner: owner.toBase58(), connection });
  assert.equal(position.decimals, 6);
  assert.equal(position.cooldownSeconds, 60);
  assert.equal(position.minimumStakeRaw, '1000000');
  assert.equal(position.walletRaw, '123456789');
  assert.equal(position.activeRaw, '1500026');
  assert.equal(position.withdrawableRaw, '2000002');
  assert.equal(position.coolingRaw, '7');
  assert.deepEqual(position.guardians.find((pool) => pool.address === guardian.toBase58()), {
    address: guardian.toBase58(), name: 'Solana Mobile', active: true, commissionBps: 0,
  });
  assert.deepEqual(position.positions.find((value) => value.guardian === inactive.toBase58()), {
    guardian: inactive.toBase58(), activeRaw: '22', coolingRaw: '7', withdrawableRaw: '0', unlockAt: Number(now + 1n) * 1000,
  });
});

test('a rate-limited guardian lookup can use a second registry without moving wallet reads', async () => {
  const { connection, guardians } = fixture();
  connection.rpcEndpoint = 'https://api.mainnet-beta.solana.com';
  let scans = 0;
  connection.getProgramAccounts = async () => { scans++; throw new Error('429 Too Many Requests'); };
  let positions = 0;
  const getAccounts = connection.getMultipleAccountsInfoAndContext;
  connection.getMultipleAccountsInfoAndContext = (keys, options) => {
    positions++;
    assert.equal(options.minContextSlot, slot - 1);
    if (positions === 1) throw Object.assign(new Error('Minimum context slot has not been reached'), { code: -32016 });
    return getAccounts(keys);
  };
  const alternate = {
    getGenesisHash: async () => genesis,
    getProgramAccounts: async (key, options) => {
      assert.equal(key.toBase58(), program.toBase58());
      assert.ok(!JSON.stringify(options).includes(owner.toBase58()));
      return { context: { slot: slot - 1 }, value: guardians };
    },
  };
  const read = () => getSkrPosition({ owner: owner.toBase58(), connection }, { registryConnection: () => alternate });
  const result = await read();
  assert.equal(result.activeRaw, '1500004');
  assert.equal(positions, 2);
  await read();
  assert.equal(scans, 1);
});

test('distinguishes zero balances from invalid data and RPC errors', async () => {
  const { accounts, connection } = fixture({ missingAta: true, missingStake: true });
  const position = await getSkrPosition({ owner: config.toBase58(), connection });
  assert.equal(position.walletRaw, '0');
  assert.equal(position.activeRaw, '0');
  assert.deepEqual(position.positions, []);
  const read = () => getSkrPosition({ owner: owner.toBase58(), connection });
  accounts.delete(config.toBase58());
  await assert.rejects(read(), { status: 503, message: /configuration account/ });
  connection.getProgramAccounts = async () => { throw new Error('RPC 429'); };
  await assert.rejects(read(), { status: 429 });
  await assert.rejects(buildSkrTransaction({ owner: config.toBase58(), guardian: guardian.toBase58(), action: 'withdraw' }, { connection }), { status: 400 });
});

const buildInput = { owner: owner.toBase58(), guardian: guardian.toBase58() };
const simulation = (value) => ({ ...value, owner: value.owner.toBase58(), data: [value.data.toString('base64'), 'base64'] });

test('builds the official stake, unstake, cancel, and withdraw instruction layouts', async () => {
  const scenarios = [
    { action: 'stake', discriminator: 'ceb0ca12c8d1b36c', keys: 12, amountRaw: '1000000', missingStake: true,
      after: () => stakeAccount(guardian, { shares: 666_666n, pending: 0n, since: 0n }), rent: '2067120' },
    { action: 'unstake', discriminator: '5a5f6b2acd7c32e1', keys: 8, amountRaw: '1500004', pending: 50n, since: now - 20n,
      after: () => stakeAccount(guardian, { shares: 0n, pending: 1_500_054n, since: now }), rent: '0' },
    { action: 'cancel', discriminator: '404135e37d9903a7', keys: 7, pending: 25n, since: now - 20n,
      after: () => stakeAccount(guardian, { shares: 1_000_019n, pending: 0n, since: 0n }), rent: '0' },
    { action: 'withdraw', discriminator: 'b712469c946da122', keys: 8, pending: 30n, since: now - 60n,
      missingAta: true, after: () => stakeAccount(guardian, { shares: 1_000_003n, pending: 0n, since: 0n }), rent: '2067120' },
  ];
  for (const scenario of scenarios) {
    const { action, amountRaw, after } = scenario;
    const { accounts, connection, stake } = fixture(scenario);
    const compile = async (input, options) => {
      assert.equal(options.connection, connection);
      assert.equal(input.owner, owner.toBase58());
      assert.equal(input.product, 'skr');
      assert.equal(input.minContextSlot, slot);
      const actual = input.instructions.at(-1);
      assert.equal(actual.programId, program.toBase58());
      assert.equal(actual.accounts.length, scenario.keys);
      assert.equal(actual.accounts[0].pubkey, stake.toBase58());
      assert.equal(actual.accounts[1].pubkey, config.toBase58());
      assert.equal(actual.accounts.at(-2).pubkey, eventAuthority.toBase58());
      assert.ok(actual.accounts.filter((key) => key.isSigner).every((key) => key.pubkey === owner.toBase58()));
      const data = Buffer.from(actual.data, 'base64');
      assert.equal(data.subarray(0, 8).toString('hex'), scenario.discriminator);
      if (action === 'stake') assert.equal(data.readBigUInt64LE(8), BigInt(amountRaw));
      if (action === 'unstake') assert.equal(data.readBigUInt64LE(8), 1_000_003n);
      if (action === 'withdraw') {
        assert.equal(input.instructions[0].programId, associatedTokenProgram.toBase58());
        assert.equal(input.instructions[0].data, 'AQ==');
      }
      const simulationAccounts = [simulation(after())];
      assert.equal(input.simulationAccounts[0], stake.toBase58());
      if (action === 'cancel') simulationAccounts.push(simulation(accounts.get(config.toBase58())));
      if (action === 'withdraw') simulationAccounts.push(simulation(tokenAccount(scenario.pending)));
      return { transaction: 'unsigned-v0', simulationAccounts, simulationContextSlot: slot };
    };
    const result = await buildSkrTransaction({ ...buildInput, action, amountRaw }, { connection, compile });
    assert.equal(result.amountRaw, amountRaw ?? String(scenario.pending));
    assert.equal(result.estimatedRentLamports, scenario.rent);
    assert.equal(result.transaction, 'unsigned-v0');
    assert.equal(result.simulationAccounts, undefined);
    assert.equal(result.simulationContextSlot, undefined);
  }
});

test('rejects a stale full withdrawal or cancellation after simulation', async () => {
  const pending = 60n;
  const withdraw = fixture({ pending, since: now - 60n });
  const canceled = fixture({ pending, since: now - 30n });
  await assert.rejects(buildSkrTransaction({ ...buildInput, action: 'withdraw' }, {
    connection: withdraw.connection,
    compile: async () => ({ simulationAccounts: [
      simulation(stakeAccount(guardian, { shares: 1_000_003n, pending: 0n, since: 0n })),
      simulation(tokenAccount(123_456_789n + pending + 1n)),
    ], simulationContextSlot: slot }),
  }), { status: 409, message: /stake changed/ });
  await assert.rejects(buildSkrTransaction({ ...buildInput, action: 'cancel' }, {
    connection: canceled.connection,
    compile: async () => {
      canceled.accounts.set(canceled.stake.toBase58(), stakeAccount(guardian, {
        shares: 999_903n, pending: pending + 150n, since: now,
      }));
      return { simulationAccounts: [
        simulation(stakeAccount(guardian, { shares: 1_000_043n, pending: 0n, since: 0n })),
        simulation(canceled.accounts.get(config.toBase58())),
      ], simulationContextSlot: slot };
    },
  }), { status: 409, message: /stake changed/ });
});

test('rejects invalid raw inputs and disallows adding to a matured cooldown', async () => {
  const { connection } = fixture({ pending: 10n, since: now - 61n });
  const build = (action, amountRaw) => buildSkrTransaction({ ...buildInput, action, amountRaw }, { connection });
  await assert.rejects(build('stake', '18446744073709551616'), { status: 400 });
  await assert.rejects(build('stake', '999999'), { status: 422, message: /below the SKR staking minimum/ });
  await assert.rejects(build('unstake', '10'), { status: 409, message: /completed SKR unstake/ });
  await assert.rejects(build('cancel'), { status: 409 });
  await assert.rejects(build('withdraw', '10'), { status: 400 });
});
