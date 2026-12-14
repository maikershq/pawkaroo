import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';

// The dark shell (2026-12-11, owner's four references) lives almost entirely in
// one stylesheet, so the expensive mistakes are silent: a light fill that comes
// back, a plate that loses its frame, a second saturated colour in the dock.
// These read collector.css and hold the rules that a screenshot cannot.

const CSS = await readFile(new URL('../collector.css', import.meta.url), 'utf8');

const token = (name) => {
  const match = new RegExp(`--${name}:\\s*([^;]+);`).exec(CSS);
  assert.ok(match, `--${name} is declared`);
  return match[1].trim();
};

test('the ground is navy and the sheets are translucent white on it', () => {
  assert.equal(token('bg'), '#101936');
  assert.equal(token('ink'), '#fff7e5');
  for (const name of ['panel', 'panel-2', 'line', 'line-2']) {
    assert.match(token(name), /^rgba\(255, 255, 255, 0?\.\d+\)$/, `${name} is a translucent white`);
  }
  assert.match(CSS, /color-scheme: dark/, 'the WebView follows the theme');
});

test('no surface fell back to a light fill', () => {
  // The light theme's own values. None may survive anywhere in the sheet.
  for (const light of ['#eef4ee', '#e3ebe3', '#f5faf6', '#d8e5d9', '#b7cbb9', '#0f2a24']) {
    assert.equal(CSS.includes(light), false, `${light} is gone`);
  }
  // A white *fill* is still a bug. White ink over the park's grass is not: Home is
  // daylight since the owner asked for the zoo-management look (2026-12-12).
  for (const [block] of CSS.matchAll(/\{[^}]*\}/g)) {
    assert.doesNotMatch(block, /background(-color)?:\s*#fff(fff)?\s*;/i, `no white surface: ${block.slice(0, 40)}`);
  }
});

test('the plate is a framed window, and the frame survives zoom', () => {
  const plate = /\.stage \.baked-canvas \{([^}]+)\}/.exec(CSS);
  assert.ok(plate, '.stage .baked-canvas is styled');
  assert.match(plate[1], /border-radius: 34px/, 'rounded, not a cut-out mask');
  assert.equal(/mask-image/.test(plate[1]), false, 'no mask: the whole habitat stays visible');
  assert.match(CSS, /\.stage::before \{[^}]*border-radius: 50%/, 'the glow behind the plate');
});

test('the sticky dock never covers the last panel', () => {
  const body = /\.body \{([^}]+)\}/.exec(CSS);
  assert.ok(body, '.body is styled');
  assert.match(body[1], /padding: 8px 16px calc\(152px \+ env\(safe-area-inset-bottom\)\)/, 'room for the dock');
});

test('Swap has the primary fill and liquidity is secondary', async () => {
  const detail = await readFile(new URL('../collector/asset-detail.css', import.meta.url), 'utf8');
  assert.match(detail, /\.dock > button,[^{]*\{[^}]*var\(--cobalt\)/);
  assert.match(detail, /#asset-pools \{[^}]*var\(--mist\)/);
  const uses = [...CSS.matchAll(/var\(--violet\)/g)].length;
  assert.equal(uses, 0, 'the violet pill is gone');
});
