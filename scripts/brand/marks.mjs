// Pawkaroo • Pop. Single source for the app, launcher and brand kit.
// Original 256-unit artwork. Eye counters stay transparent on any background.
export const TOKENS = Object.freeze({
  colour: {
    app: {
      cobalt: '#2445ee', cream: '#fff7e5', gold: '#ffcc4d', mist: '#ececff',
      bg: '#101936', 'bg-2': '#19264a', panel: '#1d2641', 'panel-2': '#262e48', line: '#28304a', 'line-2': '#3b425a',
      ink: '#fff7e5', muted: '#9fb4c9', dim: '#7f97ad', mint: '#3fe0ad', teal: '#57c6f0', amber: '#ffc266', orange: '#ff8a4c', red: '#ff6f61',
      'b-quarry': '#4fc3b0', 'b-sea': '#6aa6ff', 'b-garden': '#dcc48e', 'b-courtyard': '#b9a6ee', 'b-forge': '#ff8a3d', 'b-shrine': '#f29ac4',
    },
    icon: { tile: '#fff7e5', face: '#2445ee' },
    foil: ['#ffb3e6', '#a7d8ff', '#b8ffd9', '#fff3a6', '#ffc2a8'],
  },
  type: {
    wordmark: 'Rounded hand-drawn Pawkaroo lettering with offset counters in the final oo',
    body: 'ui-rounded, "SF Pro Rounded", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
    mono: 'ui-monospace, SFMono-Regular, Menlo, monospace',
  },
});

const C = TOKENS.colour.app;
const PAW = 'M48 132C6 115 -3 73 20 54C43 35 81 48 94 79C86 32 107 7 138 7C169 7 193 38 172 88C210 37 262 74 245 118Q234 145 206 148C254 188 222 258 161 241C127 230 124 226 85 236C21 253 -1 174 48 132Z';
const SMALL = 'M43 133C0 113 -6 75 20 53C42 34 78 46 92 75C84 29 107 4 138 4C174 4 193 40 177 82C215 40 262 73 248 117Q239 142 210 149C251 196 213 259 160 243C129 235 123 230 88 238C20 254 -3 173 43 133Z';
export const FACE = Object.freeze({ eyes: [128, 178], y: 160, r: 17 });

export const WORDMARK = Object.freeze({
  letters: 'pawkaroo',
  box: [0, 0, 721, 124],
  shapes: [
    ['p', 'translate(7 11) rotate(-4 44 62)', 'M2 23C2 4 13 0 42 0C71 0 87 11 87 37C87 63 68 74 40 74H34V86C34 97 28 102 18 102C7 102 2 96 2 86ZM34 27V49H40C50 49 55 46 55 37C55 28 48 26 41 26Z'],
    ['a', 'translate(98 11) rotate(1 42.5 62)', 'M52 31C60 18 83 23 83 39V87C83 104 61 108 54 96Q46 103 33 103C14 103 1 87 1 63C1 39 15 23 34 23Q45 23 52 31ZM42 50C26 50 26 77 42 77C59 77 58 50 42 50Z'],
    ['w', 'translate(186 10) rotate(-1 56.5 62)', 'M2 42C-2 23 25 15 30 35L38 68L45 37C48 21 66 21 70 37L77 68L85 35C90 16 117 23 112 42L98 88C92 108 68 108 62 91L57 75L52 91C46 108 22 108 16 88Z'],
    ['k', 'translate(302 9) rotate(1 40.5 62)', 'M2 14C2 -6 32 -7 32 14V47L51 29C66 15 85 34 71 49L57 62L74 79C90 96 66 112 52 98L32 77V87C32 107 2 107 2 87Z'],
    ['a', 'translate(386 11) rotate(-1 42.5 62)', 'M52 31C60 18 83 23 83 39V87C83 104 61 108 54 96Q46 103 33 103C14 103 1 87 1 63C1 39 15 23 34 23Q45 23 52 31ZM42 50C26 50 26 77 42 77C59 77 58 50 42 50Z'],
    ['r', 'translate(474 9) rotate(1 32.5 62)', 'M2 39C2 22 22 19 29 32Q39 22 51 23C70 23 71 50 53 52C38 53 32 59 32 74V87C32 107 2 107 2 87Z'],
    ['o', 'translate(547 10) rotate(0 41 62)', 'M41 23C65 23 81 39 81 63C81 87 64 103 41 103C17 103 1 88 1 64C1 40 17 23 41 23ZM37 62a12 12 0 1 0 24 0a12 12 0 1 0 -24 0Z'],
    ['o', 'translate(632 10) rotate(0 41 62)', 'M41 23C65 23 81 39 81 63C81 87 64 103 41 103C17 103 1 88 1 64C1 40 17 23 41 23ZM37 62a12 12 0 1 0 24 0a12 12 0 1 0 -24 0Z'],
  ],
});

function svgDoc(id, title, desc, body, box = [0, 0, 256, 256]) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box.join(' ')}" width="${box[2]}" height="${box[3]}" role="img" aria-labelledby="${id}-t ${id}-d">`
    + `<title id="${id}-t">${title}</title><desc id="${id}-d">${desc}</desc>${body}</svg>`;
}

function silhouette(small = false) {
  const r = small ? 19 : FACE.r;
  const holes = FACE.eyes.map(x => `M${x - r} ${FACE.y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 -${2 * r} 0Z`);
  return (small ? SMALL : PAW) + holes.join('');
}

export function familiar(cx, cy, r, { fill = C.cobalt, small = false } = {}) {
  return `<path transform="translate(${cx - r} ${cy - r}) scale(${r / 128})" fill="${fill}" fill-rule="evenodd" d="${silhouette(small)}"/>`;
}

export function markSvg({ id = 'pop', variant = 'primary' } = {}) {
  const fill = { primary: C.cobalt, inverse: C.cream, mono: 'currentColor' }[variant];
  return svgDoc(id, 'Pawkaroo · Pop', 'One three-toed paw with two round eyes looking right.', familiar(128, 128, 128, { fill }));
}

export function avatarSvg({ id = 'pop-avatar' } = {}) {
  const tile = `<rect width="512" height="512" rx="116" fill="${C.cream}"/>`;
  return svgDoc(id, 'Pawkaroo', 'Pop in cobalt on cream.', tile + familiar(256, 256, 176), [0, 0, 512, 512]);
}

export function faviconSvg({ id = 'pop-tab' } = {}) {
  const tile = `<rect width="64" height="64" rx="15" fill="${C.cream}"/>`;
  return svgDoc(id, 'Pawkaroo', 'Pop with wider eyes at small sizes.', tile + familiar(32, 32, 26, { small: true }), [0, 0, 64, 64]);
}

// A single glance, anticipation, lift and soft landing. The mask keeps the eyes
// transparent while moving. Static output uses the same eye centres and radius.
export function animatedMarkSvg({ id = 'pop-motion', fill = C.cobalt } = {}) {
  const style = `<style>
.${id}-body{transform-origin:128px 242px;animation:${id}-hop 2.4s cubic-bezier(.36,0,.24,1) both}
.${id}-eyes{transform-origin:153px 160px;animation:${id}-peek 2.4s ease-in-out both}
@keyframes ${id}-peek{0%,9%,46%,76%,91%,100%{transform:none}18%,31%{transform:translate(-47px,-8px)}39%{transform:scaleY(.09)}59%{transform:translate(1px,-13px)}83%{transform:scaleY(.12)}}
@keyframes ${id}-hop{0%,41%,89%,100%{transform:none}49%{transform:scale(1.055,.84)}60%{transform:translateY(-28px) rotate(5deg) scale(.96,1.04)}71%{transform:scale(1.06,.87)}79%{transform:translateY(-5px) scale(.99,1.02)}}
@media (prefers-reduced-motion: reduce){.${id}-body,.${id}-eyes{animation:none}}
</style>`;
  const eyes = FACE.eyes.map(cx => `<circle cx="${cx}" cy="${FACE.y}" r="${FACE.r}" fill="black"/>`).join('');
  const mask = `<defs><mask id="${id}-cut"><rect width="256" height="256" fill="white"/><g class="${id}-eyes">${eyes}</g></mask></defs>`;
  const paw = `<g transform="translate(32 40)"><g class="${id}-body"><path fill="${fill}" mask="url(#${id}-cut)" d="${PAW}"/></g></g>`;
  return svgDoc(id, 'Pawkaroo · Peek &amp; Hop', 'Pop looks around, blinks and hops once.', style + mask + paw, [0, 0, 320, 320]);
}

function wordGroup(fill) {
  const paths = WORDMARK.shapes.map(([letter, transform, d]) => `<path data-letter="${letter}" transform="${transform}" d="${d}"/>`);
  return `<g fill="${fill}" fill-rule="evenodd">${paths.join('')}</g>`;
}

export function wordmarkSvg({ id = 'pop-word', onLight = false, mono = false } = {}) {
  return svgDoc(id, 'Pawkaroo', 'The last two letters look to the right.', wordGroup(mono ? 'currentColor' : onLight ? C.cobalt : C.cream), WORDMARK.box);
}

export function lockupSvg({ id = 'pop-lockup', layout = 'horizontal', onLight = false } = {}) {
  const fill = onLight ? C.cobalt : C.cream;
  const stacked = layout === 'stacked';
  const paw = stacked ? familiar(360.5, 151, 146, { fill }) : familiar(84.2, 88.2, 83.2, { fill });
  const letters = `<g transform="translate(${stacked ? '0 327' : '186 25'})">${wordGroup(fill)}</g>`;
  return svgDoc(id, 'Pawkaroo', 'Pop with the Pawkaroo wordmark.', paw + letters, stacked ? [0, 0, 721, 451] : [0, 0, 914, 178]);
}

export function constructionSvg({ id = 'pop-guides' } = {}) {
  const guides = `<path d="M128 0V256M178 0V256M0 160H256" stroke="${C.gold}" stroke-width="2" fill="none"/>`;
  return svgDoc(id, 'Pop · Eye placement', 'The left eye sits on the centre line. The second sits 50 units to its right.', familiar(128, 128, 128) + guides);
}

export function logoPack() {
  const asset = (name, role, label, background, note, svg, png = []) => ({
    file: `pawkaroo-${name}.svg`, role, label, background, note, svg, png, color: background === C.cream ? C.bg : C.cream,
  });
  return [
    asset('mark', 'primary', 'Pop', C.cream, 'Cobalt on cream. Keep the two eyes open.', markSvg(), [512, 1024]),
    asset('mark-mono', 'mono', 'One colour', C.cream, 'Inherits the ink or thread colour.', markSvg({ id: 'pop-mono', variant: 'mono' })),
    asset('mark-inverse', 'inverse', 'Reversed', C.cobalt, 'Cream on a dark field.', markSvg({ id: 'pop-inverse', variant: 'inverse' })),
    asset('favicon', 'small', 'Favicon', C.bg, 'Larger eyes for small sizes.', faviconSvg(), [32, 48, 192]),
    asset('mark-animated', 'animated', 'Peek & Hop', C.cream, 'One hop in 2.4 seconds. Still with reduced motion.', animatedMarkSvg()),
    asset('wordmark', 'variant', 'Wordmark', C.bg, 'Look for Pop in the last two letters.', wordmarkSvg(), [1200]),
    asset('wordmark-on-light', 'variant', 'Wordmark on light', C.cream, 'Cobalt lettering.', wordmarkSvg({ id: 'pop-word-light', onLight: true })),
    asset('wordmark-mono', 'variant', 'Wordmark in one colour', C.bg, 'Inherits the ink colour.', wordmarkSvg({ id: 'pop-word-mono', mono: true })),
    asset('lockup', 'variant', 'Horizontal', C.cobalt, 'Cream for dark backgrounds.', lockupSvg(), [1200]),
    asset('lockup-on-light', 'variant', 'Horizontal on light', C.cream, 'Use on cream and paper.', lockupSvg({ id: 'pop-light', onLight: true }), [1200]),
    asset('lockup-stacked', 'variant', 'Stacked', C.bg, 'For narrow spaces.', lockupSvg({ id: 'pop-stack', layout: 'stacked' })),
    asset('avatar', 'variant', 'App icon', C.mist, 'A cobalt paw on a cream tile.', avatarSvg(), [512]),
  ];
}
