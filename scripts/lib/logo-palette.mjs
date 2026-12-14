// Read a brand's colours out of its logo, with no image library.
//
// The long tail's paints are supposed to come from the logo picture
// (docs/specs/01a2643448457557-familiar-characters.md), and until now they came
// from the asset id instead: sixty tokens, sixty hues, none of them the brand's.
// CoinGecko serves most marks as 8-bit non-interlaced PNG, which zlib plus a
// scanline unfilter is enough to read, so this stays dependency free.
//
// What is deliberately not supported: interlaced PNG, palette (colour type 3),
// 16-bit, progressive JPEG and WebP. A mark in one of those formats yields no
// palette and the caller falls back to the derived colour. Guessing a brand's
// paint is worse than admitting the picture could not be read.

import { inflateSync } from 'node:zlib';

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const CHANNELS_OF_TYPE = { 0: 1, 2: 3, 4: 2, 6: 4 };

const paeth = (left, up, corner) => {
  const estimate = left + up - corner;
  const [toLeft, toUp, toCorner] = [Math.abs(estimate - left), Math.abs(estimate - up), Math.abs(estimate - corner)];
  if (toLeft <= toUp && toLeft <= toCorner) return left;
  return toUp <= toCorner ? up : corner;
};

/** The pixels of an 8-bit, non-interlaced PNG, or null when it is not one. */
export function decodePng(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 33 || !buffer.subarray(0, 8).equals(SIGNATURE)) return null;
  let at = 8;
  let header = null;
  const data = [];
  while (at + 8 <= buffer.length) {
    const length = buffer.readUInt32BE(at);
    const kind = buffer.subarray(at + 4, at + 8).toString('latin1');
    const body = buffer.subarray(at + 8, at + 8 + length);
    if (body.length !== length) return null; // truncated
    if (kind === 'IHDR') {
      header = {
        width: body.readUInt32BE(0),
        height: body.readUInt32BE(4),
        depth: body[8],
        colourType: body[9],
        interlace: body[12],
      };
    } else if (kind === 'IDAT') {
      data.push(body);
    } else if (kind === 'IEND') {
      break;
    }
    at += 12 + length;
  }
  if (!header || header.depth !== 8 || header.interlace !== 0) return null;
  const channels = CHANNELS_OF_TYPE[header.colourType];
  if (!channels || !header.width || !header.height) return null;

  let raw;
  try {
    raw = inflateSync(Buffer.concat(data));
  } catch {
    return null;
  }
  const stride = header.width * channels;
  if (raw.length < (stride + 1) * header.height) return null;

  const pixels = Buffer.alloc(stride * header.height);
  let previous = Buffer.alloc(stride);
  for (let y = 0; y < header.height; y += 1) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const out = pixels.subarray(y * stride, (y + 1) * stride);
    for (let x = 0; x < stride; x += 1) {
      const left = x >= channels ? out[x - channels] : 0;
      const up = previous[x];
      const corner = x >= channels ? previous[x - channels] : 0;
      const value = line[x];
      const predictor =
        filter === 0 ? 0 : filter === 1 ? left : filter === 2 ? up : filter === 3 ? (left + up) >> 1 : filter === 4 ? paeth(left, up, corner) : null;
      if (predictor === null) return null;
      out[x] = (value + predictor) & 0xff;
    }
    previous = out;
  }
  return { width: header.width, height: header.height, channels, pixels };
}

const hexOf = (rgb) => `#${rgb.map((value) => value.toString(16).padStart(2, '0')).join('')}`;
const distance = (a, b) => Math.max(...[0, 1, 2].map((at) => Math.abs(a[at] - b[at])));

/**
 * Up to `max` colours that actually paint the mark: the most colourful ones after
 * dropping the ground (near white), the outline (near black), the near-greys and
 * anything transparent. Colours this close together are merged, because a brand
 * that shades one hue four ways still has one brand colour.
 *
 * A mark with no colourfulness left — a white or grey logo — yields no palette at
 * all, and the caller derives one from the id instead. A cream pet on cream sand is
 * worse than an invented colour, and an empty answer is the honest one.
 */
export function paletteFromLogo(buffer, { max = 3, samples = 4096, distinct = 48, minSaturation = 0.18 } = {}) {
  const image = decodePng(buffer);
  if (!image) return [];
  const { width, height, channels, pixels } = image;
  const perPixel = channels >= 3 ? channels : 1;
  const alphaAt = channels === 4 ? 3 : channels === 2 ? 1 : -1;
  const total = width * height;
  const step = Math.max(1, Math.floor(total / samples));
  const buckets = new Map();
  for (let index = 0; index < total; index += step) {
    const at = index * channels;
    if (alphaAt >= 0 && pixels[at + alphaAt] < 128) continue;
    const rgb = perPixel === 1 ? [pixels[at], pixels[at], pixels[at]] : [pixels[at], pixels[at + 1], pixels[at + 2]];
    const [r, g, b] = rgb;
    const lightest = Math.max(r, g, b);
    const darkest = Math.min(r, g, b);
    if (lightest > 238 && darkest > 232) continue; // white ground
    if (lightest < 26) continue; // outline
    if (lightest - darkest < 12) continue; // greys carry no brand colour
    const key = `${r >> 4}-${g >> 4}-${b >> 4}`;
    const seen = buckets.get(key);
    if (seen) {
      seen.count += 1;
      seen.r += r;
      seen.g += g;
      seen.b += b;
    } else {
      buckets.set(key, { count: 1, r, g, b });
    }
  }
  // A gradient spreads one brand colour over many bins, so bins are merged into
  // clusters before anything is counted: the blue disc of a logo is one colour even
  // when it is drawn as forty shades of blue.
  const merge = 44;
  const clusters = [];
  for (const bucket of [...buckets.values()].sort((left, right) => right.count - left.count)) {
    const rgb = [bucket.r, bucket.g, bucket.b].map((value) => value / bucket.count);
    const near = clusters.find((cluster) => distance(cluster.rgb, rgb) < merge);
    if (near) {
      near.count += bucket.count;
      near.rgb = near.rgb.map((value, at) => (value * (near.count - bucket.count) + rgb[at] * bucket.count) / near.count);
    } else {
      clusters.push({ count: bucket.count, rgb });
    }
  }
  const described = clusters.map((cluster) => {
    const rgb = cluster.rgb.map((value) => Math.round(value));
    const [r, g, b] = rgb.map((value) => value / 255);
    const lightest = Math.max(r, g, b);
    return {
      count: cluster.count,
      rgb,
      // Whether a colour is dark enough to be an outline, judged on its brightest
      // channel rather than on luminance: a saturated blue has almost no luminance
      // and is not a black line. Legibility is the consumer's job, not this one's.
      lightest,
      saturation: lightest === 0 ? 0 : (lightest - Math.min(r, g, b)) / lightest,
    };
  });
  const top = Math.max(...described.map((cluster) => cluster.count), 1);
  // A brand's signature colour is the one it is known by, not the pale ring it wraps
  // around the mark. Colourfulness leads, area breaks ties, and a colour that covers
  // under one per cent of the mark is a stray pixel rather than a brand.
  const ranked = described
    .filter((cluster) => cluster.lightest >= 0.16 && cluster.saturation >= minSaturation && cluster.count >= top * 0.02)
    .map((cluster) => ({ ...cluster, weight: cluster.saturation * (0.5 + 0.5 * Math.min(1, cluster.count / top)) }))
    .sort((left, right) => right.weight - left.weight || right.count - left.count);
  const chosen = [];
  for (const { rgb } of ranked) {
    if (chosen.length >= max) break;
    if (chosen.some((other) => distance(other, rgb) < distinct)) continue;
    chosen.push(rgb);
  }
  return chosen.map(hexOf);
}
