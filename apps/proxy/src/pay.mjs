// Solana Pay transaction requests for adoption and breeding.
//
// A wallet that understands Solana Pay fetches this endpoint, gets a base64
// transaction with the wallet's own account as payer, signs it and sends it. That
// keeps the signing key inside the wallet and still lets the app hand over a
// complete, correct instruction — the shortest path from a phone to the program
// without reimplementing a wallet transport in a webview.

import {
  adoptData,
  base58Decode,
  base58Encode,
  breedData,
  genomeBytes,
  buildTransaction,
  findProgramAddress,
  transactionToBase64,
  zoofolioAccounts,
} from '../../../packages/core/src/tx.js';

const TOKEN_2022 = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
const SYSTEM_PROGRAM = '11111111111111111111111111111111';

export const DEFAULT_PROGRAM_ID = 'Ae1yt83QUomgBYHDR8GTrgVbVpZddNGf52zqgNSHqwmz';

const decode = (address) => base58Decode(String(address ?? '').trim());

function assertAddress(address, name) {
  let bytes;
  try {
    bytes = decode(address);
  } catch {
    throw Object.assign(new Error(`${name} is not base58`), { status: 400 });
  }
  if (bytes.length !== 32) throw Object.assign(new Error(`${name} is not a public key`), { status: 400 });
  return bytes;
}

async function recentBlockhash(rpcUrl, fetchImpl = fetch) {
  const response = await fetchImpl(rpcUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getLatestBlockhash', params: [{ commitment: 'confirmed' }] }),
    signal: AbortSignal.timeout(6000),
  }).catch(() => {
    // An unreachable RPC is the upstream's problem, and the wallet should see
    // that, not a generic server error.
    throw Object.assign(new Error('rpc unreachable'), { status: 502 });
  });
  if (!response.ok) throw Object.assign(new Error(`rpc answered ${response.status}`), { status: 502 });
  const body = await response.json();
  const value = body?.result?.value?.blockhash;
  if (!value) throw Object.assign(new Error('rpc returned no blockhash'), { status: 502 });
  return value;
}

/**
 * `kind` is 'adopt' or 'breed'. The genome hashes are the ones the app already
 * shows, so the on-chain record matches the creature a person is looking at.
 */
export async function buildRequest({ kind, account, asset, genome, partner, partnerGenome, lineage, genesisTokenAccount, programId = DEFAULT_PROGRAM_ID, rpcUrl }) {
  const owner = assertAddress(account, 'account');
  const program = assertAddress(programId, 'programId');
  const accounts = zoofolioAccounts({ programId, owner, genesisTokenAccount });
  const same = (left, right) => base58Encode(left) === base58Encode(right);

  const keys = [
    { pubkey: owner, isSigner: true, isWritable: true },
    { pubkey: accounts.config.address, isSigner: false, isWritable: false },
    { pubkey: accounts.familiar.address, isSigner: false, isWritable: true },
    { pubkey: accounts.mint.address, isSigner: false, isWritable: true },
    { pubkey: accounts.token.address, isSigner: false, isWritable: true },
  ];

  if (kind === 'adopt') {
    const requireGenesis = Boolean(genesisTokenAccount);
    keys.push({
      pubkey: requireGenesis ? assertAddress(genesisTokenAccount, 'genesisTokenAccount') : accounts.config.address,
      isSigner: false,
      isWritable: false,
    });
    keys.push({ pubkey: decode(TOKEN_2022), isSigner: false, isWritable: false });
    keys.push({ pubkey: decode(SYSTEM_PROGRAM), isSigner: false, isWritable: false });
    return {
      message: `Adopt ${asset ?? 'this asset'} as a soulbound familiar`,
      data: adoptData(asset ?? 'unknown', genome, requireGenesis),
      keys,
      program,
      blockhash: await recentBlockhash(rpcUrl),
    };
  }

  if (kind === 'breed') {
    // Breeding touches two familiars: the parent that exists, and the child that
    // does not. The child's address is derived from the parent and the partner's
    // genome hash, which is the same rule the program enforces.
    const partnerBytes = genomeBytes(partnerGenome);
    const parent = findProgramAddress(['familiar', owner], programId);
    const child = findProgramAddress(['offspring', parent.address, partnerBytes], programId);
    const childMint = findProgramAddress(['offspring-mint', parent.address, partnerBytes], programId);
    const childToken = findProgramAddress(['token', child.address], programId);

    const breedKeys = [
      { pubkey: owner, isSigner: true, isWritable: true },
      { pubkey: accounts.config.address, isSigner: false, isWritable: false },
      { pubkey: parent.address, isSigner: false, isWritable: false },
      { pubkey: child.address, isSigner: false, isWritable: true },
      { pubkey: childMint.address, isSigner: false, isWritable: true },
      { pubkey: childToken.address, isSigner: false, isWritable: true },
      { pubkey: decode(TOKEN_2022), isSigner: false, isWritable: false },
      { pubkey: decode(SYSTEM_PROGRAM), isSigner: false, isWritable: false },
    ];

    return {
      message: `Breed with ${partner ?? 'another asset'}`,
      data: breedData(asset ?? 'hybrid', genome, lineage, partner ?? 'unknown', partnerGenome),
      keys: breedKeys,
      program,
      blockhash: await recentBlockhash(rpcUrl),
    };
  }

  throw Object.assign(new Error(`unknown request kind: ${kind}`), { status: 400 });
}

/** The body Solana Pay expects: `transaction` (base64) and a human `message`. */
export async function transactionRequest(options) {
  const { message, data, keys, program, blockhash } = await buildRequest(options);
  const transaction = buildTransaction({
    payer: decode(options.account),
    instructions: [{ programId: program, keys, data }],
    recentBlockhash: decode(blockhash),
  });
  return { transaction: transactionToBase64(transaction), message };
}
