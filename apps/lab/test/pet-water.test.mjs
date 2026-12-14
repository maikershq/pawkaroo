import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';

import { Ground, Walker } from '../pet-motion.js';
import { PET_FRAGMENT, SHADOW_FRAGMENT } from '../pet-shaders.js';
import { PLATE_FRAGMENT } from '../plate-shaders.js';

// The owner, 2026-12-12: "fix character state where it is on ground but state seems like
// in water". A familiar standing on the pool's rim has water *behind* it on screen and
// stone under it, and the water passes were testing the screen: is this pixel over water,
// is this fragment below the plane. So the drowned copy and the reflection were painted
// over a perfectly dry body. The shader now asks the one thing that matters — what is the
// familiar standing on — and these tests pin both halves of that.

const PET = await readFile(new URL('../live-pet.js', import.meta.url), 'utf8');

test('zoom, shadows and swimming use a single depth-writing plate and the same UV window', () => {
  assert.match(PET, /fragmentShader: PLATE_FRAGMENT, transparent: true, depthWrite: true, depthTest: true/);
  for (const fragment of [PET_FRAGMENT, SHADOW_FRAGMENT, PLATE_FRAGMENT]) {
    assert.match(fragment, /uPlateUV\.xy \+ .*uPlateUV\.zw/);
  }
});

const META = { size: 64, x0: -2, x1: 2, y0: -2, y1: 2, low: -2, high: 3 };
const WATER = 0.35;

/** A plate with a pond on the left and stone everywhere else, as in pet-medium's garden. */
function plate() {
  const size = META.size;
  const data = new Uint8Array(size * size * 4);
  for (let row = 0; row < size; row += 1) {
    for (let column = 0; column < size; column += 1) {
      const x = META.x0 + ((column + 0.5) / size) * (META.x1 - META.x0);
      const y = META.y1 - ((row + 0.5) / size) * (META.y1 - META.y0);
      const inPond = x > -1.6 && x < -0.5 && y > -1 && y < 0.6;
      const height = inPond ? WATER : 0.6;
      const packed = Math.round(((height - META.low) / (META.high - META.low)) * 65535);
      const at = (row * size + column) * 4;
      data[at] = packed >> 8;
      data[at + 1] = packed & 255;
      data[at + 2] = inPond ? 128 : 255;
      data[at + 3] = 255;
    }
  }
  return new Ground({ data, width: size }, META, WATER);
}

const body = (start, allow = null) => ({ radius: 0.26, squash: 0.86, start, random: () => 0.5, allow });
const onlyWater = (cell) => cell.kind === 'water';

test('a swimmer starts at its authored float line and follows size changes', () => {
  const fish = new Walker(plate(), { ...body({ x: -1, z: -0.2 }, onlyWater), draft: .46 });
  assert.equal(fish.feet.y, WATER - .26 * .46);
  fish.resize(.32);
  assert.equal(fish.swimDepth(), WATER - .32 * .46);
});

test('the shader is told where the familiar stands, not what is behind it', () => {
  const ground = plate();
  const dry = new Walker(ground, body({ x: 1.1, z: 1.1 }));
  assert.equal(dry.update(0).onWater, false, 'stone under the body is dry, whatever the pixel behind shows');
  // A stone platform at the same height as the pond would still have been "below the plane"
  // near its feet: that is exactly the body the waterline used to tint.
  const swimmer = new Walker(ground, body({ x: -1, z: -0.2 }, onlyWater));
  assert.equal(swimmer.update(0).onWater, true, 'water under the body is wet');
});

test('a dry familiar draws no water: no drowned copy, no reflection, no waterline', () => {
  // The pass above zero is the body through the water, so it must leave before it touches
  // the mask, and it must leave on the familiar's own state rather than on the plate.
  assert.match(PET_FRAGMENT, /uniform float uWet;/, 'the shader takes the state');
  const waterPass = PET_FRAGMENT.slice(PET_FRAGMENT.indexOf('if (uPass > 0)'), PET_FRAGMENT.indexOf('vec3 N = normalize'));
  assert.match(waterPass, /if \(uWet < 0\.5\) discard;/, 'dry bodies leave at once');
  assert.ok(waterPass.indexOf('uWet') < waterPass.indexOf('uMask'), 'and before the mask decides anything');
  assert.match(PET_FRAGMENT, /float waterline = uWet \*/, 'a dry body has no waterline');
});

test('the renderer feeds it from the walker and hides the reflection on dry ground', () => {
  assert.match(PET, /uWet: \{ value: 0 \}/, 'the uniform is shared by every pass');
  assert.match(PET, /uWet\.value = pose\.onWater \? 1 : 0/, 'set from what the body stands on');
  assert.match(PET, /mirror\.visible = this\.pet\.visible && Boolean\(pose\.onWater\)/, 'no reflection without water');
});
