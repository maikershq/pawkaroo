// Keep the current den and one neighbour. A stage is uploaded to the GPU only
// after its visit wins the navigation race, so stale decodes can be collected.
export function createStateCache() {
  const ready = new Map();
  const loading = new Map();

  async function get(key, decode, isCurrent = () => true) {
    let state = ready.get(key);
    if (!state) {
      if (!loading.has(key)) {
        loading.set(key, Promise.resolve().then(decode).finally(() => loading.delete(key)));
      }
      state = await loading.get(key);
    }
    if (!isCurrent()) return null;
    ready.delete(key);
    ready.set(key, state);
    if (ready.size > 2) {
      const [oldest, previous] = ready.entries().next().value;
      ready.delete(oldest);
      for (const map of ['plate', 'depth', 'mask', 'env', 'sun']) previous[map]?.dispose();
    }
    return state;
  }
  return { get };
}
