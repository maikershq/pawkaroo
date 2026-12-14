// Live-pet lab: a familiar drawn live over a habitat that Blender baked.
//
// The expensive part of the look (stone, water, foliage, light bouncing between
// them) is path traced once per habitat state by scripts/blender/quarry.py and
// arrives as pictures, data maps and a meta.json (baked-state.js). Everything
// that moves is drawn here every frame: the water's swell and ripples and the
// canopy's sway (plate-shaders.js), and the familiar itself, with its traits,
// breathing and blinking, walking over the baked ground (pet-motion.js), in the
// canopy's shade, half under the surface when it swims, reflected in the pool.
// Changing a trait costs nothing; a habitat state change swaps plates with a fade.

import { AgXToneMapping, BufferGeometry, Color, Float32BufferAttribute, Group, Matrix4, Mesh, OrthographicCamera, PlaneGeometry, Points, Quaternion, RepeatWrapping, Scene, ShaderMaterial, Vector3, WebGLRenderTarget, WebGLRenderer } from '../../lib/three.js';
import { worldAt } from './baked-state.js';
import { ACTS, AWAY_CAP, STEP_MAX, temperamentOf, Walker } from './pet-motion.js';
import { SHADOW, shadowFor } from './pet-shadow.js';
import { clampView, panTo, screenToPlate, viewShift, zoomTo } from './pet-view.js';
import { bodyGeometry, Face, FACING, lookUniforms, moodFor, SIDE, UP } from './pet-face.js';
import { habitatRadius, meshExtent } from './pet-fit.js';
import { partMotion } from './pet-parts.js';
import { allowOf, buildParts, CREATURE, fromCreature, recipeFor, shapeFor } from './pet-species.js';
import { buildCharacter, characterRig, cloneCharacter, hullWidth, poseCharacter } from './pet-character.js';
import { PATTERN_FRAGMENT, PATTERN_VERTEX, PET_FRAGMENT, PET_VERTEX, SHADOW_FRAGMENT, SHADOW_VERTEX, SQUASH } from './pet-shaders.js';
import { PLATE_FRAGMENT, PLATE_VERTEX } from './plate-shaders.js';
import { weatherLook, weatherUniform } from './weather-look.js';
import { MOTE_BOX, MOTE_FRAGMENT, MOTE_VERTEX, motePlan, moteRGB, moteSeeds } from './pet-motes.js';

export { loadState } from './baked-state.js';

const LINEAR = 1006;
const GLSL3 = '300 es';
const FACING_ANGLE = Math.atan2(FACING.x, FACING.z);
const X_AXIS = new Vector3(1, 0, 0);
const Y_AXIS = new Vector3(0, 1, 0);
const signedUnit = (value) => Math.max(-1, Math.min(1, value));

/** Eye size from feral, the same rule as packages/core creature.js and quarry.py. */
export const eyeSize = (feral, radius) => [(0.13 * radius * (5 + 3 * feral)) / 5.6, (0.19 * radius * (4 + (1 - feral) * 9)) / 11.2];

/** Jade shades for a hue, linear, as quarry.py derives them. */
export function shades(hue) {
  const tone = (s, v) => {
    const h = (((hue % 360) + 360) % 360) / 60;
    const c = v * s;
    const x = c * (1 - Math.abs((h % 2) - 1));
    const [r, g, b] = [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]][Math.floor(h) % 6];
    return new Color().setRGB(...[r, g, b].map((part) => (part + v - c) ** 2.2));
  };
  return [tone(0.92, 0.38), tone(0.86, 0.72), tone(0.62, 0.92)];
}

const pair = (x = 0, y = 0) => ({ x, y });

/** What decides the creature: the costume, or the asset class under it. A change rebuilds it. */
const speciesKey = (costume, species) => JSON.stringify([costume ? [costume.marks, costume.body, costume.trim, costume.dark] : null, species ?? null]);
// Enriched discoveries and custom sheets can retain a mint while changing its mesh.
const sheetKeys = new WeakMap();
let nextSheetKey = 0;
function sheetKey(sheet) {
  if (!sheetKeys.has(sheet)) sheetKeys.set(sheet, ++nextSheetKey);
  return sheetKeys.get(sheet);
}
const bodies = new Map();
/** One body mesh per species body, kept across rebuilds and stills (it is the costly part). */
function bodyMesh(spec) {
  const key = JSON.stringify(spec);
  if (!bodies.has(key)) bodies.set(key, spec ? bodyGeometry(1, shapeFor(spec)) : bodyGeometry(1));
  return bodies.get(key);
}
const turnOf = ([x, y, z], into) => into.setFromAxisAngle(AXES[2], z).multiply(SPIN.setFromAxisAngle(AXES[1], y)).multiply(SPIN.setFromAxisAngle(AXES[0], x));
const AXES = [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)];
const SPIN = new Quaternion();

export class LivePet {
  /**
   * `transparent` leaves the plate's empty corners see-through, for a page that
   * has its own background.
   *
   * `sheetFor` answers which anatomy the familiar wears (traits, style). The
   * default reads it off the traits, so a page that downloads its sheets — the
   * app does, apps/web/pets.js — hands one over per asset and this module stays
   * free of sheet data. The lab passes the authored library instead.
   */
  constructor(canvas, { transparent = false, sheetFor = (traits) => traits.sheet ?? null } = {}) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: transparent });
    this.renderer.autoClear = false;
    this.renderer.setClearColor(new Color(0x1e3b41), transparent ? 0 : 1);
    // Blender graded the plate with AgX; the live familiar gets the same curve (the plate shader skips it).
    this.renderer.toneMapping = AgXToneMapping;
    this.renderer.toneMappingExposure = 0.88;
    this.plateScene = new Scene();
    this.petScene = new Scene();
    this.flat = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
    // Uniforms every pass shares, so a state change updates them once.
    this.shared = {
      uMask: { value: null }, uSunMap: { value: null }, uSunMatrix: { value: new Matrix4() },
      uResolution: { value: pair() }, uWater: { value: 0 },
      uPlateUV: { value: { x: 0, y: 0, z: 1, w: 1 } },
      // Whether the familiar is actually standing in (or swimming through) water this
      // frame. The shader cannot work it out from geometry: a body on the pool's rim has
      // water behind it and stone under it, and the old test — is the pixel over water and
      // below the surface — drowned every familiar that stood near a pool.
      uWet: { value: 0 },
    };
    this.plate = new ShaderMaterial({
      // WebGL only writes gl_FragDepth when the depth test is enabled.
      glslVersion: GLSL3, vertexShader: PLATE_VERTEX, fragmentShader: PLATE_FRAGMENT, transparent: true, depthWrite: true, depthTest: true,
      uniforms: {
        ...this.shared, uPlateA: { value: null }, uDepthA: { value: null }, uPlateB: { value: null }, uDepthB: { value: null }, uBlend: { value: 1 },
        uTime: { value: 0 }, uMotion: { value: 1 }, uTexel: { value: 1 / 1024 },
        uCamPos: { value: new Vector3() }, uCamRight: { value: new Vector3() }, uCamUp: { value: new Vector3() }, uCamForward: { value: new Vector3() }, uCamRange: { value: new Vector3() },
        uSplash: { value: { x: 0, y: 0, z: 99, w: 0 } }, uSwimmer: { value: { x: 0, y: 0, z: 0, w: 0 } },
        // The day the plate is having: set from the habitat's weather in useState.
        uWeather: { value: { x: 1, y: 1, z: 1, w: 0 } }, uRain: { value: 0 }, uStudio: { value: 0 },
      },
    });
    this.plateScene.add(new Mesh(new PlaneGeometry(2, 2), this.plate));
    // costume: petCostume() from apps/web/collector/crests.js; it picks the species (pet-species.js).
    this.sheetFor = sheetFor;
    this.traits = { hue: 160, feral: 0.2, scale: 0.8, opacity: 1, seed: 0, mood: 'calm', costume: null, style: 'toon', sheet: null };
    this.kind = null;
    // The familiar's jade pattern, baked once per seed (see PATTERN_FRAGMENT).
    this.pattern = new WebGLRenderTarget(512, 256, { depthBuffer: false, wrapS: RepeatWrapping, minFilter: LINEAR, magFilter: LINEAR, generateMipmaps: false });
    this.patternMaterial = new ShaderMaterial({ glslVersion: GLSL3, vertexShader: PATTERN_VERTEX, fragmentShader: PATTERN_FRAGMENT, uniforms: { uSeed: { value: 0 } } });
    this.patternScene = new Scene();
    this.patternScene.add(new Mesh(new PlaneGeometry(2, 2), this.patternMaterial));
    this.patternSeed = null;
    this.fade = null;
    this.body = null;
    this.outlineWidth = { value: 0 };
    this.still = false;
    // The motes that make the place alive: a Points layer in the pet's own scene, so
    // the plate's baked depth hides them behind stones and the pet hides them too.
    this.motes = null;
    this.moteMaterial = null;
    this.moteKey = null;
    this.mirrorMatrix = new Matrix4();
    this.focusPoint = new Vector3();
  }

  /** Line cameras, sun, maps and the walker up with a baked state; fade from the previous plate. */
  useState(state, { fadeMs = 0, weather = null, fitToHabitat = false, externalRain = false, greet = false, walk = null } = {}) {
    const { camera: cameraMeta, sun, perch } = state.meta;
    // A camera of our own: `state.camera` is the plate's coordinate system (the
    // depth map, worldAt(), the tile joins), so a zoom must not move it. This one
    // takes the baked pose, then the lens moves it.
    this.camera = state.camera.clone();
    this.base = new Vector3(...cameraMeta.position);
    this.lens = clampView({});
    this.pointer = null;
    this.callFocus = null;
    this.surprisedUntil = 0;
    this.reactUntil = 0;
    const previous = this.state;
    this.state = state;
    this.fitToHabitat = fitToHabitat;
    const fading = Boolean(previous) && fadeMs > 0;
    const uniforms = this.plate.uniforms;
    uniforms.uPlateA.value = fading ? previous.plate : state.plate;
    uniforms.uDepthA.value = fading ? previous.depth : state.depth;
    uniforms.uPlateB.value = state.plate;
    uniforms.uDepthB.value = state.depth;
    uniforms.uBlend.value = fading ? 0 : 1;
    uniforms.uTexel.value = 1 / (state.meta.depthSize ?? state.plate.image.width);
    // The weather the asset lives in, which is not the weather the plate was baked
    // under: every plate is a clear day, so the day itself is drawn over it. One
    // plate becomes five looks, and the habitat stops reading as the same picture
    // for every asset of its kind.
    const [red, green, blue, grade] = weatherUniform(weather);
    // Keep the cream rim and studio lighting recognisable on storm days.
    const vinyl = this.traits.sheet?.finish === 'vinyl';
    uniforms.uStudio.value = vinyl ? 1 : 0;
    const strength = vinyl ? .34 : 1;
    uniforms.uWeather.value = { x: 1 + (red - 1) * strength, y: 1 + (green - 1) * strength,
      z: 1 + (blue - 1) * strength, w: grade * strength };
    uniforms.uRain.value = externalRain ? 0 : weatherLook(weather).streaks;
    // The place itself: what drifts in the air over this plate, on this day.
    this.setMotes(state.meta.habitat.biome, weather ?? state.meta.habitat.weather);
    if (this.motes) this.motes.visible = !vinyl;
    const e = this.camera.matrixWorld.elements;
    uniforms.uCamPos.value.copy(this.camera.position);
    uniforms.uCamRight.value.set(e[0], e[1], e[2]);
    uniforms.uCamUp.value.set(e[4], e[5], e[6]);
    uniforms.uCamForward.value.set(-e[8], -e[9], -e[10]);
    uniforms.uCamRange.value.set(cameraMeta.orthoScale / 2, cameraMeta.near, cameraMeta.far);
    this.shared.uMask.value = state.mask;
    this.shared.uSunMap.value = state.sun;
    this.shared.uSunMatrix.value.copy(state.sunMatrix);
    this.shared.uWater.value = state.meta.water ?? -10;
    this.plate.uniforms.uMotion.value = state.mask && !this.still ? 1 : 0;
    this.fade = fading ? { start: performance.now(), ms: fadeMs } : null;
    if (!this.body) this.build();
    this.view.copy(new Vector3(...cameraMeta.target).sub(new Vector3(...cameraMeta.position)).normalize());
    this.sun.copy(new Vector3(...sun.direction).normalize());
    this.sunColour.copy(new Vector3(...sun.colour).multiplyScalar(sun.strength / Math.PI));
    for (const material of this.materials) material.uniforms.uEnv.value = state.env;
    for (const shadow of [this.shadow, this.contact]) {
      shadow.material.uniforms.uDepth.value = state.depth;
      shadow.material.uniforms.uRange.value = pair(cameraMeta.near, cameraMeta.far);
    }
    // The familiar keeps its spot across a state change when it can still stand
    // there. Otherwise it enters at the camera's target, not the perch the bake
    // records: those sit in a corner of the plate, and a character that starts
    // behind the scenery is a character nobody meets. The walker snaps the point
    // to the nearest cell its element allows, so water still keeps a walker dry.
    const here = this.pose ?? { x: cameraMeta.target[0], z: cameraMeta.target[2] };
    const spot = state.ground?.sample(here.x, here.z);
    const start = spot && spot.kind !== 'none' ? here : walk?.spawn ?? { x: cameraMeta.target[0], z: cameraMeta.target[2] };
    const radius = this.radiusForState();
    const walkRadius = this.built && !fitToHabitat ? radius * 0.9 : this.walkRadius(radius);
    // A species keeps to its own element: a swimmer's grid holds only water, a
    // walker's only stone, so neither starts the day floating in the other one
    // (pet-species.js mediumOf, pet-motion.js WalkGrid). 'either' takes the whole
    // grid, and a creature whose element is missing falls back to all of it.
    const allow = allowOf(this.built?.medium ?? this.recipe?.medium ?? 'land');
    const gait = this.built?.gait ?? this.recipe.gait;
    // The sculpts face local +Z. Show their face and tail together at rest,
    // then follow the real direction of travel as soon as the walker turns.
    const restHeading = vinyl ? Math.atan2(-this.view.x, -this.view.z) + .55 : FACING_ANGLE;
    this.walker = state.ground ? new Walker(state.ground, {
      radius: walkRadius, squash: SQUASH, start, restHeading, gait, allow, walk, temperament: this.temperament,
      draft: this.built ? -this.bottom * this.heightScale : undefined,
    }) : null;
    const now = performance.now() / 1000;
    // Let a first-time visitor meet the animal before it wanders. A tap can
    // interrupt this rest, and later visits resume the existing walk.
    if (greet && this.walker) this.walker.restUntil = now + 2.4;
    this.pose = this.walker ? this.walker.update(now) : { x: perch[0], y: perch[1], z: perch[2], groundY: perch[1], heading: restHeading, squash: 1, splash: { at: -1e9 } };
    this.apply();
  }

  /** A pet material for one pass (0 normal, 1 under water, 2 reflection); eye 1 is an eye, 2 a drawn stroke. */
  material(pass, eye = 0) {
    const made = new ShaderMaterial({
      glslVersion: GLSL3, vertexShader: PET_VERTEX, fragmentShader: PET_FRAGMENT, transparent: true, depthTest: pass === 0, depthWrite: pass === 0,
      uniforms: {
        ...this.shared, uPass: { value: pass },
        uEnv: { value: null }, uSunDir: { value: this.sun }, uSunColour: { value: this.sunColour }, uViewDir: { value: this.view },
        uDark: { value: new Color() }, uMid: { value: new Color() }, uLight: { value: new Color() },
        ...this.lookUniforms, uEye: { value: eye }, uPattern: { value: this.pattern.texture }, uAmbient: { value: 0.35 }, uOpacity: { value: 1 },
        uTint: { value: new Color() }, uTintGlow: { value: 0 }, uToon: { value: 0 }, uOutlineWidth: { value: 0 },
        uPatchA: { value: new Vector3(0, 0, 1) }, uPatchB: { value: new Vector3(0, 0, 1) }, uPatchSize: { value: pair() }, uPatchColour: { value: new Color() },
      },
    });
    if (this.state) made.uniforms.uEnv.value = this.state.env;
    this.materials.push(made);
    return made;
  }

  /** A species part's material for one pass: its flat brand colour (or the skin's, set in apply), its glow. */
  partMaterial(pass, look) {
    const made = this.material(pass, 3);
    made.userData.look = look;
    if (look.colour) made.uniforms.uTint.value.set(look.colour);
    made.uniforms.uTintGlow.value = look.glow;
    return made;
  }

  /** Build the familiar once, at unit radius. Traits never rebuild it: see apply(). */
  build() {
    this.view = new Vector3();
    this.sun = new Vector3();
    this.sunColour = new Vector3();
    this.materials = [];
    this.lookUniforms = lookUniforms();
    this.pet = new Group();
    this.figure = new Group();
    this.moving = 0;
    this.react = 0;
    this.spin = new Quaternion();
    // Two soft ellipses on the ground: the sun's cast shadow, stretched away from
    // the sun, and a tight contact shadow right under the body.
    const shadow = (core, shade, order) => {
      const made = new Mesh(new PlaneGeometry(1, 1), new ShaderMaterial({
        glslVersion: GLSL3, vertexShader: SHADOW_VERTEX, fragmentShader: SHADOW_FRAGMENT, transparent: true, depthWrite: false,
        uniforms: {
          uSunMap: this.shared.uSunMap, uSunMatrix: this.shared.uSunMatrix, uResolution: this.shared.uResolution,
          uPlateUV: this.shared.uPlateUV,
          uStrength: { value: 0.6 }, uCore: { value: core }, uShade: { value: shade }, uDepth: { value: null }, uSlide: { value: new Vector3() }, uRange: { value: pair(1, 60) },
          uPads: { value: new Float32Array(8) },
        },
      }));
      made.rotation.order = 'YXZ';
      made.rotation.x = -Math.PI / 2;
      made.renderOrder = order;
      return made;
    };
    this.shadow = shadow(SHADOW.core, 1, -2);
    this.contact = shadow(0.0, 0, -1);
    this.pet.add(this.shadow, this.contact, this.figure);
    this.petScene.add(this.pet);
    if (this.characterFor()) this.makeCharacter();
    else this.makeCreature();
  }

  /** The anatomy the familiar wears, and the key a rebuild turns on: its sheet and its style. */
  characterFor() {
    const sheet = this.sheetFor(this.traits, this.traits.style ?? 'toon');
    return sheet ? { sheet, key: JSON.stringify([sheet.id, sheetKey(sheet), this.traits.style]) } : null;
  }

  /** A flat-coloured part (an eye, the ink, a blush) for one pass: the reflection's eyes are dimmed with it. */
  flatMaterial(pass, colour, glow = 0, kind = 3) {
    const made = this.material(pass, kind);
    made.uniforms.uTint.value.set(colour);
    made.uniforms.uTintGlow.value = glow;
    return made;
  }

  /** A painted character surface: vertex colours, two flat tones in the shader (uEye 4). */
  paintMaterial(pass, { hull = false } = {}) {
    const made = this.material(pass, 4);
    made.uniforms.uToon.value = 1;
    if (hull) {
      // the ink line: the shell's far side, flat in the sheet's ink
      made.uniforms.uEye.value = 5;
      made.uniforms.uTint.value.set(this.characterFor().sheet.palette.ink);
      made.uniforms.uOutlineWidth = this.outlineWidth;
      made.side = 1; // BackSide, without importing it: the lab's three cut does not export the constant
    }
    return made;
  }

  /**
   * The character: its sheet meshed three times (as it is, under the water, in
   * the reflection). The head group rides on the body group, so a tilt or a
   * turn carries the face with it. Rebuilt when the costume, or the style, changes.
   */
  makeCharacter() {
    if (this.built) this.dropCreature();
    const { sheet, key } = this.characterFor();
    this.characterKey = key;
    this.speciesKey = key;
    this.kind = 'character';
    this.hulls = [];
    this.moodKey = this.traits.mood;
    const built = buildCharacter(sheet, {
      material: () => this.paintMaterial(0),
      hull: (index) => this.hulls[index] ??= this.paintMaterial(0, { hull: true }),
      key,
      outline: 0, // live ink shares the painted surface; the vertex shader expands it
      mood: this.traits.mood,
      style: this.traits.style ?? 'toon',
      flat: (colour, glow, kind) => this.flatMaterial(0, colour, glow, kind),
    });
    this.hulls = [];
    built.medium = sheet.medium ?? 'land';
    built.gait = sheet.gait ?? {};
    this.temperament = temperamentOf(sheet);
    // Sheets are drawn in units of the familiar's radius, so a manta authored
    // flat would read half the size of a standing shiba. Even the reading size
    // out, within a band that still lets a tortoise be low and a bird tall.
    this.heightScale = Math.min(1.65, Math.max(0.92, 1.24 / Math.max(0.3, built.height)));
    this.extent = Math.max(built.height, built.footprint.x * 2, built.footprint.z * 2);
    this.built = built;
    const pads = this.contact.material.uniforms.uPads.value;
    pads.fill(0);
    if (sheet.finish === 'vinyl') {
      // The plane follows the body. Project each mirrored paw pair once into
      // its UVs for a soft contact directly below each foot, even mid-turn.
      const { x, z } = built.footprint;
      built.patch = { width: x * 2.85, depth: z * 2.10 };
      sheet.forms.filter(form => form.role === 'paw' && form.mirror && form.at).slice(0, 2).forEach((paw, i) => {
        const { width, depth } = built.patch;
        pads.set([paw.at[0] / width, -paw.at[2] / depth, width / paw.scale[0], depth / paw.scale[2]], i * 4);
      });
    }
    this.face = null;
    this.recipe = null;
    this.body = built.root; // the guard useState and setTraits read: a character is built
    this.sheet = sheet;
    this.bottom = built.bottom;
    this.parts = [];
    this.creature = built.root;
    this.creature.traverse((node) => {
      // Fill the depth buffer with the painted surfaces before drawing their ink.
      if (node.userData.kind === 'hull') node.renderOrder = 1;
    });
    this.figure.add(this.creature);
    // The same character twice more: seen through the water below the surface, and mirrored in it.
    // Both share the body's geometries; the outline shows on the living one only.
    this.ghost = cloneCharacter(built, () => this.paintMaterial(1), { flat: (colour, glow, kind) => this.flatMaterial(1, colour, glow, kind) });
    this.ghost.traverse((node) => { if (node.isMesh) node.renderOrder = -3; });
    this.figure.add(this.ghost);
    this.mirror = cloneCharacter(built, () => this.paintMaterial(2), { flat: (colour, glow, kind) => this.flatMaterial(2, colour, glow, kind) });
    this.mirror.traverse((node) => { node.matrixAutoUpdate = false; if (node.isMesh) node.renderOrder = -4; });
    this.mirror.matrixAutoUpdate = false;
    this.petScene.add(this.mirror);
    this.characterRigs = [this.creature, this.ghost, this.mirror].map((root) => characterRig(root, built.head.group));
    this.facePose = { yaw: 0, pitch: 0, roll: 0, gazeX: 0, gazeY: 0, blink: 0, joy: 0, alert: 0 };
    this.breathOrigin = built.inner.position.y;
  }

  /**
   * The creature: its species body three times (as it is, under the water, in
   * the reflection), its face, and its parts on each body copy. Rebuilt only
   * when the costume changes the species or its colours.
   */
  makeCreature() {
    this.temperament = null;
    this.heightScale = 1;
    const recipe = recipeFor(this.traits.costume, null, this.traits.species);
    this.recipe = recipe;
    this.speciesKey = speciesKey(this.traits.costume, this.traits.species);
    const shape = shapeFor(recipe.body);
    const geometry = bodyMesh(recipe.body);
    this.body = new Mesh(geometry, this.material(0));
    // The same body twice more: seen through the water below the surface, and mirrored in it.
    this.ghost = new Mesh(geometry, this.material(1));
    this.ghost.renderOrder = -3;
    this.mirror = new Mesh(geometry, this.material(2));
    this.mirror.renderOrder = -4;
    this.mirror.matrixAutoUpdate = false;
    this.creature = new Group();
    this.creature.add(this.body, this.ghost);
    this.figure.add(this.creature);
    this.face = new Face(this.creature, (kind) => this.material(0, kind), recipe.body ? shape : null);
    const made = buildParts(recipe, shape, (look) => this.partMaterial(0, look));
    this.bottom = made.bottom;
    this.parts = made.parts;
    // Parts ride on each body copy, so they breathe with it and show under the water and in the reflection.
    const copy = (pass, parent) => {
      const set = made.group.clone();
      set.traverse((node) => {
        if (!node.isMesh) return;
        node.material = this.partMaterial(pass, node.userData.look);
        node.renderOrder = parent.renderOrder;
      });
      parent.add(set);
      return set;
    };
    this.body.add(made.group);
    this.extent = meshExtent(this.body);
    this.partSets = [made.group, copy(1, this.ghost), copy(2, this.mirror)];
    this.petScene.add(this.mirror);
  }

  /** Take the creature down: its part and face meshes and every pet material (the body mesh is kept in bodies). */
  dropCreature() {
    if (this.kind === 'character') {
      this.contact.material.uniforms.uPads.value.fill(0);
      this.figure.remove(this.creature, this.ghost);
      this.petScene.remove(this.mirror);
      // Paint, outlines, water passes and reflections share the same buffers.
      // Reusable meshing data lives on the CPU, separately from this visit.
      for (const geometry of new Set(this.built.geometries)) geometry.dispose();
      for (const material of this.materials) material.dispose();
      this.materials = [];
      this.hulls = [];
      this.built = null;
      this.characterRigs = null;
      this.kind = null;
      this.body = null;
      return;
    }
    this.figure.remove(this.creature);
    this.petScene.remove(this.mirror);
    const seen = new Set();
    for (const root of [this.creature, this.partSets[0]]) {
      root.traverse((node) => {
        if (node.isMesh && node.geometry !== this.body.geometry && !seen.has(node.geometry)) {
          seen.add(node.geometry);
          node.geometry.dispose();
        }
      });
    }
    for (const material of this.materials) material.dispose();
    this.materials = [];
  }

  radiusForState() {
    const ground = this.fitToHabitat ? this.state?.ground?.meta : null;
    return habitatRadius(ground, this.extent, this.traits.scale, this.heightScale) * (this.traits.appearanceScale ?? 1);
  }

  // Tall feathers and floating marks can extend well beyond planted feet.
  // Use the physical width of the sculpt for collision clearance.
  walkRadius(radius) {
    const footprint = this.built?.patch ? radius * this.heightScale * this.built.footprint.x * 1.12 : radius;
    // A wing or fin may overhang the lane without moving a foot onto water.
    return Math.min(footprint, this.traits.maxWalkRadius ?? Infinity);
  }

  /** Map traits onto uniforms and sizes: a few numbers, no allocation on the GPU. */
  apply() {
    const { hue, feral, opacity, seed } = this.traits;
    this.radius = this.radiusForState();
    this.lift = -this.bottom * this.radius * this.heightScale - 0.012;
    if (this.kind === 'character') {
      for (const material of this.materials) material.uniforms.uOpacity.value = opacity;
      this.walker?.resize(this.walkRadius(this.radius));
      if (this.pose) this.place(this.pose);
      return;
    }
    const [dark, mid, light] = shades(hue);
    const [a, b] = this.recipe.patches;
    for (const material of [this.body.material, this.ghost.material, this.mirror.material]) {
      material.uniforms.uDark.value.copy(dark);
      material.uniforms.uMid.value.copy(mid);
      material.uniforms.uLight.value.copy(light);
      if (a) material.uniforms.uPatchA.value.copy(fromCreature(new Vector3(...a.at).normalize()));
      if (b) material.uniforms.uPatchB.value.copy(fromCreature(new Vector3(...b.at).normalize()));
      material.uniforms.uPatchSize.value = pair(a?.size ?? 0, b?.size ?? 0);
      if (this.recipe.patchColour) material.uniforms.uPatchColour.value.set(this.recipe.patchColour);
    }
    // A part in the familiar's own colour (the sprout's leaf) follows its hue.
    for (const material of this.materials) {
      const skin = material.userData.look?.skin;
      if (skin) material.uniforms.uTint.value.copy(skin === 'skin-dark' ? dark : mid);
    }
    if (seed !== this.patternSeed) this.bakePattern(seed);
    for (const material of this.materials) material.uniforms.uOpacity.value = opacity;
    const [width, height] = eyeSize(feral, this.radius);
    this.face.resize(width / this.radius, height / this.radius);
    this.walker?.resize(this.radius);
    if (this.pose) this.place(this.pose);
  }

  /** Put the familiar and its shadows where the walker says it is. */
  place(pose) {
    const { radius, lift } = this;
    const opacity = this.traits.opacity;
    this.pet.position.set(pose.x, pose.groundY, pose.z);
    const above = pose.y - pose.groundY;
    const s = pose.squash;
    // A bad day floats lower: the mood's sink pulls the swimming body down by up to a third of its height.
    const sink = pose.swimming ? (this.face?.expression.sink ?? 0) * 0.3 * SQUASH * radius : 0;
    // The one truth about water: what the familiar is standing on, not what is behind it.
    this.shared.uWet.value = pose.onWater ? 1 : 0;
    this.figure.position.set(0, above + lift * s - sink, 0);
    const size = radius * (this.heightScale ?? 1);
    this.figure.scale.set(size / Math.sqrt(s), size * s, size / Math.sqrt(s));
    // Heading, and a species that runs leans into it (the streak).
    const vinyl = this.traits.sheet?.finish === 'vinyl';
    const turn = pose.heading - (vinyl ? 0 : FACING_ANGLE);
    this.figure.quaternion.setFromAxisAngle(UP, turn).multiply(this.spin.setFromAxisAngle(SIDE, (this.recipe?.lean ?? 0) * this.moving));
    // Sized and faded by the sun the plate was baked with (pet-shadow.js): the
    // ellipse is pushed away from the light by height / tan(elevation), stretched
    // along it by 1 / sin(elevation), and kept faint enough to be a hint.
    // Slid toward the camera just enough to win the depth test against the stone
    // it lies on; the shader puts the depth back (see SHADOW_FRAGMENT). At 0.25 this
    // slide moved the ellipse about 44 px up-screen, which is why the shadow sat
    // beside the familiar like a pebble instead of under it.
    const toCamera = this.view.clone().multiplyScalar(-0.035);
    const shading = shadowFor({ radius, sun: this.sun, above, lift, onWater: pose.onWater, opacity });
    this.shadow.position.set(shading.away.x, 0, shading.away.z).add(toCamera);
    this.shadow.rotation.y = shading.turn;
    this.shadow.scale.set(shading.scaleX, shading.scaleY, 1);
    this.shadow.material.uniforms.uStrength.value = shading.cast * (vinyl ? 1.47 : 1);
    this.shadow.material.uniforms.uSlide.value.copy(toCamera);
    const foot = this.built?.footprint;
    this.contact.position.copy(toCamera);
    if (this.built?.patch) {
      // The soft contact patch follows the planted feet as the body turns.
      this.contact.rotation.y = turn;
      this.contact.scale.set(size * this.built.patch.width / Math.sqrt(s), size * this.built.patch.depth / Math.sqrt(s), 1);
    } else {
      this.contact.rotation.y = 0;
      this.contact.position.x += foot ? foot.cx * size * s : 0;
      this.contact.position.z += foot ? foot.cz * size * s : 0;
      this.contact.scale.set(size * (foot ? 2.2 * foot.x : SHADOW.contactScale), size * (foot ? 2.2 * foot.z : SHADOW.contactScale), 1);
    }
    this.contact.material.uniforms.uStrength.value = shading.contact * (vinyl ? 1.72 : 1);
    this.contact.material.uniforms.uSlide.value.copy(toCamera);
  }

  /** Run the jade node tree once for this seed into the pattern texture. */
  bakePattern(seed) {
    const started = performance.now();
    this.patternMaterial.uniforms.uSeed.value = (seed % 997) * 1.37;
    this.renderer.setRenderTarget(this.pattern);
    this.renderer.render(this.patternScene, this.flat);
    this.renderer.setRenderTarget(null);
    this.patternSeed = seed;
    this.patternMs = performance.now() - started;
  }

  setTraits(traits) {
    this.traits = { ...this.traits, ...traits };
    if (!this.body) return;
    const character = this.characterFor();
    const key = character ? character.key : speciesKey(this.traits.costume, this.traits.species);
    const kind = character ? 'character' : 'stone';
    const moodChanged = kind === 'character' && this.traits.mood !== this.moodKey;
    if (kind !== this.kind || key !== this.speciesKey || moodChanged) {
      this.dropCreature();
      if (kind === 'character') this.makeCharacter();
      else this.makeCreature();
      this.walker?.setGait(this.built?.gait ?? this.recipe.gait);
      if (this.walker) this.walker.temperament = this.temperament;
    }
    this.apply();
  }

  /** Freeze the habitat and the familiar's wandering (breathing and blinking go on). */
  /**
   * (Re)build the motes for a place and a day. Called on every state change, so the
   * same biome keeps its sky and a new one gets its own.
   */
  setMotes(biome, weather) {
    const plan = motePlan(biome, weather);
    const key = `${biome}:${plan.count}:${plan.kind}`;
    if (key !== this.moteKey) {
      // The previous place's motes leave with it: the scene keeps every object it is
      // given, so without this a garden's petals kept drifting over the forge.
      if (this.motes) this.petScene.remove(this.motes);
      this.motes?.geometry.dispose();
      this.moteMaterial?.dispose();
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new Float32BufferAttribute(new Float32Array(plan.count * 3), 3));
      geometry.setAttribute('aSeed', new Float32BufferAttribute(moteSeeds(plan, biome), 4));
      this.moteMaterial = new ShaderMaterial({
        glslVersion: GLSL3,
        transparent: true,
        // Depth is read, never written: the plate and the pet decide what hides a mote,
        // and a mote must not hide the pet behind it.
        depthTest: true,
        depthWrite: false,
        uniforms: {
          uTime: { value: 0 },
          uMotion: { value: this.still ? 0 : 1 },
          uRise: { value: plan.rise },
          uSway: { value: plan.sway },
          uWind: { value: plan.wind },
          uGlow: { value: plan.glow },
          uSize: { value: plan.size },
          uOpacity: { value: 1 },
          // Raw components: the mote shader bypasses the renderer's colour pipeline, so a
          // Color built from sRGB comes out washed.
          uColour: { value: new Color().setRGB(...moteRGB(plan.colour)) },
          uBox: { value: new Vector3(MOTE_BOX.half, MOTE_BOX.bottom, MOTE_BOX.top) },
          uResolution: this.shared.uResolution,
        },
        vertexShader: MOTE_VERTEX,
        fragmentShader: MOTE_FRAGMENT,
      });
      this.motes = new Points(geometry, this.moteMaterial);
      // Seeds carry the positions, so the geometry's own bounds mean nothing.
      this.motes.frustumCulled = false;
      // After the plate and the familiar, so the depth test in front of them is right.
      this.motes.renderOrder = 10;
      this.petScene.add(this.motes);
      this.moteKey = key;
    }
    this.moteMaterial.uniforms.uWind.value = plan.wind;
    this.moteMaterial.uniforms.uRise.value = plan.rise;
    this.moteMaterial.uniforms.uColour.value.setRGB(...moteRGB(plan.colour));
    this.motes.visible = true;
  }

  setStill(still) {
    this.still = still;
    this.plate.uniforms.uMotion.value = this.state?.mask && !still ? 1 : 0;
    if (this.moteMaterial) this.moteMaterial.uniforms.uMotion.value = still ? 0 : 1;
  }

  /**
   * Walk the familiar on through the time nobody watched it, so opening the screen
   * continues its day instead of restarting it (owner, 2026-12-12: "Animation of
   * character in habitat should not restart it should continue even when user not
   * looking"). Called right after a mount: useState has just built a new walker on
   * the spot it was left on (or the camera's target when there is no record) with
   * its clock at now. Nothing is in flight in it yet (its one update had dt = 0), so
   * the clock goes back to where the break started and the walk takes the steps it
   * would have taken — the familiar arrives where that walk led, moving.
   *
   * `away` is seconds already measured and capped by the caller (world.js
   * awayBetween), and capped again here: a walker asked to replay a day would spend
   * the mount doing nothing else. Returns the milliseconds of walk replayed, 0 for
   * nothing — a measure of the life continued, not of the work: what it costs in
   * wall time is what 45 s of walking costs, whatever the absence was.
   */
  resume(away) {
    const walker = this.toWalk(away);
    if (!walker) return 0;
    const now = performance.now() / 1000;
    walker.clock = now - Math.min(AWAY_CAP, away);
    return this.walkOut(walker, now);
  }

  /**
   * The same continuation for a walker that already exists: the screen went hidden
   * or scrolled away `away` seconds ago and this walker's clock has sat still ever
   * since, so it walks forward from its own clock — where it stopped.
   */
  catchUp(away) {
    const walker = this.toWalk(away);
    return walker ? this.walkOut(walker, performance.now() / 1000) : 0;
  }

  /** The walker, when a gap is worth walking at all: not reduced motion, not asleep, not a blink. */
  toWalk(away) {
    if (!this.walker || this.still || this.traits?.mood === 'asleep') return null;
    return Number.isFinite(away) && away >= STEP_MAX ? this.walker : null;
  }

  /** Walk a walker from its own clock to `end` one step at a time; returns the milliseconds of walk covered. */
  walkOut(walker, end) {
    const start = Number.isFinite(walker.clock) ? walker.clock : end;
    // The walker integrates at most STEP_MAX per call (pet-motion.js): one long jump
    // would be a single 50 ms frame of motion and a familiar asleep on the spot for
    // the rest of the gap, so the gap is walked in the steps it is made of.
    let at = start;
    while (at + STEP_MAX < end) this.pose = walker.update((at += STEP_MAX));
    this.pose = walker.update(end);
    return Math.max(0, Math.round((end - start) * 1000));
  }

  /** Call the familiar to the spot under a tap (u, v in 0..1 from the top left of the canvas). */
  callTo(u, v) {
    // Through the window: a tap means the plate point under the finger, zoomed or not.
    const at = screenToPlate({ view: this.lens, u, v });
    const point = this.state && this.walker ? worldAt(this.state, at.u, at.v) : null;
    const now = performance.now();
    this.callFocus = { u, v, until: now + 950 };
    this.surprisedUntil = now + 450;
    this.reactUntil = now + 1300;
    return point && !this.still && this.traits.mood !== 'asleep'
      ? this.walker.goTo(point.x, point.z, { pause: this.temperament?.pause ?? 0 })
      : false;
  }

  /** Watch the pointer in the same canvas coordinates used by callTo. */
  lookAt(u, v) {
    if (!Number.isFinite(u) || !Number.isFinite(v)) return;
    this.pointer = { u, v };
  }

  lookAway() {
    this.pointer = null;
  }

  /** The window the plate and the familiar are looked at through. */
  lensOf() {
    return this.lens;
  }

  /**
   * Zoom plate and familiar together. `anchor` is the point of the stage (0..1)
   * that must stay under the finger; without it the window keeps its centre.
   */
  setLens({ zoom, centre, anchor } = {}) {
    this.lens = anchor
      ? zoomTo({ view: this.lens, zoom: zoom ?? this.lens.zoom, anchor })
      : clampView({ zoom: zoom ?? this.lens.zoom, centre: centre ?? this.lens.centre });
    this.lensOnto();
    return this.lens;
  }

  /** Drag the window by a stage travel, the way a finger moved. */
  panLens({ dx = 0, dy = 0 } = {}) {
    this.lens = panTo({ view: this.lens, dx, dy });
    this.lensOnto();
    return this.lens;
  }

  /**
   * Put the lens on the camera and on the plate's window. The plate draws the
   * same window the camera sees, so a pixel of the baked picture stays under the
   * same pixel of the screen at any zoom (plate-shaders.js, uPlateUV).
   */
  lensOnto() {
    const camera = this.camera;
    if (!camera) return;
    const { zoom, centre } = this.lens;
    const scale = this.state?.meta?.camera?.orthoScale ?? 6.2;
    const right = X_AXIS.clone().applyQuaternion(camera.quaternion);
    const up = Y_AXIS.clone().applyQuaternion(camera.quaternion);
    const shift = viewShift({ centre, orthoScale: scale, camera, zoom });
    camera.zoom = zoom;
    camera.position.copy(this.base ?? camera.position).addScaledVector(right, shift.x).addScaledVector(up, shift.y);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
    // The plate, contact shadows, reflection and submerged copy must all
    // look up the same texel, including in the space beyond the fitted box.
    const uv = this.shared.uPlateUV.value;
    const span = scale * zoom;
    uv.x = centre.x + camera.left / span;
    uv.y = centre.y + camera.bottom / span;
    uv.z = (camera.right - camera.left) / span;
    uv.w = (camera.top - camera.bottom) / span;
  }

  /**
   * A tap on the familiar itself: hop on the spot, spin once, or sit down. The
   * walker owns the motion (pet-motion.js ACTS); the face's surprise is set here,
   * on the same timers a call uses, so a performance reads as lively as being
   * called to. A sit is calm: no surprise, just a body settling.
   *
   * Named for the walker's own verb, and not `react`: the body already keeps a
   * number called react (the face's surprise, frame()), which would shadow it.
   */
  perform(kind) {
    if (!Object.hasOwn(ACTS, kind)) return false;
    const canMove = !this.still && this.traits.mood !== 'asleep';
    if (canMove && !this.walker?.perform(kind)) return false;
    const calm = kind === 'sit';
    this.surprisedUntil = performance.now() + (calm ? 0 : 550);
    this.reactUntil = performance.now() + (calm ? 900 : 1300);
    this.callFocus = null;
    return true;
  }

  /** Follow the cue, then let the head and eyes drift back to their resting pose. */
  animateCharacter(now, dt, pose) {
    const temperament = this.temperament;
    const { mood } = this.traits;
    const awake = mood !== 'asleep';
    const breathing = this.still ? 0 : Math.sin(now / 650);
    const fullMotion = awake && !this.still;
    const point = now < (this.callFocus?.until ?? 0) ? this.callFocus : this.pointer;
    let x = 0;
    let y = 0;
    if (fullMotion && point) {
      const { centre } = this.built.head;
      this.focusPoint.set(centre[0], centre[1] + this.breathOrigin, centre[2])
        .multiply(this.figure.scale).applyQuaternion(this.figure.quaternion)
        .add(this.figure.position).add(this.pet.position).project(this.camera);
      const { left, right, bottom, top } = this.camera;
      const scale = this.state.meta.camera.orthoScale;
      const headU = .5 + (left + (right - left) * (1 + this.focusPoint.x) / 2) / scale;
      const headV = .5 - (bottom + (top - bottom) * (1 + this.focusPoint.y) / 2) / scale;
      x = signedUnit((point.u - headU) * 4);
      y = signedUnit((headV - point.v) * 4);
    }

    const toEye = Math.atan2(this.camera.position.x - pose.x, this.camera.position.z - pose.z) - pose.heading;
    const facing = signedUnit(Math.atan2(Math.sin(toEye), Math.cos(toEye)) / 0.6) * 0.37;
    const tilt = (this.sheet.groups[this.built.head.group].idleTilt ?? 0) * Math.PI / 180;
    const idle = Math.sin(now / 1090) * 0.45;
    const movement = 1 - this.moving * 0.65;
    const progress = pose.actProgress ?? 0;
    const playing = pose.acting && pose.acting !== 'sit';
    const joy = playing ? Math.sin(Math.PI * progress) : pose.acting === 'sit' ? 0.38 : 0;
    const alert = awake && now < (this.surprisedUntil ?? 0) ? 1 : 0;
    const target = {
      yaw: facing + x * temperament.head * movement,
      pitch: -y * temperament.head * 0.45 - joy * 0.13,
      roll: (idle + x * 0.65) * tilt * temperament.tilt * movement,
      gazeX: x * temperament.eyes,
      gazeY: y * temperament.eyes,
      joy: fullMotion ? joy : this.still ? alert * 0.35 : 0,
      alert,
    };
    if (!fullMotion) {
      target.yaw = facing;
      target.pitch = 0;
      target.roll = awake ? tilt * 0.2 : 0;
    }
    if (this.sheet.finish === 'vinyl' && awake) {
      target.pitch -= .245 * movement;
      target.yaw -= facing * .47;
    }
    const facePose = this.facePose;
    const response = 1 - Math.exp(-dt * 10 * temperament.speed);
    for (const key of Object.keys(target)) facePose[key] += (target[key] - facePose[key]) * response;
    const phase = ((now + tilt * 10000) % 5300) / 5300;
    facePose.blink = fullMotion && phase > 0.958 ? Math.sin(((phase - 0.958) / 0.042) * Math.PI) : 0;
    facePose.mood = mood;
    for (const rig of this.characterRigs) poseCharacter(rig, facePose);

    const scaleY = 1 + 0.025 * breathing;
    for (const root of [this.creature, this.ghost, this.mirror]) {
      const inner = root.children[0];
      inner.scale.set(1 - 0.012 * breathing, scaleY, 1 - 0.012 * breathing);
      inner.position.y = this.breathOrigin - (this.built.bottom - this.breathOrigin) * (scaleY - 1);
      inner.updateMatrix();
    }
  }

  /** Each part's small motion (pet-parts.js partMotion), the same on all three body copies. */
  animateParts(state) {
    this.parts.forEach((part, index) => {
      const motion = partMotion(part.anim, state, part);
      const turn = turnOf(motion.turn, this.spin).premultiply(CREATURE);
      for (const set of this.partSets) {
        const pivot = set.children[index];
        pivot.quaternion.copy(turn);
        pivot.scale.setScalar(motion.scale);
        if (motion.glow === null) continue;
        for (const mesh of pivot.children) if (mesh.userData.look.lit) mesh.material.uniforms.uTintGlow.value = mesh.userData.look.glow + motion.glow;
      }
    });
  }

  /** Move, breathe, blink, then draw: the plate, the reflection, the part under water, shadows, the familiar. */
  frame(now) {
    const t = now / 1000;
    if (this.fade) {
      const k = Math.min(1, (now - this.fade.start) / this.fade.ms);
      this.plate.uniforms.uBlend.value = k;
      if (k >= 1) this.fade = null;
    }
    const dt = Math.max(0, Math.min(0.1, (now - (this.lastNow ?? now)) / 1000));
    this.lastNow = now;
    if (this.walker && !this.still && this.traits.mood !== 'asleep') this.pose = this.walker.update(t);
    const pose = this.pose;
    this.place(pose);
    const plate = this.plate.uniforms;
    plate.uTime.value = t;
    plate.uSplash.value = { x: pose.splash.x ?? 0, y: pose.splash.z ?? 0, z: t - pose.splash.at, w: 0 };
    plate.uSwimmer.value = { x: pose.x, y: pose.z, z: pose.moving ? 1 : 0, w: pose.swimming ? 1 : 0 };
    const canvas = this.renderer.domElement;
    this.shared.uResolution.value = pair(canvas.width, canvas.height);
    const breath = Math.sin(now / 650);
    if (this.built) {
      this.outlineWidth.value = hullWidth({
        canvas: canvas.clientWidth || canvas.width,
        orthoScale: this.camera.right - this.camera.left,
        zoom: this.lens.zoom,
      });
      this.animateCharacter(now, dt, pose);
    } else {
      this.body.scale.set(1 - 0.012 * breath, 1 + 0.025 * breath, 1 - 0.012 * breath);
      this.ghost.scale.copy(this.body.scale);
    }
    const phase = (now % 4200) / 4200;
    const blink = phase > 0.96 ? Math.abs(Math.sin(((phase - 0.96) / 0.04) * Math.PI)) : 0;
    this.face?.update(moodFor(this.traits.mood, pose, now < (this.surprisedUntil ?? 0)), blink, dt);
    this.moving += ((pose.moving || pose.mode === 'hop' ? 1 : 0) - this.moving) * (1 - Math.exp(-dt * 6));
    this.react += ((now < (this.reactUntil ?? 0) ? 1 : 0) - this.react) * (1 - Math.exp(-dt * 9));
    this.animateParts({ t, moving: this.moving, react: this.react, landed: t - (this.walker?.landed ?? -10) });
    // Both water passes discard every fragment on land. Skip those draws
    // and the extra matrix update entirely while the resident is dry.
    this.ghost.visible = this.mirror.visible = this.pet.visible && Boolean(pose.onWater);
    if (this.mirror.visible) {
      this.pet.updateMatrixWorld(true);
      const water = this.shared.uWater.value;
      this.mirrorMatrix.set(1, 0, 0, 0, 0, -1, 0, 2 * water, 0, 0, 1, 0, 0, 0, 0, 1);
      this.mirror.matrix.multiplyMatrices(this.mirrorMatrix, (this.built ? this.creature : this.body).matrixWorld);
      this.mirror.matrixWorldNeedsUpdate = true;
    }
    this.lensOnto();
    if (this.moteMaterial) this.moteMaterial.uniforms.uTime.value = t;
    this.renderer.clear(true, true, true);
    this.renderer.render(this.plateScene, this.flat);
    this.renderer.render(this.petScene, this.camera);
  }
}
