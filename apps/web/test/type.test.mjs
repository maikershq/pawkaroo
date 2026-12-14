import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { readFile, readdir } from 'node:fs/promises';
import { ICONS, displayText, escapeHtml, icon } from '../collector/type.js';

// The collector UI sets names and numbers as real text and draws icons as
// smooth line art. The owner asked for no pixel art anywhere, UI included
// (2026-12-10): these tests keep it that way.

const web = new URL('../', import.meta.url);
const read = (path) => readFile(new URL(path, web), 'utf8');

test('display text is real, escaped text sized by scale', () => {
  const html = displayText('<Bonk & co>', { scale: 3, className: 'head' });
  assert.match(html, /^<span class="dt head" style="--s:3">/);
  assert.match(html, /&lt;Bonk &amp; co&gt;/);
  assert.equal(escapeHtml('"x"'), '&quot;x&quot;');
});

test('every icon is line art on a 24 grid, hidden from screen readers, sized by scale', () => {
  for (const name of Object.keys(ICONS)) {
    const svg = icon(name, { scale: 2 });
    assert.match(svg, /viewBox="0 0 24 24"/, name);
    assert.match(svg, /aria-hidden="true"/, name);
    assert.match(svg, /width="14" height="14"/, name);
    assert.match(svg, /stroke-linecap="round"/, name);
  }
  assert.equal(icon('nope'), '');
});

test('every biome, weather and control the screens use has an icon', () => {
  for (const name of ['quarry', 'sea', 'garden', 'courtyard', 'forge', 'shrine', 'clear', 'breeze', 'overcast', 'rain', 'storm', 'back', 'breed', 'check', 'lock', 'up', 'down', 'spark']) {
    assert.ok(name in ICONS, name);
  }
});

test('nothing in the collector UI is pixel art', async () => {
  const files = ['index.html', 'collector.css', ...(await readdir(new URL('collector/', web))).filter((file) => file.endsWith('.js')).map((file) => `collector/${file}`)];
  for (const file of files) {
    const text = await read(file);
    assert.doesNotMatch(text, /crispEdges|image-rendering:\s*pixelated|--dither|pixelText|pixelIcon/, file);
  }
});
