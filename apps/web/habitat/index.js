// The habitat renderer: one WebGL context for the life of the page, one scene
// per familiar. Everything here serves the Seeker budget in the habitat spec:
// shade few pixels (low-resolution target, upscaled by the compositor), spend
// few draw calls (merged and instanced geometry), and draw nothing nobody sees
// (no frames off screen or in the background, at most 60 fps on any panel).

import {
  BasicShadowMap,
  Box3,
  CircleGeometry,
  Color,
  ConeGeometry,
  DepthTexture,
  DirectionalLight,
  Group,
  HemisphereLight,
  InstancedMesh,
  LineSegments,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  NearestFilter,
  OrthographicCamera,
  PlaneGeometry,
  Points,
  SRGBColorSpace,
  Scene,
  Vector3,
  WebGLRenderTarget,
  WebGLRenderer,
} from '../lib/three.js';
import { seededRandom } from '../vendor/core/habitat.js';
import { buildFamiliar } from './familiar.js';
import { beamMaterial, particleGeometry, particleMaterial, poolMaterial, postMaterial, sharedUniforms, swayMaterial, waterGeometry, waterMaterial } from './materials.js';
import { buildClouds, lightAt, rainField, skyMaterial, weatherOf } from './sky.js';
import { createPacer } from './pacer.js';
import { buildWorld } from './world.js';

const ELEVATION = 0.58;

let shared = null;
let current = null;
let support = null;

export function habitatSupported() {
  if (support === null) {
    try {
      support = Boolean(document.createElement('canvas').getContext('webgl2'));
    } catch {
      support = false;
    }
  }
  return support;
}

/** `?habitat=sea&hour=22&weather=storm` previews any biome without new data. */
export function readOverrides(search = globalThis.location?.search ?? '') {
  const params = new URLSearchParams(search);
  const hour = Number(params.get('hour'));
  return {
    biome: params.get('habitat') || null,
    weather: params.get('weather') || null,
    hour: params.has('hour') && Number.isFinite(hour) ? ((hour % 24) + 24) % 24 : null,
  };
}

export function ensureShared() {
  if (shared) return shared;
  const canvas = document.createElement('canvas');
  canvas.className = 'habitat-canvas';
  const renderer = new WebGLRenderer({ canvas, antialias: false, alpha: false, stencil: false, powerPreference: 'default' });
  renderer.setPixelRatio(1);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = BasicShadowMap;
  renderer.info.autoReset = false;
  const target = new WebGLRenderTarget(2, 2, { depthTexture: new DepthTexture(2, 2), colorSpace: SRGBColorSpace, minFilter: NearestFilter, magFilter: NearestFilter, generateMipmaps: false });
  const post = postMaterial();
  post.uniforms.tColour.value = target.texture;
  post.uniforms.tDepth.value = target.depthTexture;
  const postScene = new Scene();
  postScene.add(new Mesh(new PlaneGeometry(2, 2), post));
  const postCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    current?.fail('context lost');
  });
  shared = { canvas, renderer, target, post, postScene, postCamera };
  return shared;
}

export function buildScene(habitat, uniforms) {
  const scene = new Scene();
  const sky = new Mesh(new PlaneGeometry(2, 2), skyMaterial());
  Object.assign(sky, { name: 'sky', renderOrder: -1, frustumCulled: false });
  scene.add(sky);
  const world = buildWorld(habitat);
  const rng = seededRandom(habitat.seed ^ 0x27d4eb2f);

  const solid = new Mesh(world.builders.solid.build(), new MeshLambertMaterial({ vertexColors: true }));
  solid.castShadow = true;
  solid.receiveShadow = true;
  const leaves = new Mesh(world.builders.leaves.build(), swayMaterial(uniforms));
  leaves.castShadow = true;
  leaves.receiveShadow = true;
  const glowMaterial = new MeshBasicMaterial({ vertexColors: true });
  scene.add(solid, leaves, new Mesh(world.builders.glow.build(), glowMaterial));

  if (world.water) {
    const water = new Mesh(waterGeometry(world.water), waterMaterial(uniforms, world.water, habitat.wave));
    water.renderOrder = 2;
    scene.add(water);
  }

  if (world.lights.length) {
    const disc = new CircleGeometry(1, 14).rotateX(-Math.PI / 2);
    const pools = new InstancedMesh(disc, poolMaterial(uniforms), world.lights.length);
    const matrix = new Matrix4();
    world.lights.forEach((light, index) => {
      const [x, , z] = light.position;
      matrix.makeScale(light.radius, 1, light.radius).setPosition(x, (light.ground ?? light.position[1]) + 0.012, z);
      pools.setMatrixAt(index, matrix);
      pools.setColorAt(index, new Color(light.colour));
    });
    pools.renderOrder = 3;
    scene.add(pools);
  }

  const familiar = buildFamiliar(habitat.familiar, habitat.age, habitat.costume ?? null);
  familiar.group.position.set(...world.perch);
  scene.add(familiar.group);

  let beam = null;
  if (world.beam) {
    const cone = new ConeGeometry(0.42, 2.6, 12, 1, true).translate(0, -1.3, 0).rotateZ(Math.PI / 2);
    beam = new Group();
    beam.position.set(...world.beam);
    const mesh = new Mesh(cone, beamMaterial(uniforms));
    mesh.renderOrder = 4;
    beam.add(mesh);
    scene.add(beam);
  }

  const weather = weatherOf(habitat.weather);
  const cloudGeometry = buildClouds(rng, habitat.weather);
  let clouds = null;
  if (cloudGeometry) {
    clouds = new Mesh(cloudGeometry, new MeshLambertMaterial({ vertexColors: true }));
    scene.add(clouds);
  }
  if (world.motes) {
    const count = world.motes.kind === 'embers' ? 60 : Math.round(10 + 24 * habitat.lushness);
    const motes = new Points(particleGeometry(count, rng, false), particleMaterial(uniforms, { ...world.motes, top: 2.0, bottom: -0.1 }));
    motes.frustumCulled = false;
    scene.add(motes);
  }

  const hemisphere = new HemisphereLight(0xffffff, 0x444444, 1);
  const sun = new DirectionalLight(0xffffff, 2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(512, 512);
  Object.assign(sun.shadow.camera, { left: -3.2, right: 3.2, top: 3.2, bottom: -3.2, near: 0.5, far: 16 });
  sun.shadow.bias = -0.0015;
  sun.shadow.normalBias = 0.02;
  scene.add(hemisphere, sun, sun.target);

  // Frame what is really there: terrain, trees and clouds, not a fixed box.
  const bounds = new Box3();
  for (const mesh of [solid, leaves, clouds]) {
    if (!mesh) continue;
    mesh.geometry.computeBoundingBox();
    bounds.union(mesh.geometry.boundingBox);
  }
  bounds.expandByPoint(new Vector3(world.perch[0], world.perch[1] + familiar.radius * 3, world.perch[2]));
  if (weather.rain) {
    const field = rainField(bounds);
    const drops = particleGeometry(weather.rain, seededRandom(habitat.seed ^ 0x7a11), true, field.half);
    const rain = new LineSegments(drops, particleMaterial(uniforms, { kind: 'rain', colour: 0xb4c2d2, top: field.top, bottom: field.bottom }));
    rain.frustumCulled = false;
    scene.add(rain);
  }
  const tint = habitat.tint ? new Color(habitat.tint) : null;
  return { scene, world, familiar, beam, clouds, glowMaterial, hemisphere, sun, sky, tint, bounds };
}

/** Fit an orthographic frustum around the block for this aspect and yaw. */
export function frame(camera, built, aspect, yaw) {
  const azimuth = Math.PI / 4 + yaw;
  const centre = built.bounds.getCenter(new Vector3());
  camera.position.set(Math.cos(azimuth) * Math.cos(ELEVATION), Math.sin(ELEVATION), Math.sin(azimuth) * Math.cos(ELEVATION)).multiplyScalar(14).add(centre);
  camera.lookAt(centre);
  camera.updateMatrixWorld();
  if (camera.userData.fitted === aspect) return;
  // Fit once per aspect at yaw 0, with room for the drag to turn the block.
  let halfWidth = 0;
  let halfHeight = 0;
  const corner = new Vector3();
  const { min, max } = built.bounds;
  for (const x of [min.x, max.x]) for (const z of [min.z, max.z]) for (const y of [min.y, max.y]) {
    corner.set(x, y, z).applyMatrix4(camera.matrixWorldInverse);
    halfWidth = Math.max(halfWidth, Math.abs(corner.x));
    halfHeight = Math.max(halfHeight, Math.abs(corner.y));
  }
  halfWidth *= 1.06;
  halfHeight *= 1.04;
  if (halfWidth / halfHeight > aspect) halfHeight = halfWidth / aspect;
  else halfWidth = halfHeight * aspect;
  Object.assign(camera, { left: -halfWidth, right: halfWidth, top: halfHeight, bottom: -halfHeight, near: 0.1, far: 40 });
  camera.updateProjectionMatrix();
  camera.userData.fitted = aspect;
}

export function applyLight(built, uniforms, light) {
  // Lambert divides by pi; 1.3 restores the punch of the reference stills.
  built.sun.color.copy(light.sun);
  built.sun.intensity = 1.3;
  built.sun.position.copy(light.sunDirection).multiplyScalar(7);
  built.hemisphere.color.copy(light.sky);
  built.hemisphere.groundColor.copy(light.ground);
  built.hemisphere.intensity = light.hemiPower * 1.3;
  built.glowMaterial.color.setScalar(0.65 + light.night * 0.75);
  uniforms.uNight.value = light.night;
  uniforms.uSunDir.value.copy(light.sunDirection);
  uniforms.uSunColor.value.copy(light.sun).multiplyScalar(0.42);
  uniforms.uAmbient.value.copy(light.sky).multiplyScalar(light.hemiPower * 0.42);
  // An asset's own colour, when the page passes one, leans the sky toward it.
  const { uTop, uBottom } = built.sky.material.uniforms;
  uTop.value.copy(light.top);
  uBottom.value.copy(light.bottom);
  if (built.tint) {
    uTop.value.lerp(built.tint, 0.3);
    uBottom.value.lerp(built.tint, 0.1);
  }
}

export function unmountHabitat() {
  current?.dispose();
  current = null;
}

export const habitatMounted = () => current !== null;
export const updateCharacterAppearance = (appearance) => current?.updateAppearance(appearance);

/** Free a built scene's GPU buffers and programs it alone holds. */
export function disposeScene(scene, renderer) {
  scene.traverse((object) => {
    object.geometry?.dispose();
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    materials.forEach((material) => material?.dispose());
  });
  renderer.renderLists.dispose();
}

/**
 * Put a habitat in the stage. The SVG already there stays until the first frame
 * is drawn, and comes back if WebGL fails at any point.
 */
export async function mountHabitat(stage, habitat, { label = 'Familiar habitat', overrides = readOverrides(), tint = null, costume = null, appearance = null } = {}) {
  unmountHabitat();
  if (!habitatSupported()) return null;
  const spec = { ...habitat, biome: overrides.biome ?? habitat.biome, weather: overrides.weather ?? habitat.weather, tint, costume };
  const { canvas, renderer, target, post, postScene, postCamera } = ensureShared();
  const uniforms = sharedUniforms();
  const built = buildScene(spec, uniforms);
  const camera = new OrthographicCamera();
  const weather = weatherOf(spec.weather);
  uniforms.uWind.value = weather.wind;

  const hourNow = () => overrides.hour ?? new Date().getHours() + new Date().getMinutes() / 60;
  applyLight(built, uniforms, lightAt(hourNow(), spec.weather));

  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', label);
  stage.append(canvas);

  const state = { raf: 0, visible: true, shown: false, scale: 0, start: performance.now(), yaw: 0, targetYaw: 0, drag: null, lightAt: 0, flash: 0, nextFlash: 3, disposed: false };
  const pacer = createPacer();

  const resize = () => {
    state.scale = pacer.scale;
    const width = Math.max(64, Math.round(stage.clientWidth * pacer.pixelScale));
    const height = Math.max(64, Math.round(stage.clientHeight * pacer.pixelScale));
    renderer.setSize(width, height, false);
    target.setSize(width, height);
    post.uniforms.uResolution.value.set(width, height);
    camera.userData.fitted = null;
    frame(camera, built, width / height, state.yaw);
  };

  const tick = (now) => {
    if (state.disposed || !state.visible) return;
    state.raf = requestAnimationFrame(tick);
    if (!pacer.due(now)) return;
    const time = (now - state.start) / 1000;
    uniforms.uTime.value = time;
    built.familiar.update(time);
    if (built.beam) built.beam.rotation.y = time * 0.7;
    if (built.clouds) built.clouds.position.x = Math.sin(time * 0.06) * 0.35;
    if (time > state.lightAt) {
      applyLight(built, uniforms, lightAt(hourNow(), spec.weather));
      state.lightAt = time + 20;
    }
    if (spec.weather === 'storm' && time > state.nextFlash) {
      state.flash = 1;
      state.nextFlash = time + 2.5 + Math.random() * 5;
    }
    post.uniforms.uFlash.value = state.flash > 0.05 ? state.flash * (Math.sin(time * 60) > 0 ? 1 : 0.4) : 0;
    state.flash *= 0.86;

    if (!state.drag) state.targetYaw *= 0.97;
    state.yaw += (state.targetYaw + Math.sin(time * 0.12) * 0.1 - state.yaw) * 0.08;
    frame(camera, built, target.width / target.height, state.yaw);

    renderer.info.reset();
    renderer.setRenderTarget(target);
    renderer.render(built.scene, camera);
    renderer.setRenderTarget(null);
    renderer.render(postScene, postCamera);

    if (!state.shown) {
      state.shown = true;
      stage.classList.add('has-habitat');
    }
    // The pacer lowers the resolution when frames miss the panel's refresh.
    if (pacer.scale !== state.scale) resize();
    globalThis.__habitat = {
      biome: spec.biome,
      weather: spec.weather,
      hour: Number(hourNow().toFixed(2)),
      drawCalls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      target: [target.width, target.height],
      ...pacer.readout(),
    };
  };

  const resume = () => {
    cancelAnimationFrame(state.raf);
    if (state.visible && !state.disposed) state.raf = requestAnimationFrame(tick);
  };
  const onVisibility = () => {
    state.visible = !document.hidden && state.onScreen !== false;
    pacer.reset();
    resume();
  };
  const observer = new IntersectionObserver(([entry]) => {
    state.onScreen = entry.isIntersecting;
    onVisibility();
  });
  observer.observe(stage);
  const sizer = new ResizeObserver(resize);
  sizer.observe(stage);
  document.addEventListener('visibilitychange', onVisibility);

  const onDown = (event) => {
    state.drag = { x: event.clientX, yaw: state.targetYaw };
  };
  const onMove = (event) => {
    if (!state.drag) return;
    state.targetYaw = Math.max(-0.6, Math.min(0.6, state.drag.yaw + (event.clientX - state.drag.x) * 0.006));
  };
  const onUp = () => {
    state.drag = null;
  };
  canvas.addEventListener('pointerdown', onDown);
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);

  const handle = {
    spec,
    updateAppearance(next) {
      if (!state.disposed) built.familiar.updateAppearance(next);
    },
    dispose() {
      if (state.disposed) return;
      state.disposed = true;
      built.familiar.disposeCharm();
      cancelAnimationFrame(state.raf);
      observer.disconnect();
      sizer.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      canvas.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      stage.classList.remove('has-habitat');
      canvas.remove();
      disposeScene(built.scene, renderer);
    },
    fail(reason) {
      handle.dispose();
      if (current === handle) current = null;
      console.warn(`habitat off: ${reason}`);
    },
  };
  current = handle;
  handle.updateAppearance(appearance);

  try {
    resize();
    // Compile against the target the scene really draws into, so the first frame does not stall on Mali.
    renderer.setRenderTarget(target);
    await renderer.compileAsync(built.scene, camera);
    if (state.disposed) return null;
    renderer.setRenderTarget(null);
    await renderer.compileAsync(postScene, postCamera);
  } catch (error) {
    handle.fail(error.message);
    return null;
  }
  if (state.disposed) return null;
  resume();
  return handle;
}
