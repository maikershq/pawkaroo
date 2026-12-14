import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { normaliseSnapshot } from '../src/snapshot.js';
import { deriveTraits, hashString } from '../src/traits.js';
import { buildGenome, canonicalJson } from '../src/genome.js';
import { buildCreatureSvg } from '../src/creature.js';
import { replyFor } from '../src/reply.js';
import { breedFamiliars, lineageReply } from '../src/breed.js';
import { sha256Hex } from '../src/sha256.js';
import {
  ageDaysFrom,
  closesFromChart,
  drawdownFromCloses,
  mapLiveAsset,
  volatilityFromCloses,
} from '../src/live.js';
import { createHash } from 'node:crypto';

const base = {
  id: 'solana',
  symbol: 'SOL',
  name: 'Solana',
  assetClass: 'coin',
  priceUsd: 60.41,
  change24hPct: 1.12,
  volatilityPct: 38.4,
  drawdownPct: 22.6,
  volumeUsd: 2_840_000_000,
  liquidityUsd: 940_000_000,
  ageDays: 1900,
  securityScore: 92,
  capturedAt: '2026-12-08T18:00:00.000Z',
  source: 'fixture',
};

test('normalise keeps values and records nothing missing for a complete snapshot', () => {
  const snapshot = normaliseSnapshot(base);
  assert.equal(snapshot.id, 'solana');
  assert.equal(snapshot.priceUsd, 60.41);
  assert.deepEqual(snapshot.missing, []);
});

test('normalise falls back on missing metrics and records them', () => {
  const snapshot = normaliseSnapshot({ id: 'partial', symbol: 'PRT' });
  assert.deepEqual([...snapshot.missing].sort(), ['ageDays', 'assetClass', 'change24hPct', 'drawdownPct', 'liquidityUsd', 'priceUsd', 'securityScore', 'volatilityPct', 'volumeUsd'].sort());
  assert.equal(snapshot.volatilityPct, 40);
  assert.equal(snapshot.securityScore, 50);
  assert.equal(snapshot.assetClass, 'coin');
});

test('a metric declared missing is recorded once, not once per layer', () => {
  // The proxy declares what it approximated and the normaliser adds what it had to
  // default; without a guard the same key lands twice and the familiar's panel reads
  // "Fallback: securityScore, securityScore".
  const snapshot = normaliseSnapshot({ id: 'twice', symbol: 'TWO', missing: ['securityScore', 'securityScore'] });
  assert.equal(snapshot.missing.filter((key) => key === 'securityScore').length, 1);
});

test('normalise rejects a snapshot without an id', () => {
  assert.throws(() => normaliseSnapshot({ symbol: 'X' }), /snapshot\.id is required/);
});

test('normalise clamps out-of-range input instead of trusting it', () => {
  const snapshot = normaliseSnapshot({ ...base, securityScore: 400, volatilityPct: -20, drawdownPct: 900 });
  assert.equal(snapshot.securityScore, 100);
  assert.equal(snapshot.volatilityPct, 0);
  assert.equal(snapshot.drawdownPct, 100);
});

test('traits are deterministic and bounded for extreme inputs', () => {
  const calm = deriveTraits(normaliseSnapshot({ ...base, id: 'usdc', assetClass: 'stablecoin', volatilityPct: 0.4, drawdownPct: 0.2, liquidityUsd: 4_200_000_000, ageDays: 2600, securityScore: 99 }));
  const feral = deriveTraits(normaliseSnapshot({ ...base, id: 'zerb', assetClass: 'onchain-token', volatilityPct: 240, drawdownPct: 78.4, liquidityUsd: 148_000, ageDays: 2, securityScore: 31 }));

  assert.equal(calm.temperament, 'placid');
  assert.equal(feral.temperament, 'feral');
  assert.ok(calm.size >= 0.7 && calm.size <= 2.3);
  assert.ok(feral.size >= 0.7 && feral.size <= 2.3);
  assert.notEqual(calm.size, feral.size);
  assert.equal(calm.wisdom, 5);
  assert.equal(feral.wisdom, 1);
  assert.deepEqual(deriveTraits(normaliseSnapshot(base)), deriveTraits(normaliseSnapshot(base)));
});

test('species follows the asset class', () => {
  assert.equal(deriveTraits(normaliseSnapshot({ ...base, assetClass: 'stablecoin' })).species, 'stablecoin');
  assert.equal(deriveTraits(normaliseSnapshot({ ...base, assetClass: 'tokenized-stock' })).species, 'tokenized-stock');
  assert.equal(deriveTraits(normaliseSnapshot({ ...base, assetClass: 'commodity' })).species, 'commodity');
});

test('canonicalJson is key-order independent', () => {
  assert.equal(canonicalJson({ b: 1, a: [2, { d: 3, c: 4 }] }), canonicalJson({ a: [2, { c: 4, d: 3 }], b: 1 }));
});

test('genome hash is stable for a snapshot and changes when the snapshot changes', () => {
  const snapshot = normaliseSnapshot(base);
  const traits = deriveTraits(snapshot);
  const first = buildGenome(snapshot, traits);
  const second = buildGenome(normaliseSnapshot(base), deriveTraits(normaliseSnapshot(base)));
  assert.match(first.genomeHash, /^[0-9a-f]{64}$/);
  assert.equal(first.genomeHash, second.genomeHash);

  const moved = normaliseSnapshot({ ...base, capturedAt: '2026-12-08T18:01:00.000Z' });
  const rerolled = buildGenome(moved, deriveTraits(moved));
  assert.notEqual(first.genomeHash, rerolled.genomeHash);
});

test('the drawing is deterministic and names the asset', () => {
  const snapshot = normaliseSnapshot(base);
  const traits = deriveTraits(snapshot);
  const first = buildCreatureSvg(traits, snapshot);
  const second = buildCreatureSvg(deriveTraits(normaliseSnapshot(base)), normaliseSnapshot(base));
  assert.equal(first, second);
  assert.match(first, /<svg viewBox="0 0 200 200"/);
  assert.match(first, />SOL</);
  assert.match(first, /#4ec9a0/);
});

test('replies cite endpoints and repeat the numbers they cite', () => {
  const snapshot = normaliseSnapshot(base);
  const traits = deriveTraits(snapshot);
  const price = replyFor(snapshot, traits, 'price');
  assert.match(price.text, /SOL is \$60\.41/);
  assert.match(price.text, /\+1\.12%/);
  assert.ok(price.citations.some((citation) => citation.endpoint.includes('/simple/price')));
  assert.equal(price.generatedFrom.priceUsd, 60.41);

  const health = replyFor(snapshot, traits, 'health');
  assert.match(health.text, /92 out of 100/);
  assert.ok(health.citations.some((citation) => citation.endpoint.includes('security')));

  const origin = replyFor(snapshot, traits, 'origin');
  assert.match(origin.text, /Solana \(SOL\)/);
  assert.match(origin.text, /1900 days/);
});

test('hashString is stable and bounded to 32 bits', () => {
  assert.equal(hashString('solana'), hashString('solana'));
  assert.notEqual(hashString('solana'), hashString('bonk'));
  assert.ok(hashString('solana') <= 0xffffffff);
});

const familiar = (raw) => {
  const snapshot = normaliseSnapshot({ ...base, ...raw });
  const traits = deriveTraits(snapshot);
  return { snapshot, traits, genome: buildGenome(snapshot, traits) };
};

test('breeding is commutative and keeps a generation-two lineage', () => {
  const sol = familiar({});
  const bonk = familiar({ id: 'bonk', symbol: 'BONK', name: 'Bonk', assetClass: 'onchain-token', volatilityPct: 180, drawdownPct: 74, liquidityUsd: 6_400_000, ageDays: 640, securityScore: 44 });
  const forward = breedFamiliars(sol, bonk);
  const backward = breedFamiliars(bonk, sol);

  assert.equal(forward.genome.genomeHash, backward.genome.genomeHash);
  assert.equal(forward.snapshot.name, backward.snapshot.name);
  assert.equal(forward.snapshot.id, backward.snapshot.id);
  assert.equal(forward.lineage.generation, 2);
  assert.equal(forward.lineage.parents.length, 2);
  assert.deepEqual(forward.lineage.parents.map((parent) => parent.symbol).sort(), ['BONK', 'SOL']);
  assert.match(forward.lineage.lineageHash, /^[0-9a-f]{64}$/);
  assert.notEqual(forward.genome.genomeHash, sol.genome.genomeHash);
});

test('a hybrid averages volatility and inherits the worst of both parents', () => {
  const sol = familiar({});
  const bonk = familiar({ id: 'bonk', symbol: 'BONK', name: 'Bonk', assetClass: 'onchain-token', volatilityPct: 180, drawdownPct: 74, liquidityUsd: 6_400_000, ageDays: 640, securityScore: 44 });
  const child = breedFamiliars(sol, bonk);

  assert.equal(child.snapshot.volatilityPct, (38.4 + 180) / 2);
  assert.equal(child.snapshot.drawdownPct, 74);
  assert.equal(child.snapshot.securityScore, 44, 'health is capped by the weaker parent');
  assert.equal(child.snapshot.assetClass, 'coin', 'the deeper pool decides the species');
  assert.equal(child.snapshot.ageDays, Math.round((1900 + 640) / 2));
});

test('a hybrid declares its price missing instead of inventing a market price', () => {
  const sol = familiar({});
  const bonk = familiar({ id: 'bonk', symbol: 'BONK', name: 'Bonk', assetClass: 'onchain-token' });
  const child = breedFamiliars(sol, bonk);

  assert.deepEqual([...child.snapshot.missing].sort(), ['change24hPct', 'priceUsd']);
  assert.ok(!child.topics.includes('price'));
  assert.deepEqual([...child.topics], ['lineage', 'health', 'origin']);
});

test('a familiar cannot breed with itself', () => {
  const sol = familiar({});
  assert.throws(() => breedFamiliars(sol, sol), /cannot breed with itself/);
});

test('the lineage reply quotes both parents and the inherited limits', () => {
  const sol = familiar({});
  const bonk = familiar({ id: 'bonk', symbol: 'BONK', name: 'Bonk', assetClass: 'onchain-token', volatilityPct: 180, drawdownPct: 74, securityScore: 44 });
  const child = breedFamiliars(sol, bonk);
  const reply = lineageReply(child, sol, bonk);

  assert.equal(reply.topic, 'lineage');
  assert.match(reply.text, /BONK and SOL/);
  assert.match(reply.text, /44 of 100/);
  assert.match(reply.text, /74\.0%/);
  assert.equal(reply.citations.length, 3);
  assert.deepEqual(reply.generatedFrom.parents.sort(), ['BONK', 'SOL']);
});

test('sha256 matches the published vectors', () => {
  assert.equal(sha256Hex(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  assert.equal(sha256Hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.equal(
    sha256Hex('The quick brown fox jumps over the lazy dog'),
    'd7a8fbb307d7809469ca9abcb0082e4f8d5651e46d3cdb762d02d0bf37c9e592',
  );
});

test('the core hash agrees with node:crypto on awkward input', () => {
  const samples = ['solana', 'a'.repeat(55), 'a'.repeat(56), 'a'.repeat(64), 'a'.repeat(1000), 'Zerb · é', '\u{1F43E} paw'];
  for (const sample of samples) {
    const expected = createHash('sha256').update(sample).digest('hex');
    assert.equal(sha256Hex(sample), expected, `disagreement on ${sample.length} characters`);
  }
});

test('daily closes are de-duplicated and ordered', () => {
  const chart = {
    prices: [
      [Date.UTC(2026, 11, 3, 12), 100],
      [Date.UTC(2026, 11, 1, 6), 90],
      [Date.UTC(2026, 11, 1, 18), 92],
      [Date.UTC(2026, 11, 2, 6), 94],
      [Date.UTC(2026, 11, 2, 7), -1],
    ],
  };
  assert.deepEqual(closesFromChart(chart), [92, 94, 100]);
  assert.deepEqual(closesFromChart({}), []);
  assert.deepEqual(closesFromChart(null), []);
});

test('volatility is the standard deviation of daily returns, annualised, in percent', () => {
  // Flat series: no returns to speak of.
  assert.equal(volatilityFromCloses([100, 100, 100, 100]), 0);
  // Alternating +10% and -9.09%: a daily spread near 9.6 points, so near 183 on a year.
  // Annualising is what puts a chart and a hand-written record (SOL at 38) on one scale.
  const choppy = volatilityFromCloses([100, 110, 100, 110, 100]);
  assert.ok(choppy > 150 && choppy < 220, `expected an annualised spread, got ${choppy}`);
  // Too short to say anything.
  assert.equal(volatilityFromCloses([100, 110]), null);
});

test('drawdown is peak to last, never negative', () => {
  assert.equal(drawdownFromCloses([100, 120, 90]), 25);
  assert.equal(drawdownFromCloses([100, 110, 120]), 0);
  assert.equal(drawdownFromCloses([100]), null);
});

test('age is counted from the genesis date in whole days', () => {
  const now = new Date('2026-12-08T12:00:00Z');
  assert.equal(ageDaysFrom('2026-12-08', now), 0);
  assert.equal(ageDaysFrom('2026-11-08', now), 30);
  assert.equal(ageDaysFrom('2030-01-01', now), null, 'a future genesis date is not an age');
  assert.equal(ageDaysFrom(undefined, now), null);
  assert.equal(ageDaysFrom('not-a-date', now), null);
});

const coinGeckoPayload = {
  id: 'solana',
  symbol: 'sol',
  name: 'Solana',
  genesis_date: '2020-04-10',
  market_data: {
    current_price: { usd: 60.41 },
    price_change_percentage_24h: 1.12,
    total_volume: { usd: 2_840_000_000 },
  },
};

const solChart = {
  prices: [
    [Date.UTC(2026, 10, 8), 50],
    [Date.UTC(2026, 10, 9), 52],
    [Date.UTC(2026, 10, 10), 49],
    [Date.UTC(2026, 11, 8), 60.41],
  ],
};

test('the live mapping derives what it can and declares the rest', () => {
  const now = new Date('2026-12-08T18:00:00Z');
  const asset = mapLiveAsset(coinGeckoPayload, solChart, {
    id: 'solana',
    coingeckoId: 'solana',
    symbol: 'SOL',
    name: 'Solana',
    assetClass: 'coin',
    volatilityPct: 38.4,
    drawdownPct: 22.6,
    securityScore: 92,
    ageDays: 1900,
  }, { now });

  assert.equal(asset.priceUsd, 60.41);
  assert.equal(asset.change24hPct, 1.12);
  assert.equal(asset.volumeUsd, 2_840_000_000);
  assert.equal(asset.source, 'live');
  assert.equal(asset.capturedAt, now.toISOString());
  assert.ok(asset.volatilityPct > 0);
  assert.equal(asset.drawdownPct, 0, 'the window ends at its peak');
  assert.ok(asset.ageDays > 2000, `age came from the genesis date, got ${asset.ageDays}`);
  assert.deepEqual([...asset.missing], ['securityScore']);
  assert.deepEqual([...asset.proxies], ['liquidityFromVolume']);
});

test('the declared gaps survive normalisation into the snapshot', () => {
  const now = new Date('2026-12-08T18:00:00Z');
  const asset = mapLiveAsset(coinGeckoPayload, solChart, {
    id: 'solana', coingeckoId: 'solana', symbol: 'SOL', name: 'Solana', assetClass: 'coin',
    volatilityPct: 38.4, drawdownPct: 22.6, securityScore: 92, ageDays: 1900,
  }, { now });
  const snapshot = normaliseSnapshot(asset);

  assert.equal(snapshot.source, 'live');
  assert.ok(snapshot.missing.includes('securityScore'), 'the inherited score is still declared');
  assert.deepEqual([...snapshot.proxies], ['liquidityFromVolume']);
});

test('a live payload without a price is refused rather than guessed', () => {
  assert.throws(
    () => mapLiveAsset({ market_data: {} }, solChart, { id: 'solana', symbol: 'SOL', name: 'Solana', assetClass: 'coin' }),
    /no usd price/,
  );
});

// Token logos: CoinGecko's own image URL, carried as data. Never invented, and
// never part of the genome, so a familiar's hash does not move when a logo does.
test('a logo URL rides along when it is https, and is dropped otherwise', () => {
  const logo = 'https://coin-images.coingecko.com/coins/images/4128/large/solana.png?1718769756';
  assert.equal(normaliseSnapshot({ ...base, image: logo }).image, logo);
  assert.equal(normaliseSnapshot(base).image, null);
  for (const image of ['http://example.com/a.png', 'javascript:alert(1)', 'data:image/png;base64,AA', 42]) {
    assert.equal(normaliseSnapshot({ ...base, image }).image, null, String(image));
  }
  const traits = deriveTraits(normaliseSnapshot(base));
  assert.equal(
    buildGenome(normaliseSnapshot({ ...base, image: logo }), traits).genomeHash,
    buildGenome(normaliseSnapshot(base), traits).genomeHash,
  );
});

test('the live mapping takes the logo CoinGecko serves, else keeps the one on file', () => {
  const asset = { id: 'solana', coingeckoId: 'solana', symbol: 'SOL', name: 'Solana', assetClass: 'coin', image: 'https://on.file/sol.png' };
  const served = { ...coinGeckoPayload, image: { large: 'https://coin-images.coingecko.com/coins/images/4128/large/solana.png' } };
  assert.equal(mapLiveAsset(served, solChart, asset).image, served.image.large);
  assert.equal(mapLiveAsset({ ...coinGeckoPayload, image: undefined }, solChart, asset).image, asset.image);
});
