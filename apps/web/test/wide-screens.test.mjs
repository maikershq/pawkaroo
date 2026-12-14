import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

// The park has its own wide sheet (park-wide.css). Every other screen was still
// laid out for a 480px phone inside an 1100px shell: the Wildlife shelf kept two
// giant plates, the Arena stacked one column, Settings stayed 620px wide, and a
// familiar page sat at 580px on a tablet. This sheet adds the columns, and the
// tests below hold it to the same promise as the park's: it only ever applies on
// a wide screen, and it is loaded after the rules it overrides.

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const html = read('index.html');
const css = read('collector/wide-screens.css');
const detailCss = read('collector/asset-detail.css');

/** The stylesheet's text that sits outside every @media block. */
function topLevelRules(text) {
  const lines = text.replace(/\/\*[\s\S]*?\*\//g, '').split('\n');
  let depth = 0;
  const outside = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (depth === 0 && trimmed && !trimmed.startsWith('@media')) outside.push(trimmed);
    depth += (line.match(/\{/g) ?? []).length - (line.match(/\}/g) ?? []).length;
    if (depth < 0) depth = 0;
  }
  return outside;
}

test('the wide sheet is loaded after every other stylesheet', () => {
  const links = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)">/g)].map((m) => m[1]);
  assert.ok(links.includes('collector/wide-screens.css'));
  assert.equal(links.at(-1), 'collector/wide-screens.css', 'nothing may override it by accident');
  assert.ok(links.indexOf('collector/park-wide.css') < links.indexOf('collector/wide-screens.css'), 'the park sheet stays its own file');
});

test('no rule in it can reach a phone', () => {
  assert.deepEqual(topLevelRules(css), [], 'every rule lives inside a media query');
  const queries = [...css.matchAll(/@media\s+([^{]+)\{/g)].map((m) => m[1].trim());
  assert.ok(queries.length > 0);
  for (const query of queries) assert.match(query, /min-width: \d+px/, `${query} waits for a wide screen`);
  assert.ok(!/max-width:\s*\d+px/.test(css), 'nothing here caps a screen downwards');
});

test('the Wildlife shelf uses the width instead of two giant plates', () => {
  assert.match(css, /\.zoo \.shelf \{[^}]*grid-template-columns: repeat\(auto-fill, minmax\(180px, 1fr\)\)/, 'as many plates as fit');
});

test('the Arena splits only when a fighter card still fits', () => {
  assert.match(css, /@media \(min-width: 1000px\)[\s\S]*\.arena-body \{[^}]*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/, 'two columns at 1000px and above');
  assert.match(css, /\.arena-pick,\s*\n?\s*\.screen\.arena \.arena-report \{ grid-column: 1 \/ -1/, 'the pick and the report keep the full width');
});

test('Settings and the familiar page stop being phone-width on a tablet', () => {
  assert.match(css, /\.park-settings \.settings-content \{[^}]*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/, 'two notebook columns');
  assert.match(css, /\.familiar:not\(\.sealed\) \{[^}]*width: min\(100%, 680px\);/, 'the familiar page widens between the phone and the 820px spread');
  assert.match(css, /\.familiar:not\(\.sealed\) \{[^}]*min-height: 0;/, 'desktop familiar card drops the forced 100dvh floor');
});

test('the desktop asset page lifts the 1100px white column into a framed two-column showcase', () => {
  assert.match(css, /@media \(min-width: 760px\) and \(min-height: 540px\)/, 'landscape phones keep their compact layout');
  assert.match(css, /html:has\(body:is\(\[data-route="familiar"\], \[data-route="offspring"\]\)\)/, 'seamless viewport wash on familiar and offspring routes');
  assert.match(css, /body:is\(\[data-route="familiar"\], \[data-route="offspring"\]\) \{[^}]*max-width:\s*none/, 'lifts the 1100px body cap');
  assert.match(css, /@media \(min-width: 820px\) and \(min-height: 540px\)[\s\S]*\.familiar:not\(\.sealed\) \{[^}]*width: min\(100%, 1160px\)/, 'widens desktop spread to 1160px with inner framing');
  assert.match(css, /\.familiar \.name-block \{[^}]*position:\s*static;/, 'desktop name block flows cleanly instead of slicing scrolled content');
  assert.match(css, /\.detail-exhibit\[data-camera\] :is\(#photo-controls, \[data-preview="photo-controls"\]\) \{[^}]*border-radius: 0 0 22px 22px;/, 'field camera corners match the hero card');
  assert.match(css, /\.familiar\.sealed \.hero \{[^}]*calc\(100dvh - 2 \* var\(--asset-frame-pad\)\)/, 'sealed booster fits inside desktop viewport without overflow');
  assert.match(css, /\.asset-preview\.asset-cover \{[^}]*padding:\s*var\(--asset-frame-pad\)/, 'neighbour turn cover matches live card framing');
  assert.match(detailCss, /#asset-boost[\s\S]*?width:\s*100%/, 'Boost button spans the action column cleanly');
});

test('a sheet opens at a desk size, not a phone size', () => {
  assert.match(css, /\.habitat-sheet \{[^}]*width: min\(520px, calc\(100% - 32px\)\)/, 'wider than the 390px phone sheet');
  assert.match(css, /\.habitat-sheet \{[^}]*max-height: min\(80dvh, 700px\)/, 'and it holds more rows');
});
