import { tradeMint } from './asset-mints.js';
import { isMint } from './wallet-amount.js';
import { base58Decode } from '../vendor/core/tx.js';

const STORAGE_KEY = 'zoofolio:character-markets:v1';
const DAY = 86_400_000;
const LIMIT = 512;
const validKey = (key) => key === 'solana' || (typeof key === 'string' && isMint(key) && base58Decode(key).length === 32);

export function appearanceKey(asset) {
  const entry = asset?.snapshot ?? asset;
  if (entry?.id === 'solana') return 'solana';
  const key = tradeMint(entry) ?? entry?.id;
  return validKey(key) ? key : null;
}

/** Cache public market observations separately from owner-specific balances. */
export function createMarketBook({ store, fetchMarkets, now = Date.now, onChange = () => {} }) {
  const quotes = new Map();
  const nextTry = new Map();
  const pending = new Set();
  const usable = (quote) => {
    const age = now() - Date.parse(quote?.asOf);
    return quote?.source === 'coingecko' && age >= 0 && age <= DAY;
  };
  try {
    const saved = JSON.parse(store.getItem(STORAGE_KEY) ?? '[]');
    for (const [key, quote] of saved.slice(-LIMIT)) {
      if (validKey(key) && usable(quote)) quotes.set(key, quote);
    }
  } catch { /* Offline storage is optional. */ }

  async function refresh(keys) {
    const wanted = [...new Set(keys)].filter((key) => validKey(key) && !pending.has(key) && (nextTry.get(key) ?? 0) <= now());
    for (const key of wanted) pending.add(key);
    // Keep requests within mobile URL limits and let the first rooms update early.
    for (let index = 0; index < wanted.length; index += 40) {
      const batch = wanted.slice(index, index + 40);
      let markets;
      try { ({ markets } = await fetchMarkets(batch)); } catch { /* Keep dated observations when offline. */ }
      let changed = false;
      for (const key of batch) {
        pending.delete(key);
        const quote = markets?.[key];
        const valid = usable(quote);
        nextTry.delete(key);
        nextTry.set(key, now() + (valid ? 300_000 : 60_000));
        if (!valid || Date.parse(quote.asOf) <= Date.parse(quotes.get(key)?.asOf)) continue;
        quotes.delete(key);
        quotes.set(key, quote);
        changed = true;
      }
      while (nextTry.size > LIMIT * 2) nextTry.delete(nextTry.keys().next().value);
      while (quotes.size > LIMIT) quotes.delete(quotes.keys().next().value);
      if (changed) {
        try { store.setItem(STORAGE_KEY, JSON.stringify([...quotes])); } catch { /* Use memory until exit. */ }
        onChange();
      }
    }
  }
  return { refresh, get: (key) => usable(quotes.get(key)) ? quotes.get(key) : null };
}
