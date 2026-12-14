import { generatedSheet } from '../vendor/baked/pet-sheets.js';
import { sha256Hex } from '../vendor/core/sha256.js';
import { catalogueIdForMint } from './asset-mints.js';
import { blendHex, crestOf, petCostume } from './crests.js';
import { buildDiscoveredFamiliar, isDiscoveryMint } from './discovery.js';

const HEX = /^#[0-9a-f]{6}$/i;
const paint = (value, fallback) => (typeof value === 'string' && HEX.test(value) ? value : fallback);
const subjectCache = new WeakMap();
const signatureCache = new WeakMap();
// Solid silhouettes for the last-resort SVG. Individual details retain ink.
const SILHOUETTE_WIDTH = 0;

export const PORTRAIT_ART_VERSION = 6;

export function sheetSignature(sheet) {
  const json = JSON.stringify(sheet);
  const cached = signatureCache.get(sheet);
  if (cached?.json === json) return cached.key;
  const key = sha256Hex(json).slice(0, 20);
  signatureCache.set(sheet, { json, key });
  return key;
}

export function sheetMotion(sheet) {
  return sheet?.medium === 'water' || sheet?.plan === 'swimmer' ? 'swim' : 'walk';
}

/** Match offline silhouettes to the API's design for this exact mint. */
export function portraitSubject(asset) {
  const source = asset?.asset ?? asset?.snapshot ?? asset;
  const identity = asset?.identity ?? source?.identity;
  const supplied = asset?.sheet ?? source?.sheet;
  // Supplied illustrations can be repainted in place. A matching object
  // reference alone cannot establish that the offline artwork still fits.
  const suppliedKey = supplied && sheetSignature(supplied);
  const cached = asset && subjectCache.get(asset);
  const mint = source?.mint ?? source?.id;
  const id = source?.id ?? mint;
  if (cached && cached.identity === identity && cached.supplied === supplied && cached.suppliedKey === suppliedKey &&
      cached.mint === mint && cached.subject.id === id) return cached.subject;
  const discovered = source?.catalogued !== true && (source?.source === 'discovered' || source?.id === mint || !source?.id)
    && isDiscoveryMint(mint);
  const token = identity?.verified === true && identity.mint === mint ? identity : null;
  const sheet = supplied ?? (discovered ? buildDiscoveredFamiliar({ ...source, mint, identity: token }, { token }).sheet : null);
  const conflict = source?.mint && id !== mint && catalogueIdForMint(mint) !== id;
  const key = suppliedKey ?? (sheet ? sheetSignature(sheet) : 'catalogue');
  const subject = { id, sheet, key: conflict ? null : key, mode: sheetMotion(sheet) };
  if (asset && typeof asset === 'object') subjectCache.set(asset, { identity, supplied, suppliedKey, mint, subject });
  return subject;
}

function earShape(ear) {
  if (!ear) return 'none';
  if (!ear.scale) return 'point';
  const [width, height] = ear.scale;
  if (height > width * 2) return 'long';
  if (height < width * .75) return 'round';
  return 'button';
}

function profileOf(sheet, costume) {
  const palette = sheet?.palette;
  const forms = Array.isArray(sheet?.forms) ? sheet.forms : [];
  const head = forms.find((form) => form?.role === 'head');
  const roles = new Set(forms.map(({ role }) => role));
  const body = paint(palette?.body ?? palette?.coat, paint(costume?.body, '#AB84E0'));
  const face = paint(palette?.white ?? palette?.cream ?? palette?.front ?? palette?.belly,
    paint(costume?.trim, blendHex(body, '#ffffff')));
  return {
    plan: sheetMotion(sheet) === 'swim' ? 'swimmer' : sheet?.plan === 'waddle' && !roles.has('beak') ? 'walker' : sheet?.plan ?? 'walker',
    ears: sheet?.visualIdentity?.species === 'cat' && sheet.visualIdentity.motif === 'pixel'
      ? 'pixel' : earShape(forms.find((form) => form?.role === 'ear')),
    body,
    head: paint(palette?.[head?.paint], body),
    light: paint(palette?.light ?? palette?.ear ?? palette?.trim, blendHex(body, face)),
    face,
    outline: paint(palette?.ink, paint(costume?.dark, '#44314F')),
    accent: paint(palette?.mark ?? palette?.beak ?? palette?.hat ?? palette?.accent ?? palette?.trim, face),
    detail: paint(palette?.detail, blendHex(body, face)),
    species: sheet?.visualIdentity?.species,
    motif: sheet?.visualIdentity?.motif,
    roles,
  };
}

// A subset of the vendored sheets' silhouettes and paints, kept here so the
// map can draw immediately. A supplied sheet also supports updates from the API.
const AUTHORED = {
  bonk: ['quadruped', 'point', '#F19B06', '#F19B06', '#E9B9A6', '#F4EEE4', '#33200F', '#FF0000', 'bonk-fan'],
  solana: ['wader', 'none', '#9945FF', '#9945FF', '#19FB9B', '#E3D6FF', '#1B1035', '#43B4CA'],
  'wrapped-solana': ['wader', 'none', '#28E0B4', '#28E0B4', '#7CF6D7', '#D6FFF3', '#08221C', '#7F5EEF'],
  'usd-coin': ['shelled', 'none', '#2775CA', '#9CC6F2', '#9CC6F2', '#FFFFFF', '#0B1F3A'],
  'nvidia-xstock': ['shelled', 'none', '#4CC947', '#1E3318', '#4CC947', '#EDF6D4', '#0A1206', '#C98A3A'],
  'tether-gold': ['spectre', 'none', '#D09803', '#FFE9A8', '#FFE9A8', '#FFF1B0', '#2A1C00'],
  'pudgy-penguins': ['waddle', 'none', '#2B3046', '#2B3046', '#5D667E', '#FFFFFF', '#10121C', '#F2A33C'],
  'world-liberty-financial': ['waddle', 'none', '#E7AA08', '#E7AA08', '#FFE1A0', '#FFF0BA', '#2A1C02', '#CB703A'],
  'dogwifcoin': ['quadruped', 'hat', '#D9A867', '#D9A867', '#E9BC83', '#F3DFC0', '#3A2418', '#E86A8A'],
  aave: ['spectre', 'none', '#9391F7', '#9391F7', '#D9D8FF', '#E6E5FF', '#221C46'],
};

const OVAL_HEAD = 'M11 32q0-18 17-22 16-3 20 17 5 19-9 24-12 5-23-4-5-5-5-15Z';
const HEAD_SHAPES = {
  robot: 'M11 28q0-12 8-14h23q7 1 8 9v12q-2 8-10 9H21q-10-1-10-11Z',
  frog: 'M11 32q1-9 6-10-2-9 4-10 6-2 11 7 3-10 10-8 7 2 5 12 4 3 4 9 0 11-18 12-19 0-22-12Z',
  coin: OVAL_HEAD,
  egg: OVAL_HEAD,
};

function earsOf(ears, light, face, accent) {
  if (ears === 'none') return '';
  if (ears === 'pixel') {
    return `<path fill="${light}" d="M13 25V14h4V9h8v6h3v7m9-1v-6h4V9h8v6h3v10"/>
      <path fill="${accent}" stroke="none" d="M18 10h6v5h-6Zm24 0h6v5h-6Z"/>`;
  }
  if (ears === 'hat') {
    return `<path fill="${accent}" d="M13 25c-5-7 0-17 8-20 11-4 23 3 27 16l2 12-6 2-4-10c-6-4-20-4-24 3Z"/>
      <path fill="${face}" stroke="none" d="M13 20c9-7 22-8 32-1l2 5c-10-6-22-6-33 0Z"/>`;
  }
  if (ears === 'point') {
    return `<path fill="${light}" d="M16 28C12 23 10 14 12 7c7 0 15 7 17 14m6 0C37 14 42 8 48 7c3 7 1 17-3 21"/>
      <path fill="${face}" stroke="none" d="M16 12c4 2 7 6 8 10l-6 2c-2-4-2-8-2-12m29 0c-4 2-6 5-7 9l5 2c2-3 3-7 2-11"/>`;
  }
  if (ears === 'long') {
    return `<path fill="${light}" d="M16 26C11 20 9 10 12 5c5-6 11 4 14 14m9 0c1-10 5-18 10-16 5 2 4 14 0 23"/>
      <path fill="${face}" stroke="none" d="M17 7c2 2 4 6 5 11l-4 3c-3-7-3-13-1-14m26 0c1 3 0 9-2 12l-4-2c2-5 4-10 6-10"/>`;
  }
  const compact = ears === 'round';
  return `<ellipse cx="16" cy="19" rx="${compact ? 8 : 6}" ry="${compact ? 5 : 7}" fill="${light}"/>
    <ellipse cx="44" cy="19" rx="${compact ? 8 : 6}" ry="${compact ? 5 : 7}" fill="${light}"/>
    <ellipse cx="16" cy="19" rx="3.3" ry="3" fill="${face}" stroke="none"/>
    <ellipse cx="44" cy="19" rx="3.3" ry="3" fill="${face}" stroke="none"/>`;
}

function bodyOf({ plan, body, light, face, accent, species }) {
  if (plan === 'spectre' || species === 'ghost') {
    return `<path fill="${body}" d="M18 37c-8-4-11 0-12 5 5 5 9 5 13 3 0 10 10 13 19 11 10-1 16-8 20-14-6 2-8 0-10-4 3-4 7-5 10-3-3-8-10-9-16-3Z"/>
      <path fill="${light}" stroke="none" d="M22 42c2 7 9 9 16 8-1 3-6 4-10 3-5-1-7-4-6-11Z"/>`;
  }
  if (species === 'coin') {
    return `<path fill="${body}" d="M37 18q14 1 17 14 2 17-11 24l-14 1Z"/>
      <path fill="${accent}" d="M36 22q10 3 12 13 1 10-6 15l-7 1Z" stroke="none"/>`;
  }
  if (species === 'robot') {
    return `<path fill="${light}" d="M16 43l-4 9 6 4h26l7-4-7-10Z"/>
      <path fill="${body}" d="M22 40h20l3 9-5 5H23l-5-5Z"/><circle cx="32" cy="48" r="2" fill="${accent}" stroke="none"/>`;
  }
  if (plan === 'waddle') {
    return `<path fill="${accent}" d="M18 51c-5 2-8 6-4 7h15l1-7m8 0c8 1 12 5 8 7H34l-1-6"/>
      <path fill="${body}" d="M19 30c-7 4-12 11-10 15 3 4 7 1 10-3-1 9 6 14 15 14 9 0 14-6 13-14 3 3 6 4 8 1 1-4-4-10-11-13Z"/>
      <ellipse cx="32" cy="44" rx="10" ry="9" fill="${face}" stroke="none"/>`;
  }
  if (plan === 'shelled') {
    return `<ellipse cx="23" cy="52" rx="7" ry="4" fill="${light}"/>
      <ellipse cx="44" cy="52" rx="7" ry="4" fill="${light}"/>
      <path fill="${body}" d="M17 43c0-11 9-19 21-19 13 0 20 9 20 17 0 8-11 12-24 12-11 0-17-4-17-10Z"/>
      <path fill="none" stroke="${light}" stroke-width="2.6" d="M39 32c8-1 14 4 13 9-1 4-7 6-14 7"/>`;
  }
  if (plan === 'wader') {
    return `<path fill="${accent}" d="M35 41c10 2 16-5 19-17 6 6 6 15 0 21-3 4-10 6-16 4Z"/>
      <path fill="${light}" d="M22 44l-2 10h-4c-3 0-4 4 0 4h9c2-2 4-6 4-10m11-4 1 10h4c4 0 4 4 0 4h-9l-3-11"/>
      <path fill="${body}" d="M19 44c-3-10 6-16 16-15 9 0 16 6 15 12-2 9-23 13-31 3Z"/>
      <path fill="${light}" stroke="none" d="M33 35c7-3 13-2 15 1-2 5-7 7-13 7Z"/>`;
  }
  return `<path fill="${light}" d="M44 47c11 1 16-6 13-12-2-4-9-4-10 0-1 2 1 3 3 3 0 4-4 6-8 4Z"/>
    <path fill="${body}" d="M16 45c0-9 8-15 19-15 10 0 17 5 17 12 0 6-3 9-9 11H25c-8 0-11-2-9-8Z"/>
    <path fill="${light}" d="M20 46c-3 3-5 7-3 9 2 2 11 2 13-1l1-6m9-2c-4 2-5 7-3 9 2 2 11 2 13-1l1-6"/>
    <path fill="${face}" stroke="none" d="M29 40c5 0 9 3 9 7 0 3-3 5-5 5-4-2-6-6-4-12Z"/>`;
}

function beadEyes(left, y, rise = 0) {
  return [0, 1].map(side => {
    const x = left + 15 * side;
    const cy = y - rise * side;
    return `<g stroke="none">
      <ellipse cx="${x + (side ? 4 : -4)}" cy="${cy + 4}" rx="2.85" ry="1.45" fill="#ff8098"/>
      <ellipse cx="${x}" cy="${cy}" rx="2.75" ry="2.94" fill="#261d33"/>
      <circle cx="${x - .85}" cy="${cy - 1.05}" r=".72" fill="#fffdf3"/>
    </g>`;
  }).join('');
}

function drawFish({ body, face, outline, detail, accent, species }) {
  if (species === 'jellyfish') {
    return `<g stroke="${outline}" stroke-width="${SILHOUETTE_WIDTH}" stroke-linecap="round" stroke-linejoin="round">
      <path d="M16 33c-3 10 5 10 2 17l-3 6m12-21c-6 7 5 9 2 16l-3 6m12-22c4 5-6 10-1 16l2 5m10-21c5 7-5 12 0 18" fill="none" stroke="${accent}" stroke-width="2.7"/>
      <path d="M9 34c2-13 12-17 23-17s21 5 23 17c-4 9-41 9-46 0Z" fill="${body}"/>
      <path d="M11 35c10 5 31 5 42 0-5 7-35 7-42 0Z" fill="${face}" stroke="none"/>
      ${beadEyes(24, 28)}
      <path d="M29 33q3 3 6 0" fill="none" stroke-width="1.15"/>
    </g>`;
  }
  if (species === 'octopus') {
    return `<g stroke="${outline}" stroke-width="${SILHOUETTE_WIDTH}" stroke-linecap="round" stroke-linejoin="round">
      <path d="M17 40c-5 2-10 10-7 14s9-1 12-6c-1 7 3 12 7 10 3-2 2-7 4-10 1 5 5 11 9 9 3-3-1-8-2-10 4 5 10 9 14 4 1-4-7-8-11-11Z" fill="${detail}"/>
      <path d="M11 40c0-15 9-24 21-24s22 11 23 23c-4 7-35 9-44 1Z" fill="${body}"/>
      <path d="M18 37c5 4 24 6 31 1-3 6-24 7-31-1Z" fill="${face}" stroke="none"/>
      ${beadEyes(24, 32)}
      <path d="M29 37q3 3 6 0" fill="none" stroke-width="1.15"/>
    </g>`;
  }
  const axolotl = species === 'axolotl';
  const seal = species === 'seal' || species === 'otter';
  return `<g stroke="${outline}" stroke-width="${SILHOUETTE_WIDTH}" stroke-linecap="round" stroke-linejoin="round">
    <path d="${axolotl || seal ? 'M22 43Q14 45 4 38q3 13 19 10Z' : 'M22 44Q12 43 7 28q-6 7 0 15-6 5-2 12 10-1 17-11Z'}" fill="${detail}"/>
    ${axolotl ? `<path d="M30 33l-8-13q5-4 10 5 0-9 5-10l1 15 7-8q5 1 1 10Z" fill="${accent}"/>`
      : seal ? '' : `<path d="M24 33q-1-12 9-16l7 14Z" fill="${detail}"/>`}
    <path d="M14 43c6-11 17-17 29-16 12 1 17 10 16 17-1 8-11 13-21 12-10-1-18-6-24-13Z" fill="${body}"/>
    <path d="M51 40q11 1 7 9-5 8-20 6 6-2 13-15Z" fill="${face}" stroke="none"/>
    <path d="M34 40q-4 9-15 13 1-13 15-13Z" fill="${accent}"/>
    <ellipse cx="46" cy="38" rx="3.45" ry="3.66" fill="#261d33" stroke="none"/>
    <ellipse cx="40" cy="42" rx="3.2" ry="1.58" fill="#ff8098" stroke="none"/>
    <circle cx="45" cy="36.7" r=".92" fill="#fffdf3" stroke="none"/>
    <path d="M53 45q2 2 4 .3" fill="none" stroke-width="1"/>
  </g>`;
}

function crestOfProfile({ motif, accent, outline }) {
  if (motif === 'knit-hat') return earsOf('hat', accent, accent, accent);
  if (motif === 'bonk-fan') return `<g data-motif="bonk-fan" fill="${accent}" stroke="${accent}" stroke-linecap="round">
    <path class="bonk-fan-stroke" stroke-width="4.4" d="M39 9 38 3"/><circle class="bonk-fan-dot" cx="39" cy="13" r="2.3" stroke="none"/>
    <path class="bonk-fan-stroke" stroke-width="4.4" d="m47 10 5-7"/><circle class="bonk-fan-dot" cx="47" cy="14" r="2.3" stroke="none"/>
    <path class="bonk-fan-stroke" stroke-width="4.4" d="m53 11 7-5"/><circle class="bonk-fan-dot" cx="53" cy="15" r="2.3" stroke="none"/>
  </g>`;
  if (motif === 'crown') return `<path fill="${accent}" d="M20 17 17 6l9 5 5-8 7 8 9-5-4 12Z"/>`;
  if (/^(diamond|emerald|tanzanite)$/.test(motif)) return `<path fill="${accent}" d="m25 14-1-6 7-5 7 5-1 6-6 4Z"/><path fill="none" stroke-width=".6" d="m24 8 7 3 7-3m-7 3v7"/>`;
  if (motif === 'antenna') return `<path stroke="${outline}" fill="none" d="M27 15 24 6m12 8 5-9"/><circle cx="24" cy="5" r="2" fill="${accent}"/><circle cx="41" cy="4" r="2" fill="${accent}"/>`;
  if (motif === 'bow') return `<path fill="${accent}" d="m30 12-11-7-2 11 13-1 12 3 2-11-14 5Z"/><circle cx="30" cy="13" r="3" fill="${accent}"/>`;
  if (motif === 'paperclip') return '<path fill="none" stroke-width="1.8" d="M27 16V7c0-6 10-6 10 0v9m-6-4V8c0-2 3-2 3 0v8"/>';
  if (motif === 'checkmark' || motif === 'cross') {
    return `<circle cx="30" cy="10" r="6" fill="${accent}"/><path fill="none" stroke-width="1.8" d="${motif === 'cross' ? 'm28 8 4 4m0-4-4 4' : 'm27 10 2 2 4-4'}"/>`;
  }
  return '';
}

function draw(profile) {
  if (profile.plan === 'swimmer') return drawFish(profile);
  const { plan, ears, head, light, face, outline, accent } = profile;
  const { roles, species } = profile;
  const headPath = Object.hasOwn(HEAD_SHAPES, species) ? HEAD_SHAPES[species]
    : 'M11 30c0-9 7-16 18-17 10-1 19 4 20 14 2 9-5 16-15 17-11 2-24-3-23-14Z';
  const bird = plan === 'waddle';
  const muzzle = bird
    ? `<path fill="${accent}" stroke-width="1.2" d="M25 35q5-4 11 0-1 5-6 5-4-1-5-5Z"/>`
    : `<path fill="${outline}" stroke="none" d="M27.5 34c0-1.6 5-1.6 5.2 0 .1 1.4-1.4 2.5-2.6 2.5s-2.7-1.1-2.6-2.5Z"/>
      <path fill="none" stroke-width="1.05" d="M30 36v1.5c-1 1.6-3.4 1.8-4.8.2m4.8-.2c1.2 1.6 3.6 1.8 4.8.2"/>`;
  return `<ellipse cx="32" cy="56.8" rx="24" ry="4" fill="#192620" opacity=".19"/>
    <g stroke="${outline}" stroke-width="${SILHOUETTE_WIDTH}" stroke-linecap="round" stroke-linejoin="round">
      ${bodyOf(profile)}
      ${ears === 'hat' ? '' : earsOf(ears, light, face, accent)}
      ${roles?.has('horn') ? `<path fill="${accent}" d="M31 19 37 4q2 0 5 16Z"/>` : ''}
      <path fill="${head}" d="${headPath}"/>
      <path fill="${face}" stroke="none" d="M14 33c3-4 7-5 12-3 3 2 5 2 9 0 4-3 9-1 11 1 0 7-7 11-15 11-9 0-15-3-17-9Z"/>
      ${ears === 'hat' ? earsOf(ears, light, face, accent) : ''}
      ${crestOfProfile(profile)}
      ${beadEyes(23, 29.5, 1)}
      ${muzzle}
      ${roles?.has('whisker') ? '<path stroke-width=".8" fill="none" d="M20 34l-8-2m8 4h-9m28-2 9-2m-9 4h10"/>' : ''}
    </g>`;
}

function svgBody(asset) {
  const source = asset?.asset ?? asset?.snapshot ?? asset;
  const { sheet } = portraitSubject(asset);
  const explicitMintDisagrees = source?.id && source?.mint && catalogueIdForMint(source.mint) !== source.id;
  const supplied = explicitMintDisagrees && sheet?.visualIdentity?.motif === 'bonk-fan'
    ? { ...sheet, visualIdentity: { ...sheet.visualIdentity, motif: null } } : sheet;
  const authored = !explicitMintDisagrees && source?.id && Object.hasOwn(AUTHORED, source.id) ? AUTHORED[source.id] : null;

  if (supplied?.palette) return draw(profileOf(supplied));
  if (authored) {
    const [plan, ears, body, head, light, face, outline, accent = face, motif] = authored;
    return draw({ plan, ears, body, head, light, face, outline, accent, motif });
  }
  const costume = petCostume([crestOf(source)]);
  return draw(profileOf(generatedSheet(costume), costume));
}

/** Local, decorative full-body art with a square viewport for either HTML or SVG. */
export function parkPortrait(asset, { size = 28 } = {}) {
  const pixels = Number.isFinite(size) && size > 0 ? size : 28;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${pixels}" height="${pixels}" viewBox="0 0 64 64" aria-hidden="true" focusable="false">${svgBody(asset)}</svg>`;
}
