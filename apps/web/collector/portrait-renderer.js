import {
  AgXToneMapping, Color, DataTexture, Matrix4, Mesh, OrthographicCamera,
  PlaneGeometry, Scene, ShaderMaterial, Vector3, WebGLRenderer,
} from '../lib/three.js';
import { anatomyFor } from '../pets.js';
import { vinylSheet } from './vinyl-sheet.js';
import { buildCharacter, characterRig, poseCharacter } from '../vendor/baked/pet-character.js';
import { PET_FRAGMENT, PET_VERTEX, SHADOW_VERTEX } from '../vendor/baked/pet-shaders.js';
import { crestOf, petCostume } from './crests.js';
import { portraitSubject, sheetMotion, sheetSignature } from './park-portrait.js';

export const PARK_PORTRAIT_SIZE = 256;
export const PARK_PORTRAIT_BASELINE = .875;
const CARD_SIZE = 768;
const WALK_FRAME_SIZE = 144;
const WALK_FRAMES = 4;
const WALK_YAW = -49 * Math.PI / 180;
const SWIM_YAW = -62 * Math.PI / 180;
const LEG_ROLES = new Set(['leg', 'paw']);
const TAIL_ROLES = new Set(['tail', 'tail-fin', 'stub-tail', 'pom-tail', 'feather']);
const WING_ROLES = new Set(['wing', 'fin']);
const SWIM_FIN_ROLES = new Set(['fin', 'flipper', 'tentacle', 'wing']);
const SHADOW = `
  out vec4 fragColor;
  in vec2 vUv;
  void main() {
    float distance = length(vUv * 2.0 - 1.0);
    float alpha = (1.0 - smoothstep(0.10, 0.96, distance)) * 0.27;
    fragColor = vec4(0.24, 0.15, 0.10, alpha);
  }
`;

export async function resolvePortraitSheet(familiar) {
  const { sheet } = portraitSubject(familiar);
  if (sheet) return sheet;
  const asset = familiar?.asset ?? familiar?.snapshot ?? familiar;
  if (!asset?.id) return null;
  return anatomyFor(asset.id, petCostume([crestOf(asset)], familiar?.genome?.genomeHash));
}

function measure(root, right, up) {
  const point = new Vector3();
  let left = Infinity;
  let rightmost = -Infinity;
  let bottom = Infinity;
  let top = -Infinity;
  root.updateMatrixWorld(true);
  root.traverse((part) => {
    if (!part.isMesh || part.visible === false) return;
    const positions = part.geometry.getAttribute('position');
    for (let i = 0; i < positions.count; i += 1) {
      point.fromBufferAttribute(positions, i).applyMatrix4(part.matrixWorld);
      const x = point.dot(right);
      const y = point.dot(up);
      left = Math.min(left, x);
      rightmost = Math.max(rightmost, x);
      bottom = Math.min(bottom, y);
      top = Math.max(top, y);
    }
  });
  return { left, right: rightmost, bottom, top };
}

function releaseFigure(root) {
  const geometries = new Set();
  root.traverse((part) => {
    if (!part.isMesh) return;
    geometries.add(part.geometry);
  });
  for (const geometry of geometries) geometry.dispose();
}

function hingeOf(form) {
  if (form.kind === 'tube') {
    const first = form.points[0];
    const last = form.points.at(-1);
    return LEG_ROLES.has(form.role) && last[1] > first[1] ? last : first;
  }
  const [x, y, z] = form.at;
  if (LEG_ROLES.has(form.role)) return [x, y + form.scale[1] * .8, z];
  return [x, y, z + form.scale[2] * .6];
}

function mirrorForm(form, side) {
  const flip = ([x, y, z]) => [x * side, y, z];
  const reflected = { ...form, mirror: false };
  if (form.at) reflected.at = flip(form.at);
  if (form.points) reflected.points = form.points.map(flip);
  for (const key of ['regions', 'bumps']) {
    if (form[key]) reflected[key] = form[key].map((entry) => ({ ...entry, at: flip(entry.at) }));
  }
  return reflected;
}

// Give the feet individual hips, including feet melted into a rest-pose body.
// Adjacent leg and paw forms share a hip so they stay attached throughout the step.
function motionSheet(sheet, swimming, card = false) {
  const groups = { ...sheet.groups };
  const forms = [];
  const joints = new Map();
  const hasPaws = card && sheet.forms.some((form) => form.role === 'paw');
  for (const form of sheet.forms) {
    // On sculpted bodies a "leg" can be a base or a nub held on by the
    // surface blend alone. Only split those limbs when the sheet has paws.
    const leg = !swimming && LEG_ROLES.has(form.role);
    const fused = card && leg && sheet.groups[form.group].blend && !hasPaws;
    const tail = TAIL_ROLES.has(form.role) || (swimming && form.role === 'brush');
    // Keep the wader's layered wing bars registered to its shoulder.
    const wing = swimming ? SWIM_FIN_ROLES.has(form.role) && !form.name.includes('dorsal')
      : card ? (form.role === 'arm' || WING_ROLES.has(form.role)) && sheet.plan !== 'wader'
        : WING_ROLES.has(form.role);
    if (form.kind === 'band' || fused || (!leg && !tail && !wing)) {
      forms.push(form);
      continue;
    }
    const hinge = hingeOf(form);
    for (const side of form.mirror ? [1, -1] : [1]) {
      const pivot = [side * hinge[0], hinge[1], hinge[2]];
      const legSide = Math.sign(pivot[0]);
      const rear = /(?:back|hind)/.test(form.name) || hinge[2] < -.16;
      const group = leg ? `walk.leg.${rear}.${legSide}` : `walk.${form.name}.${side}`;
      const phaseOffset = (legSide < 0 ? Math.PI : 0) + (rear ? Math.PI * .72 : 0);
      const current = joints.get(group);
      if (!current || (leg && pivot[1] > groups[group].pivot[1])) {
        groups[group] = { pivot, blend: card ? sheet.groups[form.group].blend : undefined };
        joints.set(group, { group, leg, rear, tail, wing, side: legSide || side, phaseOffset, central: leg && legSide === 0,
          short: current?.short ?? true });
      }
      if (leg && form.kind === 'tube') joints.get(group).short = false;
      const name = `${form.name}.walk.${side}`;
      forms.push({ ...mirrorForm(form, side), name, group });
    }
  }
  const used = new Set(forms.map((form) => form.group));
  for (const [group, spec] of Object.entries(groups)) {
    if (spec.blend && !used.has(group)) groups[group] = { ...spec, blend: undefined };
  }
  return { sheet: { ...sheet, groups, forms }, joints: [...joints.values()] };
}

function poseWalk(built, rig, joints, index, restY) {
  const phase = index * Math.PI * 2 / WALK_FRAMES;
  const beat = Math.cos(phase * 2);
  built.inner.position.y = restY + .019 * (1 + beat);
  built.inner.rotation.y = Math.sin(phase) * .037;
  const face = { mood: 'calm', yaw: -.12 + .055 * Math.sin(phase), pitch: -.045 + .048 * beat,
    roll: .035 + .044 * Math.sin(phase), gazeX: -.14, gazeY: .06 };
  poseCharacter(rig, face);
  for (const { group, leg, tail, wing, side, phaseOffset, central, short } of joints) {
    const holder = built.pivots[group];
    const step = phase + phaseOffset;
    const swing = Math.sin(step);
    if (leg) {
      holder.rotation.x = swing * (central ? .07 : .46);
      const lift = Math.max(0, Math.cos(step)) * (central ? .012 : .052);
      holder.position.y = holder.userData.pivot[1] + lift - .019 * (1 + beat);
      holder.position.z = holder.userData.pivot[2] + (short && !central ? swing * .046 : 0);
    } else if (tail) {
      holder.rotation.y = Math.sin(phase - .6) * .27;
      holder.rotation.x = beat * .065;
    } else if (wing) {
      holder.rotation.z = side * Math.sin(phase + .36) * .17;
    }
  }
}

function poseSwim(built, rig, joints, index) {
  const phase = index * Math.PI * 2 / WALK_FRAMES;
  const stroke = Math.sin(phase + .36);
  built.inner.rotation.y = .058 * stroke;
  poseCharacter(rig, { mood: 'calm', yaw: -.054 * stroke, pitch: -.016, roll: .018, gazeX: .18 });
  for (const { group, tail, side } of joints) {
    const holder = built.pivots[group];
    if (tail) {
      holder.rotation.y = -.59 * stroke;
      holder.rotation.z = .083 * Math.cos(phase);
    } else {
      holder.rotation.y = side * .24 * Math.sin(phase - .52);
      holder.rotation.z = side * .34 * Math.cos(phase - .52);
    }
  }
}

// Turn toward the viewer across the line of action. The camera angles are
// degrees, like the sheet's idle tilt. The rig takes rotations in radians.
function cardView(plan) {
  switch (plan) {
    case 'wader': return { yaw: -46, elevation: 15, roll: -.12, pitch: -.08 };
    case 'waddle': return { yaw: -21, elevation: 9, roll: .17, pitch: -.08 };
    case 'spectre': return { yaw: -27, elevation: 12, roll: -.20, pitch: -.06 };
    case 'swimmer': return { yaw: -56, elevation: 11, roll: -.11, pitch: -.06 };
    case 'shelled': return { yaw: -46, elevation: 24, roll: .13, pitch: -.25 };
    case 'hauler': return { yaw: 35, elevation: 14, roll: -.17, pitch: -.14 };
    default: return { yaw: -40, elevation: 11, roll: .14, pitch: -.12 };
  }
}

function poseCard(built, rig, joints, plan, view, yaw) {
  const swim = plan === 'swimmer';
  const floating = plan === 'spectre';
  if (swim) built.inner.rotation.set(-.24, 0, .13);
  if (floating) built.inner.rotation.set(.08, 0, .19);
  poseCharacter(rig, { mood: 'calm', yaw: yaw * .64, pitch: view.pitch, roll: view.roll,
    alert: .55, gazeX: Math.sign(yaw) * .28, gazeY: .16 });
  for (const { group, leg, rear, tail, side, central, short } of joints) {
    const holder = built.pivots[group];
    const near = side === Math.sign(yaw);
    if (leg) {
      if (central) continue;
      // A high forepaw and an extended opposite hind foot read as a bound.
      const lead = (plan === 'wader' ? !near : near) && !rear;
      holder.rotation.x = lead ? -.78 : rear && !near ? .32 : .09;
      if (lead) {
        holder.position.y += short ? .075 : .025;
        if (short) holder.position.z += .06;
      }
    } else if (tail) {
      holder.rotation.y = swim ? -.42 : .22;
      holder.rotation.x = plan === 'wader' ? .34 : .13;
      if (floating) holder.rotation.z = -.37;
    } else {
      holder.rotation.z = side * (near ? (swim ? .46 : .88) : floating ? .65 : .24);
      holder.rotation.y = side * (swim ? .24 : -.12);
    }
  }
}

/** A dedicated renderer for a batch. Dispose it once no further images are needed. */
export function createParkPortraitRenderer() {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  let renderer;
  try {
    renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
  } catch {
    return null;
  }
  const size = PARK_PORTRAIT_SIZE;
  renderer.setSize(size, size, false);
  renderer.setClearColor(0, 0);
  renderer.toneMapping = AgXToneMapping;
  renderer.toneMappingExposure = 1.02;

  const ortho = new OrthographicCamera(-1, 1, 1, -1, .1, 20);
  const scene = new Scene();
  const portraitYaw = -24 * Math.PI / 180;
  const eye = new Vector3();
  const right = new Vector3();
  const up = new Vector3();
  const fill = new DataTexture(new Uint8Array([233, 217, 203, 255]), 1, 1);
  fill.needsUpdate = true;

  // Shift the empty sun-map frustum away from the animal. This uses the same
  // lit shader paths as the live pet with an unobstructed studio key.
  const uniform = {
    uPass: { value: 0 }, uSunMatrix: { value: new Matrix4().makeTranslation(15, 0, 0) },
    uViewDir: { value: eye.clone().negate() },
    uSunDir: { value: new Vector3(.421, -.661, -.621).normalize() },
    uSunColour: { value: new Vector3(.86, .78, .68) }, uEnv: { value: fill },
    uAmbient: { value: .42 }, uOpacity: { value: 1 }, uToon: { value: 1 },
  };
  const makePaint = (kind, tint = '#ffffff', glow = 0, rim) => new ShaderMaterial({
    defines: rim ? { CARD_LIGHT: 1 } : {},
    glslVersion: '300 es',
    vertexShader: PET_VERTEX,
    fragmentShader: PET_FRAGMENT,
    side: kind === 5 ? 1 : 0,
    transparent: kind === 5,
    depthWrite: kind !== 5,
    uniforms: {
      ...uniform, uSunColour: rim ?? uniform.uSunColour,
      uEye: { value: kind }, uTint: { value: new Color(tint) }, uTintGlow: { value: glow },
    },
  });
  const shadow = new Mesh(new PlaneGeometry(1, 1), new ShaderMaterial({
    glslVersion: '300 es',
    vertexShader: SHADOW_VERTEX,
    fragmentShader: SHADOW,
    transparent: true,
    depthWrite: false,
  }));
  shadow.rotation.x = -Math.PI / 2;
  scene.add(shadow);
  let disposed = false;

  async function render(familiar, { walking = false, detail = false, card = false, light = '#fff2ca' } = {}) {
    if (disposed || renderer.getContext().isContextLost()) return null;
    const sheet = vinylSheet(await resolvePortraitSheet(familiar));
    if (!sheet || disposed) return null;
    const swimming = sheetMotion(sheet) === 'swim';
    const plan = swimming ? 'swimmer' : sheet.plan;
    const view = card && !walking ? cardView(plan) : null;
    const rim = view ? { value: new Color(light) } : null;
    const yaw = view ? view.yaw * Math.PI / 180
      : swimming ? (walking ? SWIM_YAW : -44 * Math.PI / 180) : walking ? WALK_YAW : portraitYaw;
    const elevation = (view?.elevation ?? (swimming ? 15 : 21)) * Math.PI / 180;
    eye.set(Math.sin(yaw) * Math.cos(elevation), Math.sin(elevation),
      Math.cos(yaw) * Math.cos(elevation));
    ortho.position.copy(eye).multiplyScalar(5);
    ortho.lookAt(0, 0, 0);
    ortho.updateMatrixWorld(true);
    right.setFromMatrixColumn(ortho.matrixWorld, 0);
    up.setFromMatrixColumn(ortho.matrixWorld, 1);
    uniform.uViewDir.value.copy(eye).negate();
    const frames = walking ? WALK_FRAMES : 1;
    const frameSize = walking ? WALK_FRAME_SIZE * (detail ? 2 : 1) : view ? CARD_SIZE : size;
    renderer.setSize(frameSize, frameSize, false);
    const materials = new Map();
    const material = (kind, tint, glow) => {
      const key = `${kind}:${tint}:${glow}`;
      if (!materials.has(key)) materials.set(key, makePaint(kind, tint, glow, rim));
      return materials.get(key);
    };
    const contour = new Color(sheet.palette.ink).lerp(new Color('#79543E'), .28);
    const motion = walking || view ? motionSheet(sheet, swimming, !!view) : null;
    const meshId = `${sheet.id}:${sheetSignature(sheet)}`;
    const built = buildCharacter({ ...(motion?.sheet ?? sheet), id: meshId }, {
      key: `${walking ? 'park-walk' : view ? 'card' : 'park-portrait'}:${meshId}`,
      material: () => material(4),
      hull: () => material(5, contour),
      flat: (colour, glow, kind) => material(kind, colour, glow),
      outline: .0075,
      mood: 'calm',
      style: 'toon',
    });
    try {
      built.root.position.y = swimming ? 0 : -built.bottom + .008;
      shadow.visible = !swimming && !view;
      const rig = characterRig(built.root, built.head.group);
      const restY = built.inner.position.y;
      function pose(index) {
        if (view) {
          poseCard(built, rig, motion.joints, plan, view, yaw);
        } else if (!walking) {
          poseCharacter(rig, { mood: 'calm', yaw: yaw * .22, pitch: -.045, roll: .036, gazeX: -.18, gazeY: .06 });
        } else if (swimming) {
          poseSwim(built, rig, motion.joints, index);
        } else {
          poseWalk(built, rig, motion.joints, index, restY);
        }
      }
      const bounds = { left: Infinity, right: -Infinity, bottom: Infinity, top: -Infinity };
      for (let index = 0; index < frames; index += 1) {
        pose(index);
        const frame = measure(built.root, right, up);
        bounds.left = Math.min(bounds.left, frame.left);
        bounds.right = Math.max(bounds.right, frame.right);
        bounds.bottom = Math.min(bounds.bottom, frame.bottom);
        bounds.top = Math.max(bounds.top, frame.top);
      }
      const span = Math.max(bounds.right - bounds.left, bounds.top - bounds.bottom);
      if (!Number.isFinite(span) || span <= 0) return null;
      const half = span * .6;
      const vertical = view && (swimming || sheet.medium === 'air')
        ? (bounds.top + bounds.bottom) / 2 - half * .08
        : bounds.bottom + half * (PARK_PORTRAIT_BASELINE * 2 - 1);
      const aim = right.clone().multiplyScalar((bounds.left + bounds.right) / 2).addScaledVector(up, vertical);
      ortho.position.copy(aim).addScaledVector(eye, 5);
      ortho.lookAt(aim);
      ortho.left = -half;
      ortho.right = half;
      ortho.top = half;
      ortho.bottom = -half;
      ortho.updateProjectionMatrix();
      shadow.position.set(built.footprint.cx + .05, -.018, built.footprint.cz - .035);
      shadow.scale.set(Math.max(.30, built.footprint.x) * 2.12,
        Math.max(.26, built.footprint.z) * 2.15, 1);
      scene.add(built.root);
      if (!walking) {
        renderer.render(scene, ortho);
        if (view) return canvas.toDataURL('image/png');
        return canvas.toDataURL('image/webp', .94);
      }
      const strip = document.createElement('canvas');
      strip.width = frameSize * frames;
      strip.height = frameSize;
      const context = strip.getContext('2d');
      if (!context) return null;
      for (let index = 0; index < frames; index += 1) {
        pose(index);
        renderer.render(scene, ortho);
        context.drawImage(canvas, index * frameSize, 0);
      }
      return strip.toDataURL('image/webp', detail ? .94 : .9);
    } finally {
      scene.remove(built.root);
      releaseFigure(built.root);
      for (const value of materials.values()) value.dispose();
    }
  }

  return {
    render,
    dispose() {
      if (disposed) return;
      disposed = true;
      fill.dispose();
      shadow.geometry.dispose();
      shadow.material.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}

let shared;
let releaseTimer;
let jobs = 0;

/** Render a transparent image from the same sheet and mesh as the live detail view. */
export async function renderParkPortrait(familiar, options) {
  if (typeof document === 'undefined') return null;
  shared ??= createParkPortraitRenderer();
  if (!shared) return null;
  clearTimeout(releaseTimer);
  const current = shared;
  jobs += 1;
  try {
    return await current.render(familiar, options);
  } catch {
    return null;
  } finally {
    jobs -= 1;
    if (jobs === 0) {
      releaseTimer = setTimeout(() => {
        current.dispose();
        shared = null;
      }, 800);
    }
  }
}
