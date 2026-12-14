// HTML around the brand assets: the logo preview board, and the plain pages
// Chrome screenshots to turn an SVG into a PNG.

import { TOKENS } from './marks.mjs';

const C = TOKENS.colour.app;
const esc = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** An SVG resized to `width`, its height kept in proportion to its viewBox. */
export function sized(svg, width) {
  const [, , w, h] = svg.match(/viewBox="([-\d. ]+)"/)[1].split(' ').map(Number);
  return svg.replace(/width="[\d.]+" height="[\d.]+"/, `width="${width}" height="${Number(((width * h) / w).toFixed(2))}"`);
}

/** A copy of an SVG with every id prefixed by `tag`, so one SVG can sit on a page many times. */
export function copy(svg, tag) {
  return svg.replace(/ id="([^"]+)"/g, ` id="${tag}-$1"`).replace(/url\(#([^)]+)\)/g, `url(#${tag}-$1)`)
    .replace(/aria-labelledby="([^"]+)"/, (_, ids) => `aria-labelledby="${ids.split(' ').map((id) => `${tag}-${id}`).join(' ')}"`);
}

export const BASE_CSS = `
*{box-sizing:border-box;margin:0}
html,body{background:${C.bg};color:${C.ink};font:400 16px/1.4 ${TOKENS.type.body};-webkit-font-smoothing:antialiased}
svg{display:block}
`;

/** Marks the page ready for the screenshot once images and fonts are in. */
export const READY = `<script>addEventListener('load',async()=>{await document.fonts.ready;await Promise.all([...document.images].map((i)=>i.decode().catch(()=>{})));document.title='ok';});</script>`;

/** One SVG, alone on a page of exactly width × height. */
export function svgPage(svg, width, height, background = 'transparent') {
  return `<!doctype html><meta charset="utf-8"><title>…</title><style>html,body{margin:0;width:${width}px;height:${height}px;background:${background};overflow:hidden;display:grid;place-items:center}svg{display:block;width:${width}px;height:${height}px}</style>${svg}${READY}`;
}

/**
 * The logo preview: every variant on the backgrounds it is meant for, the
 * small sizes the favicon has to survive, and the motion with its fallback.
 */
export function logoPreview({ assets, launcherIcon }) {
  const card = (asset) => `
    <article class="card" data-role="${esc(asset.role)}">
      <header><h2>${esc(asset.label)}</h2><span class="role">${esc(asset.role)}</span></header>
      <div class="frame"${/wordmark|lockup\.|lockup-on/.test(asset.file) ? ' data-wide' : ''} style="background:${asset.background};color:${asset.color}">${asset.svg}</div>
      <p>${esc(asset.note)}</p>
      <code>${esc(asset.file)}</code>${asset.role === 'animated' ? '\n      <button type="button">Replay Peek &amp; Hop</button>' : ''}
    </article>`;
  const small = assets.find((asset) => asset.role === 'small');
  const word = assets.find((asset) => asset.file === 'pawkaroo-wordmark.svg');
  const sizes = [16, 24, 32, 48, 64, 128];
  const sizeRow = (asset) => sizes.map((size) => `<figure><div style="width:${size}px;height:${size}px">${copy(asset.svg, `s-${asset.role}-${size}`)}</div><figcaption>${size}</figcaption></figure>`).join('');
  const inverse = assets.find((asset) => asset.role === 'inverse');
  const contexts = [['Cream', C.cream, C.cobalt], ['Mist', C.mist, C.cobalt], ['Cobalt', C.cobalt, C.cream], ['Midnight', C.bg, C.cream]];
  const primary = assets.find((asset) => asset.role === 'primary');
  const mono = assets.find((asset) => asset.role === 'mono');
  const swatches = Object.entries({ Cobalt: C.cobalt, Cream: C.cream, Midnight: C.bg, Mist: C.mist, Gold: C.gold, Mint: C.mint })
    .map(([name, hex]) => `<li><span style="background:${hex}"></span>${esc(name)} <code>${hex}</code></li>`).join('');
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Pawkaroo · Pop logo system</title>
<style>${BASE_CSS}
body{padding:clamp(16px,4vw,40px);max-width:1280px;margin:0 auto}
h1{display:flex;flex-wrap:wrap;gap:20px;align-items:center;font-weight:600;font-size:18px;margin-bottom:16px}
.lede{color:${C.muted};max-width:70ch;margin-bottom:32px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:16px}
.card{border-radius:24px;background:${C.panel};border:1px solid ${C.line};padding:16px;display:grid;gap:12px;align-content:start}
.card header{display:flex;justify-content:space-between;align-items:baseline;gap:8px}
.card h2{font-size:15px;font-weight:600}
.role{font:12px ${TOKENS.type.mono};color:${C.mint}}
.card p{color:${C.muted};font-size:13px}
code{font:12px ${TOKENS.type.mono};color:${C.dim}}
.frame{border-radius:16px;display:grid;place-items:center;min-height:200px;padding:24px}
.frame svg{width:100%;max-width:256px;height:auto}
.frame[data-wide] svg{max-width:100%}
section{margin-top:40px}
section h2{font-size:15px;font-weight:600;margin-bottom:12px}
.sizes{border-radius:16px;display:flex;gap:24px;align-items:end;flex-wrap:wrap;background:${C.panel};border:1px solid ${C.line};padding:20px}
.sizes figure{display:grid;gap:6px;justify-items:center}
.sizes svg{width:100%;height:100%}
.sizes figcaption{font:12px ${TOKENS.type.mono}}
.contexts{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}
.contexts div{border-radius:16px;display:grid;gap:12px;justify-items:center;padding:24px 12px;font-size:13px}
.contexts svg{width:100%;max-width:128px;height:auto}
.palette{list-style:none;padding:0;display:flex;flex-wrap:wrap;gap:12px}
.palette li{display:flex;gap:8px;align-items:center;font-size:13px}
.palette span{width:28px;height:28px;border-radius:50%;border:1px solid ${C.line}}
.pair{display:flex;flex-wrap:wrap;gap:32px;align-items:center}
.pair figure{display:grid;gap:8px;justify-items:center;font-size:13px;color:${C.muted}}
.pair svg{width:160px;height:160px}
.pair .mark svg{width:120px;height:120px}
.pair .mark{background:${C.cream};border-radius:24px;padding:20px}
button{justify-self:start;background:${C.cream};color:${C.cobalt};font:inherit;font-weight:600;border:0;border-radius:20px;padding:6px 16px;cursor:pointer}
@media (max-width:680px){.contexts{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (prefers-reduced-motion: reduce){button{display:none}}
</style>
<h1>${copy(sized(word.svg, 224), 'h')}<span>Pop logo system</span></h1>
<p class="lede">One paw, three toes and a glance to the right. Look for the same pair of eyes in the last two letters of Pawkaroo.</p>
<div class="grid">${assets.map(card).join('')}</div>
<section><h2>Favicon at 16–128 px</h2><div class="sizes">${sizeRow(small)}</div></section>
<section><h2>Primary mark at 16–128 px</h2><div class="sizes" style="background:${C.cream};color:${C.cobalt}">${sizeRow(primary)}</div></section>
<section><h2>Primary and inverse</h2>
<div class="contexts">${contexts.map(([name, bg, fg]) => `<div style="background:${bg};color:${fg}">${copy(fg === C.cobalt ? primary.svg : inverse.svg, `c-${name}`)}<span>${name}</span></div>`).join('')}</div></section>
<section><h2>One colour, inherited from text</h2>
<div class="contexts">${contexts.map(([name, bg, fg]) => `<div style="background:${bg};color:${fg}">${copy(mono.svg, `cm-${name}`)}<span>${name}</span></div>`).join('')}</div></section>
<section><h2>Launcher and mark</h2><div class="pair"><figure>${copy(launcherIcon, 'launcher')}<figcaption>Launcher icon</figcaption></figure><figure><div class="mark">${copy(sized(primary.svg, 120), 'pair')}</div><figcaption>Pop</figcaption></figure></div></section>
<section><h2>Motion</h2><p class="lede">Peek &amp; Hop plays once. The mark stays still when reduced motion is enabled.</p></section>
<section><h2>Palette</h2><ul class="palette">${swatches}</ul></section>
<script>
const motion = document.querySelector('[data-role="animated"]');
motion.querySelector('button').addEventListener('click', () => {
  const logo = motion.querySelector('svg');
  logo.replaceWith(logo.cloneNode(true));
});
</script>
</html>
`;
}
