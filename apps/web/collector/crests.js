/**
 * Asset crests: a small badge per asset, the way a card set has its symbol: the
 * token's own logo (CoinGecko's image, `asset.image`) clipped to the badge, over
 * the ticker's initial on a ground in the asset's own colours, so the initial
 * shows whenever the logo cannot load. An asset with no colours on file (a fresh launch, anything live data
 * brings that is not listed here) gets its asset-class colour. Smooth, like
 * the rest of the UI: no pixel art (owner, 2026-12-10).
 *
 * Not every brand mark is round (owner, 2026-12-10), so the badge is a shape, not
 * a circle: `disc` by default, `squircle` for a mark drawn on a square tile (NVIDIA's
 * green eye). The shape decides how the logo sits. A mark whose own silhouette is
 * the badge's (USDC's disc, Bonk's coin) fills it, so no ground shows; a mark that
 * is its own shape (Tether Gold's pentagon, Solana's bars) is contained instead
 * (`fit: 'contain'` or `logoInset`), because slicing a pentagon to a disc cuts its
 * point off. Fitting never crops a mark.
 *
 * `palette` holds the brand's colours; `primary` and `secondary` tint the
 * screens around it and the badge itself.
 *
 * Personality is visual only, never copy: `mood` is how the crest moves,
 * `pattern` the texture behind it, `bit` the shape of its confetti.
 *
 * `costume` dresses the 3D pet (apps/web/habitat/costume.js): `kind` is the
 * brand's mark on the species body, `body`, `trim` and `dark` its colours and
 * `shade` how the body is painted (flat, a bottom-to-top gradient, a bright top).
 */
import { escapeHtml } from './type.js';

/** Badge size in units of `scale`, kept from the old grid so layouts hold. */
export const CREST_SIZE = 11;

/** Moves: a meme dog bounces, a fast chain dashes, a stablecoin breathes evenly, a chip boots, gold gleams. */
export const MOODS = Object.freeze(['bounce', 'dash', 'steady', 'boot', 'gleam']);
/** Textures behind a crest; the tiles live in collector.css as --pat-<name>. */
export const PATTERNS = Object.freeze(['stripes', 'paws', 'rings', 'grid', 'facets', 'dots']);

/** Confetti shapes, thrown when a pack holding this parent opens: [width, height, SVG body]. */
export const BITS = Object.freeze({
  bar: [10, 4, '<rect x="0.5" y="0.5" width="9" height="3" rx="1.5" transform="skewX(-20) translate(0.7 0)"/>'],
  bone: [10, 5, '<circle cx="1.8" cy="1.5" r="1.4"/><circle cx="1.8" cy="3.5" r="1.4"/><circle cx="8.2" cy="1.5" r="1.4"/><circle cx="8.2" cy="3.5" r="1.4"/><rect x="1.8" y="1.4" width="6.4" height="2.2" rx="1"/>'],
  coin: [6, 6, '<circle cx="3" cy="3" r="2.8"/>'],
  chip: [7, 7, '<rect x="0.6" y="0.6" width="5.8" height="5.8" rx="1.4"/>'],
  ingot: [8, 4, '<path d="M1.6 0.4h4.8l1.4 3.2H0.2z"/>'],
  square: [5, 5, '<rect x="0.3" y="0.3" width="4.4" height="4.4" rx="1.2"/>'],
});

export const KNOWN_CRESTS = Object.freeze({
  // Solana: purple disc, green ring; confetti as leaning bars.
  solana: {
    palette: { a: '#19fb9b', b: '#43b4ca', c: '#9945ff' },
    primary: '#9945ff',
    secondary: '#19fb9b',
    mood: 'dash',
    pattern: 'stripes',
    bit: 'bar',
    costume: { kind: 'bars', body: '#9945ff', trim: '#19fb9b', dark: '#43b4ca', shade: 'gradient' },
    // The logo is the bars alone on a clear ground: set inset on black, like Solana's own icon.
    logoGround: '#000000',
    logoInset: 0.24,
  },
  // USD Coin: blue disc, white ring; confetti as coins.
  'usd-coin': {
    palette: { a: '#2775ca', b: '#8dbcf0', w: '#ffffff' },
    primary: '#3f8ae0',
    secondary: '#ffffff',
    mood: 'steady',
    pattern: 'rings',
    bit: 'coin',
    costume: { kind: 'arcs', body: '#2775ca', trim: '#ffffff', dark: '#163f73', shade: 'flat' },
  },
  // Bonk: orange disc, cream ring; confetti as bones.
  bonk: {
    palette: { a: '#f8a21c', b: '#ffe0a3', k: '#3a1f0a' },
    primary: '#f8a21c',
    secondary: '#ffe0a3',
    mood: 'bounce',
    pattern: 'paws',
    bit: 'bone',
    costume: { kind: 'shiba', body: '#f8a21c', trim: '#ffe0a3', dark: '#3a1f0a', shade: 'flat' },
  },
  // NVIDIA xStock: green disc, white ring; confetti as chips.
  'nvidia-xstock': {
    palette: { g: '#76b900', d: '#2e5a12', w: '#f4f4f4' },
    primary: '#76b900',
    secondary: '#f4f4f4',
    // NVIDIA's mark is the green eye on a square tile: a disc cuts its corners.
    badge: 'squircle',
    mood: 'boot',
    pattern: 'grid',
    bit: 'chip',
    costume: { kind: 'chip', body: '#76b900', trim: '#f4f4f4', dark: '#24321c', shade: 'flat' },
  },
  // Tether Gold: gold disc, pale ring; confetti as ingots. The mark is a pentagon
  // on a clear ground, 250 by 203, so it is contained, never sliced to a disc.
  'tether-gold': {
    palette: { a: '#e0b040', b: '#fff1b0', d: '#9a6a12' },
    primary: '#e0b040',
    secondary: '#fff1b0',
    mood: 'gleam',
    pattern: 'facets',
    bit: 'ingot',
    fit: 'contain',
    logoInset: 0.06,
    costume: { kind: 'ingot', body: '#e0b040', trim: '#fff1b0', dark: '#9a6a12', shade: 'top' },
  },
});

/**
 * Class hues, the same families as the biome tones in collector.css. The class
 * picks the family; the asset's own id picks the colour inside it. Before this,
 * every asset without an authored crest wore its class colour outright, which
 * meant the whole imported catalogue shared four colours between sixty tokens.
 */
const CLASS_HUE = Object.freeze({
  coin: 168,
  'onchain-token': 168,
  stablecoin: 42,
  'tokenized-stock': 258,
  commodity: 28,
  rwa: 330,
});

// The two marks with no authored sheet behind them (SHEET_OF_KIND in
// apps/lab/pet-character.js knows only shiba, bars and arcs). A generated pet
// therefore wears a shape that cannot pass for a brand's.
const OPEN_KINDS = Object.freeze(['chip', 'ingot']);

/** FNV-1a: the same asset is painted the same way on every device, and on rebuild. */
function hashOf(text) {
  let hash = 2166136261;
  for (let at = 0; at < text.length; at += 1) {
    hash ^= text.charCodeAt(at);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

const clamp = (value) => Math.max(0, Math.min(255, Math.round(value)));
const hexOf = (rgb) => `#${rgb.map((value) => clamp(value).toString(16).padStart(2, '0')).join('')}`;
const channelOf = (hex, at) => parseInt(hex.slice(at, at + 2), 16);

/** A colour moved toward white (share > 0) or toward black (share < 0). */
function toward(hex, share) {
  const mix = (at) => (share >= 0 ? channelOf(hex, at) + (255 - channelOf(hex, at)) * share : channelOf(hex, at) * (1 + share));
  return hexOf([mix(1), mix(3), mix(5)]);
}

/** h in degrees, s and l as 0..1, which is how the animals are tuned everywhere else. */
function hsl(hue, saturation, lightness) {
  const c = (1 - Math.abs(2 * lightness - 1)) * saturation;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = lightness - c / 2;
  const [r, g, b] = hue < 60 ? [c, x, 0] : hue < 120 ? [x, c, 0] : hue < 180 ? [0, c, x] : hue < 240 ? [0, x, c] : hue < 300 ? [x, 0, c] : [c, 0, x];
  return hexOf([(r + m) * 255, (g + m) * 255, (b + m) * 255]);
}

const PAINT = /^#[0-9a-f]{6}$/i;
/** The panel the crest sits on; a paint that cannot be seen against it is no use. */
const PANEL = '#111a26';

const isPaint = (hex) => typeof hex === 'string' && PAINT.test(hex);

/** Contrast ratio of two colours, the same one the crest tests hold the UI to. */
function contrastAgainst(hex, panel) {
  const [high, low] = [luminance(hex), luminance(panel)].sort((left, right) => right - left);
  return (high + 0.05) / (low + 0.05);
}

/** hex to [hue in degrees, saturation, lightness]. */
function hslOf(hex) {
  const [r, g, b] = [1, 3, 5].map((at) => channelOf(hex, at) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const light = (max + min) / 2;
  if (max === min) return [0, 0, light];
  const delta = max - min;
  const saturation = light > 0.5 ? delta / (2 - max - min) : delta / (max + min);
  const hue = max === r ? ((g - b) / delta + (g < b ? 6 : 0)) * 60 : max === g ? ((b - r) / delta + 2) * 60 : ((r - g) / delta + 4) * 60;
  return [hue, saturation, light];
}

/**
 * A brand colour is not chosen to be legible on our panel, so a dark one is lifted
 * along its own hue until it is: the paint stays recognisably the brand's, it just
 * cannot disappear into the background.
 */
function readable(hex) {
  if (!isPaint(hex)) return null;
  let [hue, saturation, light] = hslOf(hex);
  let paint = hex;
  for (let guard = 0; guard < 14 && contrastAgainst(paint, PANEL) < 3.1; guard += 1) {
    light = Math.min(0.88, light + 0.035);
    paint = hsl(hue, saturation, light);
  }
  return paint;
}

/**
 * The paints for an asset nobody authored. Two sources, in order of how much they
 * say about the brand: the colours read from its logo at import time (`palette`, in
 * `scripts/lib/logo-palette.mjs`), then a hue inside its class's family derived from
 * its id. Either way the mark is one of the two open kinds, so a generated pet can
 * never pass for an authored one.
 */
export function generatedCostume(asset) {
  const hash = hashOf(String(asset?.id ?? asset?.symbol ?? ''));
  const kind = OPEN_KINDS[(hash >>> 12) % OPEN_KINDS.length];
  const shade = ['flat', 'gradient', 'top'][(hash >>> 4) % 3];
  const sampled = (Array.isArray(asset?.palette) ? asset.palette : []).map(readable).filter(Boolean);
  if (sampled.length) {
    const body = sampled[0];
    return { kind, body, trim: sampled[1] ?? toward(body, 0.7), dark: toward(body, -0.58), shade, from: 'logo' };
  }
  const hue = ((CLASS_HUE[asset?.assetClass] ?? CLASS_HUE.coin) + (hash % 121) - 60 + 360) % 360;
  const body = hsl(hue, 0.52 + ((hash >>> 9) % 18) / 100, 0.52 + ((hash >>> 17) % 9) / 100);
  return { kind, body, trim: toward(body, 0.7), dark: toward(body, -0.58), shade, from: 'id' };
}

function initialCrest(asset) {
  const costume = generatedCostume(asset);
  return {
    palette: { a: costume.body, b: costume.trim, k: costume.dark },
    primary: costume.body,
    secondary: costume.trim,
    mood: 'steady',
    pattern: 'dots',
    bit: 'square',
    costume,
  };
}

/** The first letter or digit of a ticker, for the badge; '?' when there is none. */
export const initialOf = (asset) => Array.from(String(asset?.symbol ?? asset?.name ?? '').toUpperCase()).find((char) => /[A-Z0-9]/.test(char)) ?? '?';

/** The crest for an asset: its brand colours if known, its class colour otherwise. */
export function crestOf(asset) {
  const known = KNOWN_CRESTS[asset?.id];
  const logo = typeof asset?.image === 'string' && asset.image.startsWith('https://') ? asset.image : null;
  return { known: Boolean(known), ...(known ?? initialCrest(asset)), initial: initialOf(asset), logo };
}

/**
 * What the 3D pet wears. One crest: its costume, or null when it has none (the
 * pet keeps its plain species body in its own hue). Two crests, an offspring:
 * the marks of both parents and the colours of one, picked by the genome's
 * first digit, so the same child is always dressed the same way. Each mark
 * keeps its own brand's colours. The other parent's mark comes first: it gives
 * the one moving part, so both parents show.
 */
export function petCostume(crests, genome = '0') {
  const dressed = crests.filter((crest) => crest?.costume);
  if (!dressed.length) return null;
  const pick = dressed.length > 1 ? dressed[(parseInt(String(genome)[0], 16) || 0) % 2] : dressed[0];
  const { kind, ...colours } = pick.costume;
  const markOf = ({ costume }) => ({ kind: costume.kind, body: costume.body, trim: costume.trim, dark: costume.dark });
  const marks = [...dressed.filter((crest) => crest !== pick), pick].map(markOf).filter((mark, index, all) => all.findIndex((other) => other.kind === mark.kind) === index);
  return { marks, ...colours, mood: pick.mood };
}

/** Halfway between two #rrggbb colours: an offspring's sky between its parents'. */
export function blendHex(a, b) {
  const channel = (hex, i) => parseInt(hex.slice(i, i + 2), 16);
  return `#${[1, 3, 5].map((i) => Math.round((channel(a, i) + channel(b, i)) / 2).toString(16).padStart(2, '0')).join('')}`;
}

/** Relative luminance of #rrggbb, for picking ink that reads on it. */
export function luminance(hex) {
  const linear = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

/** White or near-black, whichever reads better on a colour (WCAG contrast). */
export function inkOn(hex) {
  const light = luminance(hex);
  return 1.05 / (light + 0.05) >= (light + 0.05) / 0.055 ? '#ffffff' : '#0b1020';
}

const BADGE_FONT = "ui-rounded, 'SF Pro Rounded', 'Nunito', 'Varela Round', system-ui, sans-serif";

/** Badge shapes are drawn in the 44-unit crest box; unknown shapes fall back to a disc. */
export const BADGES = Object.freeze(['disc', 'squircle']);

/** The badge's own outline and its ring, for a shape. */
function badgeMarkup(shape, fill, ring) {
  if (shape === 'squircle') {
    return `<rect x="1.5" y="1.5" width="41" height="41" rx="13.5" fill="${fill}"/>`
      + `<rect x="5" y="5" width="34" height="34" rx="10.5" fill="none" stroke="${ring}" stroke-opacity="0.6" stroke-width="2.2"/>`;
  }
  return `<circle cx="22" cy="22" r="20.5" fill="${fill}"/>`
    + `<circle cx="22" cy="22" r="16.5" fill="none" stroke="${ring}" stroke-opacity="0.6" stroke-width="2.2"/>`;
}

/** The clip path a logo is cut with: the same shape as the badge it sits on. */
function clipMarkup(shape) {
  return shape === 'squircle' ? '<rect x="1.5" y="1.5" width="41" height="41" rx="13.5"/>' : '<circle cx="22" cy="22" r="20.5"/>';
}

/** The crest as a smooth badge: a disc in the brand colour, a ring, the initial. Decorative: a name is always beside it. */
let clipCount = 0;
const LOGO_DISC = '#f4f6f8';

export function crestSvg(crest, { scale = 2, className = '' } = {}) {
  const size = CREST_SIZE * scale;
  // With a logo the disc is light, as most token logos are drawn for one, and
  // the initial under it dark: it still reads if the logo fails to load.
  // A logo drawn without a disc of its own (Solana's bars) sits inset on its brand ground.
  const clip = `crest-clip-${(clipCount += 1)}`;
  const shape = BADGES.includes(crest.badge) ? crest.badge : 'disc';
  // A mark that carries its own silhouette is fitted inside the badge; one drawn
  // to the edge of its frame fills it.
  const contained = crest.fit === 'contain' || Number(crest.logoInset) > 0;
  const ground = crest.logoGround ?? LOGO_DISC;
  const side = Math.round(41 * (1 - (crest.logoInset ?? 0)) * 10) / 10;
  const at = Math.round((22 - side / 2) * 100) / 100;
  const logo = crest.logo
    ? `<clipPath id="${clip}">${clipMarkup(shape)}</clipPath>`
      + `<image class="crest-logo" href="${escapeHtml(crest.logo)}" x="${at}" y="${at}" width="${side}" height="${side}" preserveAspectRatio="xMidYMid ${contained ? 'meet' : 'slice'}" clip-path="url(#${clip})"/>`
    : '';
  const disc = escapeHtml(crest.logo ? ground : crest.primary);
  const ring = escapeHtml(crest.logo ? crest.primary : crest.secondary);
  const ink = inkOn(crest.logo ? ground : crest.primary);
  return `<svg class="crest ${className}" aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 44 44">`
    + badgeMarkup(shape, disc, ring)
    + `<text class="crest-initial" x="22" y="22" dy="0.36em" text-anchor="middle" font-family="${BADGE_FONT}" font-weight="800" font-size="19" fill="${ink}">${escapeHtml(crest.initial ?? '?')}</text>${logo}</svg>`;
}

/**
 * Hide a badge's initial once its logo has loaded (CSS: .logo-ready .crest-initial).
 * The initial is the stand-in for a logo that is missing or offline; under a
 * logo with a clear ground (Solana's bars) it would show through. A logo that
 * fails is hidden (.logo-failed), so no broken-picture glyph covers it. Each
 * logo is settled once; load(href) resolves when the picture can be drawn.
 */
const settled = new WeakSet();
export function settleLogos(root, load) {
  for (const image of root.querySelectorAll('image.crest-logo')) {
    if (settled.has(image)) continue;
    settled.add(image);
    const badge = image.ownerSVGElement;
    load(image.getAttribute('href')).then(() => badge?.classList.add('logo-ready'), () => badge?.classList.add('logo-failed'));
  }
}

/**
 * Settle every badge on the page, now and whenever more are drawn. An SVG
 * picture's load event cannot be relied on (a cached one may fire before the
 * badge is in the page), so each logo is loaded once more on its own, from cache.
 */
export function revealLogos(doc) {
  // onload, not decode(): decode waits for painting, which a hidden page never does.
  const load = (href) => new Promise((resolve, reject) => {
    const picture = new Image();
    picture.onload = resolve;
    picture.onerror = reject;
    picture.src = href;
  });
  settleLogos(doc, load);
  new MutationObserver(() => settleLogos(doc, load)).observe(doc.body, { childList: true, subtree: true });
}

/** One confetti bit as a smooth SVG in a single colour. */
export function bitSvg(name, colour, scale = 2) {
  const [width, height, body] = BITS[name] ?? BITS.square;
  return `<svg aria-hidden="true" width="${width * scale * 0.6}" height="${height * scale * 0.6}" viewBox="0 0 ${width} ${height}" fill="${escapeHtml(colour)}">${body}</svg>`;
}
