// Launch pictures and the brand board, laid out in HTML around real renders.
//
// Every habitat here is drawn by the app's renderer from the sample
// snapshots, with no asset crest or costume, so nothing on these pictures
// borrows another project's logo. The renders are drawn at twice the size they
// are shown and scaled down smoothly: no pixel grid, no dither.

import { TOKENS } from './marks.mjs';
import { BASE_CSS, READY, copy, sized } from './pages.mjs';

export const TAGLINE = 'What’s living in your wallet?';
const C = TOKENS.colour.app;
const FEATHER = 'radial-gradient(closest-side,#000 74%,transparent 100%)';

const page = (width, height, css, body) => `<!doctype html><meta charset="utf-8"><title>…</title>
<style>${BASE_CSS}
html,body{width:${width}px;height:${height}px;overflow:hidden}
body{position:relative;background:radial-gradient(120% 90% at 70% 40%, ${C["bg-2"]} 0%, ${C.bg} 62%)}
.island{position:absolute;-webkit-mask-image:${FEATHER};mask-image:${FEATHER}}
.tag{font-weight:600;letter-spacing:-0.025em;line-height:1.12;text-wrap:balance;color:${C.cream}}
.glow{position:absolute;border-radius:50%;background:radial-gradient(closest-side,${C.cobalt}66,transparent);pointer-events:none}
${css}</style>${body}${READY}`;

/** An island render shown `side` pixels wide, centred on (x, y). */
const island = (src, side, x, y) => `<img class="island" src="${src}" width="${side}" height="${side}" style="left:${x - side / 2}px;top:${y - side / 2}px" alt="">`;

/** 1200 × 630, for link previews: lockup and line left, the familiar's island right. */
export function ogCard({ lockup, renders }) {
  return page(1200, 630, `
.left{position:absolute;left:72px;top:0;bottom:0;display:flex;flex-direction:column;justify-content:center;gap:40px}
.tag{font-size:42px;width:536px}`, `
<div class="glow" style="left:600px;top:10px;width:620px;height:620px"></div>
${island(renders.quarry.still, 620, 900, 318)}
<div class="left">${copy(sized(lockup, 500), 'og')}<p class="tag">${TAGLINE}</p></div>`);
}

/** 1500 × 500, for the X header: the six habitats through one evening, no words. */
export function xHeader({ renders }) {
  const order = ['garden', 'sea', 'quarry', 'shrine', 'forge', 'courtyard'];
  return page(1500, 500, '', order.map((name, index) => island(renders[name].header, 300, 150 + index * 240, 250 + (index % 2 ? 20 : -12))).join(''));
}

/** 1080 × 1080, for X and Instagram posts. */
export function squareCard({ lockup, renders }) {
  return page(1080, 1080, `
.top{position:absolute;left:0;right:0;top:90px;display:grid;justify-items:center}
.tag{position:absolute;left:128px;right:128px;bottom:68px;text-align:center;font-size:50px}`, `
<div class="glow" style="left:140px;top:250px;width:800px;height:740px"></div>
<div class="top">${copy(sized(lockup, 560), 'sq')}</div>
${island(renders.quarry.still, 660, 540, 520)}
<p class="tag">${TAGLINE}</p>`);
}

/** 1080 × 1920, for stories: words inside the area the app chrome leaves clear. */
export function storyCard({ stacked, renders }) {
  return page(1080, 1920, `
.top{position:absolute;left:0;right:0;top:250px;display:grid;justify-items:center}
.tag{position:absolute;left:96px;right:96px;top:1475px;text-align:center;font-size:56px;line-height:1.15}`, `
<div class="glow" style="left:90px;top:640px;width:900px;height:860px"></div>
<div class="top">${copy(sized(stacked, 440), 'st')}</div>
${island(renders.quarry.still, 780, 540, 1050)}
<p class="tag">${TAGLINE}</p>`);
}

/** 800 × 800 profile picture: Pop on cream, safe inside a circle crop. */
export function avatarCard({ mark }) {
  return page(800, 800, `
body{background:${C.cream}}
.mark{position:absolute;inset:0;display:grid;place-items:center}`, `<div class="mark">${copy(sized(mark, 520), 'av')}</div>`);
}

/** The brand on one page: nine panels on the night canvas, 1800 × 1200. */
export function brandBoard({ lockup, wordmark, construction, mono, inverse, favicon, launcherIcon, renders }) {
  const swatch = (name, hex, dark = false) => `<li style="background:${hex};color:${dark ? C.bg : C.ink}"><b>${name}</b><code>${hex}</code></li>`;
  const biomes = ['quarry', 'sea', 'garden', 'courtyard', 'forge', 'shrine'];
  const thumbs = biomes.map((name) => `<figure><img src="${renders[name].still}" width="120" height="120" alt=""><i style="background:${C[`b-${name}`]}"></i></figure>`).join('');
  const panel = (n, label, inner, style = '') => `<section style="${style}"><h3>${label}</h3>${inner}<span class="n">0${n}</span></section>`;
  const icons = [150, 96, 48].map((size, index) => `<div style="width:${size}px;height:${size}px">${copy(launcherIcon, `ic${index}`)}</div>`).join('');
  return `<!doctype html><meta charset="utf-8"><title>…</title><style>${BASE_CSS}
html,body{width:1800px;height:1200px;overflow:hidden;background:${C.bg}}
main{display:grid;grid-template-columns:repeat(3,1fr);grid-template-rows:repeat(3,1fr);gap:24px;padding:24px;height:100%}
section{position:relative;border-radius:28px;background:${C.panel};border:1px solid ${C.line};overflow:hidden;display:grid;place-items:center}
h3{position:absolute;left:20px;top:16px;font-size:14px;font-weight:600;color:inherit;z-index:2}
.n{position:absolute;right:20px;bottom:14px;font:12px ${TOKENS.type.mono};color:inherit;z-index:2}
.icons{display:flex;gap:36px;align-items:end}.icons svg{width:100%;height:100%}
.tagline{font-size:46px;font-weight:650;line-height:1.1;max-width:440px;letter-spacing:-0.03em;text-wrap:balance}
ul{list-style:none;padding:0}
.swatches{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;width:500px}
.swatches li{border-radius:12px;height:84px;padding:10px;display:flex;flex-direction:column;justify-content:flex-end;font-size:12px}
.swatches li b{font-weight:600}
.swatches code{font:11px ${TOKENS.type.mono};opacity:.8}
.biomebar{display:flex;gap:6px;width:500px;margin-top:8px}.biomebar i{flex:1;height:14px}
.type{display:grid;gap:18px;justify-items:start}
.type .sans{font-size:40px;font-weight:600;letter-spacing:-0.01em}
.type .sans span{font-weight:400;color:${C.muted}}
.type .mono{font:20px ${TOKENS.type.mono};color:${C.muted}}
.variants{display:flex;gap:28px;align-items:center}
.variants div{border-radius:26px;display:grid;place-items:center;width:150px;height:150px}
.hero{position:absolute;-webkit-mask-image:${FEATHER};mask-image:${FEATHER}}
.thumbs{display:grid;grid-template-columns:repeat(3,120px);gap:10px 44px;margin-top:26px}
.thumbs img{border-radius:4px}
.thumbs figure{display:grid;gap:4px}.thumbs i{height:4px}
</style><main>
${panel(1, 'Mark and wordmark', copy(sized(lockup, 470), 'b1'), `background:${C.cobalt}`)}
${panel(2, 'Construction', copy(sized(construction, 300), 'b2'), `background:${C.mist};color:${C.bg}`)}
${panel(3, 'App icon', `<div class="icons">${icons}</div>`, `background:${C['bg-2']}`)}
${panel(4, 'Tagline', `<p class="tagline">${TAGLINE}</p>`, `background:${C.cream};color:${C.cobalt}`)}
${panel(5, 'Colour', `<div><ul class="swatches">${swatch('Cobalt', C.cobalt)}${swatch('Cream', C.cream, true)}${swatch('Midnight', C.bg)}${swatch('Mist', C.mist, true)}${swatch('Gold', C.gold, true)}${swatch('Mint', C.mint, true)}${swatch('Panel', C['panel-2'])}${swatch('Muted', C.muted, true)}</ul><div class="biomebar">${biomes.map((name) => `<i style="background:${C[`b-${name}`]}"></i>`).join('')}</div></div>`)}
${panel(6, 'Type', `<div class="type">${copy(sized(wordmark, 400), 'b6')}<p class="sans">Aa Bb Cc <span>Aa Bb Cc</span></p><p class="mono">0123456789</p></div>`)}
${panel(7, 'Variants', `<div class="variants"><div style="background:${C.gold};color:${C.bg}">${copy(sized(mono, 110), 'b7m')}</div><div style="background:${C.cobalt}">${copy(sized(inverse, 110), 'b7i')}</div><div>${copy(sized(favicon, 64), 'b7f')}</div></div>`)}
${panel(8, 'Imagery', `<img class="hero" src="${renders.quarry.still}" width="640" height="640" style="left:-36px;top:-150px" alt="">`)}
${panel(9, 'Habitats', `<div class="thumbs">${thumbs}</div>`)}
</main>${READY}`;
}
