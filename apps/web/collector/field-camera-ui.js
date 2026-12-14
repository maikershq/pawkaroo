import { createHabitatZoom } from '../baked/gestures.js';
import { mountIllustratedCamera } from './illustrated-camera.js';
import { appearanceKey } from './character-market-book.js';
import { PHOTO_MAX_BYTES } from './photo-book.js';

export const PHOTO_MOMENTS = { habitat: 'In habitat', play: 'At play', rest: 'At rest' };

export function photoSubjectKey(asset) {
  const identity = appearanceKey(asset);
  if (identity === 'solana') return 'native:solana';
  return identity ? 'mint:' + identity : 'catalogue:' + asset.id;
}

export function mountIllustratedHabitat(host, subject) {
  const controls = createHabitatZoom(host.ownerDocument);
  const camera = mountIllustratedCamera(host, { ...subject, controls });
  host.append(controls.group);
  return {
    ...camera,
    destroy() {
      camera.destroy();
      controls.group.remove();
    },
  };
}

export function mountFieldCamera({ root, illustration, book, profile }) {
  const find = id => root.querySelector('#' + id);
  const toggle = find('photo-open');
  const panel = find('photo-panel');
  const shutter = find('photo-shutter');
  const alternate = find('photo-use-illustration');
  const status = find('photo-status');
  const buttons = [...root.querySelectorAll('[data-moment]')];
  let subject = null;
  let session = null;
  let illustrated = null;
  let moment = 'habitat';
  let offerTimer;
  let flash;
  let flashTimer;

  function clearFlash() {
    clearTimeout(flashTimer);
    flash?.remove();
    flash = null;
  }

  function showFlash() {
    // Keep rapid retakes to one pulse and the exposure off both render canvases.
    if (flash) return;
    const hero = illustration.closest('.hero');
    if (!hero) return;
    flash = root.ownerDocument.createElement('span');
    flash.className = 'photo-flash';
    flash.setAttribute('aria-hidden', 'true');
    hero.append(flash);
    flashTimer = setTimeout(clearFlash, 450);
  }

  function isCurrent(visit) {
    return visit && visit === session && visit.owner === profile();
  }

  const activeIllustration = () => illustrated ?? subject?.illustratedView;

  function condition() {
    return activeIllustration()?.getState() ?? subject?.renderer?.getPhotoStudyState(subject.asset.id, moment) ?? 'unavailable';
  }

  function draw() {
    if (!session) return;
    const state = condition();
    alternate.hidden = Boolean(activeIllustration()) || !session.offerIllustration || state === 'ready';
    const recorded = session.slots.has(moment);
    for (const button of buttons) {
      const key = button.dataset.moment;
      button.setAttribute('aria-pressed', String(key === moment));
      button.setAttribute('aria-label', PHOTO_MOMENTS[key] + (session.slots.has(key) ? ', photographed' : ''));
      button.dataset.saved = String(session.slots.has(key));
      button.disabled = session.saving;
    }
    shutter.disabled = state !== 'ready' || !session.loaded || session.saving;
    shutter.textContent = session.saving ? 'Saving…' : recorded ? 'Replace photo' : 'Take photo';
    find('photo-count').textContent = session.loaded ? session.slots.size + ' of 3 moments' : '';
    const action = moment === 'play' ? (subject.swimming ? 'Snap your favorite toy as it floats by.' : 'Watch the toys change and catch your favorite in a photo.')
      : moment === 'rest' ? (subject.swimming ? 'Watch your swimmer settle in the water.' : 'Your creature settles down to rest.') : 'Photograph your creature in its habitat.';
    find('photo-hint').textContent = state === 'out-of-frame' ? (moment === 'play' ? 'Zoom out to fit your creature and its toy in the frame.' : 'Bring your creature back into view to take a photo.')
      : state === 'unavailable' ? 'This habitat could not open the camera. Close it and try again.'
      : state === 'preparing' ? 'Getting the moment ready…' : action;
  }

  function select(key) {
    if (!Object.hasOwn(PHOTO_MOMENTS, key) || !session || session.saving) return;
    moment = key;
    if (session.loaded) status.textContent = '';
    if (!activeIllustration() && !subject.renderer?.setPhotoStudy(subject.asset.id, key)) startIllustration();
    activeIllustration()?.setMoment(key);
    draw();
  }

  function startIllustration() {
    if (activeIllustration() || !session) return;
    subject.renderer?.clearPhotoStudy(subject.asset.id);
    illustration.hidden = false;
    illustrated = mountIllustratedHabitat(illustration, subject);
    illustrated.setMoment(moment);
    draw();
  }

  function close() {
    clearTimeout(offerTimer);
    clearFlash();
    session = null;
    illustrated?.destroy();
    illustrated = null;
    subject?.illustratedView?.setMoment('habitat');
    if (subject) subject.renderer?.clearPhotoStudy(subject.asset.id);
    illustration.hidden = true;
    panel.hidden = true;
    root.closest('.detail-exhibit').removeAttribute('data-camera');
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-label', 'Field camera');
    toggle.title = 'Field camera';
    status.textContent = '';
  }

  async function open() {
    if (!subject) return;
    const visit = { owner: profile(), slots: new Set(), loaded: false, saving: false, offerIllustration: false };
    session = visit;
    toggle.setAttribute('aria-expanded', 'true');
    toggle.setAttribute('aria-label', 'Close field camera');
    toggle.title = 'Close field camera';
    root.closest('.detail-exhibit').setAttribute('data-camera', '');
    panel.hidden = false;
    select('habitat');
    offerTimer = setTimeout(() => {
      if (isCurrent(visit)) { visit.offerIllustration = true; draw(); }
    }, 5000);
    try {
      const photos = await book.forSubject(visit.owner, subject.key);
      if (!isCurrent(visit)) return;
      visit.slots = new Set(photos.map(photo => photo.moment));
      visit.loaded = true;
      draw();
    } catch (error) {
      if (isCurrent(visit)) status.textContent = error.message + ' Close the camera and reopen to retry.';
    }
  }

  async function take() {
    const visit = session;
    if (!isCurrent(visit) || shutter.disabled || visit.saving) return;
    const { asset, key, biome } = subject;
    const chosen = moment;
    const replace = visit.slots.has(chosen);
    visit.saving = true;
    status.textContent = '';
    draw();
    try {
      const view = activeIllustration();
      const blob = await (view ? view.takePhoto(chosen) : subject.renderer.takeStudyPhoto(asset.id, chosen));
      if (!isCurrent(visit)) return;
      if (!(blob instanceof Blob) || blob.type !== 'image/jpeg' || !blob.size || blob.size > PHOTO_MAX_BYTES) {
        status.textContent = 'The moment moved out of frame. Try another shot.';
        return;
      }
      showFlash();
      const result = await book.save(visit.owner, { key, assetId: asset.id, name: asset.name, biome, moment: chosen, blob, takenAt: Date.now() }, { replace });
      if (!isCurrent(visit)) return;
      visit.slots.add(chosen);
      status.textContent = result.status === 'duplicate' ? 'Photo already saved. Choose Replace photo to retake it.'
        : visit.slots.size === 3 ? 'Study complete. All three moments are in your album.' : 'Photo saved to your album.';
    } catch (error) {
      if (isCurrent(visit)) status.textContent = error.message || 'Could not save this photo. Try again.';
    } finally {
      if (isCurrent(visit)) {
        visit.saving = false;
        draw();
      }
    }
  }

  toggle.addEventListener('click', () => session ? close() : void open());
  for (const button of buttons) button.addEventListener('click', () => select(button.dataset.moment));
  shutter.addEventListener('click', take);
  alternate.addEventListener('click', startIllustration);
  root.ownerDocument.addEventListener('zoofolio:photo-study', ({ detail }) => {
    if (session && detail?.assetId === subject?.asset.id && detail.moment === moment) draw();
  });

  return {
    dismiss() {
      if (!session) return false;
      close();
      toggle.focus({ preventScroll: true });
      return true;
    },
    freezeFrame() {
      return activeIllustration()?.freezeFrame?.() ?? null;
    },
    setSubject(value) {
      close();
      subject?.illustratedView?.destroy();
      subject = value;
      root.hidden = !value;
    },
    setAppearance(value) {
      if (subject) subject.appearance = value;
      activeIllustration()?.setAppearance(value);
    },
  };
}
