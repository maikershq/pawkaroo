// The familiar's body shape and face, built once at unit radius from
// familiar-look.json, the rule the Blender renders read too
// (scripts/blender/look_familiar.py). A mood is a handful of numbers (eye size,
// lid, closed happy or sleepy eyes, smile, how low it floats) that the frame loop
// eases toward, so the face never snaps from one expression to the next.

import { Color, IcosahedronGeometry, Matrix4, Mesh, PlaneGeometry, Vector3 } from '../../lib/three.js';
import { SQUASH } from './pet-shaders.js';
// The same rules as a module: a JSON import attribute anywhere in the
// renderer's graph is a load-time failure on a host that will not serve it.
import LOOK from './familiar-look.js';

export const FACE = LOOK;
export const FACING = new Vector3(0.5, 0, 0.866).normalize();
export const UP = new Vector3(0, 1, 0);
export const SIDE = new Vector3().crossVectors(UP, FACING).normalize();
const STROKE_LIFT = 0.02;

const noise3 = (x, y, z) => Math.sin(x * 1.7 + Math.sin(y * 2.3 + z * 1.1)) * Math.cos(z * 1.3 - Math.sin(x * 0.9 + y * 1.9));

/** How far the river-stone body bulges out along a unit direction (low lumps, 3.5 % at most). */
export const bulge = (x, y, z) => 1 + 0.035 * noise3(x * 1.6 + 4, y * 1.6, z * 1.6);

/**
 * A smooth river-stone body: a squashed sphere with low lumps and analytic
 * normals. A species shape (pet-species.js BodyShape: point(dir), normal(dir))
 * pushes it into that creature's body instead.
 */
export function bodyGeometry(radius = 1, shape = null) {
  const geometry = new IcosahedronGeometry(1, 24);
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  const dir = new Vector3();
  for (let index = 0; index < position.count; index += 1) {
    const x = position.getX(index);
    const y = position.getY(index);
    const z = position.getZ(index);
    if (shape) {
      const p = shape.point(dir.set(x, y, z));
      const n = shape.normal(dir);
      position.setXYZ(index, p.x * radius, p.y * radius, p.z * radius);
      normal.setXYZ(index, n.x, n.y, n.z);
      continue;
    }
    const b = bulge(x, y, z);
    position.setXYZ(index, x * b * radius, y * b * radius * SQUASH, z * b * radius);
    const n = new Vector3(x, y / SQUASH, z).normalize();
    normal.setXYZ(index, n.x, n.y, n.z);
  }
  return geometry;
}

/** A place on the face: its unit direction, the point on the lumpy (or species) body and the outward normal there. */
export function facePoint(lateral, vertical, shape = null) {
  const ahead = Math.sqrt(Math.max(0, 1 - lateral ** 2 - vertical ** 2));
  const dir = new Vector3().addScaledVector(SIDE, lateral).addScaledVector(FACING, ahead).addScaledVector(UP, vertical);
  if (shape) return { dir, point: shape.point(dir), normal: shape.normal(dir) };
  const b = bulge(dir.x, dir.y, dir.z);
  const point = new Vector3(dir.x * b, dir.y * b * SQUASH, dir.z * b);
  const normal = new Vector3(dir.x, dir.y / SQUASH, dir.z).normalize();
  return { dir, point, normal };
}

/**
 * Bend a flat strip into a stroke: an arc of a circle, chord 1 wide, centred on
 * its middle, with rounded ends. up = true bows upward like a happy closed eye.
 */
export function bendStroke(geometry, arc, thickness, up = false) {
  const turn = Math.max(0.05, arc);
  const chord = 2 * Math.sin(turn / 2);
  const middle = (1 + Math.cos(turn / 2)) / 2;
  const position = geometry.getAttribute('position');
  const { u, v } = geometry.userData;
  for (let index = 0; index < position.count; index += 1) {
    const taper = Math.sqrt(Math.min(1, Math.sin(Math.PI * u[index]) * 3));
    const angle = -Math.PI / 2 - turn / 2 + u[index] * turn;
    // Outward across the strip for a bowing-up stroke, inward for a smile: either way the triangles keep facing out.
    const r = 1 + (up ? v[index] : -v[index]) * thickness * chord * taper;
    const y = (r * Math.sin(angle) + middle) / chord;
    position.setXYZ(index, (r * Math.cos(angle)) / chord, up ? -y : y, 0);
  }
  position.needsUpdate = true;
  geometry.computeBoundingSphere();
  return geometry;
}

export function strokeGeometry(arc, thickness, up = false) {
  const geometry = new PlaneGeometry(1, 1, 28, 2);
  const position = geometry.getAttribute('position');
  geometry.userData.u = Array.from({ length: position.count }, (_, index) => position.getX(index) + 0.5);
  geometry.userData.v = Array.from({ length: position.count }, (_, index) => position.getY(index));
  return bendStroke(geometry, arc, thickness, up);
}

/** Uniforms the pet shader reads for catchlights, blush and skin (see PET_FRAGMENT). */
export function lookUniforms() {
  const { cheeks, catchlights: [a, b] } = FACE;
  return {
    uGlintA: { value: new Vector3(a.x, a.y, a.r) },
    uGlintB: { value: new Vector3(b.x, b.y, b.r) },
    uCheekA: { value: facePoint(-cheeks.lateral, cheeks.vertical).dir },
    uCheekB: { value: facePoint(cheeks.lateral, cheeks.vertical).dir },
    uBlushColour: { value: new Color(cheeks.colour) },
    uBlushStrength: { value: cheeks.strength },
    uBlushSize: { value: cheeks.radius },
    uMoss: { value: LOOK.skin.moss },
    uGlow: { value: LOOK.skin.glow },
  };
}

/** The mood a frame aims for: the trait's mood, joy on a hop (not on a bad day or asleep), surprise just after a tap. */
export function moodFor(mood, pose, surprised) {
  if (surprised) return FACE.moods.surprised;
  if (pose?.mode === 'hop' && mood !== 'bad' && mood !== 'asleep') return FACE.moods.joy;
  return FACE.moods[mood] ?? FACE.moods.calm;
}

export class Face {
  /** material(kind) makes a pet material: kind 1 is an eye (with catchlights), 2 is a drawn stroke. shape: the species body, if any. */
  constructor(figure, material, shape = null) {
    const { eyes, mouth, closedEyes } = FACE;
    const place = (mesh, lateral, vertical, lift) => {
      const { point, normal } = facePoint(lateral, vertical, shape);
      const x = new Vector3().crossVectors(UP, normal).normalize();
      const y = new Vector3().crossVectors(normal, x).normalize();
      mesh.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(x, y, normal));
      mesh.position.copy(point).addScaledVector(normal, lift);
      figure.add(mesh);
      return { mesh, point, normal, up: y, lift };
    };
    const eyeGeometry = new IcosahedronGeometry(1, 8);
    const eyeMaterial = material(1);
    const ink = material(2);
    this.eyes = [-1, 1].map((side) => place(new Mesh(eyeGeometry, eyeMaterial), eyes.lateral * side, eyes.vertical, -0.012));
    const happy = strokeGeometry(closedEyes.arc, closedEyes.thickness, true);
    const sleepy = strokeGeometry(closedEyes.arc * 0.8, closedEyes.thickness, false);
    // Strokes are flat, the body curves away under their ends: lift them clear of it.
    this.happy = [-1, 1].map((side) => place(new Mesh(happy, ink), eyes.lateral * side, eyes.vertical, STROKE_LIFT));
    this.sleepy = [-1, 1].map((side) => place(new Mesh(sleepy, ink), eyes.lateral * side, eyes.vertical - 0.02, STROKE_LIFT));
    this.mouth = place(new Mesh(strokeGeometry(mouth.arc, mouth.thickness), ink), 0, mouth.vertical, STROKE_LIFT);
    this.smileArc = mouth.arc;
    this.expression = { ...FACE.moods.calm };
    this.size = [0.19, 0.28];
  }

  /** Eye half sizes at unit radius (creature.js eyeSize over the radius, times the face's eye scale). */
  resize(width, height) {
    this.size = [width * FACE.eyes.scale, height * FACE.eyes.scale];
  }

  /** Ease toward a mood, then pose the open eyes, the closed eyes and the mouth. */
  update(target, blink, dt) {
    const k = 1 - Math.exp(-Math.min(dt, 0.1) * 12);
    const e = this.expression;
    for (const key of Object.keys(e)) e[key] += ((target[key] ?? 0) - e[key]) * k;
    const [w, h] = this.size;
    const open = Math.max(0, 1 - e.happy - e.sleep) * (1 - 0.92 * blink);
    const lid = 1 - 0.45 * e.lid;
    for (const eye of this.eyes) {
      eye.mesh.visible = open > 0.02;
      eye.mesh.scale.set(w * e.eyes, Math.max(1e-3, h * e.eyes * open * lid), FACE.eyes.depth);
      // A low lid covers the top of the eye: shorter, and its middle moves down.
      eye.mesh.position.copy(eye.point).addScaledVector(eye.normal, eye.lift).addScaledVector(eye.up, -h * (1 - lid) * 0.5);
    }
    const chord = FACE.closedEyes.width * e.eyes;
    for (const [strokes, weight] of [[this.happy, e.happy], [this.sleepy, e.sleep]]) {
      for (const stroke of strokes) {
        stroke.mesh.visible = weight > 0.02;
        stroke.mesh.scale.setScalar(chord * Math.min(1, weight));
      }
    }
    const arc = FACE.mouth.arc * Math.max(0.05, e.smile);
    if (Math.abs(arc - this.smileArc) > 1e-3) {
      bendStroke(this.mouth.mesh.geometry, arc, FACE.mouth.thickness);
      this.smileArc = arc;
    }
    this.mouth.mesh.scale.setScalar(FACE.mouth.width);
  }
}
