import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { parkRiverSvg } from '../collector/park-river.js';

function waterAt(outline, x, y) {
  let crossings = 0;
  for (const [index, [ax, ay]] of outline.entries()) {
    const [bx, by] = outline[(index + 1) % outline.length];
    if ((ay > y) === (by > y)) continue;
    if (x < ax + (bx - ax) * (y - ay) / (by - ay)) crossings += 1;
  }
  return crossings % 2 === 1;
}

test('river decor clips to the baked channel and skips its foreground evergreen', () => {
  const svg = parkRiverSvg();
  assert.match(svg, /^<g class="park-river" aria-hidden="true" pointer-events="none">/);
  assert.match(svg, /clip-path="url\(#park-river-channel\)"/);
  const [, path] = svg.match(/<clipPath id="park-river-channel"><path d="([^"]+)"/);
  const outline = Array.from(path.matchAll(/[ML](\d+) (\d+)/g), ([, x, y]) => [Number(x), Number(y)]);
  for (const [x, y] of [[15, 713], [118, 734], [176, 742], [245, 746], [390, 750]]) {
    assert.ok(waterAt(outline, x, y), `missing water at ${x},${y}`);
  }
  for (const [x, y] of [[192, 749], [210, 744], [228, 754], [312, 730], [386, 763], [200, 677]]) {
    assert.ok(!waterAt(outline, x, y), `water covers the bank or road at ${x},${y}`);
  }
  assert.doesNotMatch(svg, /<filter|<animate|<rect|<image/);
});

test('glints follow the current with staggered slow loops gated by ambient motion', async () => {
  const svg = parkRiverSvg();
  const glints = Array.from(svg.matchAll(/--current-x:([-\d.]+)px;--current-y:([-\d.]+)px;--current-time:([\d.]+)s;--current-delay:([-\d.]+)s/g),
    (match) => match.slice(1).map(Number));
  assert.equal(glints.length, 16);
  assert.equal(new Set(glints.map(([, , , delay]) => delay)).size, glints.length);
  assert.ok(glints.every(([dx, dy, duration, delay]) => dx > 0 && Math.abs(dy) < dx / 3 && duration >= 6 && delay < 0 && -delay < duration));
  const css = await readFile(new URL('../collector/park-river.css', import.meta.url), 'utf8');
  assert.match(css, /@media \(prefers-reduced-motion: no-preference\)\s*\{\s*#home\[data-ambient="active"\] \.park-river__current\s*\{\s*animation:/);
  assert.equal(Array.from(css.matchAll(/\banimation:/g)).length, 1);
  assert.match(css, /100%\s*\{\s*opacity:\s*0;\s*transform:\s*translate\(var\(--current-x\), var\(--current-y\)\)/);
});
