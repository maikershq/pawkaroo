import { parkPortrait, portraitSubject, PORTRAIT_ART_VERSION, sheetMotion } from './park-portrait.js';
import { escapeHtml } from './type.js';

const pictures = new Map();
const walks = new Map();
const closeUps = new Map();
const pending = new Map();
let baking = Promise.resolve();

async function loadManifest(directory, cache) {
  const response = await fetch(`./collector/${directory}/manifest.json?v=${PORTRAIT_ART_VERSION}`, { cache: 'no-cache' });
  if (!response.ok) return;
  for (const [id, entry] of Object.entries(await response.json())) {
    if (/^[A-Za-z0-9-]{1,80}$/.test(id) && entry?.file === `${id}.webp`
        && /^(?:catalogue|[0-9a-f]{20})$/.test(entry.key) && /^[0-9a-f]{16}$/.test(entry.rev)
        && (entry.mode === 'walk' || entry.mode === 'swim')) {
      cache.set(id, { key: entry.key, sheetKey: entry.sheetKey, mode: entry.mode, url: `collector/${directory}/${entry.file}?v=${entry.rev}` });
    }
  }
}

/** Ship real transparent character renders so Home can open fully drawn offline. */
export async function loadBundledPortraits() {
  await Promise.allSettled([
    loadManifest('portraits', pictures), loadManifest('walks', walks), loadManifest('walks-hd', closeUps),
  ]);
}

function artFor(cache, subject) {
  if (!subject.key) return null;
  const entry = cache.get(subject.id);
  return entry?.key === subject.key || entry?.sheetKey === subject.key ? entry : null;
}

export const portraitUrl = (asset) => artFor(pictures, portraitSubject(asset))?.url;
// The strip is separate from the still portrait so a caller can paint the
// first frame immediately and upgrade motion only when the matching identity
// checked strip is already available.
export function portraitWalkUrl(asset, detail = false) {
  const subject = portraitSubject(asset);
  return (detail && artFor(closeUps, subject)?.url) || artFor(walks, subject)?.url;
}
export const rememberedPortraitUrl = (id) => pictures.get(id)?.url;

export function hasPortraitArt(asset) {
  const subject = portraitSubject(asset);
  return Boolean(artFor(pictures, subject) && artFor(walks, subject));
}

export function portraitMotion(asset) {
  const subject = portraitSubject(asset);
  return artFor(walks, subject)?.mode ?? artFor(pictures, subject)?.mode ?? subject.mode;
}

export function residentArt(asset, size) {
  const url = portraitUrl(asset);
  if (!url) return parkPortrait(asset, { size });
  return `<svg width="${size}" height="${size}" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><image href="${escapeHtml(url)}" width="64" height="64"/></svg>`;
}

export function walkingArt(asset, size) {
  const subject = portraitSubject(asset);
  const entry = artFor(walks, subject);
  if (!entry) return residentArt(asset, size);
  const detail = artFor(closeUps, subject);
  const source = detail?.mode === entry.mode ? ` data-detail-src="${escapeHtml(detail.url)}"` : '';
  return `<svg width="${size}" height="${size}" viewBox="0 0 64 64" overflow="hidden" data-walk-frames="4" data-walk-mode="${entry.mode}"${source} aria-hidden="true" focusable="false"><image href="${escapeHtml(entry.url)}" width="256" height="64" preserveAspectRatio="none"/></svg>`;
}

/** Render current identity when a mint or its metadata arrives after this APK was built. */
export function ensurePortrait(asset, familiarOf) {
  const subject = portraitSubject(asset);
  const { id, key } = subject;
  if (!key) return Promise.resolve(null);
  const picture = artFor(pictures, subject);
  if (picture && artFor(walks, subject)) return Promise.resolve(picture.url);
  const request = `${id}:${key}`;
  if (pending.has(request)) return pending.get(request);
  const ready = baking.then(async () => {
    const familiar = asset.sheet ? asset : await Promise.resolve().then(() => familiarOf(id)).catch(() => null);
    const sheet = familiar?.sheet ?? subject.sheet;
    const design = sheet ? { ...familiar, sheet } : familiar ?? asset;
    const mode = sheetMotion(sheet);
    const { renderParkPortrait } = await import('./portrait-renderer.js');
    const url = picture?.url ?? await renderParkPortrait(design);
    if (url) {
      pictures.set(id, { key, mode, url });
      const walk = await renderParkPortrait(design, { walking: true });
      if (walk) walks.set(id, { key, mode, url: walk });
    }
    return url;
  }).catch(() => null).finally(() => pending.delete(request));
  pending.set(request, ready);
  baking = ready;
  return ready;
}
