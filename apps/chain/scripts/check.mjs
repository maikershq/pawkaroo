// Local-validator checks for the zoofolio program.
//
// This is the only part of the repository with npm dependencies, and it is
// deliberately separate from the app: `npm test` at the root stays
// zero-dependency. Run it after `anchor build` and a `solana-test-validator`.

import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import {
  ComputeBudgetProgram,
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
  sendAndConfirmTransaction,
} from '@solana/web3.js';
import {
  TOKEN_2022_PROGRAM_ID,
  createMint,
  createAccount,
  createInitializeAccount3Instruction,
  getAccount,
  getMint,
  mintTo,
} from '@solana/spl-token';

const PROGRAM_ID = new PublicKey('Ae1yt83QUomgBYHDR8GTrgVbVpZddNGf52zqgNSHqwmz');
const RPC = process.env.ZOO_RPC ?? 'http://127.0.0.1:8899';
const RENT_EXEMPT_MIN = 2_000_000;

const connection = new Connection(RPC, 'confirmed');

const results = [];
const record = (name, detail) => {
  results.push({ name, detail });
  console.log(`ok   ${name}${detail ? ` — ${detail}` : ''}`);
};

const expectFailure = async (name, fn, matcher) => {
  try {
    await fn();
  } catch (error) {
    const text = `${error.message}\n${error.logs?.join('\n') ?? ''}`;
    if (matcher && !matcher.test(text)) {
      throw new Error(`${name}: failed for the wrong reason\n${text}`);
    }
    const logs = error.logs ?? [];
    const named = logs.find((line) => /Error Code|Error Message|failed:|non-transferable|not allowed/i.test(line));
    console.log(`ok   ${name} — ${named?.trim() ?? matcher}`);
    results.push({ name, detail: named?.trim() ?? String(matcher) });
    return;
  }
  throw new Error(`${name}: expected a failure, the transaction succeeded`);
};

const discriminator = (name) => createHash('sha256').update(`global:${name}`).digest().subarray(0, 8);

const borshString = (value) => {
  const data = Buffer.from(value, 'utf8');
  const length = Buffer.alloc(4);
  length.writeUInt32LE(data.length);
  return Buffer.concat([length, data]);
};

const bytes32 = (seed) => createHash('sha256').update(seed).digest();

const instruction = (name, args, keys) =>
  new TransactionInstruction({
    programId: PROGRAM_ID,
    data: Buffer.concat([discriminator(name), ...args]),
    keys,
  });

const configPda = PublicKey.findProgramAddressSync([Buffer.from('config')], PROGRAM_ID);
const familiarPda = (owner) => PublicKey.findProgramAddressSync([Buffer.from('familiar'), owner.toBuffer()], PROGRAM_ID);
const parentMintPda = (owner) =>
  PublicKey.findProgramAddressSync([Buffer.from('parent-mint'), owner.toBuffer()], PROGRAM_ID);
const tokenPda = (familiar) => PublicKey.findProgramAddressSync([Buffer.from('token'), familiar.toBuffer()], PROGRAM_ID);
const offspringPda = (parent, partnerGenome) =>
  PublicKey.findProgramAddressSync([Buffer.from('offspring'), parent.toBuffer(), partnerGenome], PROGRAM_ID);
const offspringMintPda = (parent, partnerGenome) =>
  PublicKey.findProgramAddressSync([Buffer.from('offspring-mint'), parent.toBuffer(), partnerGenome], PROGRAM_ID);

/**
 * Create a token account by hand. A non-transferable mint forces extensions on
 * every holder account, so the space is allocated generously and the token
 * program adds whatever the mint requires.
 */
async function createHolder(payer, mint, owner, space = 200) {
  const account = Keypair.generate();
  const lamports = await connection.getMinimumBalanceForRentExemption(space);
  await sendAndConfirmTransaction(
    connection,
    new Transaction().add(
      SystemProgram.createAccount({
        fromPubkey: payer.publicKey,
        newAccountPubkey: account.publicKey,
        lamports,
        space,
        programId: TOKEN_2022_PROGRAM_ID,
      }),
      createInitializeAccount3Instruction(account.publicKey, mint, owner, TOKEN_2022_PROGRAM_ID),
    ),
    [payer, account],
    { commitment: 'confirmed' },
  );
  return account.publicKey;
}

async function funded(keypair, lamports) {
  const signature = await connection.requestAirdrop(keypair.publicKey, lamports);
  const latest = await connection.getLatestBlockhash();
  await connection.confirmTransaction({ signature, ...latest }, 'confirmed');
}

async function main() {
  const version = await connection.getVersion();
  console.log(`validator ${RPC} — solana-core ${version['solana-core']}`);

  const payer = Keypair.fromSecretKey(
    Uint8Array.from(JSON.parse(readFileSync(process.env.ZOO_WALLET ?? join(homedir(), '.config/solana/id.json'), 'utf8'))),
  );
  const stranger = Keypair.generate();

  const payerBalance = await connection.getBalance(payer.publicKey);
  if (payerBalance < 5_000_000_000) await funded(payer, 10_000_000_000);
  await funded(stranger, 2_000_000_000);

  // A stand-in for the Seeker Genesis Token: a Token-2022 mint, one token per device.
  const genesisMint = await createMint(connection, payer, payer.publicKey, null, 0, Keypair.generate(), undefined, TOKEN_2022_PROGRAM_ID);
  const genesisFor = async (keypair) => {
    const account = await createAccount(connection, payer, genesisMint, keypair.publicKey, Keypair.generate(), undefined, TOKEN_2022_PROGRAM_ID);
    await mintTo(connection, payer, genesisMint, account, payer, 1, [], undefined, TOKEN_2022_PROGRAM_ID);
    return account;
  };
  const payerGenesis = await genesisFor(payer);
  const strangerGenesis = await genesisFor(stranger);

  const [config] = configPda;
  const initTx = new Transaction().add(
    instruction('initialize', [Buffer.from(genesisMint.toBuffer()), Buffer.from([1])], [
      { pubkey: payer.publicKey, isSigner: true, isWritable: true },
      { pubkey: config, isSigner: false, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ]),
  );
  await sendAndConfirmTransaction(connection, initTx, [payer], { commitment: 'confirmed' });
  record('initialize', `genesis mint ${genesisMint.toBase58().slice(0, 8)}…, open tier on`);

  const adoptAccounts = (owner, genesisAccount, requireGenesis = true) => {
    const [familiar] = familiarPda(owner.publicKey);
    const [mint] = parentMintPda(owner.publicKey);
    const [token] = tokenPda(familiar);
    const keys = [
      { pubkey: owner.publicKey, isSigner: true, isWritable: true },
      { pubkey: config, isSigner: false, isWritable: false },
      { pubkey: familiar, isSigner: false, isWritable: true },
      { pubkey: mint, isSigner: false, isWritable: true },
      { pubkey: token, isSigner: false, isWritable: true },
    ];
    keys.push({ pubkey: genesisAccount ?? config, isSigner: false, isWritable: false });
    keys.push({ pubkey: TOKEN_2022_PROGRAM_ID, isSigner: false, isWritable: false });
    keys.push({ pubkey: SystemProgram.programId, isSigner: false, isWritable: false });
    return { keys, familiar, mint, token, requireGenesis };
  };

  const configKey = { pubkey: config, isSigner: false, isWritable: false };
  const systemKey = { pubkey: SystemProgram.programId, isSigner: false, isWritable: false };
  const tokenProgramKey = { pubkey: TOKEN_2022_PROGRAM_ID, isSigner: false, isWritable: false };

  await expectFailure(
    'adopt refuses a wallet with no Genesis Token',
    async () => {
      const { keys } = adoptAccounts(stranger, null);
      await sendAndConfirmTransaction(
        connection,
        new Transaction().add(instruction('adopt', [borshString('solana'), bytes32('sol'), Buffer.from([1])], keys)),
        [stranger],
      );
    },
    /Seeker Genesis Token is required|GenesisRequired/,
  );

  await expectFailure(
    'adopt refuses a Genesis Token that belongs to another wallet',
    async () => {
      const { keys } = adoptAccounts(payer, strangerGenesis);
      await sendAndConfirmTransaction(
        connection,
        new Transaction().add(instruction('adopt', [borshString('solana'), bytes32('sol'), Buffer.from([1])], keys)),
        [payer],
      );
    },
    /Seeker Genesis Token is required|GenesisRequired|already in use|already been initialized/i,
  );

  const adopted = adoptAccounts(payer, payerGenesis);
  await sendAndConfirmTransaction(
    connection,
    new Transaction().add(
      ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 }),
      instruction('adopt', [borshString('solana'), bytes32('sol'), Buffer.from([1])], adopted.keys),
    ),
    [payer],
    { commitment: 'confirmed' },
  );
  const parentMint = await getMint(connection, adopted.mint, 'confirmed', TOKEN_2022_PROGRAM_ID);
  const parentToken = await getAccount(connection, adopted.token, 'confirmed', TOKEN_2022_PROGRAM_ID);
  if (parentMint.supply !== 1n) throw new Error(`parent supply is ${parentMint.supply}, expected 1`);
  if (!parentToken.owner.equals(payer.publicKey)) throw new Error('parent token account is not owned by the adopter');
  const familiarAccount = await connection.getAccountInfo(adopted.familiar);
  if (!familiarAccount) throw new Error('familiar account was not created');
  record('adopt mints exactly one parent', `supply 1, decimals 0, familiar ${familiarAccount.data.length} bytes`);

  await expectFailure(
    'a second adoption is refused',
    async () => {
      const { keys } = adoptAccounts(payer, payerGenesis);
      await sendAndConfirmTransaction(
        connection,
        new Transaction().add(instruction('adopt', [borshString('bonk'), bytes32('bonk'), Buffer.from([1])], keys)),
        [payer],
      );
    },
    /already in use|already been initialized|AlreadyAdopted|custom program error/i,
  );

  const openAdoption = adoptAccounts(stranger, null, false);
  await sendAndConfirmTransaction(
    connection,
    new Transaction().add(
      ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 }),
      instruction('adopt', [borshString('bonk'), bytes32('bonk'), Buffer.from([0])], openAdoption.keys),
    ),
    [stranger],
    { commitment: 'confirmed' },
  );
  const openMint = await getMint(connection, openAdoption.mint, 'confirmed', TOKEN_2022_PROGRAM_ID);
  if (openMint.supply !== 1n) throw new Error('open-tier familiar did not mint');
  record('the open tier adopts without a Genesis Token', 'require_genesis=false, config open tier on');

  await expectFailure(
    'the parent token cannot be transferred',
    async () => {
      const target = await createHolder(payer, adopted.mint, stranger.publicKey);
      const { createTransferCheckedInstruction } = await import('@solana/spl-token');
      const transfer = createTransferCheckedInstruction(
        adopted.token,
        adopted.mint,
        target,
        payer.publicKey,
        1n,
        0,
        [],
        TOKEN_2022_PROGRAM_ID,
      );
      await sendAndConfirmTransaction(connection, new Transaction().add(transfer), [payer]);
    },
    /non-transferable|NonTransferable|not allowed|0x13|custom program error/i,
  );

  const partnerGenome = bytes32('bonk-genome');
  const [parentFamiliar] = familiarPda(payer.publicKey);
  const [offspring] = offspringPda(parentFamiliar, partnerGenome);
  const [offspringMint] = offspringMintPda(parentFamiliar, partnerGenome);
  const [offspringToken] = tokenPda(offspring);
  const breedTx = new Transaction().add(
    ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 }),
    instruction(
      'breed',
      [
        borshString('hybrid:bonk+solana'),
        bytes32('child-genome'),
        bytes32('lineage'),
        borshString('bonk'),
        partnerGenome,
      ],
      [
        { pubkey: payer.publicKey, isSigner: true, isWritable: true },
        configKey,
        { pubkey: parentFamiliar, isSigner: false, isWritable: false },
        { pubkey: offspring, isSigner: false, isWritable: true },
        { pubkey: offspringMint, isSigner: false, isWritable: true },
        { pubkey: offspringToken, isSigner: false, isWritable: true },
        tokenProgramKey,
        systemKey,
      ],
    ),
  );
  await sendAndConfirmTransaction(connection, breedTx, [payer], { commitment: 'confirmed' });
  const childMint = await getMint(connection, offspringMint, 'confirmed', TOKEN_2022_PROGRAM_ID);
  if (childMint.supply !== 1n) throw new Error(`offspring supply is ${childMint.supply}, expected 1`);
  const childFamiliar = await connection.getAccountInfo(offspring);
  record('breed mints exactly one offspring', `supply 1, familiar ${childFamiliar.data.length} bytes`);

  const transferTarget = await createHolder(payer, offspringMint, stranger.publicKey, 165);
  const { createTransferCheckedInstruction } = await import('@solana/spl-token');
  await sendAndConfirmTransaction(
    connection,
    new Transaction().add(
      createTransferCheckedInstruction(offspringToken, offspringMint, transferTarget, payer.publicKey, 1n, 0, [], TOKEN_2022_PROGRAM_ID),
    ),
    [payer],
    { commitment: 'confirmed' },
  );
  const moved = await getAccount(connection, transferTarget, 'confirmed', TOKEN_2022_PROGRAM_ID);
  if (moved.amount !== 1n) throw new Error('the offspring did not arrive');
  record('the offspring is actually tradable', 'moved to another wallet');

  await expectFailure(
    'breeding with the parent\'s own asset is refused',
    async () => {
      const [mint] = offspringMintPda(parentFamiliar, bytes32('sol-genome'));
      const [token] = tokenPda(offspringPda(parentFamiliar, bytes32('sol-genome'))[0]);
      const [childFamiliar] = offspringPda(parentFamiliar, bytes32('sol-genome'));
      await sendAndConfirmTransaction(
        connection,
        new Transaction().add(
          instruction(
            'breed',
            [borshString('hybrid:sol'), bytes32('x'), bytes32('y'), borshString('solana'), bytes32('sol-genome')],
            [
              { pubkey: payer.publicKey, isSigner: true, isWritable: true },
              configKey,
              { pubkey: parentFamiliar, isSigner: false, isWritable: false },
              { pubkey: childFamiliar, isSigner: false, isWritable: true },
              { pubkey: mint, isSigner: false, isWritable: true },
              { pubkey: token, isSigner: false, isWritable: true },
              tokenProgramKey,
              systemKey,
            ],
          ),
        ),
        [payer],
      );
    },
    /cannot breed with the asset it was born from|SelfBreed/,
  );

  console.log(`\n${results.length} checks passed`);
}

main().catch((error) => {
  console.error(`\nFAIL ${error.message}`);
  if (error.logs) console.error(error.logs.join('\n'));
  process.exitCode = 1;
});
