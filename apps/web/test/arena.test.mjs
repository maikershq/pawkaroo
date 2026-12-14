import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import {
  arenaHtml,
  careerHtml,
  fighterCardHtml,
  mountArena,
  opponentHtml,
  readCareer,
  reportHtml,
  statsHtml,
  stancesHtml,
} from '../collector/arena.js';
import { buildFighter, simulateDuel } from '../vendor/core/combat.js';

const here = new URL('.', import.meta.url).pathname;
const imported = JSON.parse(await readFile(join(here, '..', '..', '..', 'apps', 'proxy', 'fixtures', 'imported.json'), 'utf8'));
const roster = imported.filter((asset) => asset.priceUsd > 0).slice(0, 8);
const fighters = roster.map(buildFighter);

const memoryStorage = (initial = {}) => {
  const data = { ...initial };
  return {
    getItem: (key) => (key in data ? data[key] : null),
    setItem: (key, value) => { data[key] = String(value); },
    data,
  };
};

function fakeRoot() {
  const handlers = new Map();
  const root = {
    hidden: true,
    innerHTML: '',
    addEventListener(type, handler) { handlers.set(type, handler); },
    querySelector() { return null; },
  };
  return {
    root,
    fire(type, target) { handlers.get(type)({ target }); },
  };
}

const button = (dataset) => {
  const node = { dataset, id: dataset.id ?? '' };
  node.closest = () => node;
  return node;
};

test('the career record is sanitised, not trusted', () => {
  assert.deepEqual(readCareer(null), { wins: 0, losses: 0, streak: 0, best: 0, battles: 0 });
  assert.deepEqual(readCareer({ wins: '4', losses: -2, streak: 1.8, best: Infinity, battles: 7 }), {
    wins: 0, losses: 0, streak: 1, best: 0, battles: 7,
  });
  assert.match(careerHtml({ wins: 4, losses: 2, streak: 3, best: 5, battles: 6 }), /4<\/b> won/);
  assert.match(careerHtml({ wins: 4, losses: 2, streak: 3, best: 5, battles: 6 }), /3<\/b> in a row/);
});

test('a fighter card prints the four fighting stats and its signature', () => {
  const fighter = fighters[0];
  const html = statsHtml(fighter);
  for (const label of ['ATK', 'DEF', 'SPD', 'HP']) assert.match(html, new RegExp(`>${label}<`));
  const card = fighterCardHtml(fighter);
  assert.match(card, /class="arena-card"/);
  assert.match(card, new RegExp(`data-fighter="${fighter.id}"`));
  assert.match(card, /data:image\/svg\+xml/);
  assert.match(card, new RegExp(fighter.signature.name));
  assert.match(card, new RegExp(`${fighter.stats.attack}`));
});

test('names are escaped before they reach a card', () => {
  const fighter = buildFighter({ ...roster[0], id: 'evil', name: '<script>bad</script>', symbol: 'EVIL' });
  const card = fighterCardHtml(fighter);
  assert.doesNotMatch(card, /<script>bad<\/script>/);
  assert.match(card, /&lt;script&gt;bad&lt;\/script&gt;/);
});

test('a challenger says why it is interesting, and an order is a pressed choice', () => {
  const html = opponentHtml(fighters[1], 'Your style has the edge.', { selected: true });
  assert.match(html, /aria-pressed="true"/);
  assert.match(html, /Your style has the edge\./);
  const orders = stancesHtml('guard');
  assert.equal((orders.match(/class="arena-stance"/g) ?? []).length, 3);
  assert.match(orders, /data-stance="guard" aria-pressed="true"/);
  assert.match(orders, /data-stance="rush" aria-pressed="false"/);
});

test('the picker shows the champion, three challengers and one bell', () => {
  const state = {
    pool: fighters,
    roster: fighters,
    career: { wins: 1, losses: 2, streak: 0, best: 1, battles: 3 },
    stance: 'read',
    result: null,
  };
  const picks = [
    { fighter: fighters[1], card: fighters[1], why: 'First' },
    { fighter: fighters[2], card: fighters[2], why: 'Second' },
    { fighter: fighters[3], card: fighters[3], why: 'Third' },
  ];
  const html = arenaHtml(state, fighters[0], picks, fighters[1], fighters.slice(0, 4));
  assert.match(html, /id="arena-search"/);
  assert.match(html, /id="arena-fight"/);
  assert.match(html, /Fight /);
  assert.match(html, /data-fighter="[^"]+"/);
  assert.equal((html.match(/class="arena-opponent"/g) ?? []).length, 3);
  assert.equal((html.match(/class="arena-search-result"/g) ?? []).length, 4);
  assert.match(html, /8 in the pen/);
  assert.match(html, /1–2/);
  assert.match(html, /href="https:\/\/www\.coingecko\.com\/en\/api"/);
  assert.match(html, /Data by[\s\S]*Coingecko API/);
});

test('the report carries the log, both health bars, the seed and the next moves', () => {
  const result = simulateDuel(fighters[0], fighters[1], { seed: 5, leftStance: 'read' });
  const html = reportHtml(result, fighters[0], fighters[1], { wins: 1, losses: 0, streak: 1, best: 1, battles: 1 });
  assert.match(html, /arena-report/);
  assert.match(html, /class="arena-log-list"/);
  assert.match(html, /Round 1/);
  assert.match(html, /seed 5/);
  assert.match(html, /id="arena-again"/);
  assert.match(html, /id="arena-new"/);
  assert.ok((html.match(/class="arena-hp"/g) ?? []).length >= 2);
});

test('the screen loads the roster, fights, records the result and keeps the record after a reload', async () => {
  const { root, fire } = fakeRoot();
  const storage = memoryStorage();
  let loads = 0;
  const arena = mountArena({
    root,
    getPool: () => roster,
    getPreferred: () => roster[0].id,
    getProfile: () => 'keeper',
    storage,
    loadRoster: async () => { loads += 1; return { assets: roster }; },
  });
  await arena.show();
  assert.equal(root.hidden, false);
  assert.equal(loads, 1);
  assert.match(root.innerHTML, /The Arena/);
  assert.match(root.innerHTML, /arena-champion/);

  fire('input', { target: { id: 'arena-search', value: 'sol' } });
  assert.ok(root.innerHTML.includes('Solana'), 'the search finds Solana');
  fire('click', button({ opponent: roster[1].id }));
  fire('click', button({ stance: 'rush' }));
  assert.match(root.innerHTML, /data-stance="rush" aria-pressed="true"/);
  fire('click', button({ id: 'arena-fight' }));
  assert.match(root.innerHTML, /class="arena-report"/);
  assert.match(root.innerHTML, /arena-again/);

  const saved = JSON.parse(storage.data['zoofolio:arena:keeper']);
  assert.equal(saved.battles, 1);
  assert.equal(saved.wins + saved.losses, 1);

  // A second mount with the same store reads the record back.
  const next = fakeRoot();
  const reopened = mountArena({
    root: next.root,
    getPool: () => roster,
    getPreferred: () => roster[0].id,
    getProfile: () => 'keeper',
    storage,
    loadRoster: async () => ({ assets: roster }),
  });
  await reopened.show();
  assert.match(next.root.innerHTML, new RegExp(`${saved.wins}–${saved.losses}`));
});

test('a roster with a single fighter leaves the bell disabled instead of inventing an opponent', async () => {
  const { root } = fakeRoot();
  const arena = mountArena({
    root,
    getPool: () => [roster[0]],
    getPreferred: () => roster[0].id,
    storage: memoryStorage(),
    loadRoster: async () => ({ assets: [roster[0]] }),
  });
  await arena.show();
  assert.match(root.innerHTML, /id="arena-fight" disabled/);
});
