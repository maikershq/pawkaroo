/** Tiny TTL cache. Enough for a hackathon proxy, explicit about hits and misses. */
export function createCache({ ttlMs = 60_000, now = () => Date.now() } = {}) {
  const entries = new Map();

  return {
    get(key) {
      const entry = entries.get(key);
      if (!entry) return { hit: false, value: undefined };
      if (entry.expiresAt <= now()) {
        entries.delete(key);
        return { hit: false, value: undefined, stale: true };
      }
      return { hit: true, value: entry.value, storedAt: entry.storedAt };
    },
    set(key, value) {
      entries.set(key, { value, storedAt: new Date(now()).toISOString(), expiresAt: now() + ttlMs });
      return value;
    },
    get size() {
      return entries.size;
    },
    clear() {
      entries.clear();
    },
  };
}
