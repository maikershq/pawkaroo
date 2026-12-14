import { sha256Hex } from '../vendor/core/sha256.js';
import { IDENTITY_PROFILES } from './asset-identity-profiles.js';
import { addIdentityTraits } from './identity-traits.js';

export const DISCOVERY_DESIGN_VERSION = 5;

const FALLBACK_SPECIES = [
  'duck', 'cat', 'rabbit', 'dragon', 'axolotl', 'owl', 'fish', 'coin',
  'ghost', 'slime', 'turtle', 'hamster', 'frog', 'fox', 'cloud', 'mushroom',
  'plant', 'otter', 'snail', 'firefly', 'raccoon', 'dinosaur', 'bird', 'corgi',
];
const FALLBACK_MOTIFS = [
  'leaf', 'star', 'moon', 'flower', 'bow', 'bolt', 'flame', 'heart', 'antenna',
  'wings', 'gem', 'ribbon', 'bell', 'halo', 'wave', 'sun', 'chain', 'diamond',
];
const NAME_ALIASES = new Map(Object.entries({
  quack: 'duck', ducky: 'duck', duckling: 'duck', kitten: 'cat', kitty: 'cat',
  meow: 'cat', shiba: 'dog', doge: 'dog', pup: 'dog', puppy: 'dog', bunny: 'rabbit',
  dino: 'dinosaur', froglet: 'frog', froggy: 'frog', sealion: 'seal', fungi: 'mushroom',
}));
const NAME_SPECIES = new Set([...FALLBACK_SPECIES, 'dog', 'bear', 'whale', 'shark', 'seal',
  'penguin', 'octopus', 'jellyfish', 'robot', 'mouse', 'parrot', 'unicorn', 'monkey']);

const safeName = (value) => typeof value === 'string' && value.length <= 64 && !/[\p{Cc}\p{Bidi_Control}<>]/u.test(value)
  ? value.trim().replace(/\s+/gu, ' ') : '';
const hexColor = (value) => typeof value === 'string' && /^#[\da-f]{6}$/i.test(value);

function documentedConcept(name) {
  const words = name.toLowerCase().match(/[a-z][a-z0-9]*/g) ?? [];
  if (words.includes('clippy') || /\bpaper[ -]?clip\b/i.test(name)) return { species: 'robot', motif: 'paperclip' };
  const species = words.map((word) => NAME_ALIASES.get(word) ?? word).find((word) => NAME_SPECIES.has(word));
  if (species) return { species, motif: words.find((word) => FALLBACK_MOTIFS.includes(word)) };
  return null;
}

function rgbHex(rgb) {
  return '#' + rgb.map((value) => Math.round(value).toString(16).padStart(2, '0')).join('').toUpperCase();
}

function tint(hue, percentage) {
  const channels = [0, 4, 2].map((offset) => {
    const channel = (offset + hue / 60) % 6;
    return 255 * (percentage - 0.35 * Math.max(0, Math.min(channel, 4 - channel, 1)));
  });
  return rgbHex(channels);
}

function mix(a, b, ratio) {
  const channels = [1, 3, 5].map((from) => parseInt(a.slice(from, from + 2), 16) * (1 - ratio)
    + parseInt(b.slice(from, from + 2), 16) * ratio);
  return rgbHex(channels);
}

export function resolveIdentityDesign(mint, seed, identity) {
  const digest = sha256Hex(`resident-design:${mint}:${seed >>> 0}`);
  const byte = (index) => parseInt(digest.slice(index * 2, index * 2 + 2), 16);
  const profile = Object.hasOwn(IDENTITY_PROFILES, mint) ? IDENTITY_PROFILES[mint] : null;
  const verifiedName = identity?.mint === mint && identity.verified === true ? safeName(identity.name) : '';
  const concept = !profile && verifiedName ? documentedConcept(verifiedName) : null;
  const hue = (byte(4) * 256 + byte(5)) % 360;
  const motif = profile?.motif ?? concept?.motif ?? FALLBACK_MOTIFS[byte(1) % FALLBACK_MOTIFS.length];
  const color = hexColor(profile?.color) ? profile.color : tint(hue, 0.88);
  const accent = hexColor(profile?.accent) ? profile.accent : tint((hue + 145 + byte(6) % 100) % 360, 0.96);
  const palette = {
    body: color,
    belly: mix(color, '#FFF5E4', 0.77),
    detail: mix(color, '#2B2746', 0.39),
    accent,
    ink: mix(color, '#17142A', 0.89),
  };
  const source = profile ? 'curated' : concept ? 'verified-metadata' : 'mint-derived';
  return {
    byte,
    palette,
    visualIdentity: {
      mint,
      source,
      name: safeName(profile?.name) || verifiedName || null,
      species: profile?.species ?? concept?.species ?? FALLBACK_SPECIES[byte(0) % FALLBACK_SPECIES.length],
      motif,
      secondary: profile?.secondary ?? FALLBACK_MOTIFS[(byte(2) + 1 + FALLBACK_MOTIFS.indexOf(motif)) % FALLBACK_MOTIFS.length],
      cue: profile?.cue ?? (concept ? `Interprets the verified token name ${verifiedName}.` : 'Shape and colors are derived from the exact mint address.'),
      evidence: profile?.source ?? (concept ? 'Exact mint metadata' : null),
    },
  };
}

const blob = (name, role, group, at, scale, paint, extra = {}) => ({
  name, role, group, kind: 'blob', at, scale, paint, ...extra,
});
const tube = (name, role, group, points, radius, paint, extra = {}) => ({
  name, role, group, kind: 'tube', points, radius, paint, ...extra,
});

const star = [[0, 1], [.28, .34], [.94, .3], [.42, -.14], [.58, -.84], [0, -.49],
  [-.58, -.84], [-.42, -.14], [-.94, .3], [-.28, .34], [0, 1]];
const diamond = [[0, 1], [.82, 0], [0, -1], [-.82, 0], [0, 1]];
const box = [[-.78, -.57], [.78, -.57], [.78, .57], [-.78, .57], [-.78, -.57]];
const ring = [[0, 1], [.7, .7], [1, 0], [.7, -.7], [0, -1], [-.7, -.7], [-1, 0], [-.7, .7], [0, 1]];
const leaf = [[-.76, -.72], [-.71, .06], [0, .85], [.83, .91], [.61, .19], [.05, -.6], [-.76, -.72]];
const bow = [[0, 0], [-.88, .66], [-.88, -.62], [0, 0], [.88, .66], [.88, -.62], [0, 0]];
const bolt = [[.38, .98], [-.56, .11], [.01, .11], [-.39, -.96], [.67, .20], [.11, .20], [.38, .98]];
const check = [[-.85, -.06], [-.23, -.64], [.86, .65]];
const wave = [[-.98, -.25], [-.57, -.25], [-.23, .79], [.32, .91], [.69, .35], [.21, .22], [.54, -.37], [.98, -.24]];
const heart = [[0, -.82], [-.83, .03], [-.82, .67], [-.39, .87], [0, .46], [.39, .87], [.82, .67], [.83, .03], [0, -.82]];
const shield = [[-.82, .74], [0, .97], [.82, .74], [.72, -.27], [0, -.94], [-.72, -.27], [-.82, .74]];
const crown = [[-.9, -.67], [-1, .52], [-.5, .15], [0, .99], [.5, .15], [1, .52], [.9, -.67], [-.9, -.67]];
const glasses = [[0, .1], [-.16, .43], [-.92, .43], [-.95, -.33], [-.48, -.51], [-.15, -.3], [0, .1],
  [.16, .43], [.92, .43], [.95, -.33], [.48, -.51], [.15, -.3], [0, .1]];
const slopedClip = [[-.34, -.62], [.53, .51], [.43, .83], [.14, .87], [-.62, .05], [-.79, -.35],
  [-.68, -.75], [-.39, -.89], [-.08, -.8], [.74, .11], [.73, .36], [.51, .43], [-.17, -.28]];
const bonkFan = [
  { dot: [-.76, -.72], stroke: [[-.76, -.25], [-.83, .82]] },
  { dot: [-.13, -.88], stroke: [[-.10, -.26], [.38, .92]] },
  { dot: [.73, -.75], stroke: [[.75, -.18], [1.45, .50]] },
];

// Each polyline becomes a raised stroke, so the mark reads in motion and in three-quarter views.
const GLYPHS = {
  arcade: [box, [[-.55, .28], [.25, .28], [.25, -.19], [-.55, -.19], [-.55, .28]], [[.54, -.18], [.54, .12]]],
  arrow: [check.map(([x, y]) => [x, y * .65]), [[.29, .73], [.85, .42], [.58, -.12]]],
  badge: [shield, check],
  bandage: [box, [[-.26, -.4], [-.26, .4]], [[.26, -.4], [.26, .4]]],
  bell: [[[0, .85], [.51, .54], [.56, -.20], [.78, -.55], [-.78, -.55], [-.56, -.20], [-.51, .54], [0, .85]], [[-.2, -.82], [.2, -.82]]],
  bolt: [bolt], bow: [bow],
  butter: [box, [[-.78, .57], [-.46, .84], [.97, .84], [.97, -.3], [.78, -.57]]],
  button: [ring, [[-.31, -.21], [0, -.21]], [[-.31, .21], [0, .21]]],
  cape: [shield, [[-.82, .74], [-.31, -.58]], [[.82, .74], [.31, -.58]]],
  cassette: [box, [[-.44, .12], [-.42, -.12], [.42, -.12], [.44, .12], [-.44, .12]]],
  chain: [ring.map(([x, y]) => [x * .52 - .38, y * .53 + .24]), ring.map(([x, y]) => [x * .52 + .38, y * .53 - .24])],
  chili: [[[.58, .63], [.77, .12], [.49, -.48], [-.18, -.8], [-.85, -.71], [-.42, -.42], [0, -.02], [.29, .68], [.58, .63]],
    [[.52, .66], [.57, .92], [.78, 1]]],
  circuit: [[[-.83, -.56], [-.12, -.56], [-.12, .66], [.83, .66]], [[-.14, .04], [.54, .04]]],
  cloud: [[[-.83, -.44], [-.99, -.03], [-.64, .37], [-.35, .29], [0, .73], [.39, .67], [.62, .29],
    [.95, .18], [.94, -.26], [.65, -.46], [-.83, -.44]]],
  checkmark: [check], code: [[[-.4, .58], [-.97, 0], [-.4, -.58]], [[.4, .58], [.97, 0], [.4, -.58]], [[.23, .92], [-.23, -.92]]],
  'cracked-coin': [ring, [[.29, .96], [-.16, .31], [.28, .02], [-.35, -.81]]],
  crack: [[[.3, .92], [-.29, .19], [.25, -.12], [-.55, -.85]]],
  cross: [[[-.25, .94], [.25, .94], [.25, .24], [.9, .24], [.9, -.24], [.25, -.24], [.25, -.9],
    [-.25, -.9], [-.25, -.24], [-.9, -.24], [-.9, .24], [-.25, .24], [-.25, .94]]],
  crown: [crown], coin: [ring, [[0, .55], [0, -.55]]],
  dial: [ring, [[0, -.24], [.55, .54]]],
  diamond: [diamond, [[-.82, 0], [.82, 0]]],
  dice: [box, [[-.38, .26], [-.25, .26]], [[0, 0], [.13, 0]], [[.38, -.26], [.51, -.26]]],
  emerald: [box, [[-.78, -.57], [.78, .57]], [[-.78, .57], [.78, -.57]]],
  flame: [[[0, 1], [.52, .43], [.77, -.11], [.51, -.67], [0, -.91], [-.56, -.61], [-.74, -.14], [-.2, .22], [0, 1]]],
  flower: [ring.map(([x, y]) => [x * .26, y * .26]), [[0, -.22], [-.15, -.88], [.54, -.72]], [[0, .23], [-.3, .64], [0, .95], [.35, .63], [0, .23]]],
  gem: [diamond], gift: [box, [[-.69, .69], [.69, .69]], [[0, -.57], [0, .66]], bow],
  glasses: [glasses], goggles: [glasses],
  grill: [box, [[-.46, .38], [-.46, -.37]], [[0, .38], [0, -.37]], [[.46, .38], [.46, -.37]]],
  halo: [ring.map(([x, y]) => [x, y * .49])], heart: [heart],
  hourglass: [[[-.68, .84], [.68, .84], [.31, .3], [-.29, -.3], [-.68, -.84], [.68, -.84],
    [.31, -.3], [-.29, .3], [-.68, .84]]],
  jar: [box, [[-.55, .56], [-.55, .85], [.55, .85], [.55, .56]]],
  key: [ring.map(([x, y]) => [x * .42 - .5, y * .44 + .34]), [[-.21, .03], [.83, -.65], [.96, -.4]]],
  'knit-hat': [[[0, .97], [.49, .69], [.66, .22], [.88, -.5], [-.88, -.5], [-.66, .22], [-.49, .69], [0, .97]], [[-.74, -.12], [.74, -.12]]],
  leaf: [leaf, [[-.76, -.72], [.45, .57]]],
  link: [ring.map(([x, y]) => [x * .55 - .36, y * .49]), ring.map(([x, y]) => [x * .55 + .36, y * .49])],
  lock: [box, [[-.43, .57], [-.43, .87], [0, 1.12], [.43, .87], [.43, .57]], [[0, .24], [0, -.14]]],
  medal: [ring.map(([x, y]) => [x * .63, y * .63 - .32]), [[-.52, .99], [-.23, .27], [.23, .27], [.52, .99]]],
  moon: [[[.45, .83], [-.18, .99], [-.76, .52], [-.92, -.04], [-.65, -.59], [-.06, -.9],
    [.56, -.73], [.85, -.23], [.32, -.25], [-.12, .07], [-.08, .53], [.45, .83]]],
  moustache: [[[-.98, 0], [-.65, -.4], [-.19, -.3], [0, .09], [.19, -.3], [.65, -.4], [.98, 0]],
    [[-.76, .06], [-.38, .32], [0, .09], [.38, .32], [.76, .06]]],
  'paper-plane': [[[-.9, .2], [.91, .86], [.29, -.83], [-.14, -.28], [-.9, .2]], [[-.14, -.28], [.91, .86]]],
  pixel: [[[-.81, -.8], [.18, -.8], [.18, -.33], [.78, -.33], [.78, .65], [.26, .65], [.26, .96],
    [-.41, .96], [-.41, .52], [-.81, .52], [-.81, -.8]]],
  pouch: [heart.map(([x, y]) => [x, -y]), [[-.55, .33], [.55, .33]]],
  rewind: [[[-.15, .55], [-.91, 0], [-.15, -.55], [-.15, .55]], [[.85, .55], [.09, 0], [.85, -.55], [.85, .55]]],
  ribbon: [bow, [[0, .0], [-.45, -.98]], [[0, .0], [.45, -.98]]],
  ring: [ring],
  screen: [box, [[-.5, .06], [-.08, .06], [.05, .28], [.52, -.24]]],
  shield: [shield], star: [star],
  shell: [shield.map(([x, y]) => [x, -y]), [[0, -.8], [-.4, .61]], [[0, -.8], [.4, .61]]],
  spark: [bolt],
  speech: [[[-.82, -.28], [-.82, .57], [.82, .57], [.82, -.28], [.15, -.28], [-.43, -.75], [-.35, -.28], [-.82, -.28]]],
  spiral: [[[.92, .05], [.56, .8], [-.33, .85], [-.92, .27], [-.74, -.53], [0, -.79], [.63, -.32], [.42, .27], [-.16, .27], [-.26, -.15], [.06, -.25]]],
  stamp: [box, diamond.map(([x, y]) => [x * .51, y * .51])],
  steak: [[[0, .99], [.58, .69], [.81, .08], [.68, -.47], [.15, -.82], [-.47, -.62], [-.9, -.03],
    [-.69, .45], [0, .99]], [[-.42, .16], [.09, .34], [.44, .09], [.1, -.33], [-.42, .16]]],
  sun: [ring.map(([x, y]) => [x * .57, y * .57]), [[0, .68], [0, 1]], [[.69, 0], [1, 0]],
    [[0, -.69], [0, -1]], [[-.69, 0], [-1, 0]]],
  stripe: [[[-.67, -.61], [-.47, .61]], [[-.08, -.61], [.12, .61]], [[.51, -.61], [.71, .61]]],
  tanzanite: [[[0, 1], [.93, -.53], [0, -.91], [-.93, -.53], [0, 1]], [[0, 1], [0, -.91]]],
  ticket: [[[-.91, -.55], [.91, -.55], [.91, -.16], [.66, 0], [.91, .16], [.91, .55], [-.91, .55],
    [-.91, .16], [-.66, 0], [-.91, -.16], [-.91, -.55]], [[.29, -.4], [.29, .4]]],
  wave: [wave],
  whisker: [[[-.98, -.28], [-.49, .14], [0, .18], [.49, .14], [.98, -.28]], [[-.66, -.49], [0, -.08], [.66, -.49]]],
  window: [box, [[0, -.57], [0, .57]], [[-.78, 0], [.78, 0]]],
  wings: [leaf.map(([x, y]) => [x * .6 + .4, y]), leaf.map(([x, y]) => [-x * .6 - .4, y])],
  zigzag: [[[-.94, -.53], [-.59, .54], [-.04, -.53], [.47, .54], [.94, -.53]]],
};

function glyphSegments(points) {
  // Follow curves for rounded figures. Use short arcs at sharp corners so jewelry looks sculpted.
  return points.length <= 4 ? [points] : points.slice(1).map((point, index) => [points[index], point]);
}

function crestName(motif) {
  return typeof motif === 'string' && /^[a-z-]+$/.test(motif) ? motif : 'gem';
}

export function sculptMotif(motif, anchor, size, placement) {
  motif = crestName(motif);
  const primary = placement === 'crest';
  const name = `${placement}.${motif}`;
  const group = primary ? 'details' : 'shell';
  const paint = primary ? 'accent' : 'belly';
  const [x, y, z] = anchor;
  const point = ([dx, dy]) => [x + dx * size, y + dy * size, z];
  if (motif === 'paperclip') {
    // Two rounded hooks return into each other, with empty space through the loop.
    const paths = [slopedClip.slice(0, 4), slopedClip.slice(3, 6), slopedClip.slice(5, 9), slopedClip.slice(8, 12), slopedClip.slice(11)];
    return paths.map((path, index) => tube(`${name}.${index}`, motif, group, path.map(point), [.047, .047], paint, { ink: false }));
  }
  if (motif === 'antenna') return [
    tube(name, motif, group, [point([0, -.86]), point([-.35, .42]), point([.26, .8])], [size * .18, size * .12], 'detail'),
    blob(`${name}.tip`, motif, group, point([.26, .8]), [size * .39, size * .4, size * .29], paint),
  ];
  if (motif === 'bubble') return [
    blob(name, motif, group, point([.26, .14]), [size * .72, size * .72, size * .58], paint),
    blob(`${name}.glint`, motif, group, [x + size * .48, y + size * .45, z + size * .45],
      [size * .22, size * .13, size * .14], 'belly', { ink: false }),
  ];
  if (motif === 'knit-hat') return [
    blob(name, motif, group, point([0, .05]), [size * 1.15, size * .64, size * .83], paint),
    blob(`${name}.rim`, motif, group, point([0, -.34]), [size * 1.22, size * .25, size * .89], 'detail'),
    blob(`${name}.pom`, motif, group, point([.33, .67]), [size * .31, size * .31, size * .29], 'belly'),
  ];
  if (motif === 'bonk-fan') return bonkFan.flatMap(({ dot, stroke }, index) => [
    tube(`${name}.stroke.${index}`, 'bonk-fan-stroke', group, stroke.map(point), [size * .085, size * .085], paint, { ink: false }),
    blob(`${name}.dot.${index}`, 'bonk-fan-dot', group, point(dot), [size * .145, size * .145, size * .11], paint, { ink: false }),
  ]);
  if (motif === 'mushroom' || motif === 'paw') return [
    blob(name, motif, group, point([0, -.38]), [size * .32, size * .5, size * .3], 'belly'),
    blob(`${name}.cap`, motif, group, point([0, .29]), [size * .78, size * .45, size * .36], paint),
  ];
  const polygon = Object.hasOwn(GLYPHS, motif) ? GLYPHS[motif] : [diamond];
  const face = (primary ? polygon : [polygon[0]]).flatMap(glyphSegments);
  // A low-res silhouette backing reads below the raised linework in the map sprite.
  const base = blob(`${name}.mount`, motif, group, point([0, -.42]), [size * .48, size * .28, size * .22], 'detail');
  return [base, ...face.map((stroke, index) => tube(`${name}.${index}`, motif, group,
    stroke.map(([dx, dy]) => point([dx, dy])), [size * .19, size * .19], paint, { ink: false }))];
}

export function speciesDetails(species, head, body) {
  const [hx, hy, hz] = head.at;
  const [hsx, hsy, hsz] = head.scale;
  const [bx, by, bz] = body.at;
  const [bsx, bsy, bsz] = body.scale;
  const headPoint = (x, y, z) => [hx + x * hsx, hy + y * hsy, hz + z * hsz];
  const bodyPoint = (x, y, z) => [bx + x * bsx, by + y * bsy, bz + z * bsz];
  const headBlob = (name, at, scale, paint, mirror = false) => blob(name, name, 'details', headPoint(...at), scale, paint, { mirror });
  const headTube = (name, points, radius, paint, extra) => tube(name, name, 'details', points.map((point) => headPoint(...point)), radius, paint, extra);
  switch (species) {
    case 'duck':
      return [
        headBlob('beak', [0, -.41, .96], [hsx * .69, hsy * .29, hsz * .61], 'accent'),
        headBlob('bill.lower', [0, -.6, 1.02], [hsx * .61, hsy * .12, hsz * .5], 'detail'),
      ];
    case 'owl':
      return [headBlob('owl.mask', [.44, -.02, .76], [hsx * .57, hsy * .64, hsz * .27], 'belly', true),
        headTube('owl.tuft', [[.7, .55, .1], [.86, 1.25, .09]], [.105, .02], 'detail', { mirror: true })];
    case 'axolotl':
      return [.18, .46, .72].map((y, index) => headTube(`gill.${index}`,
        [[.8, y - .55, .07], [1.32, y, -.12], [1.53, y + .44, -.22]], [.081, .048], 'accent', { mirror: true }));
    case 'dragon': case 'dinosaur': case 'lizard':
      return [
        headTube('horn', [[.56, .73, -.13], [.77, 1.26, -.28], [.61, 1.48, -.66]], [.092, .019], 'accent', { mirror: true }),
        tube('ridge', 'ridge', 'shell', [bodyPoint(0, .74, .3), bodyPoint(0, 1.06, -.28), bodyPoint(0, .39, -1.02)],
          [.119, .052], 'detail', { aspect: [.49, 1.12] }),
      ];
    case 'fox': case 'raccoon': case 'monkey':
      return [
        headBlob('muzzle', [0, -.42, .86], [hsx * .53, hsy * .35, hsz * .5], 'belly'),
        tube('brush', 'brush', 'shell', [bodyPoint(0, .12, -.77), bodyPoint(-.51, .48, -1.34), bodyPoint(-.89, .93, -1.53)],
          [.122, .078], 'accent'),
      ];
    case 'frog':
      return [headBlob('eye.hump', [.61, .78, .35], [hsx * .37, hsy * .36, hsz * .35], 'body', true)];
    case 'penguin': case 'seal': case 'otter':
      return [tube('flipper', 'flipper', 'shell', [bodyPoint(.76, .5, .21), bodyPoint(1.13, -.15, -.27), bodyPoint(1.16, -.59, -.53)],
        [.128, .047], 'detail', { mirror: true, aspect: [.66, 1.24] })];
    case 'jellyfish': case 'octopus':
      return [-.61, -.2, .2, .61].map((x, index) => tube(`tentacle.${index}`, 'tentacle', 'shell',
        [bodyPoint(x, -.34, -.02), bodyPoint(x * 1.4, -.98, -.29), bodyPoint(x * 1.23, -1.63, -.11)],
        [.082, .045], index % 2 ? 'accent' : 'belly'));
    case 'snail':
      return [blob('shell', 'shell', 'shell', bodyPoint(0, .68, -.29), [bsx * .9, bsy * .95, bsz * .64], 'detail'),
        headTube('feelers', [[.49, .58, .08], [.77, 1.33, .05]], [.065, .045], 'accent', { mirror: true })];
    case 'whale': case 'shark':
      return [tube('dorsal', 'dorsal', 'shell', [bodyPoint(0, .77, -.17), bodyPoint(0, 1.6, -.48), bodyPoint(0, 1.2, -.77)],
        [.12, .042], 'detail', { aspect: [.52, 1.29] })];
    case 'firefly': case 'scarab': case 'beetle':
      return [blob('carapace', 'carapace', 'shell', bodyPoint(.47, .4, -.30), [bsx * .54, bsy * .56, bsz * .75], 'accent', { mirror: true })];
    case 'robot':
      return [headBlob('receiver', [.95, .04, .02], [hsx * .23, hsy * .57, hsz * .32], 'detail', true)];
    default:
      return [];
  }
}

const roundedBlock = [-1, 1].flatMap((x) => [-1, 1].flatMap((y) => [-1, 1]
  .map((z) => ({ at: [x, y, z], width: .68, height: .22 }))));

export function refineIdentitySilhouette(identity, head, body, forms, designVersion = DISCOVERY_DESIGN_VERSION) {
  const integrated = refineBaseSilhouette(identity, head, body, forms);
  if (designVersion < 5) return integrated;
  return addIdentityTraits(identity, head, body, forms) || integrated;
}

function refineBaseSilhouette({ species, motif }, head, body, forms) {
  const remove = (...roles) => {
    for (let index = forms.length - 1; index >= 0; index -= 1) {
      if (roles.includes(forms[index].role)) forms.splice(index, 1);
    }
  };
  const [x, y, z] = head.at;
  const [w, h, d] = head.scale;
  const [bx, by, bz] = body.at;
  const add = (...parts) => forms.push(...parts);
  if (species === 'jellyfish') {
    remove('tentacle');
    head.at[1] += .35;
    head.scale = [w * 1.48, h * .90, d * 1.30];
    head.bumps = [{ at: [0, -1, 0], width: 1.23, height: -.42 }, { at: [0, 1, 0], width: .89, height: .24 }];
    head.regions = [{ at: [.0, .14, d], radii: [w * 1.25, h * .63, d * .48], paint: 'belly' }];
    body.at = [x, head.at[1] - .14, z - .02];
    body.scale = [head.scale[0] * .92, .112, head.scale[2] * .89];
    body.paint = 'accent';
    for (const [index, dx] of [-.92, -.60, -.28, .23, .62, .91].entries()) {
      const base = dx * head.scale[0];
      const edge = index % 2 ? .11 : -.13;
      add(tube(`bell.tendril.${index}`, 'tentacle', 'shell',
        [[x + base, y + .24, z + edge], [x + base - .17, y - .11, z + edge + .12],
          [x + base + .24, y - .35, z + edge - .19], [x + base + .05, y - .58 + Math.abs(dx) * .14, z + edge + .07]],
        [.054, .023], index % 2 ? 'belly' : 'accent'));
    }
  } else if (species === 'octopus') {
    remove('tentacle');
    body.scale[1] *= .66;
    head.scale = [w * .97, h * 1.14, d * 1.04];
    for (let index = 0; index < 8; index += 1) {
      const angle = index * Math.PI / 4 + .21;
      const point = (r, lift, curl) => [bx + r * Math.cos(angle + curl), lift, bz + r * Math.sin(angle + curl)];
      const r = .70 + .09 * (index % 3);
      add(tube(`arm.${index}`, 'tentacle', 'shell',
        [point(.18, by + .02, 0), point(r * .70, .12, -.37), point(r * 1.18, .07, .08), point(r, .28 + .03 * (index % 2), .41)],
        [.123, .065], index % 2 ? 'body' : 'accent', { aspect: [1, .78] }));
    }
  } else if (species === 'cat' && motif === 'pixel') {
    remove('ear', 'ear-inner', 'tail');
    head.bumps = roundedBlock;
    add(blob('ear.pixel.block', 'ear', 'details', [x + w * .68, y + h * .87, z - .04], [.113, .155, .097], 'body',
      { mirror: true, bumps: roundedBlock }),
    blob('ear.pixel.tip', 'ear-inner', 'details', [x + w * .79, y + h + .14, z + .009], [.076, .071, .053], 'accent',
      { mirror: true, bumps: roundedBlock }));
    const tail = [[-.04, by + .03, bz - .33], [-.36, by + .18, bz - .60], [-.52, by + .43, bz - .58], [-.68, by + .54, bz - .40]];
    tail.slice(1).forEach((point, index) => add(tube(`tail.pixel.${index}`, 'tail', 'shell', [tail[index], point],
      [.077, .081], index === 2 ? 'accent' : 'detail', { aspect: [1.22, .76] })));
  } else if (species === 'cat' && motif === 'butter') {
    body.scale = [body.scale[0] * 1.46, body.scale[1] * .89, body.scale[2] * 1.39];
    head.at[1] -= .10;
    add(blob('butter.pat', 'butter', 'shell', [bx - .075, by + body.scale[1] * .98, bz - .31], [.251, .096, .264], 'accent',
      { bumps: roundedBlock }),
    blob('butter.drip', 'butter', 'shell', [bx - .27, by + .21, bz - .24], [.14, .089, .17], 'accent', { ink: false }));
    return true;
  } else if (species === 'robot' && motif === 'paperclip') {
    const frame = ([dx, dy, dz = 0]) => [x + dx * w, y + dy * h, z + d * (.54 + dz)];
    const hooks = [
      [[.66, -.81], [-.53, -.98], [-1.52, -.08], [-1.31, .82]],
      [[-1.31, .82], [-1.63, 2.13], [1.51, 2.27], [1.27, .96]],
      [[1.27, .96], [1.25, .08], [1.34, -.89], [.47, -.97]],
      [[.47, -.97], [-.60, -1.05], [-.92, -.29], [-.73, .45, .34]],
    ];
    hooks.forEach((hook, index) => add(tube(`crest.paperclip.${index}`, 'paperclip', 'details',
      hook.map(frame), [.061, .061], 'accent')));
    return true;
  } else if (species === 'fish' && motif === 'wave') {
    remove('tail-fin');
    body.scale[2] *= 1.22;
    const root = [bx, by + .02, bz - body.scale[2] * .74];
    add(tube('tail.current', 'tail-fin', 'shell',
      [root, [-.56, by + .30, -.83], [-.03, by + .52, -1.19], [-.56, by + .30, -1.42]],
      [.185, .052], 'accent', { aspect: [1.15, .41] }),
    tube('tail.eddy', 'tail-fin', 'shell', [root, [.23, by - .20, -.88], [-.12, by - .22, -1.30], [-.35, by + .03, -1.34]],
      [.146, .039], 'belly', { aspect: [1.10, .45] }));
  } else if (species === 'whale' && motif === 'coin') {
    body.scale[0] *= 1.54;
    head.scale = [w * 1.24, h * 1.06, d * .98];
    [-.4, -.13, .14].forEach((offset, index) => add(blob(`armor.${index}`, 'armor', 'shell',
      [bx + .26, by + .18, bz + offset], [.152, .205, .145], index === 1 ? 'accent' : 'detail',
      { mirror: true, bumps: roundedBlock })));
    add(blob('armor.coin', 'coin', 'shell', [bx - .36, by + .19, bz + .07], [.095, .219, .223], 'accent', { bumps: roundedBlock }),
      blob('armor.coin.core', 'coin', 'shell', [bx - .423, by + .19, bz + .07], [.062, .150, .151], 'detail'));
    return true;
  }
  return false;
}
