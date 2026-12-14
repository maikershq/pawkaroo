// What the collector UI prints, as plain functions of real data.
//
// The UI borrows trading-card cues (a grading label, a collector number, attack
// lines, set completion), and each one is filled here from the snapshot, the
// traits or this phone's storage. Nothing is invented: a missing value is a
// dash. No DOM, so every rule runs in Node.

export const DASH = '—';

/** Biomes in the order the habitat tracker shows them. */
import { BIOMES as BIOME_ORDER } from '../vendor/core/habitat.js';
export { BIOME_ORDER };

const HEALTH_TONE = Object.freeze({ thriving: 'mint', healthy: 'teal', strained: 'amber', sickly: 'orange', failing: 'red' });

// The biomes this phone has already walked through. Its own key, and named for it:
// `zoofolio:walk` belongs to the familiar's walk (baked/world.js), and the two must
// never share one.
export const SEEN_KEY = 'zoofolio:seen';

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

/** The grading label: security score as the number, health as the word. */
export function gradeOf(traits) {
  const score = traits?.securityScore ?? traits?.metrics?.securityScore;
  return {
    score: finite(score) ? String(Math.round(score)) : DASH,
    word: traits?.health ?? DASH,
    tone: HEALTH_TONE[traits?.health] ?? 'muted',
  };
}

/** The collector number: the first six hex digits of the genome. */
export function money(value) {
  if (!finite(value)) return DASH;
  return value >= 1 ? `$${value.toLocaleString('en-US', { maximumFractionDigits: 2 })}` : `$${Number(value.toPrecision(3))}`;
}

const UNITS = [[1e9, 'B'], [1e6, 'M'], [1e3, 'K']];

export function compactMoney(value) {
  if (!finite(value)) return DASH;
  for (const [size, unit] of UNITS) {
    if (Math.abs(value) >= size) return `$${Number((value / size).toPrecision(3))}${unit}`;
  }
  return `$${Math.round(value)}`;
}

export function changeOf(pct) {
  if (!finite(pct)) return { text: DASH, dir: 'flat' };
  if (pct === 0) return { text: '0.00%', dir: 'flat' };
  return pct > 0 ? { text: `+${pct.toFixed(2)}%`, dir: 'up' } : { text: `−${Math.abs(pct).toFixed(2)}%`, dir: 'down' };
}

const count = (value) => (finite(value) ? Math.round(value).toLocaleString('en-US') : DASH);
const pct = (value) => (finite(value) ? `${Number(value.toFixed(1))}` : DASH);

/** The three "attack lines": wisdom, temperament, size, with their sources. */
export function statLines(traits) {
  const metrics = traits?.metrics ?? {};
  const wisdom = Math.max(0, Math.min(5, Math.round(traits?.wisdom ?? 0)));
  return [
    {
      key: 'wisdom',
      label: 'Wisdom',
      value: `${wisdom}/5`,
      detail: `${count(metrics.ageDays)} days old`,
      pips: Array.from({ length: 5 }, (_, index) => index < wisdom),
    },
    {
      key: 'temperament',
      label: 'Temperament',
      value: traits?.temperament ?? DASH,
      detail: `${pct(metrics.volatilityPct)}% volatility · ${pct(metrics.drawdownPct)}% drawdown`,
      bar: finite(traits?.feral) ? traits.feral : 0,
    },
    {
      key: 'size',
      label: 'Size',
      value: finite(traits?.size) ? traits.size.toFixed(2) : DASH,
      detail: `${compactMoney(metrics.liquidityUsd)} liquidity`,
      bar: finite(traits?.depth) ? traits.depth : 0,
    },
  ];
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function snapshotTime(iso) {
  const date = iso ? new Date(iso) : null;
  if (!date || Number.isNaN(date.getTime())) return 'unrecorded';
  const two = (value) => String(value).padStart(2, '0');
  return `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()} · ${two(date.getUTCHours())}:${two(date.getUTCMinutes())} UTC`;
}

const ordered = (biomes) => BIOME_ORDER.filter((biome) => biomes.includes(biome));

/** Biomes this phone has opened a familiar in; a broken store reads as none. */
export function biomesSeen(storage) {
  try {
    const parsed = JSON.parse(storage.getItem(SEEN_KEY) ?? '[]');
    return Array.isArray(parsed) ? ordered(parsed) : [];
  } catch {
    return [];
  }
}

export function markSeen(storage, biome) {
  const seen = biomesSeen(storage);
  if (!BIOME_ORDER.includes(biome) || seen.includes(biome)) return seen;
  const next = ordered([...seen, biome]);
  try {
    storage.setItem(SEEN_KEY, JSON.stringify(next));
  } catch {
    // A blocked store keeps the tracker for this session only.
  }
  return next;
}
