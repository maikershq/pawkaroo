import {
  BufferGeometry, CircleGeometry, Color, CylinderGeometry, Float32BufferAttribute, Group,
  IcosahedronGeometry, Mesh, MeshBasicMaterial, TorusGeometry, Vector3,
} from '../lib/three.js';

const CREAM = '#fff8d9';
const CORAL = '#ff5234';
const GOLD = '#ffc31b';
const INK = '#32263d';
const TEAL = '#12c4bf';
const TAU = Math.PI * 2;

// Align meridians with the cloth panels so each seam follows a clean arc.
function beachBall() {
  const geometry = new BufferGeometry();
  const points = [];
  const triangles = [];
  for (let i = 0; i <= 12; i++) {
    const latitude = i * Math.PI / 12;
    for (let j = 0; j <= 24; j++) {
      const angle = j * TAU / 24;
      points.push(Math.cos(angle) * Math.sin(latitude), Math.cos(latitude), Math.sin(angle) * Math.sin(latitude));
      const k = i * 25 + j;
      if (i && j) triangles.push(k - 26, k - 25, k, k - 26, k, k - 1);
    }
  }
  geometry.setIndex(triangles);
  geometry.setAttribute('position', new Float32BufferAttribute(points, 3));
  geometry.setAttribute('normal', new Float32BufferAttribute(points, 3));
  return geometry;
}

// Bake shading and merge stationary parts once. Even the wing patterns and
// the rubber duck's eyes fit a single draw per independently moving piece.
function piece(material) {
  const vertices = [];
  const colours = [];
  function add(shape, paint, x, y, z) {
    const geometry = shape.index ? shape.toNonIndexed() : shape;
    const pos = geometry.getAttribute('position');
    const normal = geometry.getAttribute('normal');
    const palette = (Array.isArray(paint) ? paint : [paint]).map(value => new Color(value));
    let colour = palette[0];
    for (let i = 0; i < pos.count; i++) {
      if (palette.length > 1 && i % 3 === 0) {
        const angle = Math.atan2(pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2),
          pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2));
        colour = palette[Math.floor((angle / TAU + .5) * palette.length) % palette.length];
      }
      const light = .73 + .33 * normal.getY(i) + .11 * (normal.getZ(i) - normal.getX(i));
      vertices.push(pos.getX(i) + x, pos.getY(i) + y, pos.getZ(i) + z);
      colours.push(colour.r * light, colour.g * light, colour.b * light);
    }
  }
  return {
    ball() {
      add(beachBall(), [CORAL, CREAM, TEAL, CREAM, GOLD, CREAM], 0, 0, 0);
    },
    oval(x, y, z, width, height, depth, colour, angle = 0) {
      add(new IcosahedronGeometry(1, width > .45 ? 2 : 1).scale(width, height, depth).rotateZ(angle), colour, x, y, z);
    },
    drum(y, top, bottom, height, colour) {
      add(new CylinderGeometry(top, bottom, height, 24), colour, 0, y, 0);
    },
    band(y, radius, thickness, colour) {
      add(new TorusGeometry(radius, thickness, 8, 40).rotateX(-Math.PI / 2), colour, 0, y, 0);
    },
    fold(points, colour) {
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new Float32BufferAttribute(points, 3));
      geometry.setIndex([0, 1, 2, 2, 1, 0]);
      const faces = geometry.toNonIndexed();
      faces.computeVertexNormals();
      add(faces, colour, 0, 0, 0);
    },
    mesh() {
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new Float32BufferAttribute(vertices, 3));
      geometry.setAttribute('color', new Float32BufferAttribute(colours, 3));
      return new Mesh(geometry, material);
    },
  };
}

function build(kind, material) {
  const body = piece(material);
  const pivot = new Group();
  const wings = [];
  switch (kind) {
    case 'ball':
      body.ball();
      body.oval(0, .97, 0, .23, .06, .23, CREAM);
      break;
    case 'butterfly':
      body.oval(0, 0, 0, .13, .52, .12, INK);
      for (const sign of [-1, 1]) {
        body.oval(sign * .12, .5, 0, .035, .28, .035, INK, -sign * .48);
        const wing = piece(material);
        for (const [x, y, width, height, angle] of [[.59, .31, .62, .43, .58], [.43, -.31, .39, .32, -.56]]) {
          wing.oval(sign * x, y, 0, width, height, .1, INK, sign * angle);
          wing.oval(sign * x * .87, y * .88, .055, width * .73, height * .71, .085, '#ff7515', sign * angle);
          wing.oval(sign * x, y, .12, width * .45, height * .23, .04, GOLD, sign * angle);
        }
        for (const [x, y] of [[.82, .67], [.98, .5], [.68, -.42]]) wing.oval(sign * x, y, .095, .07, .07, .038, CREAM);
        wings.push(wing.mesh());
      }
      break;
    case 'top':
      body.drum(-.35, .9, .07, .98, TEAL);
      body.drum(.22, .58, .92, .23, [GOLD, CREAM, GOLD, CREAM]);
      body.band(.09, .88, .09, GOLD);
      body.band(-.27, .58, .07, CREAM);
      body.drum(.55, .16, .14, .53, CORAL);
      body.oval(0, .79, 0, .22, .12, .22, CORAL);
      break;
    case 'disc':
      body.drum(0, .85, 1, .19, CORAL);
      body.band(-.08, .95, .09, CREAM);
      body.band(.1, .61, .055, CREAM);
      body.oval(.28, .1, 0, .18, .04, .18, GOLD);
      break;
    case 'ring':
      body.band(0, .77, .23, [GOLD, CORAL, CREAM, CORAL, GOLD, CORAL, CREAM, CORAL]);
      break;
    case 'bubble':
      for (const [x, y, r] of [[-.27, .19, .71], [.55, -.17, .45], [.49, .71, .26]]) {
        body.oval(x, y, 0, r, r, r, '#819aff');
        body.oval(x, y + .02, r * .19, r * .93, r * .93, r * .95, '#84edff');
        body.oval(x - r * .19, y + r * .46, r * .75, .32 * r, .13 * r, .16 * r, '#ffffff', .36);
        body.oval(x + .33 * r, y + .24 * r, r * .86, .11 * r, .11 * r, .11 * r, '#f7dfff');
      }
      break;
    case 'boat':
      for (const sign of [-1, 1]) {
        body.fold([-1.1, .09, 0, 1.1, .09, 0, 0, -.65, sign * .38], CORAL);
        body.fold([-1.1, .09, 0, 0, -.24, sign * .45, 1.1, .09, 0], CREAM);
      }
      body.fold([-.79, .09, 0, -.04, 1.14, 0, -.04, .09, 0], CREAM);
      body.fold([.03, .09, 0, .03, .88, 0, .67, .09, 0], '#ffe196');
      break;
    case 'duck':
      body.oval(.74, .03, 0, .23, .47, .24, GOLD, -.46);
      body.oval(.08, -.22, 0, .82, .52, .58, '#ffdc23');
      body.oval(-.33, .36, 0, .5, .52, .51, '#ffe02c');
      body.oval(-.83, .25, 0, .34, .13, .27, '#ff7321');
      for (const sign of [-1, 1]) {
        body.oval(-.54, .52, .43 * sign, .12, .13, .09, INK);
        body.oval(-.58, .57, .51 * sign, .04, .04, .03, CREAM);
        body.oval(.24, -.14, .48 * sign, .43, .24, .17, GOLD, .22);
      }
      break;
  }
  const mesh = body.mesh();
  pivot.add(mesh, ...wings);
  return { pivot, mesh, wings };
}

export function playthings(water) {
  const root = new Group();
  root.name = 'field-camera-toy';
  const surface = new Group();
  const paint = new MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  const mark = new MeshBasicMaterial({
    color: water ? '#c2fcff' : '#332043', transparent: true, opacity: water ? .58 : .24, depthWrite: false,
  });
  const footprint = (water ? new TorusGeometry(1.25, .055, 5, 32) : new CircleGeometry(1, 22)).rotateX(-Math.PI / 2);
  const models = new Map();
  const focus = new Vector3();
  function draw(toys, prop, ground) {
    for (const { pivot, shadow } of models.values()) pivot.visible = shadow.visible = false;
    const main = toys.find(toy => toy.scale >= .5);
    root.userData.kind = main.kind;
    focus.set(0, 0, 0);
    for (const toy of toys) {
      const { kind, spin, tilt, away, height, scale, flap } = toy;
      if (!models.has(kind)) {
        const model = build(kind, paint);
        model.shadow = new Mesh(footprint, mark);
        root.add(model.pivot);
        surface.add(model.shadow);
        models.set(kind, model);
      }
      const { pivot, mesh, wings, shadow } = models.get(kind);
      const x = prop.x + prop.dx * away * prop.maxMove;
      const z = prop.z + prop.dz * away * prop.maxMove;
      const floor = ground.sample(x, z).height;
      pivot.visible = shadow.visible = true;
      pivot.position.set(x, floor + prop.size * height, z);
      focus.addScaledVector(pivot.position, scale);
      pivot.scale.setScalar(prop.size * scale);
      pivot.rotation.set(-.42 + tilt * .25, prop.front, -tilt, 'YXZ');
      if (kind === 'ball') {
        pivot.rotation.set(0, prop.heading, 0);
        mesh.rotation.x = spin;
      } else if (wings.length) {
        wings[0].rotation.y = .52 + .66 * flap;
        wings[1].rotation.y = -wings[0].rotation.y;
      } else if (kind === 'top' || kind === 'disc' || kind === 'ring') {
        pivot.rotation.x = tilt * .45;
        mesh.rotation.y = spin;
      } else if (kind === 'duck') {
        pivot.rotation.y += prop.heading > prop.front ? 0 : Math.PI;
        pivot.rotation.x = .06;
      }
      shadow.position.set(x, floor + .012, z);
      shadow.scale.setScalar(prop.size * scale / (1 + Math.max(0, height - 1) * .32));
    }
    return focus;
  }
  function dispose() {
    root.removeFromParent();
    surface.removeFromParent();
    root.traverse(part => part.geometry?.dispose());
    footprint.dispose();
    paint.dispose();
    mark.dispose();
  }
  return { root, surface, draw, dispose };
}
