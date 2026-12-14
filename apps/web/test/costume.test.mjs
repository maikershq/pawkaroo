import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { Box3, Color } from '../lib/three.js';
import { normaliseSnapshot } from '../../../packages/core/src/snapshot.js';
import { deriveTraits } from '../../../packages/core/src/traits.js';
import { deriveHabitat } from '../../../packages/core/src/habitat.js';
import { KNOWN_CRESTS, crestOf, luminance, petCostume } from '../collector/crests.js';
import { COSTUME_KINDS, headGeometry } from '../habitat/costume.js';
import { buildFamiliar } from '../habitat/familiar.js';
import { buildScene } from '../habitat/index.js';
import { sharedUniforms } from '../habitat/materials.js';

// The pet wears its asset's brand. The species body still says what kind of
// asset it is (an orb for a coin, a block for a stablecoin) and its motion still
// comes from the data (a wild asset hops and squints); the costume says which
// asset: a shiba's ears and tail for Bonk, the logo's bars for Solana.

const fixtures = JSON.parse(await readFile(new URL('../../proxy/fixtures/assets.json', import.meta.url), 'utf8'));
const BODIES = ['orb', 'spike', 'block', 'pillar', 'hex', 'arch'];
const spec = (body = 'orb') => ({ body, hue: 140, feral: 0.4, opacity: 1, scale: 1 });
const meshCount = (group) => {
  let count = 0;
  group.traverse((node) => { if (node.isMesh) count += 1; });
  return count;
};
const triangles = (group) => {
  let count = 0;
  group.traverse((node) => { if (node.isMesh) count += node.geometry.getAttribute('position').count / 3; });
  return count;
};
const costumes = () => Object.entries(KNOWN_CRESTS).map(([id]) => [id, petCostume([crestOf({ id })])]);

test('every drawn brand dresses its pet in a costume of its own', () => {
  const kinds = costumes().map(([id, costume]) => {
    assert.ok(costume, `${id} has a costume`);
    assert.equal(costume.marks.length, 1, id);
    assert.ok(COSTUME_KINDS.includes(costume.marks[0].kind), `${id} kind ${costume.marks[0].kind}`);
    for (const key of ['body', 'trim', 'dark']) {
      assert.match(costume[key], /^#[0-9a-f]{6}$/i, `${id} ${key}`);
      assert.equal(costume.marks[0][key], costume[key], `${id} mark ${key}`);
    }
    return costume.marks[0].kind;
  });
  assert.equal(new Set(kinds).size, kinds.length, 'no two brands share a costume');
});

test('an asset nobody authored still gets a costume of its own', () => {
  const zerb = crestOf({ id: 'zerb-new-token', symbol: 'ZERB', assetClass: 'onchain-token' });
  const costume = petCostume([zerb]);
  assert.ok(costume, 'an imported asset is dressed, not left as the plain species pet');
  assert.equal(costume.marks.length, 1);
  assert.ok(COSTUME_KINDS.includes(costume.marks[0].kind), costume.marks[0].kind);
  for (const key of ['body', 'trim', 'dark']) assert.match(costume[key], /^#[0-9a-f]{6}$/i, key);
  assert.deepEqual(petCostume([crestOf({ id: 'zerb-new-token', symbol: 'ZERB', assetClass: 'onchain-token' })]), costume, 'the same id dresses the same way');
});

test('two imported assets are two characters, not one repeated', async () => {
  const catalogue = JSON.parse(await readFile(new URL('../vendor/fixtures.json', import.meta.url), 'utf8'));
  assert.ok(catalogue.length > 50, `the catalogue has ${catalogue.length} assets`);
  const painted = catalogue.map((asset) => [asset.id, petCostume([crestOf(asset)])]);
  assert.ok(painted.every(([, costume]) => costume), 'every catalogue asset is dressed');
  const bodies = painted.map(([, costume]) => costume.body);
  assert.ok(new Set(bodies).size >= catalogue.length - 1, `${new Set(bodies).size} colours for ${catalogue.length} assets`);
  // The class still reads in the colour: a stablecoin and a token keep their families.
  const stable = painted.find(([id]) => id === 'usd-coin')[1].body;
  const token = painted.find(([id]) => id === 'zerb-new-token')[1].body;
  assert.notEqual(stable, token);
});

test('an asset painted from its logo wears its brand colour, lifted until it reads', () => {
  const contrast = (a, b) => {
    const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (high + 0.05) / (low + 0.05);
  };
  const brand = { id: 'pyth', symbol: 'PYTH', assetClass: 'onchain-token', palette: ['#9945ff', '#19fb9b'] };
  const costume = petCostume([crestOf(brand)]);
  assert.equal(costume.body, '#9945ff', 'the sampled paint is worn as sampled when it already reads');
  assert.equal(costume.trim, '#19fb9b', 'and the second sampled colour is the accent');
  assert.equal(crestOf(brand).costume.from, 'logo');

  const dark = { id: 'dark', symbol: 'DARK', assetClass: 'onchain-token', palette: ['#1a0a2e'] };
  const lifted = petCostume([crestOf(dark)]);
  assert.notEqual(lifted.body, '#1a0a2e', 'a brand colour nobody could see is lifted, not copied');
  assert.ok(contrast(lifted.body, '#111a26') >= 3, `lifted to ${lifted.body}`);

  const unpainted = petCostume([crestOf({ id: 'pyth', symbol: 'PYTH', assetClass: 'onchain-token' })]);
  assert.notEqual(unpainted.body, '#9945ff', 'without a palette the id decides, not the brand');
  assert.equal(crestOf({ id: 'pyth', symbol: 'PYTH', assetClass: 'onchain-token' }).costume.from, 'id');
});

test('a costume paints the body in its brand colour and keeps the species shape', () => {
  for (const body of BODIES) {
    const plain = buildFamiliar(spec(body), 3, null).group.children[0];
    for (const [id, costume] of costumes()) {
      const dressed = buildFamiliar(spec(body), 3, costume).group.children[0];
      const plainBox = new Box3().setFromObject(plain);
      const dressedBox = new Box3().setFromObject(dressed);
      assert.ok(dressedBox.min.distanceTo(plainBox.min) < 1e-6 && dressedBox.max.distanceTo(plainBox.max) < 1e-6, `${id} on ${body} keeps its silhouette`);
      const colour = dressed.geometry.getAttribute('color');
      assert.ok(colour, `${id} on ${body} is vertex coloured`);
      const want = new Color(costume.body);
      let found = false;
      for (let index = 0; index < colour.count && !found; index += 1) {
        found = Math.abs(colour.getX(index) - want.r) < 0.02 && Math.abs(colour.getY(index) - want.g) < 0.02 && Math.abs(colour.getZ(index) - want.b) < 0.02;
      }
      assert.ok(found, `${id} on ${body} shows its brand colour`);
    }
  }
});

test('a costume costs at most two meshes and a few hundred triangles; the merged eyes pay one back', () => {
  for (const body of BODIES) {
    for (const age of [1, 3, 5]) {
      const plain = buildFamiliar(spec(body), age, null).group;
      assert.equal(meshCount(plain), 2 + Math.ceil((age - 1) / 2), `plain ${body}: body, one eye mesh, rings`);
      for (const [id, costume] of costumes()) {
        const dressed = buildFamiliar(spec(body), age, costume).group;
        assert.ok(meshCount(dressed) <= meshCount(plain) + 2, `${id} on ${body}, age ${age}: ${meshCount(dressed)} meshes vs ${meshCount(plain)}`);
        assert.ok(triangles(dressed) - triangles(plain) <= 400, `${id} on ${body}: +${triangles(dressed) - triangles(plain)} triangles`);
      }
    }
  }
});

test('costume parts stay within the space the scene keeps for the pet, while it moves', () => {
  for (const body of BODIES) {
    for (const [id, costume] of costumes()) {
      const familiar = buildFamiliar(spec(body), 1, costume);
      for (const time of [0, 0.7, 2.3, 5.1, 9.9]) {
        familiar.update(time);
        const box = new Box3().setFromObject(familiar.group);
        const limit = familiar.radius * 3;
        assert.ok(box.max.y <= limit && box.min.y >= -limit * 0.2, `${id} on ${body} at ${time}: y ${box.min.y.toFixed(2)}..${box.max.y.toFixed(2)}`);
        for (const value of [box.min.x, box.max.x, box.min.z, box.max.z]) assert.ok(Math.abs(value) <= limit, `${id} on ${body} at ${time}: ${value.toFixed(2)}`);
      }
    }
  }
});

test('an offspring wears both parents’ marks and one parent’s colours, picked by its genome', () => {
  const bonk = crestOf({ id: 'bonk' });
  const solana = crestOf({ id: 'solana' });
  const even = petCostume([bonk, solana], '2a85b02c');
  const odd = petCostume([bonk, solana], '3a85b02c');
  assert.deepEqual(even.marks.map((mark) => mark.kind).sort(), ['bars', 'shiba']);
  assert.deepEqual(even, petCostume([bonk, solana], '2a85b02c'), 'the same genome dresses it the same way');
  assert.notEqual(even.body, odd.body, 'the genome decides whose colours it wears');
  assert.ok([bonk.costume.body, solana.costume.body].includes(even.body));
  assert.ok([bonk.costume.body, solana.costume.body].includes(odd.body));
  // The parent that gives no colours gives the moving part, so both show.
  assert.equal(even.marks[0].kind, even.body === bonk.costume.body ? 'bars' : 'shiba');
  assert.equal(odd.marks[0].kind, odd.body === bonk.costume.body ? 'bars' : 'shiba');
  // Each mark keeps its own brand's colours, whoever gives the body its colour.
  for (const costume of [even, odd]) {
    assert.equal(costume.marks.find((mark) => mark.kind === 'bars').trim, solana.costume.trim);
    assert.equal(costume.marks.find((mark) => mark.kind === 'shiba').body, bonk.costume.body);
  }
  const zerb = crestOf({ id: 'zerb-new-token', symbol: 'ZERB', assetClass: 'onchain-token' });
  const mixed = petCostume([zerb, bonk], '2a');
  assert.deepEqual(mixed.marks.map((mark) => mark.kind).sort(), ['shiba', zerb.costume.kind].sort(), 'both parents mark the child');
  assert.ok([zerb.costume.body, bonk.costume.body].includes(mixed.body), 'and one of them gives the colours');
  const alone = petCostume([zerb, zerb], '2a');
  assert.ok(alone, 'two unauthored parents still dress a child');
  assert.equal(alone.marks.length, 1, 'one mark, because they wear the same kind');
});

test('every brand leaves a mark on the head, so it shows on an offspring that wears another brand\u2019s colours', () => {
  for (const [id, costume] of costumes()) {
    if (costume.marks[0].kind === 'bars') continue; // Solana's mark is its gradient body and its bars.
    assert.ok(headGeometry(costume, 0.3, 'orb'), `${id} has a head mark`);
  }
});

test('a dressed habitat adds no more than two meshes to the scene', () => {
  const habitat = deriveHabitat(deriveTraits(normaliseSnapshot(fixtures.find((asset) => asset.id === 'bonk'))));
  const count = (scene) => {
    let total = 0;
    scene.traverse((node) => { if (node.isMesh || node.isLineSegments || node.isPoints) total += 1; });
    return total;
  };
  const plain = count(buildScene(habitat, sharedUniforms()).scene);
  const dressed = count(buildScene({ ...habitat, costume: petCostume([crestOf({ id: 'bonk' })]) }, sharedUniforms()).scene);
  assert.ok(dressed <= plain + 2, `${dressed} vs ${plain}`);
});
