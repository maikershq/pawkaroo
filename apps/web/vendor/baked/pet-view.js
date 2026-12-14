// The window the plate is looked at through: how far the familiar is zoomed, and
// which part of the plate sits in the middle.
//
// A zoom is not a CSS scale of the canvas — that softens the character exactly
// when the owner wants to look at it. The plate draws a window of its baked
// picture (`uPlateUV` in plate-shaders.js) and the familiar is drawn by the same
// camera, so the renderer stays sharp at any zoom and costs the same per pixel.
//
// The lens centre is in texture coordinates, with Y pointing up. Pointer and
// depth-image coordinates start at the top left. The window runs from
// centre - 0.5/zoom to centre + 0.5/zoom on each axis.

export const ZOOM = { min: 1, max: 2.5, step: 0.6 };

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const finite = (value, fallback) => (Number.isFinite(value) ? value : fallback);

/** A view with the zoom in range and the window inside the plate. */
export function clampView({ zoom = 1, centre = { x: 0.5, y: 0.5 } } = {}) {
  const z = clamp(finite(zoom, 1), ZOOM.min, ZOOM.max);
  const half = 0.5 / z;
  return {
    zoom: z,
    centre: {
      x: half >= 0.5 ? 0.5 : clamp(finite(centre?.x, 0.5), half, 1 - half),
      y: half >= 0.5 ? 0.5 : clamp(finite(centre?.y, 0.5), half, 1 - half),
    },
  };
}

/**
 * Carry the plate point under the original pinch midpoint to the new midpoint.
 * Both points are in screen coordinates. A stationary midpoint is the default.
 */
export function zoomTo({ view, zoom, anchor = { x: 0.5, y: 0.5 }, origin = anchor }) {
  const from = clampView(view);
  const to = clamp(finite(zoom, from.zoom), ZOOM.min, ZOOM.max);
  const { u, v } = screenToPlate({ view: from, u: origin?.x, v: origin?.y });
  return clampView({
    zoom: to,
    centre: {
      x: u - (finite(anchor?.x, 0.5) - 0.5) / to,
      y: 1 - v + (finite(anchor?.y, 0.5) - 0.5) / to,
    },
  });
}

/**
 * Move the window by a screen travel (0..1 of the stage), as a drag does: the
 * plate follows the finger on both axes.
 *
 * The signs are not symmetric, and that is the point of this comment. `centre` is
 * measured with x to the right and y **up** the texture, unlike a touch, and
 * `screenToPlate` and `zoomTo` read it the same way. A drag therefore moves the
 * window the opposite way on x (looking left while the finger goes right) and the
 * same way on y. Written as `- dy`, a downward drag pulled the plate upwards
 * (owner, 2026-12-11: "drag is inverted vertically!").
 */
export function panTo({ view, dx = 0, dy = 0 }) {
  const from = clampView(view);
  return clampView({
    zoom: from.zoom,
    centre: { x: from.centre.x - finite(dx, 0) / from.zoom, y: from.centre.y + finite(dy, 0) / from.zoom },
  });
}

/** How far a finger has to travel before a drag is a drag and not a shaky tap. */
export const DRAG_SLOP = 4;

/**
 * Whether a single-finger drag moves the window instead of pulling the page away.
 * At 1x the window is the whole plate and `panTo` clamps it to a standstill, so a
 * drag there is the page turn and nothing else; zoomed in it moves the window and
 * must never also turn the page (owner: "also prevent swipe when user drags!").
 */
export function dragPans({ zoom = 1, dx = 0, dy = 0, slop = DRAG_SLOP } = {}) {
  const z = finite(zoom, 1);
  if (z <= ZOOM.min) return false;
  return Math.abs(finite(dx, 0)) > slop || Math.abs(finite(dy, 0)) > slop;
}

/**
 * How far the camera has to move, in world units, to put the window's centre in
 * the middle of the screen. An orthographic camera sees `orthoScale` across, so a
 * window centred a fifth of a plate to the right is a fifth of `orthoScale` away.
 */
export function viewShift({ centre, orthoScale = 1, camera = null, zoom = 1 } = {}) {
  const scale = finite(orthoScale, 1);
  // Orthographic zoom scales around the frustum midpoint. With a sky
  // margin the optical axis is off-centre, so scale that offset as well.
  const correction = camera ? (1 / zoom - 1) / 2 : 0;
  return {
    x: (finite(centre?.x, 0.5) - 0.5) * scale + (camera ? camera.left + camera.right : 0) * correction,
    y: (finite(centre?.y, 0.5) - 0.5) * scale + (camera ? camera.top + camera.bottom : 0) * correction,
  };
}

/** A point on the screen (0..1) as a point on the plate, through the window. */
export function screenToPlate({ view, u = 0.5, v = 0.5 } = {}) {
  const { zoom, centre } = clampView(view);
  return { u: centre.x + (finite(u, 0.5) - 0.5) / zoom, v: 1 - centre.y + (finite(v, 0.5) - 0.5) / zoom };
}
