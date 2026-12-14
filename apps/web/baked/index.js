// The baked look in the app: the habitat path traced once in Blender, the
// familiar drawn live over it (the look lab's renderer, vendored by
// scripts/bundle-web.mjs). Same calls as the live low-poly habitat
// (habitat/index.js), so the two looks switch by import.
//
// One WebGL context for the page, shared by the live view and the list stills,
// as before. The picture is square; the stage keeps its own background around it.

import { fitPlate, frameCamera } from './fit.js';
import { habitatDirectory, pocketHabitat, TERRAIN_REV } from '../collector/pocket-habitat.js';
import { vinylSheet } from '../collector/vinyl-sheet.js';
import { BIOMES, habitatFamily } from '../vendor/core/habitat.js';
import { anatomyFor } from '../pets.js';
import { bakedPlan, nearestState } from './plan.js';
import { createHabitatZoom, mountHabitatGestures } from './gestures.js';
import { awayBetween, readWalk, writeWalk } from './world.js';
import { ZOOM } from '../vendor/baked/pet-view.js';
import { bakedCharm, hasCharm } from './character-charm.js';
import { createFieldCamera } from './field-camera.js';
import { createStateCache } from './state-cache.js';
import { createCharacterQueue } from './character-queue.js';
import { installCharacterGeometry, hasCharacterGeometry, clearCharacterGeometry } from '../vendor/baked/pet-character.js';

const VENDOR = new URL('../vendor/baked/', import.meta.url);
const MAX_RATIO = 3;

let support = null;
let lab = null;
let current = null;
let mounting = null;
let mountCount = 0;
const states = createStateCache();
const characters = createCharacterQueue(
  () => new Worker(new URL('./character-worker.js', import.meta.url), { type: 'module' }),
  installCharacterGeometry, hasCharacterGeometry,
);

export const prepareCharacter = sheet => characters.prepare(vinylSheet(sheet));
export function clearPreparedCharacters() {
  characters.clear();
  clearCharacterGeometry();
}

export function habitatSupported() {
  if (support === null) {
    try {
      support = Boolean(document.createElement('canvas').getContext('webgl2'));
    } catch {
      support = false;
    }
  }
  return support;
}

/** The renderer, its canvas and its three.js, loaded once. */
async function shared() {
  if (!lab) {
    lab = (async () => {
      const [{ LivePet, loadState }, { Vector3 }] = await Promise.all([import(new URL('live-pet.js', VENDOR).href), import('../lib/three.js')]);
      const canvas = document.createElement('canvas');
      canvas.className = 'habitat-canvas baked-canvas';
      return { pet: new LivePet(canvas, { transparent: true }), canvas, loadState, Vector3 };
    })();
  }
  return lab;
}

/** Legacy age-specific plates remain a fallback if a park stage cannot load. */
export const BAKED_BIOMES = Object.freeze(['quarry', 'sea', 'garden', 'courtyard', 'forge', 'shrine']);

export const statePath = (biome, name, assetId) => BIOMES.includes(biome)
  ? `../../collector/${habitatDirectory(assetId, biome)}` : `quarry/${name}`;

async function stateOf(biome, name, ticket, assetId) {
  const { loadState } = await shared();
  const url = statePath(biome, name, assetId);
  const load = path => states.get(path, () => loadState(new URL(path, VENDOR).href, TERRAIN_REV), () => ticket === mountCount);
  try {
    return await load(url);
  } catch (error) {
    if (ticket !== mountCount || !BIOMES.includes(biome)) throw error;
    return load(`${habitatFamily(biome)}/${name}`);
  }
}

// Overlap the destination decode with the slide. The live mount shares the
// cache request and owns the only GPU upload. One slot stays with this visit.
export async function prepareNextHabitat(habitat, assetId) {
  if (!current || current.preparingNext || !BIOMES.includes(habitat.biome)) return;
  current.preparingNext = true;
  await stateOf(habitat.biome, nearestState(habitat), mountCount, assetId);
}

/**
 * The asset's own anatomy, when it has one. Fetching is the app's job, not the
 * renderer's: a missing or broken sheet leaves the arithmetic familiar in place
 * rather than an empty stage.
 */
async function sheetOf(assetId, costume) {
  try {
    return await anatomyFor(assetId, costume);
  } catch (error) {
    console.warn('anatomy unavailable', assetId, error);
    return null;
  }
}

/**
 * Load a state and the traits, the familiar back on its perch — or, when `start` is
 * given, on the spot it was left on: useState builds the walker there, and snaps it
 * to the nearest cell the species may stand on, so a spot from another plate (the
 * habitat aged while the app was closed) still keeps the familiar off the water.
 */
async function prepare(habitat, costume, species, anatomy, start, ticket, assetId, view = null) {
  const sheet = vinylSheet(anatomy);
  const plan = bakedPlan(habitat, { costume, species, sheet });
  const { pet } = await shared();
  const [state] = await Promise.all([
    stateOf(habitat.biome, plan.state, ticket, assetId),
    view && characters.prepare(sheet, true),
  ]);
  if (!state || ticket !== mountCount) return null;
  const swimming = sheet?.medium === 'water' || sheet?.plan === 'swimmer';
  const scene = pocketHabitat(assetId, habitat.biome, swimming);
  plan.sceneScale = scene?.scale ?? 1;
  pet.setTraits({ ...plan.traits, maxWalkRadius: scene?.maxWalkRadius,
    appearanceScale: plan.sceneScale * (view?.appearance?.scale ?? 1) });
  const perch = state.meta.perch;
  // The walker checks saved positions against the current plate before use.
  pet.pose = start ?? scene?.spawn ?? (perch && { x: perch[0], z: perch[2] }) ?? null;
  pet.useState(state, {
    weather: habitat.weather, fitToHabitat: BIOMES.includes(habitat.biome), externalRain: true,
    greet: !start && plan.sceneScale > 1, walk: scene?.walk,
  });
  return plan;
}

/** Where the familiar stands, as the record keeps it: nothing until it has a walker. */
const spotNow = (pet) => (Number.isFinite(pet.pose?.x) && Number.isFinite(pet.pose?.z) ? { x: pet.pose.x, z: pet.pose.z } : {});

export function unmountHabitat() {
  mountCount++;
  mounting = null;
  current?.study.clear();
  // Where the walk stops is worth remembering: the next visit continues from here
  // (world.js). Written before the renderer goes, so a failed dispose still records.
  if (current?.key) writeWalk(current.key, { at: Date.now(), ...current.where() });
  current?.dispose();
  current = null;
}

export const habitatMounted = () => mounting !== null || current !== null;
export const reactToCare = (expression) => current?.react(expression);

export function setPhotoStudy(assetId, moment) {
  return Boolean(assetId && current?.key === assetId && current.study.set(moment));
}

export function getPhotoStudyState(assetId, moment) {
  return assetId && current?.key === assetId ? current.study.get(moment) : 'unavailable';
}

export function clearPhotoStudy(assetId) {
  if (assetId && current?.key === assetId) current.study.clear();
}

export async function takeStudyPhoto(assetId, moment) {
  const mount = current;
  if (!assetId || mount?.key !== assetId) return null;
  const picture = await mount.takePhoto(moment);
  return mount === current ? picture : null;
}

export function freezeHabitat(stage, assetId) {
  return assetId && current?.key === assetId ? current.freeze(stage) : null;
}

export function updateCharacterAppearance(appearance) {
  if (mounting) mounting.appearance = appearance;
  current?.updateAppearance(appearance);
}

/** Put the baked habitat in the stage; whatever is there stays until the first frame. */
export async function mountHabitat(stage, habitat, { label = 'Familiar habitat', costume = null, species = null, assetId = null, sheet = null, inset = 0, onSwipe = null, appearance = null } = {}) {
  // Where this familiar was left, and how long ago: the walk it continues starts
  // there, not at the spawn (world.js). Read before the unmount below, which writes
  // that same record for whatever was mounted — a read after it would only ever see
  // the moment this mount began, and every gap would be zero.
  const seen = readWalk(assetId);
  const spot = seen && seen.x !== null && seen.z !== null ? { x: seen.x, z: seen.z } : null;
  unmountHabitat();
  if (!habitatSupported()) return null;
  const mount = ++mountCount;
  const pending = { appearance };
  mounting = pending;
  let plan;
  let parts;
  try {
    const [loaded, anatomy] = await Promise.all([shared(), sheet ?? sheetOf(assetId, costume)]);
    parts = loaded;
    plan = await prepare(habitat, costume, species, anatomy, spot, mount, assetId, pending);
  } catch (error) {
    if (mount !== mountCount) return null;
    mounting = null;
    console.warn('baked habitat unavailable', error);
    return null;
  }
  if (mount !== mountCount || !plan) return null;
  mounting = null;
  const { pet, canvas } = parts;
  let charm = null;
  const updateAppearance = (next) => {
    const appearanceScale = plan.sceneScale * (next?.scale ?? 1);
    if (appearanceScale !== pet.traits.appearanceScale) pet.setTraits({ appearanceScale });
    if (!charm && hasCharm(next)) charm = bakedCharm(pet);
    charm?.update(next);
  };
  updateAppearance(pending.appearance);
  // The screen's debug handle, beside globalThis.__habitat: what the familiar is
  // and where it stands, read from a device over the WebView inspector.
  globalThis.__pet = pet;
  const still = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  pet.setStill(still);
  // The walk nobody watched: this familiar continues the day it was having instead
  // of restarting at the spawn, and the cost is the cap, not the absence (world.js,
  // live-pet.js resume()).
  const away = awayBetween(seen?.at, Date.now());
  const started = performance.now();
  const walkedMs = pet.resume(away);
  const costMs = performance.now() - started;
  writeWalk(assetId, { at: Date.now(), ...spotNow(pet) });
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', label);
  stage.append(canvas);

  // A zoom control beside the plate. The pinch is the natural gesture; a button
  // is reachable with one thumb, says what it does, and reads to a screen reader
  // (owner, 2026-12-11: "User should be able to zoom on the habitat/character").
  const { group: zoomBox, zoomIn, zoomOut } = createHabitatZoom(document);
  const syncZoom = () => {
    const zoom = pet.lensOf().zoom;
    const enlarged = zoom > ZOOM.min;
    zoomOut.disabled = !enlarged;
    zoomIn.disabled = zoom >= ZOOM.max;
    stage.classList.toggle('zoomed', enlarged);
  };
  const hero = stage.closest('.hero');
  let box;
  const gestures = mountHabitatGestures(stage, canvas, {
    pet, onLens: syncZoom, onInteract: () => hero?.classList.add('reacted'),
    frame() {
      const bounds = canvas.getBoundingClientRect();
      return { left: bounds.left + box.left, top: bounds.top + box.top, width: box.side, height: box.side };
    },
  });
  stage.classList.add('habitat-gestures');
  const zoomBy = (factor) => {
    gestures.flush();
    const zoom = pet.lensOf().zoom * factor;
    // Buttons find the resident. Pinch and drag keep the user's anchor.
    if (factor > 1 && pet.pose) {
      const { x, y, z } = pet.pose;
      const at = new parts.Vector3(x, y + pet.radius * .55, z).project(pet.state.camera);
      pet.setLens({ zoom, centre: { x: (at.x + 1) / 2, y: (at.y + 1) / 2 } });
    } else pet.setLens({ zoom });
    syncZoom();
  };
  zoomIn.addEventListener('click', () => zoomBy(1.6));
  zoomOut.addEventListener('click', () => zoomBy(1 / 1.6));
  syncZoom();
  stage.append(zoomBox);
  const neighbours = document.createElement('div');
  if (onSwipe) {
    neighbours.className = 'habitat-neighbours';
    neighbours.setAttribute('role', 'group');
    neighbours.setAttribute('aria-label', 'Browse assets');
    neighbours.innerHTML = '<button type="button" class="round" data-direction="prev" aria-label="Previous asset">‹</button><button type="button" class="round" data-direction="next" aria-label="Next asset">›</button>';
    neighbours.addEventListener('click', (event) => {
      const direction = event.target.closest('button')?.dataset.direction;
      if (direction) onSwipe({ direction });
    });
    stage.append(neighbours);
  }

  // inset: the height of the name block that floats over the stage, so the plate
  // is fitted above it rather than behind it (fit.js).
  const view = { raf: 0, visible: true, onScreen: true, shown: false, disposed: false, inset, key: assetId, leftAt: null };
  const study = createFieldCamera({
    pet,
    canvas,
    onState(moment, state) {
      document.dispatchEvent(new CustomEvent('zoofolio:photo-study', { detail: { assetId, moment, state } }));
    },
    clipFor() {
      const box = canvas.getBoundingClientRect();
      const bounds = stage.getBoundingClientRect();
      const viewport = document.documentElement;
      const left = Math.max(box.left + 4, bounds.left, 0);
      const right = Math.min(box.right - 4, bounds.right, viewport.clientWidth);
      const top = Math.max(box.top + 4, bounds.top, 0);
      const bottom = Math.min(box.bottom - 4, bounds.bottom, viewport.clientHeight);
      if (left >= right || top >= bottom) return null;
      return {
        left: (left - box.left) * 2 / box.width - 1,
        right: (right - box.left) * 2 / box.width - 1,
        top: 1 - (top - box.top) * 2 / box.height,
        bottom: 1 - (bottom - box.top) * 2 / box.height,
      };
    },
  });
  const resize = () => {
    const width = Math.max(1, stage.clientWidth);
    const height = stage.clientHeight || width;
    box = fitPlate({ width, height, inset: view.inset });
    frameCamera(pet.camera, pet.state.meta.camera.orthoScale, box, width, height);
    const ratio = Math.min(globalThis.devicePixelRatio || 1, MAX_RATIO, 1200 / Math.sqrt(width * height));
    // Through the renderer, not the canvas: three.js keeps its own copy of the size for the viewport.
    pet.renderer.setSize(Math.round(width * ratio), Math.round(height * ratio), false);
    Object.assign(canvas.style, { width: `${width}px`, height: `${height}px`, left: '0px', top: '0px' });
  };
  const tick = (now) => {
    if (view.disposed || !view.visible) return;
    view.raf = requestAnimationFrame(tick);
    gestures.flush();
    study.frame(now);
    if (!view.shown) {
      view.shown = true;
      stage.classList.add('has-habitat');
    }
    globalThis.__habitat = { look: 'baked', state: plan.state, mood: plan.traits.mood, anatomy: plan.traits.sheet?.id ?? null, canvas: [canvas.width, canvas.height], pose: pet.pose?.mode ?? null, zoom: pet.lensOf?.().zoom ?? 1, awayS: away, walkedMs, costMs };
  };
  const resume = () => {
    cancelAnimationFrame(view.raf);
    if (view.visible && !view.disposed) view.raf = requestAnimationFrame(tick);
  };
  const onVisibility = () => {
    const visible = !document.hidden && view.onScreen && !document.getElementById('collector-card')?.open;
    // Leaving the screen breaks the watch, not the walk: the moment is recorded, and
    // the walker walks the gap when the screen is looked at again (world.js,
    // live-pet.js catchUp()). Nothing is drawn meanwhile: there is no reason to
    // render a plate nobody sees to keep a walk going.
    if (view.visible && !visible) {
      study.pause();
      view.leftAt = Date.now();
      writeWalk(view.key, { at: view.leftAt, ...spotNow(pet) });
    }
    if (!view.visible && visible) {
      pet.catchUp(awayBetween(view.leftAt, Date.now()));
      view.leftAt = null;
    }
    view.visible = visible;
    resume();
  };
  const observer = new IntersectionObserver(([entry]) => {
    view.onScreen = entry.isIntersecting;
    onVisibility();
  });
  observer.observe(stage);
  const sizer = new ResizeObserver(resize);
  sizer.observe(stage);
  document.addEventListener('visibilitychange', onVisibility);
  document.addEventListener('zoofolio:card-visibility', onVisibility);

  current = {
    plan,
    key: assetId,
    study,
    freeze(target) {
      if (target !== stage || !view.shown || view.disposed || canvas.parentElement !== stage
          || pet.renderer.getContext().isContextLost()) return null;
      const picture = document.createElement('canvas');
      const context = picture.getContext('2d');
      if (!context) return null;
      picture.width = canvas.width;
      picture.height = canvas.height;
      const { width, height, left, top } = canvas.style;
      const { borderRadius, boxShadow, imageRendering } = getComputedStyle(canvas);
      Object.assign(picture.style, { position: 'absolute', width, height, left, top, borderRadius, boxShadow, imageRendering });
      gestures.flush();
      // The WebGL drawing buffer can clear after compositing. Draw and copy it
      // synchronously, with the current lens and field-camera pose.
      study.frame(performance.now());
      context.drawImage(canvas, 0, 0);
      return picture;
    },
    takePhoto(moment) {
      if (!view.visible || !view.shown || view.disposed || document.hidden || !canvas.isConnected) return null;
      gestures.flush();
      return study.take(moment, performance.now());
    },
    updateAppearance(next) {
      if (!view.disposed) updateAppearance(next);
    },
    react: (expression) => pet.perform(expression === 'content' ? 'sit' : expression === 'delighted' ? 'spin' : 'hop'),
    where: () => spotNow(pet),
    callTo: (u, v) => pet.callTo(u, v),
    dispose() {
      if (view.disposed) return;
      view.disposed = true;
      study.clear();
      charm?.dispose();
      cancelAnimationFrame(view.raf);
      observer.disconnect();
      sizer.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      document.removeEventListener('zoofolio:card-visibility', onVisibility);
      gestures.dispose();
      stage.classList.remove('has-habitat', 'habitat-gestures', 'zoomed');
      zoomBox.remove();
      neighbours.remove();
      canvas.remove();
    },
  };
  resize();
  onVisibility();
  return current;
}

/**
 * A still of the familiar in its habitat for lists: drawn once on the shared
 * canvas while no habitat is mounted, cropped around the familiar, as a PNG
 * data URL. Null when WebGL2 is missing, a habitat is mounted, or it fails.
 */
export async function habitatStill(habitat, { size = 80, costume = null, species = null, assetId = null, sheet = null } = {}) {
  if (!habitatSupported() || habitatMounted()) return null;
  const ticket = mountCount;
  try {
    const [{ pet, canvas, Vector3 }, anatomy] = await Promise.all([shared(), sheet ?? sheetOf(assetId, costume)]);
    const plan = await prepare(habitat, costume, species, anatomy, null, ticket, assetId);
    if (!plan || ticket !== mountCount || habitatMounted()) return null;
    const ratio = Math.min(globalThis.devicePixelRatio || 1, MAX_RATIO);
    const out = Math.round(size * ratio);
    // Keep the whole pocket diorama. Smaller residents need a closer crop.
    const side = Math.round(out * (plan.sceneScale > 1 ? 1 : 2.5));
    pet.renderer.setSize(side, side, false);
    // Frozen on its perch, drawn at the real time (the walker's clock never goes back).
    pet.setStill(true);
    pet.frame(performance.now());
    const at = new Vector3().copy(pet.pet.position).project(pet.camera);
    const x = ((at.x + 1) / 2) * canvas.width;
    const y = ((1 - at.y) / 2) * canvas.height;
    const crop = document.createElement('canvas');
    crop.width = crop.height = out;
    const left = Math.max(0, Math.min(canvas.width - out, x - out / 2));
    const top = Math.max(0, Math.min(canvas.height - out, y - out * 0.6));
    crop.getContext('2d').drawImage(canvas, left, top, out, out, 0, 0, out, out);
    return crop.toDataURL('image/png');
  } catch (error) {
    console.warn('baked still unavailable', error);
    return null;
  }
}
