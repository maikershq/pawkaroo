import { habitatFamily, habitatName } from '../vendor/core/habitat.js';
import { sha256Hex } from '../vendor/core/sha256.js';
import { discoveryLabel } from './discovery.js';
import { catalogueIdForMint } from './asset-mints.js';
import { CARD_FINISHES, applyFinishOverlay, finishBadge, finishMetal, resolveCardFinish } from './card-finishes.js';

export { CARD_FINISHES, resolveCardFinish };

// Atlas order. Keep the cooler ink and the bright foil separate so even two
// pale neighbours have a readable silhouette and caption.
const worlds = {
  shrine:    [0, '#4d102d', '#ff6935', '#ffdf86'],
  quarry:    [1, '#241451', '#9262ff', '#67ffed'],
  sea:       [2, '#00244d', '#078bd2', '#97fff9'],
  garden:    [3, '#07352e', '#38bd75', '#f4fc82'],
  forge:     [4, '#321631', '#fc562b', '#ffdf7b'],
  courtyard: [5, '#25194e', '#a16ef3', '#ffcfeb'],
};

// Original flavour text tied to authored sheets or the anatomy of a mint.
// A ticker or token name cannot select these identities.
const signatures = new Map([
  ['bonk', ['Triple Bark', 'Three red sparks. One wag. The whole shrine wakes up.']],
  ['solana', ['Slipstream', 'Three feathers split the light as it races the next wave.']],
  ['pudgy-penguins', ['Belly Glide', 'It slides across the ice and charges the wind rent.']],
  ['virtual-protocol', ['Echo Veil', 'A thousand whispers go in. One quiet answer comes out.']],
  ['cat:pixel', ['Pixel Pounce', 'The lights flicker. A blue pawprint blinks on the screen.']],
  ['cat:butter', ['Golden Loaf', 'The first sunbeam of the morning melts its disguise.']],
  ['cat:knit-hat', ['Bell Trick', 'The bell rings from one rooftop. The hat is on the next.']],
  ['owl:cross', ['Counterpoint', 'It listens all night before crossing out a single word.']],
  ['dragon:diamond', ['Prism Flight', 'A single beat of its wings scatters a hundred rainbows.']],
  ['axolotl:tanzanite', ['Violet Tide', 'When the current shifts, six violet gills light the way.']],
  ['turtle:lock', ['Shell Vault', 'The brass latch clicks once. Even thunder stays outside.']],
  ['fish:wave', ['Time Current', 'A flick of its fins turns the hourglass under the tide.']],
  ['otter:lock', ['River Keeper', 'It keeps a brass key tucked beneath the quietest ripple.']],
  ['ghost:cassette', ['Rewind', 'Pull the loose thread and yesterday plays back in color.']],
  ['fox:ring', ['Single Orbit', 'Every trail it leaves loops back to the same star.']],
  ['whale:coin', ['Deep Reserve', 'Sunlight slips between the gold plates on its back.']],
  ['scarab:emerald', ['Jade Carapace', 'The forest sees its own reflection in the shell.']],
  ['robot:paperclip', ['Paper Trail', 'It folds the corners of maps to mark secret passages.']],
]);

const titleCase = text => text.replace(/-/g, ' ').replace(/\b[a-z]/g, c => c.toUpperCase());
export function cardDesign(familiar, biome) {
  const { snapshot, sheet } = familiar;
  const mint = snapshot.mint;
  const id = mint && catalogueIdForMint(mint) !== snapshot.id ? mint : snapshot.id;
  const identity = sheet?.visualIdentity;
  const [panel, ink, energy, shine] = worlds[habitatFamily(biome)];
  const name = (identity?.source === 'curated' && discoveryLabel(identity.name, 64)) ||
    discoveryLabel(snapshot.name, 64) || discoveryLabel(sheet?.name, 64) || 'Familiar';
  const ticker = discoveryLabel(snapshot.symbol, 16);
  const symbol = ticker?.includes('…') ? null : ticker;
  const title = discoveryLabel(sheet?.epithet, 88)?.replace(/^the /i, '');
  const line = discoveryLabel(sheet?.lore, 600)?.split(/(?<=[.!?])\s/)[0];
  const signature = signatures.get(id) ?? signatures.get(identity?.species + ':' + identity?.motif);
  const species = discoveryLabel(identity?.species, 28);
  const motif = discoveryLabel(identity?.motif, 28);
  const trait = motif && species ? titleCase(motif + ' ' + species) : null;
  return {
    name, symbol, panel, ink, energy, shine, habitat: habitatName(biome),
    code: sha256Hex('zoofolio:card:' + id).slice(0, 8).toUpperCase(),
    title: signature?.[0] ?? trait ?? titleCase(title || 'Park Familiar'),
    story: signature?.[1] ?? line ?? 'Every trail in the park begins with a single footprint.',
    floating: sheet?.medium === 'air' || sheet?.medium === 'water',
  };
}

export const CARD_WIDTH = 900;
export const CARD_HEIGHT = 1260;
const W = CARD_WIDTH;
const H = CARD_HEIGHT;
const display = 'system-ui, sans-serif';
const font = (size, weight = 800) => weight + ' ' + size + 'px ' + display;

function gradient(g, colors) {
  for (const [stop, color] of colors) g.addColorStop(stop, color);
  return g;
}

function trace(c, path, fill, stroke, width = 1) {
  const p = new Path2D(path);
  if (fill) { c.fillStyle = fill; c.fill(p); }
  if (stroke) { c.strokeStyle = stroke; c.lineWidth = width; c.stroke(p); }
}

function diamond(c, x, y, size, fill) {
  c.save();
  c.translate(x, y);
  c.rotate(Math.PI / 4);
  c.fillStyle = fill;
  c.fillRect(-size / 2, -size / 2, size, size);
  c.restore();
}

function star(c, x, y, r, color) {
  c.save();
  c.translate(x, y);
  c.scale(r, r);
  trace(c, 'M0 -1Q.06 -.06 .68 0Q.06 .06 0 1Q-.06 .06 -.68 0Q-.06 -.06 0 -1', color);
  c.restore();
}

function outline(c, inset, radius) {
  const right = W - inset;
  const bottom = H - inset;
  c.beginPath();
  c.moveTo(inset + radius, inset);
  c.arcTo(right, inset, right, bottom, radius);
  c.arcTo(right, bottom, inset, bottom, radius);
  c.arcTo(inset, bottom, inset, inset, radius);
  c.arcTo(inset, inset, right, inset, radius);
  c.closePath();
}

function border(c, inset, radius, stroke, width) {
  outline(c, inset, radius);
  c.strokeStyle = stroke;
  c.lineWidth = width;
  c.stroke();
}

// Ink panels use the same creature at a second scale. Print dots and reflected
// close-ups stay behind the full-colour figure, with no second mesh or readback.
function panels(c, world, portrait, design, metal) {
  const { ink } = design;
  c.save();
  c.drawImage(world, 0, 0);
  c.globalCompositeOperation = 'color';
  c.fillStyle = ink;
  c.fillRect(0, 0, W, H);
  c.globalCompositeOperation = 'source-over';
  const cuts = [
    ['M0 0H650L543 287 0 393Z', 111, 240, 671, false],
    ['M683 0H900V450L548 379Z', 766, 248, 818, true],
    ['M0 417L394 339 162 928H0Z', 83, 590, 374, true],
    ['M500 413L900 480V1000H291Z', 798, 664, 553, false],
  ];
  for (const [path, x, y, size, flip] of cuts) {
    c.save();
    const clip = new Path2D(path);
    c.clip(clip);
    c.fillStyle = '#ffffffab';
    c.fillRect(0, 0, W, H);
    c.translate(x, y);
    c.rotate(flip ? .14 : -.15);
    if (flip) c.scale(-1, 1);
    c.filter = 'grayscale(1) brightness(.82) contrast(1.5)';
    c.drawImage(portrait, -size * .61, -size * (design.floating ? .56 : .43), size, size);
    c.restore();
    trace(c, path, null, '#121329', 13);
    trace(c, path, null, metal, 4);
  }
  c.globalCompositeOperation = 'color';
  c.fillStyle = ink;
  c.fillRect(0, 0, W, H);
  c.globalCompositeOperation = 'soft-light';
  c.fillStyle = metal;
  c.fillRect(0, 0, W, H);
  c.globalCompositeOperation = 'screen';
  c.globalAlpha = .32;
  c.fillRect(0, 0, W, H);
  c.globalAlpha = 1;
  c.globalCompositeOperation = 'source-over';
  c.fillStyle = ink + '99';
  const dots = new Path2D();
  for (let y = 0; y < 925; y += 9) for (let x = y % 2 * 4; x < W; x += 9) {
    dots.moveTo(x + 2.2, y);
    dots.arc(x, y, 2.2, 0, Math.PI * 2);
  }
  c.fill(dots);
  c.restore();
}

function paintScene(c, design, atlas, avatar, manga, metal) {
  const { panel, energy, shine, ink } = design;
  const world = document.createElement('canvas');
  world.width = W;
  world.height = W;
  const ctx = world.getContext('2d');
  const cell = atlas.naturalWidth / 3;
  // Inset the source by four texels to keep adjacent paintings out of the filter.
  ctx.drawImage(atlas, panel % 3 * cell + 4, Math.floor(panel / 3) * cell + 4, cell - 8, cell - 8, 0, 0, W, W);
  if (manga) panels(c, world, avatar, design, metal);
  else c.drawImage(world, 0, 0);
  c.save();
  c.globalCompositeOperation = 'screen';
  c.fillStyle = gradient(c.createRadialGradient(449, 491, 0, 449, 491, 428),
    [[0, '#ffffeb'], [.53, shine + '96'], [1, shine + '00']]);
  c.fillRect(0, 0, W, W);
  c.restore();

  let seed = parseInt(design.code, 16);
  function range() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  c.save();
  c.translate(431, 519);
  for (let i = 0; i < (manga ? 94 : 45); i++) {
    c.rotate(.28 + range() * .52);
    c.fillStyle = manga && i % 2 ? ink + 'b8' : '#fffeeeb0';
    c.beginPath();
    c.moveTo(187 + range() * 268, 0);
    c.lineTo(750, 11 + range() * 19);
    c.lineTo(750, 15 + range() * 27);
    c.fill();
  }
  c.restore();

  // An open orbit, with the back arc behind the silhouette and a thin
  // foreground sweep that leads the eye under the raised foot.
  c.save();
  c.translate(441, 544);
  c.rotate(-.43);
  c.shadowColor = energy;
  c.shadowBlur = 20;
  trace(c, 'M-540 94Q-369 -210 308 -170Q556 -146 430 -12Q558 -156 222 -158Q-348 -157 -540 94Z', shine);
  trace(c, 'M-491 72C-240 -265 774 -196 385 31', null, '#fffbe6', 3);
  c.restore();

  const flying = design.floating;
  c.fillStyle = gradient(c.createLinearGradient(0, 691, 0, 910), [[0, ink + '00'], [.62, ink + '62'], [1, ink]]);
  c.fillRect(0, 690, W, 226);
  c.save();
  c.translate(449, 792);
  c.scale(1, .17);
  c.fillStyle = gradient(c.createRadialGradient(0, 0, 15, 0, 0, 286),
    [[0, '#100925ba'], [1, '#10092500']]);
  c.globalAlpha = flying ? .46 : .84;
  c.fillRect(-295, -295, 590, 590);
  c.restore();

  // The hero image is always drawn from the actual sheet. Keep the outline
  // fine and bright against saturated scenery, including tiny head ornaments.
  const width = 763;
  const top = 124;
  const x = (W - width) / 2;
  c.save();
  c.shadowColor = ink + 'c0';
  c.shadowBlur = 32;
  c.shadowOffsetY = 16;
  c.drawImage(avatar, x, top, width, width);
  c.shadowOffsetY = 0;
  c.shadowColor = '#fffce7';
  c.shadowBlur = 9;
  c.drawImage(avatar, x, top, width, width);
  c.shadowBlur = 4;
  c.drawImage(avatar, x, top, width, width);
  c.restore();

  c.save();
  c.globalCompositeOperation = 'screen';
  c.shadowColor = energy;
  c.shadowBlur = 13;
  trace(c, 'M-26 740Q37 905 615 775Q799 730 956 577Q794 757 597 792Q6 922 -26 740Z', metal);
  trace(c, 'M-20 766Q97 967 740 748', null, '#fff2a1', 4);
  for (let i = 0; i < 38; i++) {
    const x = range() * (i % 2 ? 200 : -200) + (i % 2 ? 0 : W);
    const y = 138 + range() * 711;
    if (i % 3) diamond(c, x, y, 2 + range() * 9, metal);
    else star(c, x, y, 9 + range() * 31, '#ffffec');
  }
  c.restore();
  c.fillStyle = gradient(c.createLinearGradient(0, 775, 0, H),
    [[0, ink + '00'], [.28, ink], [.64, ink], [1, '#0f112c']]);
  c.fillRect(0, 775, W, H - 775);
}

// A small die-cut medallion for each family, visible in the overview and
// independent of token logos supplied by third parties.
const emblems = [
  'M-30-14Q0-8 30-14L24-4H16V23H9V7H-9V23H-16V-4H-24ZM-9-5V1H9V-5Z',
  'M-26-8-13-22H13L26-8 0 23ZM-18-6 -5 11 -10-6ZM-6-6 0 12 6-6ZM9-6 5 11 18-6ZM-14-12H-8L-5-17H-10ZM-3-12H3L0-17ZM7-12H15L11-17H6Z',
  'M-23 10Q-21-3-7-15Q13-30 26-9Q13-15 6-3Q2 7 11 9Q22 12 27 3Q20 21-4 16Q-15 12-23 17ZM-21 2Q-8-5-7 6Q-15 0-21 8Z',
  'M-17 18Q-28-10-4-15Q12-17 21-25Q29 19-9 16L10-10Q-3-5-17 18Z',
  'M-5-26Q20-13 12 4Q20-1 20-9Q33 20 1 25Q-24 23-22 4Q-21-7-13-12Q-15 1-9 4Q-2-4-5-26ZM-1 17Q8 16 6 6L1-2Q1 3-5 8Q-10 15-1 17Z',
  'M0-29 7-7 26 0 7 7 0 29-7 7-26 0-7-7ZM17-24 20-18 25-16 20-14 17-8 15-14 9-16 15-18Z',
];

function stamp(c, design, metal) {
  c.save();
  c.translate(793, 103);
  c.beginPath();
  c.arc(0, 0, 54, 0, 2 * Math.PI);
  c.fillStyle = '#100f24';
  c.fill();
  c.lineWidth = 6;
  c.strokeStyle = metal;
  c.stroke();
  c.beginPath();
  c.arc(0, 0, 45, 0, 2 * Math.PI);
  c.fillStyle = gradient(c.createRadialGradient(-12, -22, 4, -5, -12, 63), [
    [0, design.shine], [.33, design.energy], [.99, design.ink],
  ]);
  c.fill();
  c.scale(1.25, 1.25);
  c.shadowColor = '#0a1533';
  c.shadowBlur = 7;
  c.shadowOffsetY = 3;
  c.fillStyle = '#fffdeb';
  c.fill(new Path2D(emblems[design.panel]), 'evenodd');
  c.restore();
}

function fit(c, text, maxWidth, px, weight = 900) {
  while (px > 32) {
    c.font = font(px, weight);
    if (c.measureText(text).width <= maxWidth) return;
    px -= 2;
  }
  c.font = font(32, weight);
}

function caption(c, text) {
  c.font = font(36, 550);
  const words = text.split(' ');
  for (let i = 0; i < 2 && words.length; i++) {
    let line = words.shift();
    while (words.length && c.measureText(line + ' ' + words[0]).width <= 732) line += ' ' + words.shift();
    if (i && words.length) line = line.replace(/[.,!?]+$/, '') + '…';
    c.fillText(line, 79, 1026 + i * 47, 742);
  }
}

function lettering(c, design, metal, finish, wordmark) {
  const { ink, shine, energy } = design;
  c.fillStyle = gradient(c.createLinearGradient(0, 0, 0, 247),
    [[0, '#0f0b2bd9'], [.45, '#100f2b88'], [1, '#18103000']]);
  c.fillRect(0, 0, W, 247);
  const name = design.symbol && (design.name.length > 18 || design.symbol.toLowerCase() === design.name.toLowerCase())
    ? design.symbol : design.name;
  c.save();
  c.translate(62, 129);
  c.transform(1, 0, -.13, 1, 0, 0);
  fit(c, name, 625, 89);
  c.lineJoin = 'round';
  c.lineWidth = 13;
  c.strokeStyle = '#100d27';
  c.strokeText(name, 0, 3, 622);
  c.fillStyle = gradient(c.createLinearGradient(0, -70, 0, 6), [[0, '#fcffff'], [.62, '#fffdee'], [1, shine]]);
  c.fillText(name, 0, 0, 622);
  c.restore();
  stamp(c, design, metal);
  trace(c, 'M24 148H198L226 138H343L302 141H230L202 155H24Z', metal);

  // The text stays below the artwork, printed into the same coloured field.
  trace(c, 'M28 887H96L113 870H708L722 856H872', null, metal, 4);
  trace(c, 'M28 896H100L116 880H370M590 864H705L721 850H872', null, shine, 1.8);
  diamond(c, 97, 887, 13, metal);
  star(c, 710, 864, 29, '#ffffed');

  c.fillStyle = shine;
  c.font = font(26, 800);
  c.letterSpacing = '3px';
  c.fillText(design.habitat.toUpperCase(), 78, 926, 425);
  c.textAlign = 'right';
  c.fillText(finishBadge(finish), 822, 926, 286);
  c.textAlign = 'left';
  c.letterSpacing = '0px';
  c.fillStyle = '#fffdf5';
  fit(c, design.title, 750, 54, 850);
  c.fillText(design.title, 76, 983, 750);
  c.fillStyle = '#fcfaff';
  caption(c, design.story);

  trace(c, 'M26 1128H174L195 1143H709L732 1128H874V1238H26Z', '#0b102b9e', metal, 3);
  trace(c, 'M28 1130H172L190 1142H28ZM870 1130H734L714 1142H870Z', energy);
  c.fillStyle = metal;
  if (wordmark) {
    c.drawImage(wordmark, 74, 1169, 198, 34);
  } else {
    c.font = font(35, 900);
    c.fillText('Pawkaroo', 74, 1200);
  }
  c.font = 'bold 28px monospace';
  c.textAlign = 'right';
  c.fillText(design.code, 824, 1198);
  c.textAlign = 'center';
  if (design.symbol && design.symbol.toLowerCase() !== name.toLowerCase()) {
    c.fillStyle = shine;
    c.font = font(28);
    c.fillText(design.symbol, W / 2, 1198, 297);
  } else {
    for (const i of [-1, 0, 1]) diamond(c, W / 2 + i * 30, 1186, i ? 9 : 17, metal);
  }
  c.textAlign = 'left';
}

export function paintCard(canvas, design, atlas, avatar, finishOrManga = false, wordmark = null, { preview = false } = {}) {
  const finish = resolveCardFinish(finishOrManga);
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext('2d', { alpha: false });
  c.fillStyle = finish === 'obsidian' ? '#08091a' : '#101127';
  c.fillRect(0, 0, W, H);
  c.imageSmoothingQuality = 'high';
  const metal = finishMetal(c, finish, W, H);
  c.save();
  outline(c, 15, 47);
  c.clip();
  paintScene(c, design, atlas, avatar, finish === 'manga', metal);
  applyFinishOverlay(c, finish, W, H, false);
  lettering(c, design, metal, finish, wordmark);
  if (preview) applyFinishOverlay(c, 'full', W, H, true);
  c.restore();
  border(c, 16, 45, metal, 19);
  border(c, 29, 34, '#10102bbe', 7);
  border(c, 34, 30, metal, 2);
  for (const [x, y] of [[34, 201], [866, 686], [184, 1140]]) star(c, x, y, 28, finish === 'gold' ? '#fff4b3' : '#fffde5');
}
