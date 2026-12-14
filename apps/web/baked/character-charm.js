import { BufferGeometry, Float32BufferAttribute, Mesh, Vector3 } from '../lib/three.js';
import { gradient, surfacePoint } from '../vendor/baked/pet-character.js';
import { facePoint } from '../vendor/baked/pet-face.js';
import { shapeFor } from '../vendor/baked/pet-species.js';

const FORWARD = new Vector3(0, 0, 1);
const TEMPLE = new Vector3(0.68, 0.54, 0.50).normalize().toArray();
const SPARK_COLOUR = '#fff5c9';
// Position and half-extents in units of the head's radius. Each cut count
// shares one small buffer across characters and across the three water passes.
const GEMS = [
  [0, 0, 0.03, 0.24, 0.32, 0.16],
  [0.35, 0.14, 0.01, 0.14, 0.22, 0.12],
  [-0.32, -0.07, 0.04, 0.12, 0.18, 0.10],
];
const SPARKS = [
  [0.25, 0.58, 0.19, 0.08, 0.13, 0.07],
  [-0.31, 0.40, 0.22, 0.07, 0.10, 0.06],
  [0.54, 0.35, 0.20, 0.055, 0.09, 0.05],
];
const gemGeometries = [];
const sparkGeometries = [];

function cuts(pieces, count) {
  const positions = [];
  for (const [x, y, z, width, height, depth] of pieces.slice(0, count)) {
    const rim = [[x, y + height, z], [x - width, y, z], [x, y - height, z], [x + width, y, z]];
    for (let side = 0; side < rim.length; side++) {
      const a = rim[side];
      const b = rim[(side + 1) % rim.length];
      positions.push(...a, ...b, x, y, z + depth, ...b, ...a, x, y, z - depth);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}

export const hasCharm = (appearance) => Boolean(appearance?.gemTier || appearance?.sparks);

/** Attach two meshes to an animated part. The caller supplies its render pass. */
export function attachCharm(parent, { point, normal, radius }, makeMaterial, renderOrder = 0) {
  const gem = new Mesh(gemGeometries[1] ??= cuts(GEMS, 1), makeMaterial(false));
  const sparks = new Mesh(sparkGeometries[1] ??= cuts(SPARKS, 1), makeMaterial(true));
  function update(appearance) {
    gem.visible = Boolean(appearance?.gemTier && appearance.gemColor);
    sparks.visible = Boolean(appearance?.sparks);
    if (gem.visible) {
      const count = appearance.gemTier;
      gem.geometry = gemGeometries[count] ??= cuts(GEMS, count);
      (gem.material.color ?? gem.material.uniforms.uTint.value).set(appearance.gemColor);
    }
    if (sparks.visible) {
      const count = appearance.sparks;
      sparks.geometry = sparkGeometries[count] ??= cuts(SPARKS, count);
    }
  }
  for (const [mesh, name] of [[gem, 'character-gem'], [sparks, 'character-sparks']]) {
    mesh.name = name;
    mesh.position.copy(point);
    mesh.quaternion.setFromUnitVectors(FORWARD, normal);
    mesh.scale.setScalar(radius);
    mesh.renderOrder = renderOrder;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    parent.add(mesh);
  }
  (sparks.material.color ?? sparks.material.uniforms.uTint.value).set(SPARK_COLOUR);
  return {
    update,
    dispose() {
      parent.remove(gem, sparks);
      gem.material.dispose();
      sparks.material.dispose();
    },
  };
}

/** The authored head holder and its two water copies use the same local anchor. */
export function bakedCharm(pet) {
  let anchor;
  let parents;
  if (pet.built) {
    const { centre, field, radius } = pet.built.head;
    const contact = surfacePoint(field, centre, TEMPLE);
    parents = pet.characterRigs.map(({ head }) => head);
    anchor = {
      point: new Vector3(...contact).sub(new Vector3(...parents[0].userData.pivot)),
      normal: new Vector3(...gradient(field, contact)),
      radius,
    };
  } else {
    const { point, normal } = facePoint(0.6, 0.55, pet.recipe.body ? shapeFor(pet.recipe.body) : null);
    parents = [pet.body, pet.ghost, pet.mirror];
    anchor = { point, normal, radius: 0.73 };
  }
  const materials = new Set();
  const passes = parents.map((parent, pass) => attachCharm(parent, anchor, (spark) => {
    const material = pet.flatMaterial(pass, '#ffffff', spark ? 0.95 : 0.36);
    material.uniforms.uOpacity.value = pet.traits.opacity;
    materials.add(material);
    return material;
  }, [0, -3, -4][pass]));
  return {
    update: (appearance) => passes.forEach((part) => part.update(appearance)),
    dispose() {
      pet.materials = pet.materials.filter((material) => !materials.has(material));
      passes.forEach((part) => part.dispose());
    },
  };
}
