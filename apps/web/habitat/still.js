// A still of a habitat, for lists that show many familiars at once.
//
// It borrows the one WebGL context the live habitat uses, so it only draws
// while no habitat is mounted, and it frees the scene as soon as the picture
// is taken. The picture goes through the same dither and outline pass as the
// live view, so a still and the world it opens into look the same.

import { OrthographicCamera } from '../lib/three.js';
import { applyLight, buildScene, disposeScene, ensureShared, frame, habitatMounted, habitatSupported, readOverrides } from './index.js';
import { sharedUniforms } from './materials.js';
import { lightAt, weatherOf } from './sky.js';

/**
 * Draw `habitat` once at `size`×`size` and return it as a PNG data URL, or null
 * when WebGL2 is missing, a live habitat holds the context, or drawing fails.
 */
export async function habitatStill(habitat, { size = 80, overrides = readOverrides(), tint = null, costume = null } = {}) {
  if (!habitatSupported() || habitatMounted()) return null;
  const { canvas, renderer, target, post, postScene, postCamera } = ensureShared();
  const weather = overrides.weather ?? habitat.weather;
  const uniforms = sharedUniforms();
  const built = buildScene({ ...habitat, weather, tint, costume }, uniforms);
  const camera = new OrthographicCamera();
  const hour = overrides.hour ?? new Date().getHours() + new Date().getMinutes() / 60;
  uniforms.uWind.value = weatherOf(weather).wind;
  uniforms.uTime.value = 1.5;
  built.familiar.update(1.5);
  applyLight(built, uniforms, lightAt(hour, weather));
  // At thumbnail size a full rain field reads as static: keep a third of it.
  const rain = built.scene.children.find((child) => child.isLineSegments);
  rain?.geometry.setDrawRange(0, Math.round(rain.geometry.getAttribute('aEnd').count / 6) * 2);
  try {
    renderer.setSize(size, size, false);
    target.setSize(size, size);
    post.uniforms.uResolution.value.set(size, size);
    camera.userData.fitted = null;
    frame(camera, built, 1, 0);
    renderer.setRenderTarget(target);
    await renderer.compileAsync(built.scene, camera);
    if (habitatMounted()) return null;
    renderer.setRenderTarget(null);
    await renderer.compileAsync(postScene, postCamera);
    // A habitat mounted while the shaders compiled owns the context now.
    if (habitatMounted()) return null;
    renderer.setRenderTarget(target);
    renderer.render(built.scene, camera);
    renderer.setRenderTarget(null);
    renderer.render(postScene, postCamera);
    return canvas.toDataURL('image/png');
  } catch (error) {
    console.warn('habitat still failed', error);
    return null;
  } finally {
    disposeScene(built.scene, renderer);
  }
}
