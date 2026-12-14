import { SKR_MINT } from './skr-panel.js';

/** Project wallet evidence onto the map while a stake or older read is inconclusive. */
export function projectParkSnapshot(snapshot, entries, { historyOnly = false, asOf } = {}) {
  const present = entries.filter((entry) => entry.status === 'present').map((entry) => entry.key);
  if (historyOnly) {
    return { owner: snapshot.owner, nativeSol: present.includes('solana'), mints: present.filter((key) => key !== 'solana'),
      holdings: {}, checkedAt: asOf, stakingStatus: 'unavailable' };
  }
  if (!Array.isArray(snapshot.zeroMints)) {
    const away = new Set(entries.filter((entry) => entry.status !== 'present').map((entry) => entry.key));
    const mints = new Set(snapshot.mints.filter((mint) => !away.has(mint)));
    for (const key of present) if (key !== 'solana') mints.add(key);
    return { ...snapshot, mints: [...mints], nativeSol: present.includes('solana') || (snapshot.nativeSol && !away.has('solana')) };
  }
  const uncertain = new Set(snapshot.unverifiedMints ?? []);
  if (snapshot.stakingStatus !== 'complete') uncertain.add(SKR_MINT);
  const mints = new Set(snapshot.mints);
  if (snapshot.carriedMints?.includes(SKR_MINT) && !present.includes(SKR_MINT)) mints.delete(SKR_MINT);
  for (const key of present) if (uncertain.has(key)) mints.add(key);
  return { ...snapshot, mints: [...mints].sort() };
}
