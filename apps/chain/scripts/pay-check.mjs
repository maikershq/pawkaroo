// Take the transaction a wallet would be handed, sign it, and send it.
//
// This is the closest thing to a phone here: the bytes come from the same
// Solana Pay endpoint, and the only thing this script adds is a signature from a
// funded key. If it lands, the app's handoff is correct.

import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { Connection, Keypair, PublicKey, Transaction, TransactionInstruction } from '@solana/web3.js';
import { sha256Hex } from '../../../packages/core/src/sha256.js';
import { DISCRIMINATORS, base58Encode, findProgramAddress, genomeBytes } from '../../../packages/core/src/tx.js';
import { transactionRequest } from '../../proxy/src/pay.mjs';

const PROGRAM = 'Ae1yt83QUomgBYHDR8GTrgVbVpZddNGf52zqgNSHqwmz';
const RPC = process.env.ZOO_RPC ?? 'http://127.0.0.1:8899';

const connection = new Connection(RPC, 'confirmed');
const payer = Keypair.fromSecretKey(
  Uint8Array.from(JSON.parse(readFileSync(join(homedir(), '.config/solana/id.json'), 'utf8'))),
);

const config = findProgramAddress(['config'], PROGRAM);
const familiar = findProgramAddress(['familiar', payer.publicKey.toBytes()], PROGRAM);

async function ensureConfig(genesisMint) {
  const existing = await connection.getAccountInfo(new PublicKey(base58Encode(config.address)));
  if (existing) return 'existing';
  const data = Uint8Array.from([...DISCRIMINATORS.initialize, ...genesisMint.toBytes(), 1]);
  const instruction = new TransactionInstruction({
    programId: new PublicKey(PROGRAM),
    keys: [
      { pubkey: payer.publicKey, isSigner: true, isWritable: true },
      { pubkey: new PublicKey(base58Encode(config.address)), isSigner: false, isWritable: true },
      { pubkey: new PublicKey('11111111111111111111111111111111'), isSigner: false, isWritable: false },
    ],
    data: Buffer.from(data),
  });
  const signature = await connection.sendTransaction(new Transaction().add(instruction), [payer]);
  await connection.confirmTransaction(signature, 'confirmed');
  return 'initialized';
}

async function sendFromEndpoint(kind, params) {
  const built = await transactionRequest({
    kind,
    account: payer.publicKey.toBase58(),
    programId: PROGRAM,
    rpcUrl: RPC,
    ...params,
  });
  const transaction = Transaction.from(Buffer.from(built.transaction, 'base64'));
  transaction.sign(payer);
  const signature = await connection.sendRawTransaction(transaction.serialize(), { skipPreflight: false });
  const latest = await connection.getLatestBlockhash();
  await connection.confirmTransaction({ signature, ...latest }, 'confirmed');
  return { signature, message: built.message };
}

async function main() {
  const genesisMint = Keypair.generate().publicKey;
  console.log('config:', await ensureConfig(genesisMint));

  const existing = await connection.getAccountInfo(new PublicKey(base58Encode(familiar.address)));
  if (existing) {
    console.log('adopt skipped: this wallet already has a familiar');
  } else {
    const adopt = await sendFromEndpoint('adopt', {
      asset: 'solana',
      genome: sha256Hex('solana-genome'),
    });
    console.log('adopt sent:', adopt.signature);
    console.log('  message:', adopt.message);
  }

  const account = await connection.getAccountInfo(new PublicKey(base58Encode(familiar.address)));
  if (!account) throw new Error('the familiar was not created');
  if (base58Encode(account.owner.toBytes()) !== PROGRAM) throw new Error('the familiar is not owned by the program');
  const ownerInAccount = base58Encode(account.data.subarray(8, 40));
  if (ownerInAccount !== payer.publicKey.toBase58()) throw new Error(`wrong owner stored: ${ownerInAccount}`);
  const assetLength = account.data.readUInt32LE(72);
  const assetId = account.data.subarray(76, 76 + assetLength).toString('utf8');
  console.log('  familiar:', base58Encode(familiar.address), 'owner ok, asset', JSON.stringify(assetId), 'bytes', account.data.length);

  // A fresh partner genome per run keeps the offspring address new, so the check
  // stays repeatable on a validator whose ledger is not reset between runs.
  const partnerGenomeHex = sha256Hex(`bonk-genome-${process.env.ZOO_RUN_TAG ?? 'run'}`);
  const breed = await sendFromEndpoint('breed', {
    asset: 'hybrid:bonk+solana',
    genome: sha256Hex('child-genome'),
    lineage: sha256Hex('lineage'),
    partner: 'bonk',
    partnerGenome: partnerGenomeHex,
  });
  console.log('breed sent:', breed.signature);
  const offspring = findProgramAddress(['offspring', familiar.address, genomeBytes(partnerGenomeHex)], PROGRAM);
  const child = await connection.getAccountInfo(new PublicKey(base58Encode(offspring.address)));
  if (!child) throw new Error('the offspring was not created');
  // The child has its own asset id, so its length decides where the fields after
  // it sit; reading the parent's length would land in the wrong byte.
  const childAssetLength = child.data.readUInt32LE(72);
  const generation = child.data[8 + 32 + 32 + (4 + childAssetLength) + 32];
  if (generation !== 2) throw new Error(`the offspring should be generation 2, not ${generation}`);
  console.log('  offspring:', base58Encode(offspring.address), 'generation', generation, 'bytes', child.data.length);

  let secondAdopt = 'unexpectedly succeeded';
  try {
    await sendFromEndpoint('adopt', { asset: 'bonk', genome: sha256Hex('bonk-genome') });
  } catch (error) {
    secondAdopt = (error.message || '').split('\n')[0].slice(0, 80);
  }
  console.log('second adopt:', secondAdopt);
  console.log('\npay endpoint check passed');
}

main().catch((error) => {
  console.error('FAIL', error.message);
  if (error.logs) console.error(error.logs.join('\n'));
  process.exitCode = 1;
});
