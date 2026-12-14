import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Color, Group, MeshBasicMaterial, Vector3 } from '../lib/three.js';
import { bakedCharm } from '../baked/character-charm.js';
import { LivePet } from '../../lab/live-pet.js';

test('the appearance multiplier changes the fitted body radius without changing its base traits', () => {
  const pet = Object.create(LivePet.prototype);
  Object.assign(pet, {
    state: { ground: { meta: { x0: -3, x1: 3, y0: -2, y1: 2 } } },
    fitToHabitat: true,
    extent: 2.4,
    heightScale: 1.1,
    traits: { scale: 1, mood: 'calm' },
  });
  const base = pet.radiusForState();
  pet.traits.appearanceScale = 1.14;
  assert.equal(pet.radiusForState(), base * 1.14);
  pet.traits.appearanceScale = 1;
  assert.equal(pet.radiusForState(), base);
  assert.equal(pet.traits.scale, 1);
  assert.equal(pet.traits.mood, 'calm');
});

test('gems and sparks ride the head in each water pass and clean up on a switch', () => {
  const heads = Array.from({ length: 3 }, () => {
    const head = new Group();
    head.userData.pivot = [0, 0.3, 0];
    return head;
  });
  const original = new MeshBasicMaterial();
  const pet = {
    built: { head: { centre: [0, 0.5, 0], field: (x, y, z) => Math.hypot(x, y - 0.5, z) - 0.5, radius: 0.5 } },
    characterRigs: heads.map((head) => ({ head })),
    materials: [original],
    traits: { opacity: 0.9 },
    flatMaterial(pass) {
      const material = new MeshBasicMaterial();
      material.uniforms = { uOpacity: { value: 1 } };
      material.userData.pass = pass;
      this.materials.push(material);
      return material;
    },
  };
  const charm = bakedCharm(pet);
  const gems = heads.map((head) => head.getObjectByName('character-gem'));
  const sparks = heads.map((head) => head.getObjectByName('character-sparks'));

  charm.update({ gemTier: 0, sparks: 2 });
  assert.ok(gems.every((gem) => !gem.visible));
  assert.ok(sparks.every((spark) => spark.visible));
  assert.equal(sparks[0].geometry.getAttribute('position').count, 48);

  charm.update({ gemTier: 3, gemColor: '#78e8aa', sparks: 0 });
  assert.ok(sparks.every((spark) => !spark.visible));
  assert.ok(gems.every((gem) => gem.visible && gem.geometry === gems[0].geometry));
  assert.equal(gems[0].geometry.getAttribute('position').count, 72);
  assert.deepEqual(gems.map((gem) => gem.renderOrder), [0, -3, -4]);
  assert.deepEqual(gems.map((gem) => gem.material.userData.pass), [0, 1, 2]);

  const geometry = gems[0].geometry;
  charm.update({ gemTier: 3, gemColor: '#ef9caf' });
  assert.equal(gems[0].geometry, geometry);
  assert.ok(gems[0].material.color.equals(new Color('#ef9caf')));
  const before = gems[0].getWorldPosition(new Vector3());
  heads[0].rotation.y = Math.PI / 3;
  heads[0].updateMatrixWorld(true);
  assert.ok(before.distanceTo(gems[0].getWorldPosition(new Vector3())) > 0.1);

  let disposed = 0;
  for (const material of pet.materials.slice(1)) material.addEventListener('dispose', () => disposed++);
  charm.dispose();
  assert.equal(disposed, 6);
  assert.deepEqual(pet.materials, [original]);
  assert.ok(heads.every((head) => head.children.length === 0));
});
