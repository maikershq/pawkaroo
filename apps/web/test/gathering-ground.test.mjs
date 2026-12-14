import assert from 'node:assert/strict';
import test from 'node:test';
import { createGatheringGround, projectGatheringFoot } from '../collector/gathering-ground.js';
import { sampleGatheringPose } from '../collector/gathering-motion.js';

const roles = ['scout', 'wader', 'waddler', 'grazer', 'hopper', 'watcher'];
// CSS base width and narrowest non-transparent width across the four 144px frames.
const sprite = { scout: [.20, 95], wader: [.20, 126], waddler: [.17, 88],
  grazer: [.17, 94], hopper: [.195, 69], watcher: [.165, 85] };
const portrait = (width, height, top, stageHeight) => ({
  stage: { left: 0, top, width, height: stageHeight },
  backdrop: { left: 0, top: 0, width, height }, position: '50% 50%',
});
const landscape = (width, height) => ({
  stage: { left: width * .4, top: 0, width: width * .6, height },
  backdrop: { left: 0, top: 0, width: width * 1.4, height }, position: '50% 57%',
});

// Translate a measured foot back to a source pixel in the 1024px square painting.
function sourcePixel(layout, foot) {
  const { stage, backdrop, position } = layout;
  const side = Math.max(backdrop.width, backdrop.height);
  const [horizontal, vertical] = position.split(' ').map(value => parseFloat(value) / 100);
  return {
    x: (stage.left + foot.x - backdrop.left + (side - backdrop.width) * horizontal) / side * 1024,
    y: (stage.top + foot.y - backdrop.top + (side - backdrop.height) * vertical) / side * 1024,
  };
}

for (const [name, layout] of Object.entries({
  phone: portrait(320, 568, 167, 301), Seeker: portrait(393, 873, 228, 506),
  largeText: portrait(320, 568, 225, 168), scrolled: portrait(320, 568, 286, 168),
  landscape: landscape(740, 360), desktop: landscape(1280, 800), ultrawide: landscape(2200, 400),
})) {
  test(`all six routes stay on grass around the painted lamp throughout a complete ${name} loop`, () => {
    const { stage, backdrop, position } = layout;
    const ground = createGatheringGround(stage, backdrop, position);
    assert.equal(ground.visible, true);
    const depths = {};
    for (const role of roles) {
      let left = Infinity, right = -Infinity, lastX;
      for (let frame = 0; frame < 24 * 30; frame++) {
        const pose = sampleGatheringPose(role, frame / 30);
        const foot = projectGatheringFoot(ground, role, pose);
        const pixel = sourcePixel(layout, foot);
        assert.ok(pixel.y > 518, `${role} stepped above the grass at ${pixel.y}`);
        assert.ok(pixel.x < 421 || pixel.x > 606 || pixel.y < 569 || pixel.y > 684,
          `${role} stepped into the lamp or flowers at ${JSON.stringify(pixel)}`);
        assert.ok(foot.x > 0 && foot.x < stage.width && foot.y > 0 && foot.y < stage.height);
        const [widthFraction, nonTransparentPixels] = sprite[role];
        const drawnWidth = Math.min(stage.width, stage.height) * widthFraction * foot.scale * pose.scaleX * nonTransparentPixels / 144;
        if (lastX !== undefined) assert.ok(Math.abs(foot.x - lastX) < drawnWidth * .10, `${role} jumped more than a tenth of its visible width in one frame`);
        lastX = foot.x;
        left = Math.min(left, foot.x); right = Math.max(right, foot.x);
        if (frame === 0) depths[role] = foot.scale;
      }
      assert.ok(right - left > 22, `${role} has room to walk`);
    }
    assert.ok(depths.wader < depths.grazer && depths.grazer < depths.scout && depths.scout < depths.hopper);
  });
}

test('terrain projection is invariant when actor layer and backdrop move together', () => {
  const { stage, backdrop, position } = landscape(740, 360);
  const shifted = rect => ({ ...rect, left: rect.left + 38, top: rect.top - 56 });
  const original = createGatheringGround(stage, backdrop, position);
  const moved = createGatheringGround(shifted(stage), shifted(backdrop), position);
  assert.deepEqual(original, moved);
});

test('a hidden or fully scrolled-away stage has no visible ground', () => {
  for (const layout of [portrait(320, 568, -10, 168), portrait(320, 568, 560, 168), portrait(320, 568, 0, 0)]) {
    assert.equal(createGatheringGround(layout.stage, layout.backdrop, layout.position).visible, false);
  }
});
