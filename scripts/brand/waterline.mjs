// The "waterline" logo proposal: the familiar floating in its pool, drawn from
// the same numbers the live familiar uses (apps/lab): a body squashed to 0.86 of
// its width, eyes sized by the creature.js rule from how wild the asset is, and
// the water surface cutting the body, its lower slice shifted the way water
// shifts what is under it. A proposal beside brand/logo/, not a replacement.
//
//     node scripts/brand/waterline.mjs   # writes brand/proposals/waterline/
//
// Every SVG is plain, self-contained and scales from 16 px up.

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = join(ROOT, 'brand/proposals/waterline');

export const SQUASH = 0.86; // apps/lab/pet-shaders.js
export const NIGHT = '#0a0e1a';
export const INK = '#e8eef3';
export const MINT = { light: '#a8f0d6', base: '#57d3a6', deep: '#2f7f7d', glow: '#7ee7c2' };
export const BIOMES = { quarry: '#4fc3b0', sea: '#6aa6ff', garden: '#dcc48e', courtyard: '#b9a6ee', forge: '#ff8a3d', shrine: '#f29ac4' };

/** Eye half-width and half-height for a body radius, the rule of packages/core creature.js. */
export const eyeSize = (feral, radius) => [(0.13 * radius * (5 + 3 * feral)) / 5.6, (0.19 * radius * (4 + (1 - feral) * 9)) / 11.2];

const mix = (a, b, t) => {
  const p = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const [x, y] = [p(a), p(b)];
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('')}`;
};
const f = (n) => Number(n.toFixed(2));

/**
 * The mark's geometry in a 256 box. sink 0 is a healthy float (about a quarter
 * under water); 1 is a bad day (about half under, eyelids low).
 */
export function geometry({ feral = 0.2, sink = 0, size = 256, ripple = 'both' } = {}) {
  const k = size / 256;
  const rx = 80 * k;
  const ry = rx * SQUASH;
  const cx = 128 * k;
  const cy = (118 + 14 * sink) * k;
  const water = cy + ry * (0.46 - 0.4 * sink);
  const gap = Math.max(8 * k, size <= 64 ? 4 : 0);
  const shift = Math.max(7 * k, size <= 64 ? 3 : 0);
  // Eyes as big as the live familiar's (familiar-look.json eyes.scale), looking the way it swims (to the right).
  const [ew, eh] = eyeSize(feral, rx).map((v) => v * 1.12);
  const eyeY = cy - ry * 0.12;
  const eyes = [
    { x: cx + rx * 0.06, y: eyeY, rx: ew, ry: eh },
    { x: cx + rx * 0.5, y: eyeY - ry * 0.02, rx: ew * 0.82, ry: eh * 0.97 },
  ];
  // A small smile between the eyes and two blush spots, as on the concept sheets; flat on a bad day.
  const mouth = { x: (eyes[0].x + eyes[1].x) / 2 + rx * 0.02, y: eyeY + ry * 0.3, w: rx * 0.1, depth: ry * 0.09 * (1 - sink), stroke: Math.max(4.4 * k, size <= 64 ? 1.6 : 0) };
  const cheeks = [
    { x: eyes[0].x - rx * 0.18, y: eyeY + ry * 0.3, rx: rx * 0.13, ry: rx * 0.075 },
    { x: eyes[1].x + rx * 0.2, y: eyeY + ry * 0.28, rx: rx * 0.09, ry: rx * 0.07 },
  ];
  const dash = Math.max(gap, 8 * k);
  // Both ripples when it floats still; only the wake behind it when it swims (the lockup); none on a small icon.
  const left = { x1: cx - rx - 34 * k, x2: cx - rx - 14 * k };
  const right = { x1: cx + rx + 14 * k, x2: cx + rx + 34 * k };
  const ripples = { both: [left, right], wake: [left], none: [] }[ripple];
  return { k, rx, ry, cx, cy, water, gap, shift, eyes, mouth, cheeks, dash, ripples, lid: sink };
}

const svg = (id, viewBox, title, desc, body, extra = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" role="img" aria-labelledby="${id}-title ${id}-desc"${extra}>
  <title id="${id}-title">${title}</title>
  <desc id="${id}-desc">${desc}</desc>
${body}
</svg>
`;

/** The mark's parts, with fills chosen by the caller (colour, one colour, light). */
function parts(g, id, { body, under, eye, glow, tint = null, highlight = null, glint = null, blush = null, cut = false }) {
  const { cx, cy, rx, ry, water, gap, shift, eyes, mouth, cheeks, dash, ripples, lid } = g;
  const smile = `<path d="M ${f(mouth.x - mouth.w)} ${f(mouth.y)} Q ${f(mouth.x)} ${f(mouth.y + mouth.depth * 2)} ${f(mouth.x + mouth.w)} ${f(mouth.y)}" fill="none" stroke-width="${f(mouth.stroke)}" stroke-linecap="round"/>`;
  const top = water - gap / 2;
  const bottom = water + gap / 2;
  const wide = f(cx * 2 + 200);
  const eyeShapes = eyes.map((e) => `<ellipse cx="${f(e.x)}" cy="${f(e.y)}" rx="${f(e.rx)}" ry="${f(e.ry)}"/>`).join('');
  // A low lid on a bad day: the top of each eye is covered.
  const lidLine = (e) => e.y - e.ry + e.ry * (0.2 + 0.7 * lid);
  const lids = lid > 0 ? eyes.map((e) => `<rect x="${f(e.x - e.rx - 1)}" y="${f(e.y - e.ry - 1)}" width="${f(e.rx * 2 + 2)}" height="${f(lidLine(e) - e.y + e.ry + 1)}"/>`).join('') : '';
  const open = eyes.map((e) => `<rect x="${f(e.x - e.rx - 1)}" y="${f(lidLine(e))}" width="${f(e.rx * 2 + 2)}" height="${f(e.ry * 2)}"/>`).join('');
  const gradient = body === 'url';
  const fill = gradient ? `url(#${id}-jade)` : body;
  const ellipse = (dx = 0) => `<ellipse cx="${f(cx + dx)}" cy="${f(cy)}" rx="${f(rx)}" ry="${f(ry)}"/>`;
  return {
    defs: [
      '  <defs>',
      `    <clipPath id="${id}-above"><rect x="0" y="0" width="${wide}" height="${f(top)}"/></clipPath>`,
      `    <clipPath id="${id}-below"><rect x="0" y="${f(bottom)}" width="${wide}" height="${f(ry * 3)}"/></clipPath>`,
      cut ? `    <mask id="${id}-eyes"><rect x="0" y="0" width="${wide}" height="${f(cy * 3)}" fill="#fff"/><g fill="#000">${eyeShapes}</g><g stroke="#000">${smile}</g><g fill="#fff">${lids}</g></mask>` : '',
      lid > 0 && !cut ? `    <clipPath id="${id}-lid">${open}</clipPath>` : '',
      gradient ? `    <radialGradient id="${id}-jade" cx="0.36" cy="0.3" r="0.8"><stop offset="0" stop-color="${tint.light}"/><stop offset="0.45" stop-color="${tint.base}"/><stop offset="1" stop-color="${tint.deep}"/></radialGradient>` : '',
      '  </defs>',
    ].filter(Boolean).join('\n'),
    below: [
      `  <g fill="${fill}" clip-path="url(#${id}-below)">${ellipse(shift)}</g>`,
      under ? `  <g fill="${under}" fill-opacity="0.62" clip-path="url(#${id}-below)">${ellipse(shift)}</g>` : '',
    ].filter(Boolean).join('\n'),
    above: [
      `  <g fill="${fill}" clip-path="url(#${id}-above)"${cut ? ` mask="url(#${id}-eyes)"` : ''}>${ellipse()}</g>`,
      blush ? `  <g fill="${blush}" opacity="0.55" clip-path="url(#${id}-above)">${cheeks.map((c) => `<ellipse cx="${f(c.x)}" cy="${f(c.y)}" rx="${f(c.rx)}" ry="${f(c.ry)}"/>`).join('')}</g>` : '',
      cut ? '' : `  <g stroke="${eye}" clip-path="url(#${id}-above)">${smile}</g>`,
      highlight ? `  <g clip-path="url(#${id}-above)"><ellipse cx="${f(cx - rx * 0.38)}" cy="${f(cy - ry * 0.5)}" rx="${f(rx * 0.28)}" ry="${f(ry * 0.15)}" transform="rotate(-24 ${f(cx - rx * 0.38)} ${f(cy - ry * 0.5)})" fill="${highlight}" opacity="0.38"/></g>` : '',
    ].filter(Boolean).join('\n'),
    eyes: cut ? '' : `<g${lid > 0 ? ` clip-path="url(#${id}-lid)"` : ''}>${[
      `<g fill="${eye}">${eyeShapes}</g>`,
      glint ? `<g fill="${glint}">${eyes.map((e) => `<circle cx="${f(e.x - e.rx * 0.35)}" cy="${f(e.y - e.ry * 0.4)}" r="${f(e.rx * 0.28)}"/>`).join('')}</g>` : '',
    ].join('')}</g>`,
    ripples: `  <g stroke="${glow}" stroke-width="${f(dash)}" stroke-linecap="round" fill="none">${ripples.map((r) => `<line x1="${f(r.x1)}" y1="${f(water)}" x2="${f(r.x2)}" y2="${f(water)}"/>`).join('')}</g>`,
  };
}

const shapes = (g, id, style) => {
  const p = parts(g, id, style);
  return [p.defs, p.below, p.above, p.eyes ? `  ${p.eyes}` : '', p.ripples].filter(Boolean).join('\n');
};

export const BLUSH = '#ff7f98'; // familiar-look.json cheeks.colour
const colour = (tint = MINT) => ({ body: 'url', tint, under: mix(NIGHT, tint.deep, 0.35), eye: NIGHT, glow: tint.glow ?? MINT.glow, highlight: '#ffffff', glint: '#ffffff', blush: BLUSH });

export function mark({ id = 'zw', feral = 0.2, sink = 0, tint = MINT, title = 'Zoofolio', desc = 'A round jade familiar floating in its pool, cut by the waterline, smiling and looking to the right.' } = {}) {
  return svg(id, '0 0 256 256', title, desc, shapes(geometry({ feral, sink }), id, colour(tint)));
}

export function mono(id = 'zm') {
  return svg(id, '0 0 256 256', 'Zoofolio, one colour', 'The floating familiar in one colour: eyes and smile cut out, the waterline a gap, its lower slice shifted.', shapes(geometry(), id, { body: 'currentColor', under: null, eye: 'none', glow: 'currentColor', cut: true }));
}

export function inverse(id = 'zi') {
  return svg(id, '0 0 256 256', 'Zoofolio, light', 'The floating familiar in ink and mint light, for dark photographs and busy renders.', shapes(geometry(), id, { body: INK, under: null, eye: 'none', glow: MINT.glow, cut: true }));
}

/**
 * The favicon cut: night tile, bigger gap and shift, no ripples (with them a
 * small orb on a line reads as a planet with a ring), body enlarged to fill it.
 */
export function small(id = 'zs') {
  const g = geometry({ size: 64, ripple: 'none' });
  return svg(id, '0 0 64 64', 'Zoofolio icon', 'The floating familiar on a night tile, drawn for 16 to 64 pixels.', `  <rect width="64" height="64" rx="14" fill="${NIGHT}"/>\n  <g transform="translate(32 33) scale(1.3) translate(-32 -30)">\n${shapes(g, id, { ...colour(), highlight: null })}\n  </g>`);
}

// Monoline lowercase, x-height 56, stroke 12, every o squashed like the body.
const STROKE = 12;
const WORD_WATER = 40; // the last o's waterline, as low in the letter as the mark's is in the body
function letters(id, { split = true } = {}) {
  const ring = (cx) => `<ellipse cx="${cx}" cy="28" rx="30" ry="${f(30 * SQUASH)}"/>`;
  const o = (x, last) => {
    const cx = x + 30;
    if (!split || !last) return ring(cx);
    // The last o floats: cut flat at its waterline, the lower slice shifted the way the mark's is.
    return `<defs><clipPath id="${id}-oa"><rect x="${x - 20}" y="-50" width="100" height="${WORD_WATER - 2.5 + 50}"/></clipPath><clipPath id="${id}-ob"><rect x="${x - 20}" y="${WORD_WATER + 2.5}" width="100" height="40"/></clipPath></defs><g clip-path="url(#${id}-oa)">${ring(cx)}</g><g clip-path="url(#${id}-ob)" transform="translate(4 0)">${ring(cx)}</g>`;
  };
  return [
    '<path d="M 6 0 H 44 L 6 56 H 44"/>',
    o(70),
    o(156),
    '<path d="M 242 56 V -6 Q 242 -30 270 -30"/><path d="M 228 4 H 268"/>',
    o(298),
    '<path d="M 390 -30 V 56"/>',
    '<path d="M 422 6 V 56"/>',
    o(448, true),
  ].join('');
}

export function wordmark({ id = 'zwm', ink = INK, dot = MINT.base, title = 'zoofolio', split = true } = {}) {
  return svg(id, '-4 -42 526 110', title, 'The name zoofolio in rounded monoline lowercase; every o is squashed like the familiar, the last one floats.', `  <g fill="none" stroke="${ink}" stroke-width="${STROKE}" stroke-linecap="round" stroke-linejoin="round">${letters(id, { split })}</g>\n  <circle cx="422" cy="-16" r="8.5" fill="${dot}"/>`);
}

export function lockup({ id = 'zl', background = NIGHT, ink = INK } = {}) {
  const word = letters(`${id}w`);
  // Only the wake behind it: a ripple on the right would read as a dash before the name.
  const markBody = shapes(geometry({ ripple: 'wake' }), `${id}m`, colour());
  return svg(id, '0 0 820 256', 'Zoofolio', 'The floating familiar beside the name zoofolio.', `  <rect width="820" height="256" fill="${background}"/>
  <g transform="translate(8 0)">
${markBody}
  </g>
  <g transform="translate(272 112) scale(0.98)"><g fill="none" stroke="${ink}" stroke-width="${STROKE}" stroke-linecap="round" stroke-linejoin="round">${word}</g><circle cx="422" cy="-16" r="8.5" fill="${MINT.base}"/></g>`);
}

/** The family: one familiar per biome colour, eyes from calm (left) to wild (right). */
export function family(id = 'zf') {
  const entries = Object.entries(BIOMES);
  const cells = entries.map(([name, hex], index) => {
    const tint = { light: mix(hex, '#ffffff', 0.45), base: hex, deep: mix(hex, NIGHT, 0.5), glow: mix(hex, '#ffffff', 0.35) };
    const g = geometry({ feral: index / (entries.length - 1) });
    return `  <g transform="translate(${index * 236 - 10} 0)">\n${shapes(g, `${id}${index}`, colour(tint))}\n  </g>`;
  });
  return svg(id, `0 0 ${entries.length * 236 + 10} 256`, 'The familiar family', `Six familiars, one per habitat colour (${entries.map(([n]) => n).join(', ')}), eyes from calm to wild.`, `  <rect width="${entries.length * 236 + 10}" height="256" fill="${NIGHT}"/>\n${cells.join('\n')}`);
}

/** A good day and a bad day: on a bad day the familiar floats lower and its lids drop. */
export function days(id = 'zd') {
  return svg(id, '0 0 532 256', 'A good day and a bad day', 'Left: the familiar floats high, eyes open. Right: it floats lower in the water, lids half down. No smile, no frown.', `  <rect width="532" height="256" fill="${NIGHT}"/>
${shapes(geometry(), `${id}a`, colour())}
  <g transform="translate(276 0)">
${shapes(geometry({ sink: 1 }), `${id}b`, colour())}
  </g>`);
}

/** Dives in, splashes, bobs, blinks: about 2 s, once; still under reduced motion. */
export function animated(id = 'za') {
  const g = geometry();
  const p = parts(g, id, colour());
  const eyeCx = f((g.eyes[0].x + g.eyes[1].x) / 2);
  return svg(id, '0 0 256 256', 'Zoofolio, animated', 'The familiar drops into its pool, squashes on the water, sends out a ring, bobs and blinks, then rests as the static mark.', `  <style>
    .body { transform-box: view-box; transform-origin: 128px ${f(g.water)}px; animation: dive 1.25s cubic-bezier(.3,.7,.4,1) both; }
    .eyes { transform-box: view-box; transform-origin: ${eyeCx}px ${f(g.eyes[0].y)}px; animation: blink 0.32s ease-in-out 1.6s both; }
    .ring { transform-box: fill-box; transform-origin: center; animation: ring 1.1s ease-out 0.42s both; opacity: 0; }
    .ripples { transform-box: fill-box; transform-origin: center; animation: ripples 0.7s ease-out 0.4s both; }
    @keyframes dive { 0% { transform: translateY(-150px); opacity: 0; } 18% { opacity: 1; } 34% { transform: translateY(0) scale(1.08, 0.84); } 52% { transform: translateY(-14px) scale(0.96, 1.05); } 70% { transform: translateY(3px) scale(1.02, 0.98); } 100% { transform: none; } }
    @keyframes ring { 0% { transform: scale(0.7); opacity: 0.9; } 100% { transform: scale(1.7); opacity: 0; } }
    @keyframes ripples { 0% { transform: scaleX(0); opacity: 0; } 60% { transform: scaleX(1.2); opacity: 1; } 100% { transform: scaleX(1); } }
    @keyframes blink { 0%, 100% { transform: none; } 50% { transform: scaleY(0.12); } }
    @media (prefers-reduced-motion: reduce) { .body, .eyes, .ring, .ripples { animation: none; } .ring { opacity: 0; } }
  </style>
${p.defs}
  <ellipse class="ring" cx="${f(g.cx)}" cy="${f(g.water)}" rx="${f(g.rx * 1.05)}" ry="${f(g.rx * 0.16)}" fill="none" stroke="${MINT.glow}" stroke-width="3"/>
  <g class="body">
${p.below}
${p.above}
    <g class="eyes">${p.eyes}</g>
  </g>
  <g class="ripples">${p.ripples.trim()}</g>`);
}

export const FILES = {
  'zoofolio-waterline-mark.svg': () => mark(),
  'zoofolio-waterline-mono.svg': () => mono(),
  'zoofolio-waterline-inverse.svg': () => inverse(),
  'zoofolio-waterline-small.svg': () => small(),
  'zoofolio-waterline-animated.svg': () => animated(),
  'zoofolio-waterline-wordmark.svg': () => wordmark(),
  'zoofolio-waterline-lockup.svg': () => lockup(),
  'zoofolio-waterline-family.svg': () => family(),
  'zoofolio-waterline-days.svg': () => days(),
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  mkdirSync(OUT, { recursive: true });
  for (const [name, make] of Object.entries(FILES)) writeFileSync(join(OUT, name), make());
  console.log(`wrote ${Object.keys(FILES).length} SVGs to ${OUT}`);
}
