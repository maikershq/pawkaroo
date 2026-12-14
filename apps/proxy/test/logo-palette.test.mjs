import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { decodePng, paletteFromLogo } from '../../../scripts/lib/logo-palette.mjs';
import { applyLogoPalettes } from '../../../scripts/import-assets.mjs';

const fixture = await readFile(new URL('../fixtures/logos/purple-mark.png', import.meta.url));
const gold = await readFile(new URL('../fixtures/logos/gold-marks.png', import.meta.url));

test('a png logo decodes to its pixels, without an image library', () => {
  const image = decodePng(fixture);
  assert.ok(image, 'the fixture decoded');
  assert.equal(image.width, 16);
  assert.equal(image.height, 16);
  assert.equal(image.channels, 4, 'the fixture is RGBA');
  assert.equal(image.pixels.length, 16 * 16 * 4);
  const centre = (8 * 16 + 8) * 4;
  assert.deepEqual([...image.pixels.slice(centre, centre + 4)], [153, 69, 255, 255], 'the purple disc is where it was drawn');
});

test('the palette is the mark, not its ground or its outline', () => {
  const palette = paletteFromLogo(fixture);
  assert.ok(palette.length >= 1, 'a colour was found');
  assert.equal(palette[0], '#9945ff', 'the disc leads: the mark outranks its own outline');
  assert.ok(!palette.includes('#ffffff'), 'the white ground is skipped');
  const rim = palette.indexOf('#231836');
  assert.ok(rim === -1 || rim > 0, 'a dark rim is never the colour a pet is painted');
});

test('two marks with different colours do not share a palette', () => {
  const purple = paletteFromLogo(fixture);
  const yellow = paletteFromLogo(gold);
  assert.equal(purple[0], '#9945ff');
  assert.ok(yellow.some((hex) => hex.startsWith('#f0')), `expected the gold pixels, got ${yellow.join(' ')}`);
  assert.notDeepEqual(purple, yellow);
  assert.deepEqual(paletteFromLogo(fixture), purple, 'the same bytes give the same palette');
});

test('anything that is not a decodable png is refused rather than guessed', () => {
  assert.equal(decodePng(Buffer.from('not a png at all')), null);
  assert.deepEqual(paletteFromLogo(Buffer.from('not a png at all')), []);
  const truncated = fixture.subarray(0, 40);
  assert.deepEqual(paletteFromLogo(truncated), [], 'a partial download yields no palette');
});

test('the palette keeps at most three distinct colours', () => {
  const palette = paletteFromLogo(fixture);
  assert.ok(palette.length <= 3);
  assert.equal(new Set(palette).size, palette.length, 'no repeats');
  for (const hex of palette) assert.match(hex, /^#[0-9a-f]{6}$/);
});

test('an import takes the paint from the logo, and leaves the rest to their id', async () => {
  const assets = [
    { id: 'purple', image: 'https://example.test/purple.png' },
    { id: 'missing', image: 'https://example.test/gone.png' },
    { id: 'webp', image: 'https://example.test/mark.webp' },
    { id: 'nologo', image: null },
  ];
  const fetchBinary = async (url) => {
    if (url.includes('purple')) return fixture;
    if (url.includes('webp')) return Buffer.from('RIFF____WEBPVP8 ', 'latin1');
    throw new Error('404');
  };
  const result = await applyLogoPalettes(assets, { fetchBinary });
  assert.equal(result.painted, 1);
  assert.equal(assets[0].palette[0], '#9945ff');
  assert.equal('palette' in assets[1], false, 'a logo that did not arrive invents nothing');
  assert.equal('palette' in assets[2], false, 'an undecodable format invents nothing');
  assert.equal('palette' in assets[3], false, 'an asset with no logo is untouched');
});

test('every logo is asked for once, and a failure does not stop the rest', async () => {
  const asked = [];
  const assets = [
    { id: 'a', image: 'https://example.test/a.png' },
    { id: 'b', image: 'https://example.test/b.png' },
    { id: 'c', image: 'https://example.test/c.png' },
  ];
  await applyLogoPalettes(assets, {
    concurrency: 1,
    fetchBinary: async (url) => {
      asked.push(url);
      if (url.endsWith('b.png')) throw new Error('boom');
      return fixture;
    },
  });
  assert.deepEqual(asked.sort(), ['https://example.test/a.png', 'https://example.test/b.png', 'https://example.test/c.png']);
  assert.deepEqual(assets.map((asset) => Boolean(asset.palette)), [true, false, true]);
});
