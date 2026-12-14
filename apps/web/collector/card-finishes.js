export const CARD_FINISHES = Object.freeze([
  Object.freeze({ id: 'full', label: 'Full Art', badge: 'FULL ART', itemId: null, priceUsdc: null }),
  Object.freeze({ id: 'manga', label: 'Manga Foil', badge: 'MANGA FOIL', itemId: null, priceUsdc: null }),
  Object.freeze({ id: 'gold', label: 'Gold Prism', badge: 'GOLD PRISM', itemId: 'card-gold-foil', priceUsdc: '5' }),
  Object.freeze({ id: 'obsidian', label: 'Obsidian Holo', badge: 'OBSIDIAN HOLO', itemId: 'card-obsidian-holo', priceUsdc: '5' }),
]);

const FINISH_MAP = new Map(CARD_FINISHES.map((entry) => [entry.id, entry]));

export function resolveCardFinish(value) {
  if (value === true) return 'manga';
  if (value === false || value == null) return 'full';
  return FINISH_MAP.has(value) ? value : 'full';
}

export function finishBadge(finish) {
  return FINISH_MAP.get(finish)?.badge ?? 'FULL ART';
}

function gradient(g, stops) {
  for (const [stop, color] of stops) g.addColorStop(stop, color);
  return g;
}

export function finishMetal(c, finish, W, H) {
  if (finish === 'gold') {
    return gradient(c.createLinearGradient(0, 0, W, H), [
      [0, '#b87a1c'], [.12, '#fff5bf'], [.24, '#f7c143'], [.38, '#fffce0'],
      [.52, '#e29e24'], [.68, '#ffea94'], [.82, '#c8841a'], [.94, '#fff8cf'], [1, '#b57618'],
    ]);
  }
  if (finish === 'obsidian') {
    return gradient(c.createLinearGradient(0, 0, W, H), [
      [0, '#3a2b78'], [.15, '#9d6dff'], [.3, '#4ef2e8'], [.46, '#d9b8ff'],
      [.62, '#2c5be8'], [.78, '#65ffdb'], [.9, '#b584ff'], [1, '#261f52'],
    ]);
  }
  return gradient(c.createLinearGradient(0, 0, W, H), [
    [0, '#8294d4'], [.08, '#ffffec'], [.16, '#92f9f8'], [.22, '#faf2ff'], [.31, '#d394ff'],
    [.43, '#fff3bb'], [.51, '#aaffea'], [.62, '#bdb3ff'], [.69, '#ffeaf1'], [.77, '#ffd97c'],
    [.88, '#82d7ff'], [.94, '#fffdf8'], [1, '#9897ec'],
  ]);
}

export function applyFinishOverlay(c, finish, W, H, preview = false) {
  if (finish === 'gold') {
    c.save();
    c.globalCompositeOperation = 'soft-light';
    c.fillStyle = gradient(c.createLinearGradient(0, 0, W, H), [
      [0, '#ffdf78cc'], [.5, '#fff6c788'], [1, '#c77c12cc'],
    ]);
    c.fillRect(0, 0, W, H);
    c.globalCompositeOperation = 'screen';
    c.fillStyle = gradient(c.createRadialGradient(W * .5, H * .34, 40, W * .5, H * .34, W * .75), [
      [0, '#fff7c244'], [.55, '#ffcc4d22'], [1, '#ffcc4d00'],
    ]);
    c.fillRect(0, 0, W, H);
    c.restore();
  } else if (finish === 'obsidian') {
    c.save();
    c.globalCompositeOperation = 'multiply';
    c.fillStyle = gradient(c.createLinearGradient(0, 0, 0, H), [
      [0, '#1e204acc'], [.5, '#151938aa'], [1, '#090b1eee'],
    ]);
    c.fillRect(0, 0, W, H);
    c.globalCompositeOperation = 'screen';
    c.fillStyle = gradient(c.createLinearGradient(0, 0, W, H), [
      [0, '#7c4dff36'], [.45, '#3fe0ad28'], [.8, '#ff77e926'], [1, '#2445ee38'],
    ]);
    c.fillRect(0, 0, W, H);
    c.restore();
  }
  if (preview) {
    c.save();
    c.translate(W / 2, H * .44);
    c.rotate(-0.32);
    c.fillStyle = '#101936cc';
    c.fillRect(-360, -44, 720, 88);
    c.strokeStyle = '#ffcc4d';
    c.lineWidth = 3;
    c.strokeRect(-360, -44, 720, 88);
    c.fillStyle = '#fff7e5';
    c.font = '800 32px system-ui, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('PREVIEW · UNLOCK TO SAVE', 0, 2);
    c.restore();
  }
}
