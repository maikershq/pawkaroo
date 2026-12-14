import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildDiscoveredFamiliar } from '../collector/discovery.js';
import { parkPortrait } from '../collector/park-portrait.js';

const mint = '27q49zbqxXwc43Sm5X7ZNYdeJuyzkiSb9M2Dd9Pyof6H';
const secondMint = '2DMMamkkxQ6zDMBtkFp8KH7FoWzBMBA1CGTYwom4QH6Z';
const bonkMint = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';

test('a discovered mint has the same paint and portrait before and after its profile loads', () => {
  const full = buildDiscoveredFamiliar({ mint });
  const portrait = parkPortrait({ mint, name: 'Updated wallet label', catalogued: false });
  assert.equal(portrait, parkPortrait(full));
  assert.notEqual(portrait, parkPortrait({ mint: secondMint }));
  assert.ok(portrait.includes(full.sheet.palette.body));
  assert.ok(portrait.includes(full.sheet.palette.belly));
});

test('curated residents and catalogue placeholders retain distinct paint and silhouettes', () => {
  const bonk = parkPortrait({ id: 'bonk' }, { size: 21 });
  assert.match(bonk, /width="21" height="21"/);
  assert.match(bonk, /#F19B06/);
  const solana = parkPortrait({ id: 'solana' });
  assert.match(solana, /#9945FF/);
  assert.notEqual(bonk.replace(/#[a-f0-9]{6}/gi, '').split('viewBox')[1],
    solana.replace(/#[a-f0-9]{6}/gi, '').split('viewBox')[1]);
  assert.match(parkPortrait({ id: 'new-token', palette: ['#C6387A'] }), /#C6387A/i);
});

test('SVG fallback portraits use solid silhouettes, bead eyes and single catchlights', () => {
  const bonk = parkPortrait({ id: 'bonk' });
  assert.match(bonk, /<g stroke="#33200F" stroke-width="0"/);
  assert.equal(bonk.match(/fill="#261d33"/g).length, 2);
  assert.equal(bonk.match(/fill="#fffdf3"/g).length, 2);
  assert.match(bonk, /stroke-width="1\.05" d="M30 36/);

  const jelly = parkPortrait({
    id: 'jelly',
    sheet: { medium: 'water', palette: { ink: '#123456' }, visualIdentity: { species: 'jellyfish' } },
  });
  assert.match(jelly, /<g stroke="#123456" stroke-width="0"/);
  assert.equal(jelly.match(/fill="#261d33"/g).length, 2);
  assert.equal(jelly.match(/fill="#ff8098"/g).length, 2);
  assert.match(jelly, /stroke-width="1\.15"/);
});

test('authored and no-GPU exact-mint BONK fallbacks retain the three-mark fan', () => {
  const exactMint = parkPortrait({ mint: bonkMint, catalogued: false });
  const authored = parkPortrait({ id: 'bonk' });
  for (const portrait of [exactMint, authored]) {
    assert.match(portrait, /data-motif="bonk-fan"/);
    assert.equal((portrait.match(/class="bonk-fan-stroke"/g) ?? []).length, 3);
    assert.equal((portrait.match(/class="bonk-fan-dot"/g) ?? []).length, 3);
    assert.equal((portrait.match(/fill="#FF0000"/g) ?? []).length, 1);
  }
  assert.match(authored, /#F19B06/);
  assert.match(authored, /d="M39 9 38 3"/);
  assert.match(authored, /d="m47 10 5-7"/);
  assert.match(authored, /d="m53 11 7-5"/);
  assert.match(authored, /cx="39" cy="13"/);
  assert.match(authored, /cx="47" cy="14"/);
  assert.match(authored, /cx="53" cy="15"/);
});

test('the canonical supplied BONK sheet preserves its red fan, but a foreign mint cannot claim it', async () => {
  const sheet = JSON.parse(await readFile(new URL('../vendor/baked/characters/bonk.character.json', import.meta.url), 'utf8'));
  const supplied = parkPortrait({ id: 'bonk', sheet });
  assert.match(supplied, /data-motif="bonk-fan"/);
  assert.equal((supplied.match(/class="bonk-fan-stroke"/g) ?? []).length, 3);
  assert.equal((supplied.match(/class="bonk-fan-dot"/g) ?? []).length, 3);
  assert.match(supplied, /fill="#FF0000"/);

  const foreign = parkPortrait({ id: 'bonk', mint: 'A'.repeat(44), sheet });
  assert.doesNotMatch(foreign, /data-motif="bonk-fan"|bonk-fan-(?:stroke|dot)/);
});

test('only validated paint and numeric sizes are emitted in decorative SVG markup', () => {
  const payload = '" /><image href="https://invalid.example/" onload="injected()">';
  const portrait = parkPortrait({
    id: payload, name: payload, symbol: payload, image: payload, palette: [payload],
    sheet: { palette: { body: payload, white: payload, ink: payload }, forms: [{ role: 'head', paint: payload }] },
  }, { size: payload });
  assert.match(portrait, /width="28" height="28"/);
  assert.match(portrait, /aria-hidden="true"/);
  assert.doesNotMatch(portrait, /<image|href=|onload|invalid\.example/);
});
