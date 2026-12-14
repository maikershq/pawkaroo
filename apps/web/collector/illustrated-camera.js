import { playAt } from './play-cycle.js';
import { drawPlayToy } from './illustrated-toys.js';
import { parkPortrait } from './park-portrait.js';
import { habitatSky } from './habitat-sky.js';
import { plateContact, plateUrl, pocketHabitat } from './pocket-habitat.js';
import { fitPlate, SKY } from '../baked/fit.js';
import { capturePhotoFrame, PHOTO_MAX_EDGE } from './photo-jpeg.js';
import { portraitUrl, portraitWalkUrl } from './portraits.js';
import { clampView, panTo as panLensTo, ZOOM, zoomTo as zoomLensTo } from '../vendor/baked/pet-view.js';

const MOMENTS = ['habitat', 'play', 'rest'];
const FRAME_INTERVAL = 1000 / 30;
const LENS_STEP = Math.SQRT2;
const ROAM_SPEED = .065;
const ROAM_STRIDE = .022;
const ROAM_TURN_PAUSE = .55;

function loadArt(view, source) {
  return new Promise((resolve) => {
    const image = new view.Image();
    const finish = (result) => {
      image.onload = null;
      image.onerror = null;
      resolve(result);
    };
    image.onload = () => finish(image.naturalWidth && image.naturalHeight ? image : null);
    image.onerror = () => finish(null);
    image.src = source;
  });
}

async function loadResident(view, asset) {
  const url = portraitUrl(asset);
  const portrait = url && await loadArt(view, url);
  if (portrait) return portrait;
  // The park portrait uses the supplied/current mint sheet and is a standalone
  // SVG, so even a new discovery can be painted without a bundled WebP or GPU.
  const art = parkPortrait(asset, { size: 256 });
  return loadArt(view, `data:image/svg+xml;charset=utf-8,${encodeURIComponent(art)}`);
}

function loadWalkStrip(view, asset) {
  const url = portraitWalkUrl(asset, true);
  return url ? loadArt(view, url) : Promise.resolve(null);
}

// A leg's frame comes from its distance, never wall clock time. This keeps the
// four baked contacts planted when a resident reaches its turnaround point.
function roamLeg(from, to, time, duration) {
  const distance = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const steps = Math.max(1, Math.round(distance / ROAM_STRIDE));
  const progress = time / duration;
  const eased = progress * progress * (3 - 2 * progress);
  return {
    x: from[0] + (to[0] - from[0]) * eased,
    y: from[1] + (to[1] - from[1]) * eased,
    facing: Math.sign(to[0] - from[0]),
    frame: Math.floor((eased * steps % 1) * 4),
  };
}

// A triangle inside the same convex clearing as the live walker. Start and
// finish at the portrait's perch, even in an off-centre signature habitat.
function roamRoute({ anchor, walk }) {
  const end = side => plateContact(walk.point(side * .82, -.12), walk.height);
  const points = [anchor, end(1), end(-1), anchor];
  const legs = points.slice(1).map((to, i) => {
    const from = points[i];
    const travel = Math.hypot(to[0] - from[0], to[1] - from[1]) / ROAM_SPEED;
    return { from, to, travel, duration: travel + ROAM_TURN_PAUSE };
  });
  const duration = legs.reduce((sum, leg) => sum + leg.duration, 0);
  return elapsed => {
    let time = elapsed % duration;
    for (const leg of legs) {
      if (time < leg.travel) return roamLeg(leg.from, leg.to, time, leg.travel);
      if (time < leg.duration) {
        const facing = Math.sign(leg.to[0] - leg.from[0]);
        const turning = leg.to !== anchor && time - leg.travel >= ROAM_TURN_PAUSE / 2;
        return { x: leg.to[0], y: leg.to[1], facing: turning ? -facing : facing, frame: 0 };
      }
      time -= leg.duration;
    }
    return { x: anchor[0], y: anchor[1], facing: 1, frame: 0 };
  };
}

function ellipse(context, x, y, width, height, color, lineWidth = 0) {
  context.beginPath();
  context.ellipse(x, y, width, height, 0, 0, Math.PI * 2);
  if (lineWidth) {
    context.lineWidth = lineWidth;
    context.strokeStyle = color;
    context.stroke();
  } else {
    context.fillStyle = color;
    context.fill();
  }
}

// Use the very same plate coordinates for drawing and shutter eligibility.
function playLayout(frame, anchor, swimming, scale, elapsed, reduced) {
  const [baseX, baseY] = anchor;
  const range = swimming ? .062 : .075;
  const { size, left, top } = frame;
  const { reach, squash, jump, turn, toys } = playAt(elapsed, swimming, reduced);
  const radius = size * (swimming ? .033 : .038) * scale;
  const start = left + size * (baseX - range * .38);
  const y = top + size * baseY;
  const surface = y + size * (swimming ? .018 : .027);
  const props = toys.map(toy => ({
    ...toy,
    water: swimming,
    time: reduced ? 0 : elapsed,
    radius: radius * toy.scale,
    x: start + radius * (swimming ? 2.64 : 3.05) + size * range * toy.away,
    y: surface - radius * toy.height,
    lift: radius * (toy.height - (swimming ? 0 : toy.scale)),
  }));
  return {
    x: start + reach * radius, y, crouch: squash, lift: jump * radius,
    lean: .11 * reach + .29 * turn - .07 * jump, props,
  };
}

function paintCharm(context, x, y, body, crouch, lift, appearance) {
  const gems = Math.max(0, Math.min(3, Number(appearance?.gemTier) || 0));
  if (gems) {
    const size = body * .078;
    const cx = x + body * .15;
    const cy = y - lift - body * crouch * .61;
    context.fillStyle = appearance?.gemColor ?? '#f5c753';
    for (let index = 0; index < gems; index++) {
      const offset = (index - (gems - 1) / 2) * size * 1.15;
      context.beginPath();
      context.moveTo(cx + offset, cy - size);
      context.lineTo(cx + offset + size * .72, cy);
      context.lineTo(cx + offset, cy + size);
      context.lineTo(cx + offset - size * .72, cy);
      context.closePath();
      context.fill();
    }
  }
  const sparks = Math.max(0, Math.min(3, Number(appearance?.sparks) || 0));
  for (let index = 0; index < sparks; index++) {
    const angle = index * 2.3 + .4;
    ellipse(context, x + Math.cos(angle) * body * .34, y - lift - body * crouch * .55 + Math.sin(angle) * body * .22,
      body * .018, body * .018, '#fff5c9');
  }
}

function paintScene(context, frame, artwork, { anchor, route, swimming, scale, moment, elapsed, reduced, appearance }) {
  const { plate, resident, strip } = artwork;
  const { width, height, size, left, top, background } = frame;
  const [baseX, baseY] = anchor;
  const playing = moment === 'play';
  const resting = moment === 'rest';
  const play = playing && playLayout(frame, anchor, swimming, scale, elapsed, reduced);
  const breath = reduced ? 0 : Math.sin(elapsed * 2.5);
  const settle = reduced ? 1 : .65 + Math.min(elapsed / .75, 1) * .35;
  // A single portrait cannot show planted feet while crossing the ground. Keep
  // it still; when the optional four-frame strip is ready, travel and frames
  // share the same route distance instead.
  const roaming = moment === 'habitat' && strip && !reduced;
  const roam = roaming ? route(elapsed) : { x: baseX, y: baseY, facing: 1, frame: 0 };
  const x = playing ? play.x : left + size * roam.x;
  const y = playing ? play.y : top + size * roam.y;
  const body = size * (swimming ? .235 : .294) * scale;
  const crouch = playing ? play.crouch : resting ? (swimming ? .78 : .67) + (1 - settle) * .34 + breath * .025 : 1;
  const lift = playing ? play.lift : !resting && swimming ? size * (.005 + breath * .006) : 0;

  context.fillStyle = background;
  context.fillRect(0, 0, width, height);
  if (artwork.sky) context.drawImage(artwork.sky, 0, 0, width, height);
  if (frame.pocket) {
    context.save();
    context.shadowColor = '#643c6138';
    context.shadowBlur = size * .028;
    context.shadowOffsetY = size * .028;
  }
  context.drawImage(plate, left, top, size, size);
  if (frame.pocket) context.restore();

  if (swimming) {
    ellipse(context, x, y, body * .39, body * .10, '#c2fdf6ac', body * .015);
  } else {
    ellipse(context, x, y + body * .015, body * .28, body * .051, '#40372735');
  }

  context.save();
  context.translate(x, y - lift);
  context.rotate(resting ? -.16 * settle : playing ? play.lean : breath * .025);
  context.scale(roam.facing, 1);
  // Place the paws on the ground, or the body at the water's surface.
  const baseline = swimming ? .74 : .875;
  if (roaming) {
    const frameWidth = strip.naturalWidth / 4;
    context.drawImage(strip, frameWidth * roam.frame, 0, frameWidth, strip.naturalHeight,
      -body / 2, -body * crouch * baseline, body, body * crouch);
  } else {
    context.drawImage(resident, -body / 2, -body * crouch * baseline, body, body * crouch);
  }
  context.restore();
  paintCharm(context, x, y, body, crouch, lift, appearance);

  if (swimming) {
    ellipse(context, x - body * .07, y + body * .072, body * .25, body * .06, '#ecfff4a8', body * .013);
  }

  if (playing) for (const prop of play.props) drawPlayToy(context, prop);
}

function pointInCanvas(canvas, point) {
  const bounds = canvas.getBoundingClientRect();
  return {
    x: (point.x - bounds.left) / Math.max(1, bounds.width),
    y: (point.y - bounds.top) / Math.max(1, bounds.height),
  };
}

function pinchPoints(points, canvas) {
  const [first, second] = points.values();
  return {
    distance: Math.max(1, Math.hypot(first.x - second.x, first.y - second.y)),
    midpoint: pointInCanvas(canvas, { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 }),
  };
}

/**
 * Canvas fallback for an Asset Detail. The lens is plate-relative, so a resize
 * keeps its crop, while the scaled scene still includes the original letterbox.
 * `controls` may contain zoomIn, zoomOut and reset buttons; bindLensControls
 * accepts the same shape when a detail view creates controls later.
 */
export function mountIllustratedCamera(container, { asset, biome, swimming = false, appearance, controls } = {}) {
  const document = container.ownerDocument;
  const view = document.defaultView;
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', { alpha: false });
  const source = asset?.asset ?? asset?.snapshot ?? asset;
  const assetId = source?.id ?? source?.mint;
  const motion = view.matchMedia('(prefers-reduced-motion: reduce)');
  const location = pocketHabitat(assetId, biome) ? biome : 'quarry';
  const pocket = pocketHabitat(assetId, location, swimming);
  const anchor = pocket.anchor;
  const route = roamRoute(pocket);
  const portraitScale = pocket.portrait / (swimming ? .235 : .294);
  let artwork;
  let frame;
  let destroyed = false;
  let failed = !context || !assetId;
  let onscreen = true;
  let moment = 'habitat';
  let revision = 0;
  let appearanceState = appearance ?? {};
  // During play leave headroom for the largest jump and space for the toy.
  const sceneScale = () => (appearanceState.scale ?? 1) * (moment === 'play' ? Math.min(1.23, portraitScale) : portraitScale);
  let scale = sceneScale();
  let elapsed = 0;
  let lastFrame;
  let animation = null;
  let published;
  let lens = clampView();
  let unbindControls = () => {};
  let currentControls;
  const pointers = new Map();
  let pinch;

  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', `${source?.name ?? 'Familiar'} in ${location}`);
  Object.assign(canvas.style, {
    display: 'block', width: '100%', height: '100%', touchAction: 'none', visibility: 'hidden',
  });
  container.append(canvas);

  function getState() {
    if (destroyed || failed) return 'unavailable';
    if (!artwork || !frame) return 'preparing';
    if (!onscreen || document.hidden || !subjectFitsLens()) return 'out-of-frame';
    return 'ready';
  }

  function subjectFitsLens() {
    if (!frame) return false;
    const [baseX, baseY] = anchor;
    const resting = moment === 'rest';
    const body = frame.size * (swimming ? .235 : .294) * scale;
    const play = moment === 'play' && playLayout(frame, anchor, swimming, scale, elapsed, motion.matches);
    const crouch = play ? play.crouch : resting ? (swimming ? .78 : .67) : 1;
    const roaming = moment === 'habitat' && artwork?.strip && !motion.matches;
    const roam = roaming ? route(elapsed) : { x: baseX, y: baseY };
    const x = play ? play.x : frame.left + frame.size * roam.x;
    const y = play ? play.y - play.lift : frame.top + frame.size * roam.y;
    const bounds = {
      left: (x - body * .56) / frame.width,
      right: (x + body * .56) / frame.width,
      top: (y - body * crouch * .95 - body * .06) / frame.height,
      bottom: (y + body * .12) / frame.height,
    };
    if (play) {
      for (const prop of play.props) {
        const radius = prop.radius * 1.22;
        bounds.left = Math.min(bounds.left, (prop.x - radius) / frame.width);
        bounds.right = Math.max(bounds.right, (prop.x + radius) / frame.width);
        bounds.top = Math.min(bounds.top, (prop.y - radius) / frame.height);
        bounds.bottom = Math.max(bounds.bottom, (prop.y + radius) / frame.height);
      }
    }
    const half = .5 / lens.zoom;
    const view = { left: lens.centre.x - half, right: lens.centre.x + half,
      top: 1 - lens.centre.y - half, bottom: 1 - lens.centre.y + half };
    return bounds.left >= view.left && bounds.right <= view.right
      && bounds.top >= view.top && bounds.bottom <= view.bottom;
  }

  function publish() {
    const state = getState();
    container.dataset.illustrationState = state;
    const key = `${moment}:${state}`;
    if (key === published) return;
    published = key;
    document.dispatchEvent(new view.CustomEvent('zoofolio:photo-study', {
      detail: { assetId, moment, state },
    }));
  }

  function draw() {
    if (!artwork || !frame) return;
    context.save();
    context.beginPath();
    context.rect(0, 0, frame.width, frame.height);
    context.clip();
    // Zoom the full frame, rather than only its square plate, so screenshots
    // preserve the responsive letterbox and match what the detail displays.
    context.translate(frame.width / 2, frame.height / 2);
    context.scale(lens.zoom, lens.zoom);
    context.translate(-lens.centre.x * frame.width, -(1 - lens.centre.y) * frame.height);
    paintScene(context, frame, artwork, { anchor, route, swimming, scale, moment, elapsed, reduced: motion.matches, appearance: appearanceState });
    context.restore();
    canvas.style.visibility = 'visible';
  }

  function syncControls() {
    if (!currentControls) return;
    if (currentControls.zoomIn) currentControls.zoomIn.disabled = lens.zoom >= ZOOM.max;
    if (currentControls.zoomOut) currentControls.zoomOut.disabled = lens.zoom <= ZOOM.min;
    if (currentControls.reset) currentControls.reset.disabled = lens.zoom <= ZOOM.min
      && lens.centre.x === .5 && lens.centre.y === .5;
  }

  function paintLens() {
    canvas.dataset.zoom = String(lens.zoom);
    canvas.dataset.pannable = String(lens.zoom > ZOOM.min);
    if (artwork && frame) draw();
  }

  function setLens(next) {
    const bounded = clampView(next);
    if (bounded.zoom === lens.zoom && bounded.centre.x === lens.centre.x && bounded.centre.y === lens.centre.y) return lens;
    lens = bounded;
    revision++;
    paintLens();
    syncControls();
    publish();
    return lens;
  }

  function zoomTo(next, anchor = { x: .5, y: .5 }) {
    const requested = typeof next === 'number' ? next : next?.zoom;
    const target = Number.isFinite(requested) ? requested : lens.zoom;
    const point = typeof next === 'object' && next?.anchor ? next.anchor : anchor;
    const origin = typeof next === 'object' && next?.origin ? next.origin : point;
    return setLens(zoomLensTo({ view: lens, zoom: target, anchor: point, origin }));
  }

  function panTo(dx, dy) {
    const delta = typeof dx === 'object' ? dx : { dx, dy };
    return setLens(panLensTo({ view: lens, dx: delta?.dx, dy: delta?.dy }));
  }

  function bindLensControls(next) {
    unbindControls();
    currentControls = next ?? null;
    if (!currentControls) return unbindControls;
    const zoomIn = () => zoomTo(lens.zoom * LENS_STEP);
    const zoomOut = () => zoomTo(lens.zoom / LENS_STEP);
    const reset = () => setLens();
    currentControls.zoomIn?.addEventListener('click', zoomIn);
    currentControls.zoomOut?.addEventListener('click', zoomOut);
    currentControls.reset?.addEventListener('click', reset);
    unbindControls = () => {
      currentControls?.zoomIn?.removeEventListener('click', zoomIn);
      currentControls?.zoomOut?.removeEventListener('click', zoomOut);
      currentControls?.reset?.removeEventListener('click', reset);
      currentControls = null;
      unbindControls = () => {};
    };
    syncControls();
    return unbindControls;
  }

  const sceneVisible = () => !destroyed && !failed && artwork && frame && onscreen && !document.hidden
    && !document.getElementById?.('collector-card')?.open;

  function tick(now) {
    animation = null;
    if (!sceneVisible() || motion.matches) return;
    if (lastFrame === undefined || now - lastFrame >= FRAME_INTERVAL) {
      if (lastFrame !== undefined) elapsed += Math.min((now - lastFrame) / 1000, .1);
      lastFrame = now;
      draw();
      publish();
    }
    animation = view.requestAnimationFrame(tick);
  }

  function sync() {
    if (destroyed) return;
    const visible = sceneVisible();
    if (visible) draw();
    if (visible && !motion.matches) {
      if (animation === null) animation = view.requestAnimationFrame(tick);
    } else {
      if (animation !== null) view.cancelAnimationFrame(animation);
      animation = null;
      lastFrame = undefined;
    }
    publish();
  }

  function beginPinch() {
    pinch = { ...pinchPoints(pointers, canvas), lens };
  }

  function pointerDown(event) {
    if (destroyed || event.button !== 0) return;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    try { canvas.setPointerCapture(event.pointerId); } catch { /* Pointer may have ended. */ }
    if (pointers.size >= 2) beginPinch();
  }

  function pointerMove(event) {
    const previous = pointers.get(event.pointerId);
    if (!previous) return;
    const point = { x: event.clientX, y: event.clientY };
    pointers.set(event.pointerId, point);
    if (pointers.size >= 2 && pinch) {
      const next = pinchPoints(pointers, canvas);
      zoomTo({ zoom: pinch.lens.zoom * next.distance / pinch.distance, origin: pinch.midpoint, anchor: next.midpoint });
      event.preventDefault();
      return;
    }
    if (lens.zoom <= ZOOM.min) return;
    const bounds = canvas.getBoundingClientRect();
    panTo((point.x - previous.x) / Math.max(1, bounds.width), (point.y - previous.y) / Math.max(1, bounds.height));
    event.preventDefault();
  }

  function pointerEnd(event) {
    if (!pointers.delete(event.pointerId)) return;
    if (pointers.size >= 2) beginPinch();
    else pinch = null;
  }

  function wheel(event) {
    if (destroyed || !event.deltaY) return;
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? canvas.getBoundingClientRect().height : 1;
    zoomTo({ zoom: lens.zoom * Math.exp(-event.deltaY * unit * .002), anchor: pointInCanvas(canvas, { x: event.clientX, y: event.clientY }) });
    event.preventDefault();
  }

  function freezeFrame() {
    if (!frame || !artwork || destroyed) return null;
    const frozen = document.createElement('canvas');
    const frozenContext = frozen.getContext?.('2d');
    if (!frozenContext) return null;
    frozen.width = canvas.width;
    frozen.height = canvas.height;
    frozen.setAttribute?.('aria-hidden', 'true');
    Object.assign(frozen.style ?? {}, { display: 'block', width: canvas.style.width, height: canvas.style.height });
    frozenContext.drawImage(canvas, 0, 0);
    return frozen;
  }

  function measure() {
    if (destroyed) return;
    if (failed) {
      publish();
      return;
    }
    const bounds = container.getBoundingClientRect();
    if (bounds.width <= 0 || bounds.height <= 0) {
      frame = null;
    } else {
      const edge = Math.max(bounds.width, bounds.height);
      const ratio = Math.min(1200, Math.max(PHOTO_MAX_EDGE, edge * (view.devicePixelRatio || 1))) / edge;
      const width = Math.max(1, Math.round(bounds.width * ratio));
      const height = Math.max(1, Math.round(bounds.height * ratio));
      if (width !== frame?.width || height !== frame?.height) {
        canvas.width = width;
        canvas.height = height;
        const box = pocket && fitPlate({ width, height, sky: SKY * ratio });
        const size = box ? box.side : Math.min(width, height);
        const background = context.createRadialGradient(width * .36, height * .32, 0, width * .50, height * .48, Math.max(width, height) * .65);
        background.addColorStop(0, '#fffae4');
        background.addColorStop(1, swimming ? '#cbddd8' : '#d7e3c2');
        frame = { width, height, size, left: (width - size) / 2, top: box?.top ?? (height - size) / 2, background, pocket };
      }
    }
    sync();
  }

  const resize = view.ResizeObserver ? new view.ResizeObserver(measure) : null;
  const intersection = view.IntersectionObserver ? new view.IntersectionObserver(([entry]) => {
    onscreen = entry.isIntersecting;
    sync();
  }) : null;
  resize?.observe(container);
  intersection?.observe(container);
  if (!resize) view.addEventListener('resize', measure);
  motion.addEventListener('change', sync);
  document.addEventListener('visibilitychange', sync);
  document.addEventListener('zoofolio:card-visibility', sync);
  canvas.addEventListener('pointerdown', pointerDown);
  view.addEventListener('pointermove', pointerMove, true);
  view.addEventListener('pointerup', pointerEnd, true);
  view.addEventListener('pointercancel', pointerEnd, true);
  canvas.addEventListener('lostpointercapture', pointerEnd);
  canvas.addEventListener('wheel', wheel, { passive: false });
  measure();
  bindLensControls(controls);

  if (!failed) {
    const plate = plateUrl(assetId, location);
    Promise.all([loadArt(view, plate), loadResident(view, asset), loadArt(view, habitatSky(location, assetId))]).catch(() => []).then((images) => {
      if (destroyed) return;
      if (images[0] && images[1]) {
        artwork = { plate: images[0], resident: images[1], sky: images[2], strip: null };
        // Motion is an enhancement: do not make the first painted frame wait
        // for a second optional asset, and retain the portrait if it fails.
        void loadWalkStrip(view, asset).then((strip) => {
          if (destroyed || !strip || !artwork) return;
          artwork.strip = strip;
          elapsed = 0;
          lastFrame = undefined;
          sync();
        });
      }
      else failed = true;
      sync();
    });
  }

  return {
    getState,
    getLens: () => ({ zoom: lens.zoom, centre: { ...lens.centre } }),
    setLens,
    zoomTo,
    panTo,
    resetLens: () => setLens(),
    bindLensControls,
    freezeFrame,
    setMoment(next) {
      if (destroyed || moment === next || !MOMENTS.includes(next)) return;
      moment = next;
      scale = sceneScale();
      revision++;
      elapsed = 0;
      lastFrame = undefined;
      sync();
    },
    setAppearance(next) {
      if (destroyed) return;
      appearanceState = next ?? {};
      scale = sceneScale();
      sync();
    },
    async takePhoto(requested) {
      if (requested !== moment || getState() !== 'ready') return null;
      const captured = revision;
      const current = () => captured === revision && getState() === 'ready';
      const picture = await capturePhotoFrame(canvas, current);
      return current() ? picture : null;
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (animation !== null) view.cancelAnimationFrame(animation);
      resize?.disconnect();
      intersection?.disconnect();
      if (!resize) view.removeEventListener('resize', measure);
      motion.removeEventListener('change', sync);
      document.removeEventListener('visibilitychange', sync);
      document.removeEventListener('zoofolio:card-visibility', sync);
      canvas.removeEventListener('pointerdown', pointerDown);
      view.removeEventListener('pointermove', pointerMove, true);
      view.removeEventListener('pointerup', pointerEnd, true);
      view.removeEventListener('pointercancel', pointerEnd, true);
      canvas.removeEventListener('lostpointercapture', pointerEnd);
      canvas.removeEventListener('wheel', wheel);
      unbindControls();
      canvas.remove();
    },
  };
}
