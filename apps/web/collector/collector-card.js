import { exportPhoto } from './export-photo.js';
import { portraitUrl } from './portraits.js';
import { parkPortrait } from './park-portrait.js';
import { CARD_FINISHES } from './card-finishes.js';

export function imageAt(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Card art unavailable'));
    img.src = url;
  });
}

// Keep the park's WebGL camera untouched. Only an opened card asks for
// the larger pose. The two finishes reuse that same decoded image.
async function cardPortrait(subject, light) {
  try {
    const { renderParkPortrait } = await import('./portrait-renderer.js');
    const url = await renderParkPortrait(subject, { card: true, light });
    if (url) return await imageAt(url);
  } catch { /* Older WebViews can have no second graphics context. */ }
  const offline = portraitUrl(subject);
  if (offline) {
    try { return await imageAt(offline); } catch { /* Use the sheet directly. */ }
  }
  return imageAt('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(parkPortrait(subject, { size: 768 })));
}

export function mountCollectorCard(dialog, trigger, { isUnlocked, onUnlock } = {}) {
  const get = id => dialog.querySelector('#card-' + id);
  const card = get('image');
  const status = get('status');
  const save = get('save');
  const choices = CARD_FINISHES.map((spec) => ({ spec, button: get(spec.id) })).filter((entry) => entry.button);
  const print = dialog.querySelector('.card-print');
  let visit = 0;
  let subject = null;
  let habitat;
  let artwork;
  let finishIndex = 0;
  let saving = false;

  const currentChoice = () => choices[finishIndex] ?? choices[0];
  const locked = (spec) => Boolean(spec?.itemId && !(isUnlocked?.(spec.itemId)));

  function paint() {
    choices.forEach(({ button }, index) => {
      button.setAttribute('aria-pressed', String(index === finishIndex));
      button.disabled = saving;
    });
    if (!artwork) return;
    const { spec } = currentChoice();
    const isLocked = locked(spec);
    const { painter, design, world, avatar, wordmark } = artwork;
    painter(card, design, world, avatar, spec.id, wordmark, { preview: isLocked });
    const description = [design.name, spec.label, design.habitat, design.title, design.story];
    card.setAttribute('aria-label', description.join('. '));
    card.hidden = false;
    save.disabled = false;
    save.textContent = isLocked ? `Unlock · ${spec.priceUsdc} USDC` : 'Save card';
    status.textContent = isLocked ? `${spec.label} preview. Unlock once to export clean cards for every creature.` : '';
  }

  async function open() {
    if (!subject || dialog.open) return;
    if (artwork) release();
    const ticket = ++visit;
    const current = subject;
    const biome = habitat;
    status.textContent = 'Drawing your card…';
    save.disabled = true;
    paint();
    dialog.showModal();
    dialog.ownerDocument.dispatchEvent(new Event('zoofolio:card-visibility'));
    try {
      const { cardDesign, paintCard } = await import('./card-art.js');
      if (ticket !== visit || !dialog.open) return;
      const design = cardDesign(current, biome);
      const [world, avatar, wordmark] = await Promise.all([
        imageAt(new URL('./card-worlds.webp', import.meta.url).href), cardPortrait(current, design.shine),
        imageAt(new URL('../wordmark.svg', import.meta.url).href).catch(() => null),
      ]);
      if (ticket !== visit || !dialog.open) return;
      artwork = { design, painter: paintCard, world, avatar, wordmark };
      paint();
    } catch {
      if (ticket === visit && dialog.open) status.textContent = 'Could not draw this card. Close and reopen to try again.';
    }
  }

  async function saveImage() {
    if (!artwork || saving) return;
    const { spec } = currentChoice();
    if (locked(spec)) {
      onUnlock?.(spec.itemId);
      return;
    }
    const ticket = visit;
    saving = true;
    save.disabled = true;
    for (const { button } of choices) button.disabled = true;
    status.textContent = 'Preparing image…';
    try {
      const blob = await new Promise(resolve => card.toBlob(resolve, 'image/jpeg', .95));
      if (ticket !== visit || !dialog.open) return;
      const result = await exportPhoto({ blob });
      if (ticket === visit) status.textContent = {
        saved: 'Card saved.', cancelled: 'Save cancelled.', download: 'Card download started.',
      }[result];
    } catch {
      if (ticket === visit) status.textContent = 'Could not save this card. Try again.';
    } finally {
      if (ticket === visit) {
        saving = false;
        save.disabled = false;
        for (const { button } of choices) button.disabled = false;
      }
    }
  }

  function resetTilt() {
    print.removeAttribute('style');
  }

  function release() {
    visit++;
    artwork = null;
    saving = false;
    resetTilt();
    card.hidden = true;
    card.removeAttribute('aria-label');
    // Free the backing store while back on the live habitat.
    card.width = card.height = 1;
    status.textContent = '';
  }

  trigger.addEventListener('click', open);
  get('close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    release();
    dialog.ownerDocument.dispatchEvent(new Event('zoofolio:card-visibility'));
  });
  save.addEventListener('click', saveImage);
  choices.forEach(({ button }, index) => button.addEventListener('click', () => {
    if (saving || index === finishIndex) return;
    finishIndex = index;
    paint();
  }));

  print.addEventListener('pointermove', event => {
    if (!artwork || !event.isPrimary) return;
    const box = print.getBoundingClientRect();
    const relative = value => Math.max(-.5, Math.min(.5, value - .5));
    const x = relative((event.clientX - box.left) / box.width);
    const y = relative((event.clientY - box.top) / box.height);
    print.style.setProperty('--tilt-x', -y * 14 + 'deg');
    print.style.setProperty('--tilt-y', x * 14 + 'deg');
    print.style.setProperty('--glint', (50 + 85 * x - 24 * y) + '%');
  });
  for (const type of ['pointerleave', 'pointercancel', 'pointerup']) print.addEventListener(type, resetTilt);

  return {
    setSubject(next, biome) {
      if (dialog.open) dialog.close();
      if (artwork || !next) release();
      subject = next;
      habitat = biome;
      trigger.hidden = !next;
    },
    refresh() {
      if (dialog.open && artwork) paint();
    },
  };
}
