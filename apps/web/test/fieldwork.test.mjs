import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CARE_INTERVAL, FIELDWORK_PREFIX, JOURNAL_SIZE, MAX_BOND, companionKey, createFieldwork, familiarCompanion } from '../collector/fieldwork.js';

const MINUTE = 60_000;
const NATIVE = { id: 'solana', mint: null, name: 'Solana' };
const WRAPPED = { id: 'wrapped-solana', mint: 'So11111111111111111111111111111111111111112', name: 'Wrapped SOL' };
const OTHER = { id: 'wrapped-solana', mint: '9pan9bMn5HatX4EJdBwg9VgCa7Uz5HL8N1m5D3NdXejP', name: 'Wrapped SOL' };

function fixture() {
  const data = new Map();
  const storage = { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
  let time = 10 * CARE_INTERVAL;
  const open = (owner = 'park') => {
    const game = createFieldwork({ owner, storage, now: () => time });
    game.setResidents([NATIVE, WRAPPED, OTHER]);
    return game;
  };
  return { data, game: open(), open, advance: (ms) => { time += ms; } };
}

const bond = (game) => game.view().pet.bond;
const journal = (game) => game.view().journal;

test('starter outing is instant, records once, and stays complete after reload', () => {
  const { game, open } = fixture();
  const gate = game.send('gate');
  assert.equal(game.view().active.remaining, 0);
  assert.equal(game.send('fern'), null);
  const otherTab = open();
  const result = otherTab.claim(gate.id);
  assert.equal(result.entry.trail, 'gate');
  assert.equal(result.earned, 1);
  assert.equal(game.claim(gate.id), null);
  assert.equal(game.send('gate'), null);
  assert.equal(journal(open()).length, 1);
  assert.equal(bond(open()), 1);
});

test('care changes expression and trek pace immediately, with one bond reward per interval', () => {
  const { game, open, advance } = fixture();
  assert.equal(game.care('pinecone'), null);
  assert.equal(game.care('brush').expression, 'content');
  assert.equal(game.care('toss').expression, 'eager');
  assert.equal(game.view().pet.mood, 'playful');
  assert.equal(bond(game), 1);
  advance(-CARE_INTERVAL);
  assert.equal(open().care('brush').earned, false);
  advance(2 * CARE_INTERVAL);
  assert.equal(open().care('toss').earned, true);
  assert.equal(bond(game), 2);
});

test('distinct trail discoveries open new play and route choices', () => {
  const { game, open, advance } = fixture();
  assert.equal(JOURNAL_SIZE, 7);
  assert.equal(game.send('tide'), null);
  assert.equal(game.claim(game.send('gate').id).earned, 1);
  const fern = game.send('fern');
  assert.equal(fern.find, 'calm');
  assert.equal(game.view().active.remaining, 3 * MINUTE);
  assert.equal(game.claim(fern.id), null);
  assert.equal(game.care('brush'), null);
  advance(3 * MINUTE);
  assert.equal(open().claim(fern.id).unlockedPinecone, true);
  assert.equal(game.care('pinecone').expression, 'delighted');
  assert.equal(game.send('ridge'), null);
  const tide = game.send('tide');
  assert.equal(tide.find, 'playful');
  advance(15 * MINUTE);
  assert.equal(game.claim(fern.id), null);
  assert.equal(game.claim(tide.id).entry.find, 'playful');
  const ridge = open().send('ridge');
  advance(45 * MINUTE);
  assert.equal(game.claim(ridge.id).entry.trail, 'ridge');
  assert.equal(bond(game), MAX_BOND);
});

test('replays retain their story, while repeated finds cannot farm bond', () => {
  const { game, advance } = fixture();
  const first = game.send('fern');
  advance(3 * MINUTE);
  assert.equal(game.claim(first.id).isNew, true);
  game.select(companionKey(WRAPPED));
  const duplicate = game.send('fern');
  advance(3 * MINUTE);
  assert.deepEqual({ ...game.claim(duplicate.id), entry: undefined }, { isNew: false, earned: 0, unlockedPinecone: false, entry: undefined });
  assert.equal(bond(game), 0);
  assert.equal(journal(game)[0].key, companionKey(NATIVE));
  game.care('pinecone');
  const playful = game.send('fern');
  advance(3 * MINUTE);
  assert.equal(game.claim(playful.id).isNew, true);
  assert.equal(journal(game).length, 2);
});

test('a completed trip stays ready through clock rollback and reload', () => {
  const { game, open, advance } = fixture();
  const trip = game.send('fern');
  advance(-MINUTE);
  assert.equal(open().view().active.remaining, 3 * MINUTE);
  advance(4 * MINUTE);
  assert.equal(game.view().active.remaining, 0);
  advance(-2 * MINUTE);
  assert.equal(open().claim(trip.id).isNew, true);
});

test('save state is owner scoped and exact mints survive metadata and catalogue changes', () => {
  const { game, open } = fixture();
  assert.equal(companionKey(NATIVE), 'native:solana');
  assert.notEqual(companionKey(WRAPPED), companionKey(OTHER));
  const unknown = { ...WRAPPED, id: WRAPPED.mint, name: '<img>' };
  game.setResidents([unknown, OTHER, NATIVE]);
  assert.equal(game.select(companionKey(unknown)), true);
  assert.equal(game.view().selected.name, 'So111…11112');
  game.care('brush');
  assert.equal(bond(open()), 1);
  assert.equal(open().view().selected.name, 'Wrapped SOL');
  assert.equal(bond(open('another-wallet')), 0);
  assert.equal(familiarCompanion([WRAPPED, OTHER], { id: 'wrapped-solana' }), null);
  assert.equal(familiarCompanion([WRAPPED, OTHER], { id: OTHER.mint }), OTHER);
  assert.equal(familiarCompanion([WRAPPED, NATIVE], { id: NATIVE.id }), NATIVE);
});

test('removed residents can be welcomed back but cannot start new actions', () => {
  const { game, open, advance } = fixture();
  const trip = game.send('fern');
  game.setResidents([{ id: 'solana', mint: 'invalid' }]);
  advance(3 * MINUTE);
  assert.equal(game.claim(trip.id).entry.name, NATIVE.name);
  assert.equal(game.care('brush'), null);
  assert.equal(game.send('gate'), null);
  assert.equal(bond(open()), 1);
});

test('a concurrent companion selection does not redirect an action from an open card', () => {
  const { game, open } = fixture();
  const firstKey = game.view().selected.key;
  open().select(companionKey(WRAPPED));
  assert.equal(game.care('brush', firstKey).companion.key, firstKey);
  assert.equal(game.send('fern', firstKey).key, firstKey);
  assert.equal(bond(open()), 1);
});

test('storage failure keeps the loop playable in memory and future saves intact', () => {
  const { data, open } = fixture();
  const key = `${FIELDWORK_PREFIX}park`;
  data.set(key, '{"version":2}');
  const future = open();
  future.claim(future.send('gate').id);
  assert.equal(future.view().sessionOnly, true);
  assert.equal(journal(future).length, 1);
  assert.equal(data.get(key), '{"version":2}');
  const blocked = createFieldwork({ owner: 'park', storage: { getItem: () => null, setItem() { throw Error('Quota'); } } });
  blocked.setResidents([NATIVE]);
  blocked.claim(blocked.send('gate').id);
  assert.equal(blocked.view().sessionOnly, true);
  assert.equal(bond(blocked), 1);
});
