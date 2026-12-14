// Build zoofolio instructions and transactions without a Solana library.
//
// A wallet signs bytes, so the app only has to produce the right bytes. Doing it
// here keeps the app dependency-free, keeps the instruction layout in one place,
// and makes the whole thing testable against @solana/web3.js: if that library
// parses our bytes into the transaction we meant, the bytes are right.
//
// Only the legacy message format is implemented. It is what wallets sign for a
// plain transaction, and the alternative (versioned messages and lookup tables)
// buys nothing when every account fits in one message.

import { sha256Bytes, sha256Hex } from './sha256.js';

const BASE58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

export function base58Encode(bytes) {
  let value = 0n;
  for (const byte of bytes) value = (value << 8n) | BigInt(byte);
  let out = '';
  while (value > 0n) {
    const remainder = Number(value % 58n);
    out = BASE58[remainder] + out;
    value /= 58n;
  }
  for (const byte of bytes) {
    if (byte !== 0) break;
    out = `1${out}`;
  }
  return out || '1';
}

export function base58Decode(text) {
  let value = 0n;
  for (const character of text) {
    const index = BASE58.indexOf(character);
    if (index === -1) throw new Error(`not base58: ${character}`);
    value = value * 58n + BigInt(index);
  }
  const bytes = [];
  while (value > 0n) {
    bytes.unshift(Number(value & 0xffn));
    value >>= 8n;
  }
  for (const character of text) {
    if (character !== '1') break;
    bytes.unshift(0);
  }
  return Uint8Array.from(bytes);
}

// --- ed25519: only the question "is this a valid point" matters for PDAs. ---

const FIELD = 2n ** 255n - 19n;
const D = 37095705934669439343138083508754565189542113879843219016388785533085940283555n;

const mod = (value) => ((value % FIELD) + FIELD) % FIELD;

function power(base, exponent) {
  let result = 1n;
  let factor = mod(base);
  let power_ = exponent;
  while (power_ > 0n) {
    if (power_ & 1n) result = mod(result * factor);
    factor = mod(factor * factor);
    power_ >>= 1n;
  }
  return result;
}

/** A public key is on the ed25519 curve when its compressed y has a square x². */
const toHex = (bytes) => bytes.map((byte) => byte.toString(16).padStart(2, '0')).join('');

export function isOnCurve(bytes) {
  const y = mod(BigInt(`0x${toHex([...bytes].reverse())}`) & ((1n << 255n) - 1n));
  const ySquared = mod(y * y);
  const numerator = mod(ySquared - 1n);
  const denominator = mod(D * ySquared + 1n);
  const xSquared = mod(numerator * power(denominator, FIELD - 2n));
  if (xSquared === 0n) return true;
  // Euler's criterion. The tempting shortcut, squaring a^((p+3)/8), answers
  // "is x² a square up to sign" and so rejects about half of the valid points.
  return power(xSquared, (FIELD - 1n) / 2n) === 1n;
}

// --- program-derived addresses ---

const utf8 = new TextEncoder();

export function createProgramAddress(seeds, programId) {
  const chunks = seeds.map((seed) => (typeof seed === 'string' ? utf8.encode(seed) : seed));
  for (const chunk of chunks) {
    if (chunk.length > 32) throw new Error('a seed cannot exceed 32 bytes');
  }
  const programBytes = typeof programId === 'string' ? base58Decode(programId) : programId;
  const buffer = new Uint8Array([...chunks.flatMap((chunk) => [...chunk]), ...programBytes, ...utf8.encode('ProgramDerivedAddress')]);
  // The hash is used as the address; a prefix that lands on the curve is invalid.
  const digest = sha256Bytes(buffer);
  if (isOnCurve(digest)) throw new Error('the derived address is on the curve');
  return digest;
}

export function findProgramAddress(seeds, programId) {
  // Check shape before searching, so a bad seed reports itself instead of
  // surfacing as "no viable bump seed".
  for (const seed of seeds) {
    const chunk = typeof seed === 'string' ? utf8.encode(seed) : seed;
    if (chunk.length > 32) throw new Error('a seed cannot exceed 32 bytes');
  }
  for (let bump = 255; bump >= 0; bump -= 1) {
    try {
      const address = createProgramAddress([...seeds, Uint8Array.of(bump)], programId);
      return { address, bump };
    } catch {
      // on the curve, try the next bump
    }
  }
  throw new Error('no viable bump seed');
}

// --- instruction encoding ---

export const DISCRIMINATORS = {
  initialize: sha256Bytes(utf8.encode('global:initialize')).slice(0, 8),
  adopt: sha256Bytes(utf8.encode('global:adopt')).slice(0, 8),
  breed: sha256Bytes(utf8.encode('global:breed')).slice(0, 8),
};

export const borshString = (value) => {
  const bytes = utf8.encode(value);
  if (bytes.length > 0xffff) throw new Error('string too long');
  return Uint8Array.of(bytes.length & 0xff, (bytes.length >> 8) & 0xff, 0, 0, ...bytes);
};

export const borshU64 = (value) => {
  const bytes = new Uint8Array(8);
  let remaining = BigInt(value);
  for (let index = 0; index < 8; index += 1) {
    bytes[index] = Number(remaining & 0xffn);
    remaining >>= 8n;
  }
  return bytes;
};

const hexToBytes = (hex) => Uint8Array.from(hex.match(/.{2}/g)?.map((pair) => Number.parseInt(pair, 16)) ?? []);

/** A 32-byte hash from a hex genome, so the app can pass what it already shows. */
export const genomeBytes = (hex) => {
  const bytes = hexToBytes(hex);
  if (bytes.length !== 32) throw new Error('a genome hash is 32 bytes');
  return bytes;
};

export const adoptData = (assetId, genomeHash, requireGenesis) =>
  Uint8Array.from([
    ...DISCRIMINATORS.adopt,
    ...borshString(assetId),
    ...genomeBytes(genomeHash),
    requireGenesis ? 1 : 0,
  ]);

export const breedData = (assetId, genomeHash, lineageHash, partnerAssetId, partnerGenomeHash) =>
  Uint8Array.from([
    ...DISCRIMINATORS.breed,
    ...borshString(assetId),
    ...genomeBytes(genomeHash),
    ...genomeBytes(lineageHash),
    ...borshString(partnerAssetId),
    ...genomeBytes(partnerGenomeHash),
  ]);

// --- the accounts the program expects, in the order the program expects them ---

export function zoofolioAccounts({ programId, owner, genesisTokenAccount }) {
  const config = findProgramAddress(['config'], programId);
  const familiar = findProgramAddress(['familiar', owner], programId);
  const mint = findProgramAddress(['parent-mint', owner], programId);
  const token = findProgramAddress(['token', familiar.address], programId);
  return { config, familiar, mint, token, genesisTokenAccount };
}

// --- transaction serialization (legacy) ---

const compactU16 = (value) => {
  const bytes = [];
  let remaining = value;
  for (;;) {
    let byte = remaining & 0x7f;
    remaining >>= 7;
    if (remaining === 0) {
      bytes.push(byte);
      return Uint8Array.from(bytes);
    }
    byte |= 0x80;
    bytes.push(byte);
  }
};

/**
 * `instructions` are { programId, keys: [{ pubkey, isSigner, isWritable }], data }.
 * Accounts are de-duplicated and ordered the way the runtime expects: the payer
 * first, then other writable accounts, then read-only ones.
 */
export function buildMessage({ payer, instructions, recentBlockhash }) {
  const accounts = new Map();
  const touch = (pubkey, isSigner, isWritable) => {
    const key = base58Encode(pubkey);
    const existing = accounts.get(key);
    if (existing) {
      existing.isSigner ||= isSigner;
      existing.isWritable ||= isWritable;
      return;
    }
    accounts.set(key, { pubkey, isSigner, isWritable });
  };

  touch(payer, true, true);
  for (const instruction of instructions) {
    // The program id is an account in the message like any other, and omitting it
    // silently points the instruction at the payer instead.
    touch(instruction.programId, false, false);
    for (const key of instruction.keys) touch(key.pubkey, key.isSigner, key.isWritable);
  }

  const ordered = [...accounts.values()].sort((left, right) => {
    const rank = (account) => (account.isSigner ? (account.isWritable ? 0 : 1) : account.isWritable ? 2 : 3);
    return rank(left) - rank(right);
  });

  const index = new Map(ordered.map((account, position) => [base58Encode(account.pubkey), position]));
  const numSigners = ordered.filter((account) => account.isSigner).length;
  const numReadonlySigned = ordered.filter((account) => account.isSigner && !account.isWritable).length;
  const numReadonlyUnsigned = ordered.filter((account) => !account.isSigner && !account.isWritable).length;

  const parts = [
    Uint8Array.of(numSigners, numReadonlySigned, numReadonlyUnsigned),
    compactU16(ordered.length),
    ...ordered.map((account) => account.pubkey),
    recentBlockhash,
    compactU16(instructions.length),
  ];

  for (const instruction of instructions) {
    parts.push(Uint8Array.of(index.get(base58Encode(instruction.programId))), compactU16(instruction.keys.length));
    parts.push(Uint8Array.from(instruction.keys.map((key) => index.get(base58Encode(key.pubkey)))));
    parts.push(compactU16(instruction.data.length), instruction.data);
  }

  return concat(parts);
}

export function buildTransaction({ payer, instructions, recentBlockhash }) {
  const message = buildMessage({ payer, instructions, recentBlockhash });
  return concat([compactU16(1), new Uint8Array(64), message]);
}

export function transactionToBase64(transaction) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let out = '';
  for (let index = 0; index < transaction.length; index += 3) {
    const first = transaction[index];
    const second = transaction[index + 1];
    const third = transaction[index + 2];
    out += alphabet[first >> 2];
    out += alphabet[((first & 3) << 4) | ((second ?? 0) >> 4)];
    out += second === undefined ? '=' : alphabet[((second & 15) << 2) | ((third ?? 0) >> 6)];
    out += third === undefined ? '=' : alphabet[third & 63];
  }
  return out;
}

function concat(chunks) {
  const total = chunks.reduce((length, chunk) => length + chunk.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

/** Only used by tests and debugging: the base58 address of a hash. */
export const addressOf = (seeds, programId) => base58Encode(findProgramAddress(seeds, programId).address);

export const sha256 = sha256Hex;
