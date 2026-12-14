import { parkWalkPlan, sampleParkWalk } from './park-walk.js';
import { roomInWindow } from './park-window.js';
import { habitatRoomArt } from './views.js';
import { hasPortraitArt } from './portraits.js';
import { portraitSubject } from './park-portrait.js';

const FRAME_MS = 1000 / 24;

function appearanceKey({ resident, motion, plan }) {
  const { scale, gemTier, gemColor, sparks } = resident.appearance ?? {};
  return JSON.stringify([resident.symbol, motion, plan, scale, gemTier, gemColor, sparks, portraitSubject(resident).key]);
}

/** Only the visible rooms own a drawing, walk plan, textures or event handlers. */
export function mountParkWalkers(viewport, rooms, preparePortrait) {
  const view = viewport.ownerDocument.defaultView;
  const motion = view.matchMedia('(prefers-reduced-motion: reduce)');
  const visible = new Map();
  let slots = [];
  let layout;
  let bounds;
  let paused = false;
  let detail = false;
  let preparing = false;
  let request = 0;
  let elapsed = 0;
  let lastTime = null;

  // Keep the last good tile during a decode, failed request or zoom reversal.
  function chooseTile({ tile, overview, detail, ready }) {
    const wanted = detail ? tile : overview;
    const previous = detail ? overview : tile;
    if (!wanted.hasAttribute('href')) wanted.setAttribute('href', detail ? tile.dataset.detailSrc : overview.dataset.src);
    if (ready.has(wanted)) {
      previous.removeAttribute('href');
      ready.delete(previous);
    }
  }

  function chooseArt(actor) {
    actor.detail = detail;
    chooseTile(actor);
    const { image } = actor;
    if (!actor.closeUp) return;
    const url = detail ? actor.closeUp : actor.normal;
    if (url !== image.getAttribute('href')) image.setAttribute('href', url);
  }

  function draw(actor, seconds) {
    const { x, y, facing, moving, phase, turn, lift: gaitLift, lean, roll } = sampleParkWalk(actor.plan, seconds);
    const motion = actor.plan.motion;
    const beat = Math.sin(phase * 2 * Math.PI);
    // The fallback drawing moves at the waterline while its swim frames bake.
    const tilt = motion === 'swim' && !actor.strip ? beat * 3 : 0;
    const lift = motion === 'hover' ? Math.sin(seconds * 2) * .7
      : gaitLift + (motion === 'walk' && moving && !actor.strip ? Math.abs(beat) * 1.4 : 0);
    const rotation = facing * turn + tilt + lean + roll;
    const transform = `translate(${x.toFixed(2)} ${(y - lift).toFixed(2)}) scale(${facing} 1)${rotation ? ` rotate(${rotation.toFixed(2)})` : ''}`;
    if (transform !== actor.transform) {
      actor.node.setAttribute('transform', transform);
      actor.transform = transform;
    }
    const frame = moving ? Math.min(3, Math.floor(phase * 4)) : 0;
    if (actor.strip && actor.frame !== frame) {
      actor.strip.setAttribute('viewBox', `${64 * frame} 0 64 64`);
      actor.frame = frame;
    }
  }

  function tick(now) {
    request = 0;
    if (lastTime === null) lastTime = now;
    const steps = Math.floor((now - lastTime) / FRAME_MS);
    if (steps > 0) {
      const dt = steps * FRAME_MS;
      elapsed += dt / 1000;
      lastTime += dt;
      for (const actor of visible.values()) draw(actor, elapsed);
    }
    request = view.requestAnimationFrame(tick);
  }

  function updateLoop() {
    const shouldWalk = !paused && !motion.matches && visible.size > 0;
    if (shouldWalk && !request) request = view.requestAnimationFrame(tick);
    if (!shouldWalk) {
      if (request) view.cancelAnimationFrame(request);
      request = 0;
      lastTime = null;
    }
  }

  function release(link, actor) {
    visible.delete(link);
    actor.image?.removeEventListener('error', actor.onError);
    actor.tile.removeEventListener('load', actor.onTile);
    actor.overview.removeEventListener('load', actor.onTile);
    actor.tile.removeAttribute('href');
    actor.overview.removeAttribute('href');
    actor.image?.removeAttribute('href');
    actor.tile.parentNode.remove();
    link.querySelector('.habitat-marker').remove();
  }

  function mount(slot) {
    const { link, room, position } = slot;
    const { resident, biome, motion: mode, plan } = room;
    const art = habitatRoomArt(room, position);
    link.insertAdjacentHTML('beforebegin', art.tile);
    link.insertAdjacentHTML('beforeend', art.marker);
    const node = link.querySelector('.park-critter');
    const strip = node.querySelector('[data-walk-frames="4"]');
    const image = strip?.querySelector('image');
    const tile = link.previousElementSibling.querySelector('image[data-detail-src]');
    const actor = {
      slot, node, strip, image, tile, overview: tile.previousElementSibling, ready: new Set(),
      normal: image?.getAttribute('href'),
      closeUp: strip?.dataset.detailSrc,
      plan: parkWalkPlan(resident.id, biome, mode, plan),
      key: appearanceKey(room), needsArt: !hasPortraitArt(resident),
      onTile(event) {
        if (!event.target.hasAttribute('href')) return;
        actor.ready.add(event.target);
        chooseTile(actor);
      },
      onError() {
        if (image.getAttribute('href') !== actor.closeUp) return;
        actor.closeUp = null;
        image.setAttribute('href', actor.normal);
      },
    };
    visible.set(link, actor);
    tile.addEventListener('load', actor.onTile);
    actor.overview.addEventListener('load', actor.onTile);
    if (actor.closeUp) image.addEventListener('error', actor.onError);
    chooseArt(actor);
    draw(actor, motion.matches ? 0 : elapsed);
  }

  // Pick the next job from the live viewport after each bake. A quick pan
  // cannot leave an entire previous view queued in the offscreen renderer.
  async function prepareNext() {
    if (preparing) return;
    preparing = true;
    try {
      for (const [link, actor] of visible) {
        if (!actor.needsArt) continue;
        actor.needsArt = false;
        const resident = actor.slot.room.resident;
        await preparePortrait(resident);
        if (visible.get(link) !== actor || !hasPortraitArt(resident)) continue;
        release(link, actor);
        mount(actor.slot);
      }
    } finally {
      preparing = false;
    }
  }

  function sync() {
    for (const slot of slots) {
      const actor = visible.get(slot.link);
      const near = bounds && roomInWindow(slot.position, layout, bounds);
      if (!near) {
        if (actor) release(slot.link, actor);
      } else if (!actor) mount(slot);
      else if (actor.detail !== detail) chooseArt(actor);
    }
    updateLoop();
    if (visible.size) void prepareNext();
  }

  motion.addEventListener('change', () => {
    if (motion.matches) for (const actor of visible.values()) draw(actor, 0);
    updateLoop();
  });

  return {
    clear() {
      for (const [link, actor] of visible) release(link, actor);
      slots = [];
      updateLoop();
    },
    refresh(habitats, site) {
      layout = site;
      slots = [...rooms.querySelectorAll('.habitat-link')].map(link => {
        const index = Number(link.dataset.slot);
        const room = habitats[index];
        const slot = { link, room, position: site.positions[index] };
        const actor = visible.get(link);
        if (actor && actor.key === appearanceKey(room)) actor.slot = slot;
        else if (actor) release(link, actor);
        return slot;
      });
      sync();
    },
    setView(value, closeUp, freeze) {
      bounds = value;
      detail = closeUp;
      paused = freeze;
      sync();
    },
  };
}
