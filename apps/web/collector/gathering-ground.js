// Coordinates measured on the square lantern-clearing painting. The stump and
// its flower bed are wider than the lantern itself, especially on the left.
const GRASS = { left: .17, right: .83, back: .515, front: .845 };
const LANTERN = { left: .411, right: .592, top: .556, bottom: .668 };

// The authored route coordinates describe independent strides within each lane.
// Depth is a fraction of visible walkable ground, running away from the trees.
const LANES = {
  wader:   { x: [37, 73], y: [33, 40], depth: [.018, .095], side: 'back' },
  grazer:  { x: [18, 37], y: [54, 60], depth: [.30, .41], side: 'left' },
  watcher: { x: [62, 82], y: [54, 60], depth: [.30, .41], side: 'right' },
  scout:   { x: [16, 42], y: [71, 76], depth: [.58, .69], side: 'left' },
  waddler: { x: [66, 85], y: [70, 77], depth: [.57, .70], side: 'right' },
  hopper:  { x: [31, 52], y: [84, 89], depth: [.87, .97], side: 'front' },
};

const mix = (start, end, t) => start + (end - start) * t;
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const unit = (value, start, end) => clamp((value - start) / (end - start), 0, 1);

/** Measure once per layout change. Rects and returned positions use CSS pixels. */
export function createGatheringGround(stage, backdrop, objectPosition = '50% 50%') {
  const size = Math.max(backdrop.width, backdrop.height, 1);
  const [horizontal, vertical = '50%'] = objectPosition.split(/\s+/);
  const fraction = value => value.endsWith('%') ? Number.parseFloat(value) / 100 : .5;
  const originX = (backdrop.left ?? backdrop.x ?? 0) - (stage.left ?? stage.x ?? 0)
    + (backdrop.width - size) * fraction(horizontal);
  const originY = (backdrop.top ?? backdrop.y ?? 0) - (stage.top ?? stage.y ?? 0)
    + (backdrop.height - size) * fraction(vertical);
  const base = Math.min(stage.width, stage.height);
  const left = clamp(originX + size * GRASS.left, base * .11, stage.width - base * .11);
  const right = clamp(originX + size * GRASS.right, left, stage.width - base * .11);
  const near = clamp(originY + size * GRASS.front, base * .20, stage.height - base * .045);
  const far = clamp(originY + size * GRASS.back, base * .20, near);
  const visible = base > 0 && originY + size * GRASS.back <= near && far <= originY + size * GRASS.front;
  // Leave room for the character's feet on either side of the painted flowers.
  const leftBank = clamp(originX + size * LANTERN.left - base * .035, left, right);
  const rightBank = clamp(originX + size * LANTERN.right + base * .035, left, right);
  const bedBottom = originY + size * LANTERN.bottom;
  const lampTop = originY + size * LANTERN.top;
  const backCrossing = Math.max(
    unit(lampTop - mix(far, near, LANES.wader.depth[1]), 0, size * .009),
    unit(mix(far, near, LANES.wader.depth[0]) - bedBottom, 0, size * .009),
  );
  // When the foreground is cropped, the rabbit can still hop beside the bed.
  // Expand its horizontal run only after the entire lane clears the flowers.
  const foreground = unit(mix(far, near, LANES.hopper.depth[0]), bedBottom + base * .04, bedBottom + base * .17);
  return { left, right, far, near, leftBank, rightBank, foreground, backCrossing, originY, size, base, visible };
}

/** Plant a sampled foot (before airborne lift) on this crop of the painting. */
export function projectGatheringFoot(ground, role, pose) {
  const lane = LANES[role];
  const { left, right, leftBank, rightBank, far, near, foreground } = ground;
  let start = left, end = leftBank;
  if (lane.side === 'right') { start = rightBank; end = right; }
  if (lane.side === 'back') {
    start = mix(rightBank, mix(left, right, .17), ground.backCrossing);
    end = mix(right, mix(left, right, .79), ground.backCrossing);
  }
  if (lane.side === 'front') {
    start = mix(left, mix(left, right, .20), foreground);
    end = mix(leftBank, mix(left, right, .69), foreground);
  }
  // Keep the stride within a few body lengths on panoramic crops.
  const span = Math.min(end - start, ground.base * (lane.side === 'front' ? .38 : .56));
  const x = (start + end) / 2 + span * (unit(pose.x, ...lane.x) - .5);
  const y = mix(far, near, mix(...lane.depth, unit(pose.y, ...lane.y)));
  const paintedDepth = (y - ground.originY) / ground.size;
  const scale = mix(.72, 1.12, unit(paintedDepth, GRASS.back, GRASS.front));
  return { x, y, scale };
}
