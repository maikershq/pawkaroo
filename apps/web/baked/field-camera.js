import { Vector3 } from '../lib/three.js';
import { playAt } from '../collector/play-cycle.js';
import { playthings } from './play-toys.js';
import { capturePhotoFrame } from '../collector/photo-jpeg.js';

const MOMENTS = new Set(['habitat', 'play', 'rest']);
const WHOLE_FRAME = { left: -0.98, right: 0.98, bottom: -0.98, top: 0.98 };

function onPlate(point, state, into) {
  const { data, width, height } = state.depthPixels;
  const { x, y, z } = into.copy(point).project(state.camera);
  if (Math.abs(x) > 1 || Math.abs(y) > 1) return true;
  const u = (x + 1) / 2;
  const v = (1 - y) / 2;
  const image = state.plate.image;
  const at = (w, h) => 4 * (Math.min(h - 1, Math.floor(v * h)) * w + Math.min(w - 1, Math.floor(u * w)));
  if (image.data[at(image.width ?? width, image.height ?? height) + 3] < 128) return true;
  const offset = at(width, height);
  const depth = (data[offset] * 256 + data[offset + 1]) / 65535;
  return (z + 1) / 2 <= depth + 0.0004;
}

function visibleInFrame(pet, object, clip) {
  let visible = 0;
  let count = 0;
  const point = new Vector3();
  const projected = new Vector3();
  object.traverseVisible((part) => {
    const geometry = part.geometry?.getAttribute('position');
    if (!part.isMesh || !geometry || part.material?.uniforms?.uPass?.value > 0) return;
    if (part.material?.uniforms?.uEye?.value === 5) return; // Outline, outside the body.
    const step = Math.max(1, Math.floor(geometry.count / 32));
    for (let i = 0; i < geometry.count; i += step) {
      count++;
      point.fromBufferAttribute(geometry, i).applyMatrix4(part.matrixWorld);
      const { x, y, z } = projected.copy(point).project(pet.camera);
      if (x > clip.left && x < clip.right && y > clip.bottom && y < clip.top && Math.abs(z) < 1
        && onPlate(point, pet.state, projected)) visible++;
    }
  });
  return visible >= Math.max(4, Math.ceil(count * 0.12));
}

function spotForToy(pet, base, water, size, clip) {
  const { camera, state } = pet;
  const front = Math.atan2(camera.position.x - base.x, camera.position.z - base.z);
  const surface = water ? 'water' : 'stone';
  let best = null;
  const point = new Vector3();
  const projected = new Vector3();
  const bodyReach = pet.radius * (pet.heightScale ?? 1);
  const walk = pet.walker?.walk;
  // The toy sits beyond the creature's feet. It can use the flat margin
  // around a clearing, but cannot roll onto raised props or across a shore.
  const distances = [bodyReach * 1.1 + size, bodyReach * .82 + size];
  if (walk) distances.push(bodyReach * .58 + size);
  for (const turn of [-1.04, 1.04, -1.35, 1.35, -.68, .68, -1.6, 1.6, -.38, .38, -2.25, 2.25]) {
    const heading = front + turn;
    const dx = Math.sin(heading);
    const dz = Math.cos(heading);
    for (const distance of distances) {
      const x = base.x + dx * distance;
      const z = base.z + dz * distance;
      const at = state.ground.sample(x, z);
      if (at.kind !== surface || Math.abs(at.height - base.groundY) > size * 1.6) continue;
      if (walk && !walk.accepts(at)) continue;
      // Prefer a long chase, but stop short of scenery, a shoreline or the
      // edge of a cropped lens. Check the path between the endpoints too.
      let steps = 0;
      for (; steps <= 7; steps++) {
        const distance = steps * size * .35;
        const px = x + dx * distance;
        const pz = z + dz * distance;
        const ground = state.ground.sample(px, pz);
        if (walk && !walk.accepts(ground)) break;
        if (ground.kind !== surface || Math.abs(ground.height - at.height) > size * .45) break;
        point.set(px, ground.height + size * (water ? .26 : 1), pz);
        projected.copy(point).project(camera);
        const { x: u, y: v } = projected;
        if (u <= clip.left || u >= clip.right || v <= clip.bottom || v >= clip.top || !onPlate(point, state, projected)) break;
      }
      const maxMove = (steps - 1) * size * .35;
      if (steps < (pet.still ? 1 : 3)) continue;
      // Keep the face in the shot. Use a rear angle only as a last resort.
      if (best && (Math.abs(turn) > 1.6 || maxMove <= best.maxMove)) continue;
      let reach = 0;
      for (let i = 1; i <= 6; i++) {
        const d = size * i / 4;
        const x = base.x + dx * d;
        const z = base.z + dz * d;
        if (walk && !walk.contains(x, z)) break;
        const floor = state.ground.sample(x, z);
        if (floor.kind !== surface || Math.abs(floor.height - base.groundY) > size * .4) break;
        reach = d;
      }
      best = { x, z, dx, dz, heading, front, maxMove, reach };
      if (steps === 8) return best;
    }
  }
  return best;
}

export function createFieldCamera({ pet, canvas, clipFor = () => WHOLE_FRAME, onState = () => {} }) {
  let cue = null;
  let toy = null;
  let hasFrame = false;

  function report(status) {
    if (cue && status !== cue.status) {
      cue.status = status;
      onState(cue.moment, status);
    }
  }

  function release() {
    if (cue?.base) {
      pet.pose = cue.base;
      cue.base = null;
    }
    if (!toy) return;
    toy.dispose();
    toy = null;
  }

  function clear() {
    const moment = cue?.moment;
    release();
    cue = null;
    if (moment) onState(moment, 'unavailable');
  }

  function begin(now, clip) {
    if (cue.moment === 'habitat' || pet.pose.mode === 'hop') return;
    if (!visibleInFrame(pet, pet.built ? pet.creature : pet.body, clip)) return;
    const base = pet.pose;
    if (cue.moment === 'play') {
      const water = Boolean(base.swimming || base.onWater);
      const size = Math.max(0.11, Math.min(0.28, pet.radius * 0.55));
      const spot = pet.state.ground && spotForToy(pet, base, water, size, clip);
      if (!spot) return;
      cue.prop = { ...spot, water, size };
      toy = playthings(water);
      pet.petScene.add(toy.root, toy.surface);
    }
    cue.base = base;
    cue.started = now;
  }

  function draw(now) {
    if (!cue?.base) {
      pet.frame(now);
      return;
    }
    const { base, prop } = cue;
    const t = pet.still ? 0 : (now - cue.started) / 1000;
    const previousFocus = pet.callFocus;
    if (cue.moment === 'play') {
      const play = playAt(t, prop.water, pet.still);
      const target = toy.draw(play.toys, prop, pet.state.ground);
      const reach = play.reach * prop.reach;
      const forwardX = base.x + prop.dx * reach;
      const forwardZ = base.z + prop.dz * reach;
      const underfoot = pet.state.ground.sample(forwardX, forwardZ);
      const canLean = underfoot.kind === (prop.water ? 'water' : 'stone') && Math.abs(underfoot.height - base.groundY) < prop.size * 0.4;
      const groundY = canLean ? underfoot.height : base.groundY;
      // Aim in plate coordinates even when the lens has cropped the view.
      const camera = pet.camera;
      const focus = target.project(camera);
      const width = pet.state.meta?.camera?.orthoScale ?? camera.right - camera.left;
      const u = .5 + (camera.left + (camera.right - camera.left) * (1 + focus.x) / 2) / width;
      const v = .5 - (camera.bottom + (camera.top - camera.bottom) * (1 + focus.y) / 2) / width;
      pet.callFocus = { u, v, until: now + 1 };
      pet.pose = {
        ...base,
        x: canLean ? forwardX : base.x,
        z: canLean ? forwardZ : base.z,
        groundY,
        heading: prop.heading + play.turn,
        moving: play.reach > .52,
        y: base.y + groundY - base.groundY + prop.size * play.jump,
        squash: play.squash,
        mode: prop.water ? 'swim' : play.jump > 0 ? 'hop' : 'rest',
        acting: 'delight',
        actProgress: .32 + play.reach * .25,
      };
    } else {
      // A grounded sit on land or a quiet bob at the water's surface.
      const water = base.swimming || base.onWater;
      pet.pose = {
        ...base,
        y: water ? base.y + Math.sin(t * 1.4) * 0.012 : base.groundY,
        moving: false,
        squash: water ? 0.95 : 0.8,
        mode: water ? 'swim' : 'rest',
        acting: 'sit',
        actProgress: 1,
      };
    }
    // Let the existing renderer draw the directed pose, including its material,
    // shadows and reflection, while leaving its walk and route intact.
    const walker = pet.walker;
    pet.walker = null;
    try {
      pet.frame(now);
    } finally {
      pet.walker = walker;
      pet.callFocus = previousFocus;
    }
  }

  function frame(now) {
    if (!cue) {
      pet.frame(now);
      hasFrame = true;
      return;
    }
    const clip = clipFor();
    if (hasFrame && clip && !cue.base) begin(now, clip);
    draw(now);
    hasFrame = true;
    const visible = clip && pet.traits.opacity > 0
      && visibleInFrame(pet, pet.built ? pet.creature : pet.body, clip);
    if (!visible || toy?.root.children.some(part => part.visible && !visibleInFrame(pet, part, clip))) report('out-of-frame');
    else if (cue.moment === 'habitat' || cue.base) report('ready');
    else report('preparing');
  }

  return {
    set(moment) {
      if (!MOMENTS.has(moment)) return false;
      if (cue?.moment === moment) return true;
      release();
      cue = { moment, status: null, base: null };
      report('preparing');
      return true;
    },
    get: (moment) => cue?.moment === moment ? cue.status : 'unavailable',
    frame,
    clear,
    pause() {
      if (!cue) return;
      release();
      cue = { ...cue };
      report('out-of-frame');
    },
    async take(moment, now) {
      const selected = cue;
      if (!selected || selected.moment !== moment) return null;
      try {
        frame(now);
        if (selected !== cue || cue.status !== 'ready' || pet.renderer?.getContext().isContextLost()) return null;
        const picture = await capturePhotoFrame(canvas, () => selected === cue);
        return selected === cue ? picture : null;
      } catch {
        return null;
      }
    },
  };
}
