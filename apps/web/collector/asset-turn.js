import { HOLD_MS } from './pet-reactions.js';
import { gestureOf, SWIPE_SLOPE } from './swipe-plan.js';

const EDITABLE = 'input, select, textarea, [contenteditable]:not([contenteditable="false"])';
const DEAD_ZONE = 9;

/** The page owns horizontal travel. The lens owns pinch and zoomed stage drags. */
export function mountAssetTurn({ surface, stage, preview, onTurn, enabled = () => true }) {
  const document = surface.ownerDocument;
  const root = document.documentElement;
  const view = document.defaultView;
  const motion = view.matchMedia('(prefers-reduced-motion: reduce)');
  // Mobile WebViews count the offscreen neighbour in innerWidth. The
  // layout viewport still spans exactly one page, even during a drag.
  const pageWidth = () => root.clientWidth || view.innerWidth;
  let pointer;
  let suppressClick = false;
  let drag = 0;
  let velocity = 0;
  let pendingCommit;
  let active;
  let animation;
  let side;
  let peer;
  let cover;
  let fade;
  let deadline;

  function uncover() {
    clearTimeout(deadline);
    fade?.cancel();
    fade = null;
    cover?.remove();
    cover = null;
  }

  function place(page, direction) {
    peer = page;
    page.style.setProperty('--asset-side', direction === 'next' ? '100%' : '-100%');
    page.style.setProperty('--asset-top', view.scrollY + 'px');
    surface.append(page);
  }

  function move() {
    // Never reveal the body while a cold neighbour is being prepared.
    if (preview && !peer) return;
    surface.classList.add('asset-dragging');
    surface.style.setProperty('--asset-drag', drag + 'px');
  }

  function clearPeer() {
    side = null;
    peer?.remove();
    peer = null;
  }

  // Both pages ride the same transform. Only one inert, canvas-free neighbour
  // exists, and a late read cannot slip in after a reversal or a new gesture.
  function reveal(direction) {
    if (!preview || side?.direction === direction) return;
    clearPeer();
    const request = side = { direction };
    const show = page => {
      if (side !== request || !page) return;
      place(page, direction);
      move();
    };
    const result = preview(direction);
    if (result?.then) {
      surface.style.removeProperty('--asset-drag');
      result.then(show).catch(() => {}); // The actual visit reports any error.
    } else show(result);
  }

  function resetDrag() {
    clearPeer();
    pointer = null;
    drag = 0;
    velocity = 0;
    surface.classList.remove('asset-dragging');
    surface.style.removeProperty('--asset-drag');
  }

  function clearTransition() {
    root.classList.remove('asset-prev', 'asset-next');
    root.style.removeProperty('--asset-offset');
    root.style.removeProperty('--asset-duration');
    active = null;
  }

  function stopEffects() {
    pendingCommit = null;
    active?.skipTransition();
    clearTransition();
    animation?.cancel();
    animation = null;
  }

  function cancel() {
    uncover();
    stopEffects();
    resetDrag();
  }

  // A second swipe can start before paint. Finish the accepted turn once,
  // then detach its callbacks before tracking the next pointer.
  function settle(landed = false) {
    const commit = pendingCommit;
    const page = landed && commit && peer?.animate && !motion.matches ? peer : null;
    if (page) peer = null;
    cancel();
    if (!page) return commit?.();
    // Keep exactly the surface that just landed above the live page while
    // its WebGL context is rebound. Only input goes to the live controls.
    cover = page;
    page.classList.add('asset-cover');
    deadline = setTimeout(uncover, 1800);
    const revealLive = () => {
      if (cover !== page) return;
      fade = page.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 145, easing: 'ease-out' });
      fade.onfinish = () => { if (cover === page) uncover(); };
    };
    Promise.resolve(commit()).then(revealLive, revealLive);
  }

  function glide(target, timing) {
    const effect = animation = surface.animate([
      { transform: `translate3d(${drag}px, 0, 0)` },
      { transform: `translate3d(${target}px, 0, 0)` },
    ], { ...timing, fill: 'forwards' });
    effect.onfinish = () => { if (animation === effect) settle(true); };
  }

  function snapBack() {
    pointer = null;
    if (drag && !motion.matches && surface.animate) {
      glide(0, { duration: 155, easing: 'cubic-bezier(.22,.65,.32,1)' });
    } else resetDrag();
  }

  function slide(direction, commit, prepared) {
    stopEffects();
    if (motion.matches) { resetDrag(); return commit(); }
    if (prepared && prepared !== peer && surface.animate) {
      clearPeer();
      side = { direction };
      place(prepared, direction);
      move();
    }
    const sign = direction === 'next' ? 1 : -1;
    const width = pageWidth();
    const distance = Math.max(0, width + sign * drag);
    // Keep the same layer moving through release. Shorter travel and a fast
    // flick need less settling time than a slow, deliberate pull.
    const speed = Math.max(0, -sign * velocity);
    const duration = Math.round(Math.max(95, Math.min(245,
      (106 + 139 * distance / width) / (1 + .21 * speed))));
    const timing = { duration, easing: 'cubic-bezier(.22,.6,.35,1)' };
    if (peer && side.direction === direction && surface.animate) {
      pendingCommit = commit;
      glide(-sign * width, timing);
      return;
    }

    // Arrows and keyboard turns have no adjacent page under the finger.
    if (!document.startViewTransition) {
      const start = sign * distance;
      resetDrag();
      commit();
      animation = surface.animate?.([
        { transform: `translateX(${start}px)` }, { transform: 'none' },
      ], timing);
      return;
    }
    root.classList.add('asset-' + direction);
    root.style.setProperty('--asset-offset', drag + 'px');
    root.style.setProperty('--asset-duration', duration + 'ms');
    pendingCommit = commit;
    const transition = document.startViewTransition(() => {
      // Skipping a transition still runs its update, including after Back.
      if (active !== transition) return;
      pendingCommit = null;
      resetDrag();
      commit();
    });
    active = transition;
    transition.ready.catch(() => {}); // A later gesture can skip the snapshot.
    const done = () => { if (active === transition) clearTransition(); };
    transition.finished.then(done, done);
  }

  const selected = () => view.getSelection()?.isCollapsed === false;
  const panning = () => stage.classList.contains('zoomed') || stage.querySelector('[data-pannable="true"]');
  motion.addEventListener('change', () => {
    if (motion.matches) settle();
  });
  view.addEventListener('pointerdown', event => {
    suppressClick = false;
    if (pointer && event.pointerId !== pointer.id) snapBack();
  }, { capture: true, passive: true });

  surface.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.pointerType !== 'touch' || !enabled() || selected() ||
        event.target.closest?.(EDITABLE) || surface.querySelector('[data-camera]')) return;
    const moving = Boolean(pendingCommit);
    const onStage = !moving && stage.contains(event.target);
    if (onStage && panning()) return;
    if (active || animation) settle(true);
    if (moving) {
      // The touched neighbour just became the live page. Retain the pointer
      // on its stable parent, not the removed preview or departing controls.
      surface.setPointerCapture?.(event.pointerId);
      event.stopPropagation();
    }
    pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, onStage, width: pageWidth(), at: event.timeStamp, last: event.timeStamp, lastX: event.clientX };
  }, { capture: true, passive: true });

  function track(event) {
    if (event.pointerId !== pointer?.id) return;
    const dx = event.clientX - pointer.x;
    const dy = event.clientY - pointer.y;
    if (selected() || (pointer.onStage && panning())) return snapBack();
    if (!pointer.horizontal) {
      if (pointer.onStage && event.timeStamp - pointer.at >= HOLD_MS) return snapBack();
      if (Math.max(Math.abs(dx), Math.abs(dy)) < DEAD_ZONE) return;
      if (Math.abs(dx) < Math.abs(dy) * SWIPE_SLOPE) return snapBack();
      pointer.horizontal = true;
    }
    if (motion.matches) return;
    const dt = event.timeStamp - pointer.last;
    if (dt > 0) {
      const speed = (event.clientX - pointer.lastX) / dt;
      velocity = dt > 90 ? speed : .36 * velocity + .64 * speed;
      pointer.last = event.timeStamp;
      pointer.lastX = event.clientX;
    }
    drag = Math.max(-pointer.width, Math.min(pointer.width, dx));
    if (drag) reveal(drag < 0 ? 'next' : 'prev');
    move();
  }

  surface.addEventListener('pointermove', track, { passive: true });
  surface.addEventListener('pointerup', event => {
    track(event);
    if (event.pointerId !== pointer?.id) return;
    const direction = gestureOf({ dx: event.clientX - pointer.x, dy: event.clientY - pointer.y });
    suppressClick = direction !== 'tap';
    pointer = null;
    if (direction === 'tap' || !enabled() || !onTurn({ direction })) snapBack();
  }, { passive: true });
  for (const type of ['pointercancel', 'lostpointercapture']) {
    surface.addEventListener(type, event => {
      if (event.pointerId === pointer?.id) snapBack();
    });
  }
  // A swipe may start over a wallet button. Never let a compatibility click
  // trigger it on release. The next pointerdown resets this, as does a tap.
  surface.addEventListener('click', event => {
    if (!suppressClick || !event.detail) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    suppressClick = false;
  }, true);
  return { slide, cancel };
}
