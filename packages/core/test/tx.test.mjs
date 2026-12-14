import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { sha256Bytes, sha256Hex } from '../src/sha256.js';
import {
  addressOf,
  adoptData,
  base58Decode,
  base58Encode,
  breedData,
  buildTransaction,
  findProgramAddress,
  isOnCurve,
  transactionToBase64,
  zoofolioAccounts,
} from '../src/tx.js';

const PROGRAM = 'Ae1yt83QUomgBYHDR8GTrgVbVpZddNGf52zqgNSHqwmz';
const OWNER = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU';
const TOKEN_2022 = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
const SYSTEM = '11111111111111111111111111111111';
const BLOCKHASH = 'EkSnNWid2cvwEVnVx9aBqawnmiCNiDgp3gUdkDPTKN1N';

// Derived once with @solana/web3.js, which is an independent implementation.
// `apps/chain/scripts/tx-check.mjs` re-runs that comparison on demand.
const REFERENCE = {
  config: '9mNEkEGmgWLHdZjqioydZbbeSAochZBqRnH3afTA3AP',
  familiar: 'HJaQCnF76ySKQUrJBF626GGnWwoszwtUo6gdJzc1PLgk',
  mint: 'G665JKcoLmjunKuuyKpVCG96P2pVoXsw57yo69o9LH2T',
  token: 'BtrkbdTRfatEfxG412JW3GoV5X1UXDsd6ZrcizHcYdZh',
};

const keys = () => {
  const accounts = zoofolioAccounts({ programId: PROGRAM, owner: base58Decode(OWNER) });
  return [
    { pubkey: base58Decode(OWNER), isSigner: true, isWritable: true },
    { pubkey: accounts.config.address, isSigner: false, isWritable: false },
    { pubkey: accounts.familiar.address, isSigner: false, isWritable: true },
    { pubkey: accounts.mint.address, isSigner: false, isWritable: true },
    { pubkey: accounts.token.address, isSigner: false, isWritable: true },
    { pubkey: accounts.config.address, isSigner: false, isWritable: false },
    { pubkey: base58Decode(TOKEN_2022), isSigner: false, isWritable: false },
    { pubkey: base58Decode(SYSTEM), isSigner: false, isWritable: false },
  ];
};

test('base58 survives a round trip, including leading zeros', () => {
  assert.equal(base58Encode(base58Decode(SYSTEM)), SYSTEM);
  assert.equal(base58Encode(base58Decode(PROGRAM)), PROGRAM);
  const zeroHeavy = Uint8Array.from([0, 0, 0, 1, 2, 3]);
  assert.equal(base58Encode(zeroHeavy), '111Ldp');
  assert.deepEqual([...base58Decode('111Ldp')], [...zeroHeavy]);
  assert.throws(() => base58Decode('not base58 0OIl'), /not base58/);
});

test('derived addresses equal the ones @solana/web3.js derives', () => {
  const accounts = zoofolioAccounts({ programId: PROGRAM, owner: base58Decode(OWNER) });
  assert.equal(base58Encode(accounts.config.address), REFERENCE.config);
  assert.equal(base58Encode(accounts.familiar.address), REFERENCE.familiar);
  assert.equal(base58Encode(accounts.mint.address), REFERENCE.mint);
  assert.equal(base58Encode(accounts.token.address), REFERENCE.token);
  assert.equal(addressOf(['config'], PROGRAM), REFERENCE.config);
});

test('the curve test agrees with ed25519 landmarks', () => {
  // The ed25519 base point is on the curve; its compressed y is 0x58 then 31 bytes of 0x66.
  const basepoint = Uint8Array.from(Buffer.from('5866666666666666666666666666666666666666666666666666666666666666', 'hex'));
  assert.equal(isOnCurve(basepoint), true);
  const identity = new Uint8Array(32);
  identity[0] = 1;
  assert.equal(isOnCurve(identity), true);
  // y = 0 asks for x² = -1, and -1 is a square mod this prime, so all-zeroes
  // encodes a real point. It is a useful reminder that "looks empty" is not
  // "off the curve".
  const zeros = new Uint8Array(32);
  assert.equal(isOnCurve(zeros), true);
  // A program address is off the curve by construction, so it is a safe
  // negative case that is not also a valid point.
  const offCurve = base58Decode('HJaQCnF76ySKQUrJBF626GGnWwoszwtUo6gdJzc1PLgk');
  assert.equal(isOnCurve(offCurve), false);
  // And this key is on the curve even though the naive a^((p+3)/8) square-root
  // test rejects it; that mistake made findProgramAddress pick the wrong bump.
  const halfSqrt = base58Decode('Fy65wrGLxocur5rmjsS9UEki7FnS1XYJWdr6kNTT1of8');
  assert.equal(isOnCurve(halfSqrt), true);
});

test('a three-seed offspring address equals the web3.js derivation', () => {
  const partner = sha256Bytes('bonk-genome');
  const parent = findProgramAddress(['familiar', base58Decode(OWNER)], PROGRAM);
  const child = findProgramAddress(['offspring', parent.address, partner], PROGRAM);
  // Derived once with @solana/web3.js; the earlier on-curve bug made this differ.
  assert.equal(base58Encode(child.address), '5UKSqFgSY7cva5DuEn3WXii7e9WaTACGm6uhbeWFtwG6');
});

test('a seed longer than 32 bytes is refused, not truncated', () => {
  assert.throws(() => findProgramAddress([new Uint8Array(33)], PROGRAM), /cannot exceed 32 bytes/);
});

test('instruction data is the borsh layout the program reads', () => {
  const data = adoptData('solana', '11'.repeat(32), true);
  assert.equal(data.length, 8 + 4 + 6 + 32 + 1);
  assert.equal(Buffer.from(data).toString('hex').slice(0, 16), '9ae22708c064ba97');
  assert.equal(Buffer.from(data.slice(8, 12)).toString('hex'), '06000000');
  assert.equal(Buffer.from(data.slice(12, 18)).toString('utf8'), 'solana');
  assert.equal(data.at(-1), 1);

  const open = adoptData('bonk', '22'.repeat(32), false);
  assert.equal(open.at(-1), 0);

  const breed = breedData('hybrid:bonk+solana', '33'.repeat(32), '44'.repeat(32), 'bonk', '55'.repeat(32));
  assert.equal(breed.length, 8 + 4 + 18 + 32 + 32 + 4 + 4 + 32);
  assert.equal(Buffer.from(breed.slice(8, 12)).toString('hex'), '12000000');
});

test('the message puts the payer first and the program id in the account list', () => {
  const transaction = buildTransaction({
    payer: base58Decode(OWNER),
    instructions: [{ programId: base58Decode(PROGRAM), keys: keys(), data: adoptData('solana', '11'.repeat(32), true) }],
    recentBlockhash: base58Decode(BLOCKHASH),
  });

  assert.equal(transaction.length, 420);
  // One signature slot, all zeroes: the wallet fills it.
  assert.equal(transaction[0], 1);
  assert.deepEqual([...transaction.slice(1, 65)], new Array(64).fill(0));
  // Header: 1 signer, no readonly signers, 4 readonly unsigned accounts.
  assert.deepEqual([...transaction.slice(65, 68)], [1, 0, 4]);

  const accounts = Array.from({ length: 8 }, (_, index) =>
    base58Encode(transaction.slice(69 + index * 32, 101 + index * 32)));
  assert.deepEqual(accounts, [
    OWNER,
    REFERENCE.familiar,
    REFERENCE.mint,
    REFERENCE.token,
    PROGRAM,
    REFERENCE.config,
    TOKEN_2022,
    SYSTEM,
  ]);
});

test('the serialized transaction is byte-stable', () => {
  const transaction = buildTransaction({
    payer: base58Decode(OWNER),
    instructions: [{ programId: base58Decode(PROGRAM), keys: keys(), data: adoptData('solana', '11'.repeat(32), true) }],
    recentBlockhash: base58Decode(BLOCKHASH),
  });
  const encoded = transactionToBase64(transaction);
  assert.equal(encoded.length % 4, 0);
  // A digest of the whole base64, so any byte drifting anywhere fails the test
  // without a 560-character literal to mis-copy.
  assert.equal(sha256Hex(encoded), '7064fddaf7160b66de70adcaf2f5bc45b1f17ccb48a941ab2889af8b2ac2ffa6');
  assert.deepEqual([...Buffer.from(encoded, 'base64')], [...transaction]);
});
