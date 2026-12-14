import { catalogueIdForMint } from './asset-mints.js';

const SOLANA = { id: 'solana', name: 'Solana', symbol: 'SOL', assetClass: 'coin' };
const MINT_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const UNSAFE_LABEL = /[\p{Cc}\p{Bidi_Control}<>]/u;

function label(value, limit, fallback) {
  if (typeof value !== 'string' || value.length > limit || UNSAFE_LABEL.test(value)) return fallback;
  return value.trim().replace(/\s+/gu, ' ') || fallback;
}

/** Describe each positive wallet holding for Home. */
export function walletResidents(snapshot, assets, metadata = {}) {
  if (!snapshot) return [];
  const byId = new Map(assets.map((asset) => [asset.id, asset]));
  const residents = [];
  if (snapshot.nativeSol) {
    const native = byId.get(SOLANA.id);
    residents.push({ ...(native ?? SOLANA), catalogued: Boolean(native), mint: null });
  }

  for (const mint of new Set(snapshot.mints)) {
    if (typeof mint !== 'string' || !MINT_ADDRESS.test(mint)) continue;
    const asset = byId.get(catalogueIdForMint(mint));
    if (asset) {
      residents.push({ ...asset, catalogued: true, mint });
      continue;
    }

    const abbreviated = `${mint.slice(0, 5)}…${mint.slice(-5)}`;
    const token = metadata?.[mint];
    residents.push({
      id: mint,
      name: label(token?.name, 64, abbreviated),
      symbol: label(token?.symbol, 16, abbreviated),
      assetClass: 'onchain-token',
      mint,
      catalogued: false,
      ...(token?.mint === mint && (token.coingeckoId || ['metaplex', 'spl-token-metadata'].includes(token.source)) ? { identity: {
        mint, name: label(token.name, 64, abbreviated), symbol: label(token.symbol, 16, abbreviated), verified: true,
      } } : {}),
    });
  }
  return residents;
}
