// GENERATED FILE - DO NOT EDIT BY HAND.
// Source: maikers-treasury/registry.json
// sha256: 0f0dd19f2c5e7e7cf13141812d30978d8607fc6f41ca2fe71e3806ef8db5d57c
// Regenerate with: node maikers-treasury/scripts/sync.mjs

export const TREASURY_REGISTRY = {
  "version": 1,
  "network": "mainnet-beta",
  "multisig": "BRoehsxuq8Aq4M6fSEY1q7W3GDpsCbcDPXZe4W5YLaia",
  "squadsProgram": "SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf",
  "memoProgram": "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr",
  "defaultVault": "0",
  "vaults": {
    "0": {
      "address": "BfhBWymEAUii7PsA1cEw1fH3DztvdCTEFN5PiN9TRiRh",
      "purpose": "All revenue: server-built fees, Solana Pay, marketplace royalties."
    }
  },
  "mints": {
    "USDC": "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"
  },
  "tokenAccounts": {
    "USDC": "BDEuqU9Ma7ksXvp4Hmtec3occdAMCoUoF44Sxzbk86WN"
  },
  "sources": {
    "zoofolio": "Pawkaroo wallet swaps and liquidity positions"
  },
  "memo": {
    "prefix": "mk1",
    "maxBytes": 80,
    "productPattern": "^[a-z0-9-]{1,24}$",
    "refPattern": "^[A-Za-z0-9]{1,32}$"
  },
  "legacyAddresses": {}
} as const;

export type TreasurySourceId = keyof typeof TREASURY_REGISTRY.sources;
export type TreasuryMintSymbol = keyof typeof TREASURY_REGISTRY.mints;

export const TREASURY_MULTISIG = TREASURY_REGISTRY.multisig;
export const TREASURY_VAULT =
  TREASURY_REGISTRY.vaults[TREASURY_REGISTRY.defaultVault].address;
export const MEMO_PROGRAM_ID = TREASURY_REGISTRY.memoProgram;

const PRODUCT_PATTERN = new RegExp(TREASURY_REGISTRY.memo.productPattern);
const REF_PATTERN = new RegExp(TREASURY_REGISTRY.memo.refPattern);
const SOURCES: Record<string, string> = TREASURY_REGISTRY.sources;

export interface RevenueMemoFields {
  source: TreasurySourceId;
  product: string;
  ref: string;
}

/**
 * The memo every revenue payment carries: `mk1:<source>:<product>:<ref>`.
 *
 * A memo is a claim, not proof: any payer can write one. The ledger treats a
 * row as verified only when the address that received it, or an off-chain
 * record, confirms it. Never put a handle, an email or any personal data in
 * `ref`; it is public and permanent.
 *
 * Throws on an unknown source or a malformed field, so a payment is never
 * built without a memo we can read back.
 */
export function revenueMemo(
  source: TreasurySourceId,
  product: string,
  ref: string
): string {
  if (!Object.prototype.hasOwnProperty.call(SOURCES, source)) {
    throw new Error(`Unknown revenue source: ${source}`);
  }
  if (!PRODUCT_PATTERN.test(product)) {
    throw new Error(`Invalid revenue product: ${product}`);
  }
  if (!REF_PATTERN.test(ref)) {
    throw new Error(`Invalid revenue reference: ${ref}`);
  }
  // Every field is ASCII by the patterns above, so length is the byte length.
  const memo = `${TREASURY_REGISTRY.memo.prefix}:${source}:${product}:${ref}`;
  if (memo.length > TREASURY_REGISTRY.memo.maxBytes) {
    throw new Error("Revenue memo is too long");
  }
  return memo;
}

/** Parse a memo written by `revenueMemo`. Returns null for anything else. */
export function parseRevenueMemo(memo: string): RevenueMemoFields | null {
  const parts = memo.split(":");
  if (parts.length !== 4) return null;
  // Read by index, not by destructuring: repos with
  // `noUncheckedIndexedAccess` type a destructured element as `string | undefined`.
  const prefix = parts[0] ?? "";
  const source = parts[1] ?? "";
  const product = parts[2] ?? "";
  const ref = parts[3] ?? "";
  if (prefix !== TREASURY_REGISTRY.memo.prefix) return null;
  if (!Object.prototype.hasOwnProperty.call(SOURCES, source)) return null;
  if (!PRODUCT_PATTERN.test(product) || !REF_PATTERN.test(ref)) return null;
  if (memo.length > TREASURY_REGISTRY.memo.maxBytes) return null;
  return { source: source as TreasurySourceId, product, ref };
}

/** True for a Squads vault of the treasury multisig. */
export function isTreasuryVault(address: string): boolean {
  return Object.values(TREASURY_REGISTRY.vaults).some(
    vault => vault.address === address
  );
}

/** The treasury's token account for a registered mint. */
export function treasuryTokenAccount(symbol: TreasuryMintSymbol): string {
  return TREASURY_REGISTRY.tokenAccounts[symbol];
}

/**
 * Throws unless `address` is the treasury vault or one of its token accounts.
 * Call this before building any payment, so a stale constant or a stray
 * environment variable cannot route revenue somewhere else.
 */
export function assertTreasuryDestination(address: string): void {
  const tokenAccounts: string[] = Object.values(
    TREASURY_REGISTRY.tokenAccounts
  );
  const allowed = isTreasuryVault(address) || tokenAccounts.includes(address);
  if (!allowed) {
    throw new Error(`${address} is not a Maikers treasury destination`);
  }
}
