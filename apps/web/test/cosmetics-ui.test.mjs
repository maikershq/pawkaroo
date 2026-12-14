import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CARD_FINISHES, resolveCardFinish } from '../collector/card-art.js';
import { characterOrnament } from '../collector/views.js';

test('card finishes keep Full Art and Manga Foil free and map Gold Prism and Obsidian Holo cleanly', () => {
  assert.deepEqual(CARD_FINISHES.map((f) => [f.id, f.itemId]), [
    ['full', null],
    ['manga', null],
    ['gold', 'card-gold-foil'],
    ['obsidian', 'card-obsidian-holo'],
  ]);
  assert.equal(resolveCardFinish(false), 'full');
  assert.equal(resolveCardFinish(true), 'manga');
  assert.equal(resolveCardFinish('gold'), 'gold');
  assert.equal(resolveCardFinish('obsidian'), 'obsidian');
  assert.equal(resolveCardFinish('unknown'), 'full');
});

test('characterOrnament renders the Supporter Crown only when explicitly equipped', () => {
  const plain = characterOrnament({ gemTier: 1, gemColor: '#ffcc4d', sparks: 0 }, 40, false, 40);
  assert.doesNotMatch(plain, /park-crown/);
  const crowned = characterOrnament({ gemTier: 0, sparks: 0 }, 40, false, 40, { crown: true });
  assert.match(crowned, /class="park-crown"/);
  assert.match(crowned, /#ffcc4d/);
});
