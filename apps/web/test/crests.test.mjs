import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { BITS, CREST_SIZE, KNOWN_CRESTS, MOODS, PATTERNS, bitSvg, crestOf, crestSvg, inkOn, luminance, settleLogos } from '../collector/crests.js';

// Every asset gets its own crest, the way a card set has its symbol: a small
// round badge, the ticker's initial on a disc in the asset's own colours. An
// asset with no colours on file gets its class colour, never a borrowed or
// invented mark. Smooth like the rest of the UI: no pixel art.

const fixtures = JSON.parse(await readFile(new URL('../../proxy/fixtures/assets.json', import.meta.url), 'utf8'));
const HEX = /^#[0-9a-f]{6}$/;
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

test('every known crest carries its brand colours', () => {
  for (const [id, crest] of Object.entries(KNOWN_CRESTS)) {
    for (const [mark, colour] of Object.entries(crest.palette)) assert.match(colour, HEX, `${id}.${mark}`);
    assert.ok(Object.keys(crest.palette).length >= 2, `${id} needs at least two colours`);
    assert.equal('rows' in crest, false, `${id} still carries a pixel grid`);
  }
});

test('no two assets share a design', () => {
  const seen = new Map();
  for (const [id, crest] of Object.entries(KNOWN_CRESTS)) {
    const key = `${crest.primary}/${crest.secondary}`;
    assert.ok(!seen.has(key), `${id} repeats ${seen.get(key)}`);
    seen.set(key, id);
  }
});

test('the five sample assets with a public logo get their brand colours', () => {
  for (const id of ['solana', 'usd-coin', 'bonk', 'nvidia-xstock', 'tether-gold']) {
    const asset = fixtures.find((entry) => entry.id === id);
    assert.equal(crestOf(asset).known, true, id);
  }
});

test('an asset with no colours on file gets a disc in its own colour, inside its class family', () => {
  const zerb = crestOf(fixtures.find((entry) => entry.id === 'zerb-new-token'));
  assert.equal(zerb.known, false);
  assert.equal(zerb.initial, 'Z');
  assert.deepEqual(zerb, crestOf({ id: 'zerb-new-token', symbol: 'ZERB', assetClass: 'onchain-token' }));
  const other = crestOf({ id: 'x', symbol: 'QQQ', assetClass: 'tokenized-stock' });
  assert.equal(other.initial, 'Q', 'the initial shows');
  assert.notEqual(zerb.primary, other.primary, 'two assets do not share a colour');
  // The class still decides the family, so a stablecoin cannot come out blue and a stock cannot come out gold.
  const hueOf = (hex) => {
    const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255);
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    if (max === min) return 0;
    const d = max - min;
    if (max === r) return ((g - b) / d + 6) % 6;
    return max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  };
  const stable = crestOf({ id: 'usd-coin-neighbour', assetClass: 'stablecoin' });
  const spread = Math.abs(((hueOf(stable.primary) - hueOf(zerb.primary) + 540) % 360) - 180);
  assert.ok(spread > 60 || hueOf(stable.primary) < 80, `a stablecoin stays in the warm family: ${stable.primary} vs ${zerb.primary}`);
  assert.equal(crestOf({ id: 'y', symbol: '', assetClass: 'coin' }).initial, '?');
  assert.equal(crestOf({ id: 'z', symbol: '$wif', assetClass: 'coin' }).initial, 'W', 'skips symbols to the first letter');
});

test('each crest stands out on the dark panels and its initial reads on its disc', () => {
  const assets = [...fixtures, { id: 'q', symbol: 'Q', assetClass: 'rwa' }];
  for (const asset of assets) {
    const crest = crestOf(asset);
    assert.match(crest.primary, HEX);
    assert.match(crest.secondary, HEX);
    assert.ok(contrast(crest.primary, '#111a26') >= 3, `${asset.id} primary ${crest.primary} too dark`);
    assert.ok(contrast(inkOn(crest.primary), crest.primary) >= 4, `${asset.id} initial hard to read on ${crest.primary}`);
  }
});

test('the badge is a smooth, decorative disc with the escaped initial', () => {
  const crest = { ...crestOf(fixtures.find((entry) => entry.id === 'solana')), logo: null };
  const svg = crestSvg(crest, { scale: 3 });
  assert.match(svg, /aria-hidden="true"/);
  assert.doesNotMatch(svg, /crispEdges/);
  assert.match(svg, new RegExp(`width="${CREST_SIZE * 3}"`));
  assert.match(svg, /<circle [^>]*fill="#9945ff"/);
  assert.match(svg, />S<\/text>/);
  assert.match(crestSvg({ ...crest, initial: '<' }), /&lt;<\/text>/);
});

// Personality: how a crest moves, the pattern behind it and the shape its
// confetti takes. Visual only: no slogan or copy is invented for any brand.

test('every known crest has its own personality from the known sets', () => {
  const signatures = new Set();
  for (const [id, crest] of Object.entries(KNOWN_CRESTS)) {
    assert.ok(MOODS.includes(crest.mood), `${id} mood ${crest.mood}`);
    assert.ok(PATTERNS.includes(crest.pattern), `${id} pattern ${crest.pattern}`);
    assert.ok(crest.bit in BITS, `${id} bit ${crest.bit}`);
    signatures.add(`${crest.mood}/${crest.pattern}/${crest.bit}`);
  }
  assert.equal(signatures.size, Object.keys(KNOWN_CRESTS).length, 'no two brands feel the same');
  const moods = new Set(Object.values(KNOWN_CRESTS).map((crest) => crest.mood));
  assert.equal(moods.size, Object.keys(KNOWN_CRESTS).length, 'each brand moves its own way');
});

test('an asset with no colours on file gets a quiet, neutral personality', () => {
  const zerb = crestOf({ id: 'zerb-new-token', symbol: 'ZERB', assetClass: 'onchain-token' });
  assert.equal(zerb.mood, 'steady');
  assert.equal(zerb.pattern, 'dots');
  assert.equal(zerb.bit, 'square');
});

test('confetti bits are small smooth shapes in one colour', () => {
  for (const [name, [width, height, body]] of Object.entries(BITS)) {
    assert.ok(width <= 10 && height <= 7, name);
    const svg = bitSvg(name, '#f8a21c', 2);
    assert.match(svg, /fill="#f8a21c"/);
    assert.match(svg, new RegExp(`viewBox="0 0 ${width} ${height}"`));
    assert.match(body, /<(rect|circle|path) /);
    assert.doesNotMatch(svg, /crispEdges/);
  }
});

// The badge shows the token's own logo, clipped round, over its initial: when
// the logo cannot load (offline, or a token with none), the initial shows.
test('the badge draws the token logo over its initial, clipped round', () => {
  const asset = fixtures.find((entry) => entry.id === 'bonk');
  assert.match(asset.image, /^https:\/\/coin-images\.coingecko\.com\//, 'the sample carries its CoinGecko logo');
  const crest = crestOf(asset);
  assert.equal(crest.logo, asset.image);
  const svg = crestSvg(crest, { scale: 2 });
  const clip = svg.match(/<clipPath id="([^"]+)"/)[1];
  assert.match(svg, new RegExp(`<image [^>]*href="${crest.logo.replace(/[.?]/g, '\\$&')}"[^>]*clip-path="url\\(#${clip}\\)"`));
  assert.ok(svg.indexOf('</text>') < svg.indexOf('<image'), 'the initial is under the logo');
  assert.notEqual(crestSvg(crest).match(/<clipPath id="([^"]+)"/)[1], clip, 'each badge has its own clip id');
  assert.match(svg, /<circle [^>]*fill="#f4f6f8"/, 'a light disc under the logo');
  assert.match(svg, /fill="#0b1020">B<\/text>/, 'dark initial on the light disc');
});

test('no logo, no image: a token without one keeps its initial only', () => {
  for (const asset of [fixtures.find((entry) => entry.id === 'zerb-new-token'), { id: 'x', symbol: 'X', image: 'http://plain.example/x.png' }]) {
    const svg = crestSvg(crestOf(asset));
    assert.doesNotMatch(svg, /<image/);
    assert.match(svg, /<\/text><\/svg>$/);
  }
});

test('every sample with a CoinGecko listing carries its logo', () => {
  for (const asset of fixtures) {
    if (asset.id === 'zerb-new-token') continue;
    assert.match(asset.image ?? '', /^https:\/\/coin-images\.coingecko\.com\/coins\/images\/\d+\//, asset.id);
  }
});


// Owner, 2026-12-10, on the Solana card: the initial showed through the logo.
// Solana's logo is three bars on a clear ground, so whatever sits under it shows.
// The initial is only for a logo that has not loaded: once it has, it goes.
test('the initial hides once the logo has loaded, and stays when it fails', async () => {
  const svg = crestSvg(crestOf(fixtures.find((entry) => entry.id === 'solana')));
  assert.match(svg, /<text class="crest-initial"/);
  assert.match(svg, /<image class="crest-logo"/);

  const badge = (href) => {
    const classes = new Set(['crest']);
    return { classes, image: { ownerSVGElement: { classList: { add: (value) => classes.add(value) } }, getAttribute: () => href } };
  };
  const [good, bad] = [badge('https://logo.example/ok.png'), badge('https://logo.example/gone.png')];
  const root = { querySelectorAll: (selector) => (selector === 'image.crest-logo' ? [good.image, bad.image] : []) };
  const asked = [];
  const load = (href) => { asked.push(href); return href.endsWith('ok.png') ? Promise.resolve() : Promise.reject(new Error('404')); };
  settleLogos(root, load);
  settleLogos(root, load);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(asked, ['https://logo.example/ok.png', 'https://logo.example/gone.png'], 'each logo is checked once');
  assert.ok(good.classes.has('logo-ready') && !good.classes.has('logo-failed'));
  assert.ok(!bad.classes.has('logo-ready'), 'a logo that fails leaves the initial');
  assert.ok(bad.classes.has('logo-failed'), 'and is hidden, so no broken-picture glyph covers it');
});

test('a logo drawn without its own disc sits inset on its brand ground', () => {
  const crest = crestOf(fixtures.find((entry) => entry.id === 'solana'));
  const svg = crestSvg(crest);
  assert.match(svg, /<circle cx="22" cy="22" r="20.5" fill="#000000"\/>/, 'Solana sits on black, as its own app icon does');
  const width = Number(svg.match(/<image [^>]*width="([\d.]+)"/)[1]);
  assert.ok(width < 34, `the bars stay clear of the rim (width ${width})`);
  const bonk = crestSvg(crestOf(fixtures.find((entry) => entry.id === 'bonk')));
  assert.match(bonk, /<image [^>]*width="41"/, 'a logo that is already a disc fills the badge');
});

// Not every brand mark is round (owner, 2026-12-10). The badge is a shape, and a
// logo is fitted inside it: cropping a square tile to a circle cuts its corners,
// and cropping a wide wordmark loses its ends.
test('a brand whose mark is square gets a squircle badge, and its tile fills it', () => {
  const asset = fixtures.find((entry) => entry.id === 'nvidia-xstock');
  const crest = crestOf(asset);
  assert.equal(crest.badge, 'squircle');
  const svg = crestSvg(crest, { scale: 2 });
  assert.match(svg, /<rect [^>]*width="41" height="41" rx="13.5"[^>]*fill="#f4f6f8"/, 'a rounded square ground, not a disc');
  assert.match(svg, /<clipPath id="[^"]+"><rect [^>]*rx="13.5"\/><\/clipPath>/, 'the logo is cut with the same shape');
  assert.match(svg, /preserveAspectRatio="xMidYMid slice"/, 'the tile fills the badge: its square corners are the badge');
});

test('every other brand keeps the disc, and unknown shapes fall back to it', () => {
  const disc = crestSvg({ ...crestOf(fixtures.find((entry) => entry.id === 'bonk')), logo: null });
  assert.match(disc, /<circle cx="22" cy="22" r="20.5"/);
  assert.doesNotMatch(disc, /rx="13.5"/);
});

// A mark whose silhouette is the badge's fills it (no ground left showing). A mark
// with its own silhouette is contained, because slicing a pentagon to a disc cuts
// its point off. Evidence: the five logos measured on 2026-12-10 - USDC and Bonk
// are round and full-bleed, NVIDIA is a square tile, Solana's bars are inset on
// transparency, Tether Gold is a pentagon on a 250 x 203 clear ground.
test('a round, full-bleed mark fills its badge; a shaped one is contained', () => {
  const svg = (id) => crestSvg(crestOf(fixtures.find((entry) => entry.id === id)), { scale: 2 });
  for (const id of ['bonk', 'usd-coin', 'nvidia-xstock']) {
    assert.match(svg(id), /preserveAspectRatio="xMidYMid slice"/, `${id} fills its badge`);
  }
  for (const id of ['solana', 'tether-gold']) {
    assert.match(svg(id), /preserveAspectRatio="xMidYMid meet"/, `${id} is contained, not cut`);
  }
  assert.match(svg('tether-gold'), /<image [^>]*width="38\.5[0-9]*"/, 'the pentagon sits inside the disc, inset');
});

test('an unknown badge shape is not let through', () => {
  const crest = { ...crestOf(fixtures.find((entry) => entry.id === 'bonk')), badge: 'hexagon', logo: null };
  assert.match(crestSvg(crest), /<circle cx="22" cy="22" r="20.5"/);
});
