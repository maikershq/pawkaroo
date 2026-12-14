// Compare our hand-built bytes with @solana/web3.js, which is an independent
// implementation of the same rules. Anything false here means a wallet would
// sign something the program does not recognise.
//
// This lives outside `npm test` because it needs web3.js; the core tests pin the
// values this script derives.

import { PublicKey, Transaction, SystemProgram } from '@solana/web3.js';
import { createHash } from 'node:crypto';
import * as tx from '../../../packages/core/src/tx.js';
import { sha256Bytes } from '../../../packages/core/src/sha256.js';

const PROGRAM = 'Ae1yt83QUomgBYHDR8GTrgVbVpZddNGf52zqgNSHqwmz';
const programId = new PublicKey(PROGRAM);
const owner = new PublicKey('7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU');

const failures = [];
const check = (name, condition, detail) => {
  if (!condition) failures.push(name);
  console.log(condition ? 'ok  ' : 'FAIL', name, detail === undefined ? '' : detail);
};

const web3Address = (seeds) => PublicKey.findProgramAddressSync(seeds, programId);

const config = web3Address([Buffer.from('config')]);
const familiar = web3Address([Buffer.from('familiar'), owner.toBuffer()]);
const mint = web3Address([Buffer.from('parent-mint'), owner.toBuffer()]);
const token = web3Address([Buffer.from('token'), familiar[0].toBuffer()]);
const partnerGenome = sha256Bytes('bonk-genome');
const child = web3Address([Buffer.from('offspring'), familiar[0].toBuffer(), Buffer.from(partnerGenome)]);
const childMint = web3Address([Buffer.from('offspring-mint'), familiar[0].toBuffer(), Buffer.from(partnerGenome)]);
const childToken = web3Address([Buffer.from('token'), child[0].toBuffer()]);

const ours = tx.zoofolioAccounts({ programId: PROGRAM, owner: owner.toBuffer() });
const address = (pda) => tx.base58Encode(pda.address);
check('config pda', address(ours.config) === config[0].toBase58(), `${address(ours.config)} bump ${ours.config.bump}`);
check('familiar pda', address(ours.familiar) === familiar[0].toBase58(), `${address(ours.familiar)} bump ${ours.familiar.bump}`);
check('parent mint pda', address(ours.mint) === mint[0].toBase58(), `${address(ours.mint)} bump ${ours.mint.bump}`);
check('token pda', address(ours.token) === token[0].toBase58(), `${address(ours.token)} bump ${ours.token.bump}`);

const ourChild = tx.findProgramAddress(['offspring', familiar[0].toBuffer(), partnerGenome], PROGRAM);
check('offspring pda', address(ourChild) === child[0].toBase58(), `${address(ourChild)} bump ${ourChild.bump}`);
const ourChildMint = tx.findProgramAddress(['offspring-mint', familiar[0].toBuffer(), partnerGenome], PROGRAM);
check('offspring mint pda', address(ourChildMint) === childMint[0].toBase58(), `${address(ourChildMint)} bump ${ourChildMint.bump}`);
const ourChildToken = tx.findProgramAddress(['token', child[0].toBuffer()], PROGRAM);
check('offspring token pda', address(ourChildToken) === childToken[0].toBase58(), `${address(ourChildToken)} bump ${ourChildToken.bump}`);

// The curve test decides which bump wins, so compare it directly too. A wrong
// answer here shifts every address and is invisible in a single example.
let curveMismatch = 0;
for (let index = 0; index < 2000; index += 1) {
  const bytes = new Uint8Array(32);
  for (let byte = 0; byte < 32; byte += 1) bytes[byte] = (index * 7919 + byte * 131 + (index >> 3)) & 0xff;
  if (tx.isOnCurve(bytes) !== PublicKey.isOnCurve(bytes)) curveMismatch += 1;
}
check('curve test agrees on 2000 keys', curveMismatch === 0, `mismatches ${curveMismatch}`);

const discriminator = createHash('sha256').update('global:adopt').digest().subarray(0, 8).toString('hex');
const ourData = Buffer.from(tx.adoptData('solana', '11'.repeat(32), true)).toString('hex');
check('adopt data prefix', ourData.startsWith(discriminator), `${ourData.length / 2} bytes`);

const blockhash = 'EkSnNWid2cvwEVnVx9aBqawnmiCNiDgp3gUdkDPTKN1N';
const instruction = {
  programId: tx.base58Decode(PROGRAM),
  keys: [
    { pubkey: owner.toBuffer(), isSigner: true, isWritable: true },
    { pubkey: tx.base58Decode(config[0].toBase58()), isSigner: false, isWritable: false },
    { pubkey: tx.base58Decode(familiar[0].toBase58()), isSigner: false, isWritable: true },
    { pubkey: tx.base58Decode(mint[0].toBase58()), isSigner: false, isWritable: true },
    { pubkey: tx.base58Decode(token[0].toBase58()), isSigner: false, isWritable: true },
    { pubkey: tx.base58Decode(config[0].toBase58()), isSigner: false, isWritable: false },
    { pubkey: new PublicKey('TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb').toBuffer(), isSigner: false, isWritable: false },
    { pubkey: SystemProgram.programId.toBuffer(), isSigner: false, isWritable: false },
  ],
  data: tx.adoptData('solana', '11'.repeat(32), true),
};

const raw = tx.buildTransaction({ payer: owner.toBuffer(), instructions: [instruction], recentBlockhash: tx.base58Decode(blockhash) });
const parsed = Transaction.from(Buffer.from(raw));
check('web3.js reads the payer', parsed.feePayer.toBase58() === owner.toBase58());
check('web3.js reads the blockhash', parsed.recentBlockhash === blockhash);
check('web3.js reads one instruction', parsed.instructions.length === 1 && parsed.instructions[0].programId.toBase58() === PROGRAM);
check('instruction data survives', Buffer.from(parsed.instructions[0].data).equals(Buffer.from(instruction.data)));
check(
  'account flags survive',
  parsed.instructions[0].keys.map((k) => `${k.pubkey.toBase58()}:${k.isSigner}:${k.isWritable}`).join('|')
    === instruction.keys.map((k) => `${tx.base58Encode(k.pubkey)}:${k.isSigner}:${k.isWritable}`).join('|'),
);
check('one empty signature slot', parsed.signatures.length === 1 && parsed.signatures[0].signature === null);

if (failures.length) {
  console.error(`\n${failures.length} check(s) failed: ${failures.join(', ')}`);
  process.exitCode = 1;
} else {
  console.log('\ntransaction check passed');
}
