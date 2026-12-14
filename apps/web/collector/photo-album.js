import { exportPhoto } from './export-photo.js';
import { PHOTO_PAGE_SIZE } from './photo-book.js';
import { PHOTO_MOMENTS } from './field-camera-ui.js';

export function mountPhotoAlbum({ dialog, book, profile, onClose }) {
  const page = dialog.ownerDocument;
  const grid = dialog.querySelector('#photo-grid');
  const more = dialog.querySelector('#photo-more');
  const previous = dialog.querySelector('#photo-previous');
  const status = dialog.querySelector('#photo-album-status');
  const date = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  let ticket = 0;
  let owner = null;
  let offset = 0;
  let urls = [];

  function clearImages() {
    grid.replaceChildren();
    for (const url of urls) URL.revokeObjectURL(url);
    urls = [];
  }

  function card(photo, visit) {
    const figure = page.createElement('figure');
    const image = page.createElement('img');
    image.loading = 'lazy';
    image.alt = photo.name + ' · ' + PHOTO_MOMENTS[photo.moment] + ' · ' + photo.biome;
    image.src = URL.createObjectURL(photo.blob);
    urls.push(image.src);
    const enlarge = page.createElement('button');
    enlarge.className = 'photo-enlarge';
    enlarge.type = 'button';
    enlarge.setAttribute('aria-label', 'Enlarge ' + image.alt);
    enlarge.setAttribute('aria-expanded', 'false');
    enlarge.append(image);
    enlarge.addEventListener('click', () => {
      const expanded = figure.toggleAttribute('data-expanded');
      enlarge.setAttribute('aria-expanded', String(expanded));
      enlarge.setAttribute('aria-label', (expanded ? 'Reduce ' : 'Enlarge ') + image.alt);
    });
    const caption = page.createElement('figcaption');
    const title = page.createElement('strong');
    title.textContent = photo.name;
    const moment = page.createElement('span');
    moment.textContent = PHOTO_MOMENTS[photo.moment] + ' · ' + photo.biome;
    const when = page.createElement('small');
    when.textContent = date.format(photo.takenAt);
    const download = page.createElement('button');
    download.type = 'button';
    download.textContent = 'Save image';
    download.setAttribute('aria-label', 'Save image of ' + photo.name + ', ' + PHOTO_MOMENTS[photo.moment]);
    download.addEventListener('click', async () => {
      download.disabled = true;
      try {
        const outcome = await exportPhoto(photo);
        if (ticket === visit) status.textContent = { saved: 'Image saved.', cancelled: 'Save cancelled.', download: 'Image download started.' }[outcome];
      } catch (error) {
        if (ticket === visit) status.textContent = error.message || 'Image could not be exported.';
      } finally { download.disabled = false; }
    });
    caption.append(title, moment, when, download);
    figure.append(enlarge, caption);
    return figure;
  }

  async function load(start) {
    const visit = ++ticket;
    offset = start;
    clearImages();
    more.hidden = true;
    previous.hidden = !start;
    status.textContent = 'Opening photos…';
    try {
      const result = await book.page(owner, PHOTO_PAGE_SIZE, start);
      if (visit !== ticket || profile() !== owner) return;
      grid.replaceChildren(...result.photos.map(photo => card(photo, visit)));
      status.textContent = result.photos.length ? '' : 'Your album is empty. Choose a creature in Wildlife and open Field camera.';
      more.hidden = !result.hasMore;
    } catch (error) {
      if (visit === ticket) status.textContent = error.message + ' Reopen the album to retry.';
    }
  }

  more.addEventListener('click', () => void load(offset + PHOTO_PAGE_SIZE));
  previous.addEventListener('click', () => void load(Math.max(0, offset - PHOTO_PAGE_SIZE)));
  dialog.querySelector('#photo-album-close').addEventListener('click', onClose);
  dialog.addEventListener('cancel', event => { event.preventDefault(); onClose(); });
  return {
    show(visible) {
      if (!visible) {
        ++ticket;
        owner = null;
        if (dialog.open) dialog.close();
        clearImages();
        return;
      }
      if (dialog.open && owner === profile()) return;
      owner = profile();
      dialog.querySelector('#photo-origin').textContent = owner.startsWith('preview:') ? 'Preview album · kept on this device' : 'Wallet album · kept on this device';
      if (!dialog.open) dialog.showModal();
      void load(0);
    },
  };
}
