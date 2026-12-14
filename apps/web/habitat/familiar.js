// The familiar in 3D: the six SVG bodies as low-poly solids, the same colour
// rule, eyes that narrow as the asset gets wilder, and rings for its age. It is
// the only object the frame budget really exists for, so it is the brightest
// thing in the scene and the only one that moves with intent. A brand costume
// (costume.js) can dress it; without one it wears its own hue.

import {
  BoxGeometry,
  CapsuleGeometry,
  Color,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  IcosahedronGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Shape,
  TorusGeometry,
  Vector3,
} from '../lib/three.js';
import { attachCharm, hasCharm } from '../baked/character-charm.js';
import { MeshBuilder, hsl } from './kit.js';
import { EYE_Z, animateCostume, dressBody, headGeometry, movingPart } from './costume.js';

const BODIES = {
  orb: (r) => new IcosahedronGeometry(r, 1),
  spike: (r) => {
    const geometry = new IcosahedronGeometry(r, 1);
    const position = geometry.getAttribute('position');
    // Push the twelve original vertices out: a star from the same sphere.
    for (let index = 0; index < position.count; index += 1) {
      const length = Math.hypot(position.getX(index), position.getY(index), position.getZ(index));
      const corner = Math.abs(length - r) < 1e-4 && [position.getX(index), position.getY(index), position.getZ(index)].filter((value) => Math.abs(value) < 1e-4).length === 1;
      if (corner) position.setXYZ(index, position.getX(index) * 1.5, position.getY(index) * 1.5, position.getZ(index) * 1.5);
    }
    return geometry;
  },
  block: (r) => new BoxGeometry(r * 1.7, r * 1.7, r * 1.7),
  pillar: (r) => new CapsuleGeometry(r * 0.62, r * 1.2, 3, 8),
  hex: (r) => new CylinderGeometry(r * 0.95, r * 0.95, r * 1.5, 6),
  arch: (r) => {
    const shape = new Shape();
    shape.moveTo(-r, -r);
    shape.lineTo(-r, 0);
    shape.absarc(0, 0, r, Math.PI, 0, true);
    shape.lineTo(r, -r);
    shape.lineTo(-r, -r);
    const geometry = new ExtrudeGeometry(shape, { depth: r * 1.1, bevelEnabled: false, curveSegments: 6 });
    geometry.translate(0, 0, -r * 0.55);
    return geometry;
  },
};

export function buildFamiliar(spec, age, costume = null) {
  const radius = 0.3 * spec.scale;
  const group = new Group();
  const shape = (BODIES[spec.body] ?? BODIES.orb)(radius);
  const see = { flatShading: true, transparent: spec.opacity < 0.98, opacity: Math.max(0.75, spec.opacity) };
  const body = costume
    ? new Mesh(dressBody(shape, costume, radius, spec.body), new MeshLambertMaterial({ vertexColors: true, emissive: new Color(costume.body).multiplyScalar(0.12), ...see }))
    : new Mesh(shape, new MeshLambertMaterial({ color: hsl(spec.hue, 0.62, 0.56), emissive: hsl(spec.hue, 0.6, 0.14), ...see }));
  body.castShadow = true;
  group.add(body);

  // Eyes face the camera's corner; a wilder asset squints. Both eyes are one
  // mesh, which pays for part of a costume's draw calls.
  const eyeShape = new MeshBuilder();
  for (const side of [-1, 1]) {
    eyeShape.add(new IcosahedronGeometry(radius * 0.17, 0), {
      position: [side * radius * 0.36, radius * 0.18, 0],
      scale: [0.8 + spec.feral * 0.4, 1.6 - spec.feral * 0.9, 0.6],
      colour: 0x0b1015,
    });
  }
  const eyes = new Mesh(eyeShape.build(), new MeshBasicMaterial({ vertexColors: true }));
  eyes.position.set(0, 0, radius * EYE_Z);
  const face = new Group();
  face.add(eyes);
  face.rotation.y = Math.PI / 4;
  group.add(face);

  // The costume's marks turn with the face; its one moving part rides the body.
  const head = costume && headGeometry(costume, radius, spec.body);
  if (head) face.add(new Mesh(head, new MeshLambertMaterial({ vertexColors: true, flatShading: true })));
  const part = costume && movingPart(costume, radius, spec.body);
  const pivot = new Group();
  let moving = null;
  if (part) {
    moving = new Mesh(part.geometry, new MeshLambertMaterial({ vertexColors: true, flatShading: true }));
    moving.userData.kind = part.kind;
    moving.position.set(...part.anchor);
    pivot.rotation.y = Math.PI / 4;
    pivot.add(moving);
    group.add(pivot);
  }

  const rings = [];
  // Age rings, as on the SVG; at this resolution two read better than four.
  const ringMaterial = new MeshBasicMaterial({ color: hsl(spec.hue, 0.7, 0.72), transparent: true, opacity: 0.5, depthWrite: false });
  for (let index = 0; index < Math.ceil((age - 1) / 2); index += 1) {
    const ring = new Mesh(new TorusGeometry(radius * (1.5 + index * 0.35), 0.014, 3, 32), ringMaterial);
    ring.rotation.x = Math.PI / 2 + (index % 2 ? 0.25 : -0.25);
    ring.position.y = radius * 0.2;
    rings.push(ring);
    group.add(ring);
  }

  const lift = spec.body === 'block' || spec.body === 'arch' ? radius * 0.86 : radius;
  let nextBlink = 2;
  let blinkUntil = 0;

  /** Idle motion: placid breathes, feral hops and jitters. */
  function update(time) {
    const pace = 1.4 + spec.feral * 3.2;
    const hop = spec.feral > 0.55 ? Math.abs(Math.sin(time * pace)) * 0.08 * spec.feral : 0;
    const breath = Math.sin(time * pace) * 0.02;
    body.position.y = lift + hop;
    body.scale.set(1 + breath, 1 - breath + (hop ? 0.04 : 0), 1 + breath);
    face.position.y = body.position.y;
    face.rotation.y = Math.PI / 4 + Math.sin(time * 0.37) * 0.5 + (spec.feral > 0.7 ? Math.sin(time * 7.3) * 0.06 : 0);
    if (time > nextBlink) {
      blinkUntil = time + 0.12;
      nextBlink = time + 2.2 + ((spec.hue % 7) / 7) * 2.6;
    }
    eyes.scale.y = time < blinkUntil ? 0.12 : 1;
    rings.forEach((ring, index) => {
      ring.rotation.z = time * (0.25 + index * 0.08) * (index % 2 ? -1 : 1);
      ring.position.y = body.position.y + radius * 0.1;
    });
    pivot.position.y = body.position.y;
    if (costume) animateCostume(costume, { moving, eyes, body }, time);
  }

  let charm = null;
  function updateAppearance(appearance) {
    group.scale.setScalar(appearance?.scale ?? 1);
    if (!charm && hasCharm(appearance)) {
      charm = attachCharm(face, {
        point: new Vector3(0.65, 0.53, -0.32).multiplyScalar(radius),
        normal: new Vector3(0.66, 0.52, 0.54).normalize(),
        radius: radius * 0.73,
      }, (spark) => spark ? new MeshBasicMaterial() : new MeshLambertMaterial({ emissive: 0x33231a }));
    }
    charm?.update(appearance);
  }

  return { group, update, radius, updateAppearance, disposeCharm: () => charm?.dispose() };
}
