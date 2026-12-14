import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildCharacter, characterRig, cloneCharacter, installCharacterGeometry, prepareCharacterGeometry } from '../pet-character.js';
import { SHEETS } from '../pet-library.js';
import penguin from '../characters/pudgy-penguins.character.json' with { type: 'json' };

const material = () => ({ uniforms: { uToon: { value: 0 } } });

for (const id of ['solana', 'bonk', 'usd-coin']) {
  test(`${id} keeps soft contacts and a single bead highlight in every pass`, () => {
    const sheet = structuredClone(SHEETS[id]);
    const parts = prepareCharacterGeometry(sheet);
    assert.ok(parts.every(part => !part.ink && part.contact.length === part.positions.length / 3));
    assert.ok(parts.every(part => part.contact.every(value => value >= 0 && value <= 1)));
    assert.ok(parts.some(part => part.contact.some(value => value > .25)));
    installCharacterGeometry(sheet, structuredClone(parts));
    const built = buildCharacter(sheet, { material, flat: material, hull: material });
    const mirror = cloneCharacter(built, material, { flat: material });
    for (const root of [built.root, mirror]) {
      root.traverse(node => {
        assert.notEqual(node.userData.kind, 'hull');
        if (node.userData.kind !== 'paint') return;
        assert.ok(node.geometry.attributes.aContact);
        assert.equal(node.material.defines.VINYL, 1);
      });
      for (const rig of characterRig(root, built.head.group).eyes) {
        const [bead, glint, centre] = rig.children;
        assert.equal(bead.material.defines.VINYL_FACE, 1);
        assert.ok(bead.scale.y / bead.scale.x < 1.1);
        assert.ok(glint.scale.x < bead.scale.x * .25);
        assert.equal(glint.position.x, centre.position.x);
        assert.equal(glint.position.y, centre.position.y);
      }
    }
  });
}

test('ordinary sheets keep the illustrated paint and ink shell', () => {
  const built = buildCharacter(penguin, { material, flat: material, hull: material });
  let ink = false;
  built.root.traverse(node => {
    if (!node.isMesh) return;
    if (node.userData.kind === 'hull') ink = true;
    assert.equal(node.geometry.attributes.aContact, undefined);
    assert.equal(node.material.defines?.VINYL, undefined);
    assert.equal(node.material.defines?.VINYL_FACE, undefined);
  });
  assert.ok(ink);
});
