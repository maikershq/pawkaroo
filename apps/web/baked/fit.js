// Where the baked plate sits inside the stage.
//
// The plate is a square picture of the diorama, with a margin the bake leaves on
// every side (look_render.frame). The stage is the whole hero, and the name block
// floats over the bottom of it, so the biggest square that fits is the stage's
// width or its height minus that block, whichever is smaller.
//
// Two rules learned on the device, from the owner's screenshots:
//
// - Bottom-anchored, not centred. A centred plate leaves the same air above and
//   below, and the eye reads the diorama as floating; sitting it just above the
//   name is what makes the name look like its caption.
// - Sky is reserved before the size is chosen. The app draws edge to edge, so the
//   top of the hero is under the status bar: a plate that starts at y = 0 has its
//   back wall cut by the screen itself.

const MIN = 64;

/** Height of the band at the top of the stage that the plate must not enter. */
export const SKY = 34;

/** Extend the original square orthographic view to every edge of the stage.
 * The lens, touch targets and default plate stay in their fitted coordinates. */
export function frameCamera(camera, scale, box, width, height) {
  const units = scale / box.side;
  camera.left = -scale / 2 - box.left * units;
  camera.right = scale / 2 + (width - box.left - box.side) * units;
  camera.top = scale / 2 + box.top * units;
  camera.bottom = -scale / 2 - (height - box.top - box.side) * units;
}

/**
 * The square to draw, in CSS pixels, and where its top left corner goes.
 * `inset` is the height of whatever sits over the bottom of the stage, `sky` the
 * band to keep clear at the top (the status bar).
 */
export function fitPlate({ width, height, inset = 0, sky = SKY, min = MIN }) {
  const w = Math.max(min, Math.round(width || 0));
  const h = Math.max(min, Math.round(height || 0));
  const above = Math.max(0, Math.round(sky || 0));
  const room = Math.max(min, h - Math.max(0, Math.round(inset || 0)));
  const side = Math.max(min, Math.min(w, room - above));
  return {
    side,
    left: Math.round((w - side) / 2),
    top: Math.max(0, room - side),
  };
}
