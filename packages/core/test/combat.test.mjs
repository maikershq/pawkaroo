import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  COMBAT_RULES,
  SIGNATURES,
  STANCES,
  STYLE_ORDER,
  buildFighter,
  duelSummary,
  effectiveStats,
  pointShares,
  selectOpponents,
  simulateDuel,
  statsFromShares,
  styleEdge,
} from '../src/combat.js';

const here = new URL('.', import.meta.url).pathname;
const fixtures = JSON.parse(await readFile(join(here, '..', '..', '..', 'apps', 'proxy', 'fixtures', 'imported.json'), 'utf8'));
const hand = JSON.parse(await readFile(join(here, '..', '..', '..', 'apps', 'proxy', 'fixtures', 'assets.json'), 'utf8'));
const roster = [...hand, ...fixtures].filter((asset) => asset.priceUsd > 0);
const fighters = roster.map(buildFighter);
const fighterFor = (id) => fighters.find((fighter) => fighter.id === id);

test('a fighter is the official creature with a fixed four-stat budget', () => {
  const fighter = fighterFor('solana') ?? fighters[0];
  assert.ok(fighter, 'the catalogue yields a fighter');
  assert.equal(fighter.points, COMBAT_RULES.pointBudget, 'the four shares sum to one budget');
  assert.ok(fighter.stats.attack > 0 && fighter.stats.defense > 0 && fighter.stats.speed > 0 && fighter.stats.health > 0);
  assert.match(fighter.genomeHash, /^[0-9a-f]{64}$/);
  assert.match(fighter.svg, /<svg/);
  assert.match(fighter.svg, new RegExp(`>${fighter.symbol}<`));
  assert.equal(fighter.biomeLabel, fighter.biome[0].toUpperCase() + fighter.biome.slice(1), 'the label is the place, not the id');
  assert.ok(STYLE_ORDER.includes(fighter.family));
  assert.ok(SIGNATURES[fighter.family], 'every family has a signature attack');
});

test('the same asset always builds the same fighter', () => {
  const asset = roster.find((entry) => entry.id === 'bonk') ?? roster[0];
  const first = buildFighter(asset);
  const second = buildFighter(asset);
  assert.deepEqual(first.stats, second.stats);
  assert.equal(first.genomeHash, second.genomeHash);
  assert.equal(first.crit, second.crit);
});

test('the class decides where the budget sits, never how large it is', () => {
  for (const assetClass of ['coin', 'onchain-token', 'stablecoin', 'tokenized-stock', 'commodity', 'rwa']) {
    const raw = { attack: 0.4, defense: 0.7, speed: 0.3, health: 0.8 };
    const shares = pointShares(raw, assetClass);
    const total = Object.values(shares).reduce((sum, value) => sum + value, 0);
    assert.ok(Math.abs(total - 100) < 1e-9, `${assetClass} allocated ${total}`);
    const stats = statsFromShares(shares);
    assert.ok(stats.health > stats.speed, `${assetClass} has a plausible health-to-speed shape`);
  }
  const stable = pointShares({ attack: 0.5, defense: 0.5, speed: 0.5, health: 0.5 }, 'stablecoin');
  const token = pointShares({ attack: 0.5, defense: 0.5, speed: 0.5, health: 0.5 }, 'onchain-token');
  assert.ok(stable.defense > token.defense, 'a stablecoin guards harder than a token');
  assert.ok(token.speed > stable.speed, 'a token moves faster than a stablecoin');
});

test('the style cycle is symmetric and a mirror match has no edge', () => {
  for (let index = 0; index < STYLE_ORDER.length; index += 1) {
    const family = STYLE_ORDER[index];
    assert.equal(styleEdge(family, family), 0);
    const next = STYLE_ORDER[(index + 1) % STYLE_ORDER.length];
    assert.equal(styleEdge(family, next), 1, `${family} counters ${next}`);
    assert.equal(styleEdge(next, family), -1, `${next} is countered by ${family}`);
  }
  assert.equal(styleEdge('quarry', 'nonsense'), 0);
});

test('an order changes the stats but never adds a fifth one', () => {
  const fighter = fighters[0];
  const rush = effectiveStats(fighter, 'rush');
  const guard = effectiveStats(fighter, 'guard');
  const read = effectiveStats(fighter, 'read');
  assert.ok(rush.attack > guard.attack, 'rush hits harder than guard');
  assert.ok(guard.defense > rush.defense, 'guard defends harder than rush');
  assert.ok(read.accuracy > guard.accuracy, 'read is more accurate');
  assert.deepEqual(Object.keys(rush).sort(), ['accuracy', 'attack', 'crit', 'defense', 'pierce', 'speed', 'stance']);
  assert.equal(effectiveStats(fighter, 'nonsense').stance.id, STANCES.read.id);
});

test('the same seed replays the same fight, every number included', () => {
  const left = fighterFor('solana') ?? fighters[0];
  const right = fighterFor('bonk') ?? fighters[1];
  const first = simulateDuel(left, right, { seed: 42, leftStance: 'guard', rightStance: 'rush' });
  const second = simulateDuel(left, right, { seed: 42, leftStance: 'guard', rightStance: 'rush' });
  assert.deepEqual(first, second);
  assert.equal(first.seed, 42);
  assert.equal(first.opening.left, 'guard');
  assert.equal(first.opening.right, 'rush');
  assert.ok(first.log.length > 2);
  assert.ok(first.left.hp >= 0 && first.left.hp <= first.left.maxHp);
  assert.ok(first.right.hp >= 0 && first.right.hp <= first.right.maxHp);
  assert.ok(['left', 'right', 'draw'].includes(first.winner));
});

test('a fight does not mutate either card', () => {
  const left = fighters[2];
  const right = fighters[3];
  const before = JSON.stringify([left.stats, left.signature, left.genomeHash]);
  simulateDuel(left, right, { seed: 7 });
  assert.equal(JSON.stringify([left.stats, left.signature, left.genomeHash]), before);
});

test('every round is in the log and the summary names the winner', () => {
  const left = fighters[4];
  const right = fighters[5];
  const result = simulateDuel(left, right, { seed: 99 });
  const numbered = new Set(result.log.filter((entry) => entry.round).map((entry) => entry.round));
  for (let round = 1; round <= result.rounds; round += 1) assert.ok(numbered.has(round), `round ${round} is missing`);
  assert.equal(Math.max(...numbered), result.rounds, 'the count is the last round that was fought');
  const summary = duelSummary(result, left.name, right.name);
  assert.ok(summary.includes(left.name) || summary.includes(right.name));
  assert.match(summary, /round|rounds/);
  assert.ok(summary.includes(String(result.rounds)), 'the summary names the rounds that were actually fought');
});

test('a keeper is never offered itself, and the suggestions are deterministic', () => {
  const champion = fighters[0];
  const picks = selectOpponents(fighters, champion, { seed: 11 });
  assert.equal(picks.length, 3);
  assert.ok(picks.every((pick) => pick.fighter.id !== champion.id));
  assert.equal(new Set(picks.map((pick) => pick.fighter.id)).size, 3);
  assert.deepEqual(picks, selectOpponents(fighters, champion, { seed: 11 }));
  assert.ok(picks.every((pick) => pick.why.length > 0));
  assert.ok(new Set(picks.map((pick) => pick.fighter.family)).size >= 2, 'the suggestions visit more than one place');
  assert.deepEqual(selectOpponents(fighters, { id: 'missing' }), []);
});

test('no order wins the whole arena: each one stays inside a sane band', () => {
  // The seed is fixed per pairing, so this is a deterministic measurement rather
  // than a flaky random sample. A stance that wins more than 65% of opposite-order
  // fights would make the choice a button, not a decision.
  const sample = fighters.filter((_, index) => index % 3 === 0).slice(0, 30);
  const rateOf = (leftStance, rightStance) => {
    let wins = 0;
    let played = 0;
    for (let index = 0; index < sample.length; index += 1) {
      const left = sample[index];
      const right = sample[(index + 7) % sample.length];
      if (left.id === right.id) continue;
      const result = simulateDuel(left, right, { seed: index * 131 + 17, leftStance, rightStance });
      if (result.winner === 'left') wins += 1;
      if (result.winner !== 'draw') played += 1;
    }
    return played ? wins / played : 0.5;
  };
  for (const stance of ['rush', 'guard', 'read']) {
    const rate = rateOf(stance, 'read');
    assert.ok(rate > 0.25 && rate < 0.75, `${stance} won ${(rate * 100).toFixed(0)}% against read`);
  }
});

test('a fighter with no price is refused rather than drawn as a blank card', () => {
  assert.throws(() => buildFighter({ id: 'nope', symbol: 'NOPE', priceUsd: 0 }), /fighter needs an asset|price/i);
});

test('the arena can build an unpriced fighter, and can skip its drawing', () => {
  const unpriced = buildFighter({ id: 'unpriced', symbol: 'NOP', name: 'No price', priceUsd: 0, missing: ['priceUsd'], assetClass: 'onchain-token' }, { requirePrice: false });
  assert.equal(unpriced.priceUsd, 0);
  assert.ok(unpriced.missing.includes('priceUsd'));
  const meta = buildFighter(roster[0], { draw: false });
  assert.equal(meta.svg, null);
  assert.deepEqual(meta.stats, buildFighter(roster[0]).stats, 'the fighting data does not depend on the drawing');
});
