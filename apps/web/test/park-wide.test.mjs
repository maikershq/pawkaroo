import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

// The park is a 1:2 portrait map. On a tablet or a laptop it used to sit in a
// 480–720px column with the rest of the screen empty, which is a phone app
// shown in a browser, not a responsive one. The wide stylesheet lifts that: the
// field fills the screen, the map keeps its shape at the full height, and the
// bar on top belongs to the screen. These tests pin the rules and, just as
// importantly, that none of them can reach a phone.

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const html = read('index.html');
const css = read('collector/park-wide.css');

/** The stylesheet's text outside any @media block, at the top level. */
function topLevelRules(text) {
  const lines = text.replace(/\/\*[\s\S]*?\*\//g, '').split('\n');
  let depth = 0;
  const outside = [];
  for (const line of lines) {
    const opens = (line.match(/\{/g) ?? []).length;
    const closes = (line.match(/\}/g) ?? []).length;
    if (depth === 0 && line.trim() && !line.includes('@media') && !line.trim().startsWith('}')) outside.push(line.trim());
    depth += opens - closes;
    if (depth < 0) depth = 0;
  }
  return outside.filter((line) => line && !line.startsWith('/*'));
}

test('the wide stylesheet is linked, last, so it can override the phone rules', () => {
  const links = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)">/g)].map((m) => m[1]);
  assert.ok(links.includes('collector/park-wide.css'), 'the page loads it');
  assert.ok(links.indexOf('collector/park-wide.css') > links.indexOf('collector.css'), 'after the phone rules it overrides');
  assert.deepEqual(links.slice(-2).sort(), ['collector/park-wide.css', 'collector/wide-screens.css'], 'the two wide sheets are the last two');
});

test('every rule in it waits for a wide, tall-enough screen', () => {
  const outside = topLevelRules(css);
  assert.deepEqual(outside, [], `rules outside the wide-screen query: ${outside.join(' | ')}`);
  const queries = [...css.matchAll(/@media\s+([^{]+)\{/g)].map((m) => m[1].trim());
  assert.ok(queries.length > 0, 'the file has a query');
  for (const query of queries) {
    assert.match(query, /min-width: 760px/, 'it starts at tablet width');
    assert.match(query, /min-height: 540px/, 'landscape phones keep their own layout');
  }
});

test('the park fills the screen instead of sitting in a phone column', () => {
  assert.match(css, /body\[data-route="home"\]\s*\{[^}]*max-width:\s*none/, 'the column cap is lifted');
  assert.match(css, /body\[data-route="home"\] #home\.park\s*\{[^}]*height:\s*100dvh/, 'the park is a screen tall');
  assert.match(css, /html:has\(body\[data-route="home"\]\)[^}]*background-color:\s*#aec885/, 'the field colours the whole page');
});

test('the map keeps its portrait shape at the full height', () => {
  assert.match(css, /\.park-fit-box\s*\{[^}]*width:\s*min\(100%,\s*50dvh\)/, 'the 1:2 map is fitted by height, never stretched');
});

test('the bar stops travelling, and the zoom pill keeps its own width', () => {
  assert.match(css, /\.hud\s*\{[^}]*max-width:\s*min\(100% - 40px, 1100px\)/, 'the header keeps a readable measure');
  assert.match(css, /\.park-camera-controls\s*\{[^}]*width:\s*auto/, 'the zoom pill hugs its three buttons instead of stretching');
  assert.match(css, /\.park-camera-controls\s*\{[^}]*calc\(\(100% - 1100px\) \/ 2 \+ 20px\)/, 'and sits at the measure\'s left edge');
  assert.match(css, /\.keys\s*\{[^}]*calc\(\(100% - 1100px\) \/ 2 \+ 20px\)/, 'the action keys sit at its right edge');
});
