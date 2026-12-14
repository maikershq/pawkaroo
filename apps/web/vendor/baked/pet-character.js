// A familiar as a real 3D character: a sheet of forms melted into a few
// surfaces, painted in its brand's colours.
//
// The sheets (characters/*.json) are written in the creature frame: x to its
// left, y up, z forward, feet on y = 0, in units of the familiar's radius. The
// rules they follow are in docs/specs/01a2643448457557-familiar-characters.md,
// and brand/proposals/characters/01a2643448457557/character_concept.py renders
// the same sheets in Blender.
//
// A group of forms with a `blend` is one surface: its forms are joined as a
// signed distance field with a smooth minimum and meshed with surface nets, so
// a leg grows out of the body instead of sticking into it. A form outside a
// blended group is its own mesh (an ear, a beak, a tail feather, an arc laid on
// its host). Paint is a base colour with ellipsoid regions, evaluated on the
// surface in the shader. Vertex colours remain available to other renderers.
//
// Nothing here touches WebGL: it returns geometries and groups, and the caller
// supplies the materials.

import { BufferGeometry, Float32BufferAttribute, Group, IcosahedronGeometry, Mesh, Vector3 } from '../../lib/three.js';
import { bezier, capped, tube } from './pet-parts.js';
import { MAX_PAINT_REGIONS } from './pet-shaders.js';
// The face's rules as a module rather than a JSON import: a WebView that refuses
// import attributes must still be able to load the mesher.
import LOOK from './familiar-look.js';

/** The mesher's cell, in sheet units. */
export const CELL = 0.034;
/** The face renders one calm asset's eye; the app passes feral per asset. */
const FERAL = 0.2;
/** The toon shade: the lit paint multiplied by this, in linear light. */
export const SHADE_TINT = Object.freeze([0.93, 0.84, 0.89]);
/** How far under the waterline a character sits when it swims, as a share of its height. */
export const FLOAT = 0.42;
/** Live silhouette ink in CSS pixels. */
export const OUTLINE_PIXELS = 0.825;

const sidesOf = (form) => (form.mirror ? [1, -1] : [1]);
const smooth = (edge0, edge1, x) => {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
};
const linear = (hex) => [1, 3, 5].map((at) => (parseInt(hex.slice(at, at + 2), 16) / 255) ** 2.2);
const paintCache = new WeakMap();
const paintOf = (sheet, name) => {
  let colors = paintCache.get(sheet.palette);
  if (!colors) {
    colors = new Map();
    paintCache.set(sheet.palette, colors);
  }
  if (!colors.has(name)) colors.set(name, linear(sheet.palette[name]));
  return colors.get(name);
};

/** An overlay sheet over a base sheet: forms are matched by name, fields replaced, the face merged one level deep. */
export function mergeSheet(base, overlay) {
  const merged = structuredClone(base);
  for (const key of ['palette', 'groups']) if (overlay[key]) merged[key] = { ...merged[key], ...structuredClone(overlay[key]) };
  for (const [key, part] of Object.entries(overlay.face ?? {})) merged.face[key] = part && typeof part === 'object' ? { ...merged.face[key], ...structuredClone(part) } : structuredClone(part);
  for (const change of overlay.forms ?? []) {
    const form = merged.forms.find((candidate) => candidate.name === change.name);
    if (!form) throw new Error(`overlay names a form the sheet does not have: ${change.name}`);
    Object.assign(form, structuredClone(change));
  }
  return merged;
}

/** Everything wrong with a sheet, as sentences; empty when it follows the rules. */
export function validateSheet(sheet) {
  const problems = [];
  const names = new Set();
  const paints = Object.keys(sheet.palette).filter((name) => name !== 'ink');
  if (paints.length > 4) problems.push(`${paints.length} paints: four at most, besides the ink`);
  for (const form of sheet.forms) {
    if (names.has(form.name)) problems.push(`two forms are called ${form.name}`);
    names.add(form.name);
    if (!sheet.palette[form.paint]) problems.push(`${form.name} wears an unknown paint ${form.paint}`);
    if (form.group && !sheet.groups[form.group]) problems.push(`${form.name} is in an unknown group ${form.group}`);
    for (const region of form.regions ?? []) if (!sheet.palette[region.paint]) problems.push(`${form.name} has a region in an unknown paint ${region.paint}`);
    if (form.kind === 'blob' && (form.role === 'head' || form.role === 'torso')) {
      const [smallest, largest] = [Math.min(...form.scale), Math.max(...form.scale)];
      const shaped = (form.bumps ?? []).some((bump) => Math.abs(bump.height) >= 0.1);
      if (!shaped && smallest / largest > 0.75) problems.push(`${form.name} is a bare ellipsoid`);
    }
  }
  if (!names.has(sheet.face?.on)) problems.push(`the face is on a form that does not exist: ${sheet.face?.on}`);
  // A character is a character because it can be introduced: who it is, in three
  // words, and a sentence of where it lives (owner, 2026-12-11: every character
  // carries a description).
  if (!String(sheet.epithet ?? '').trim()) problems.push('no epithet: three words for what it is');
  if (!String(sheet.lore ?? '').trim()) problems.push('no lore: a sentence for who it is');
  for (const role of sheet.signature ?? []) if (!sheet.forms.some((form) => form.role === role)) problems.push(`signature role with no form: ${role}`);
  for (const [group, spec] of Object.entries(sheet.groups)) if (typeof spec.pivot === 'string' && !sheet.groups[spec.pivot]) problems.push(`${group} rides a pivot that does not exist: ${spec.pivot}`);
  return problems;
}

// --- the distance field -----------------------------------------------------------------------

/** How wide the smooth union of a blended group reaches: the sheet's melt, read as a radius. */
export const meltRadius = (blend) => blend.voxel * Math.sqrt(blend.melt) * 0.7;

function blobPrimitive(form, side) {
  const centre = [form.at[0] * side, form.at[1], form.at[2]];
  const [sx, sy, sz] = form.scale;
  const bumps = (form.bumps ?? []).flatMap((bump) => (bump.mirror ? [1, -1] : [1]).map((flip) => {
    const at = [bump.at[0] * flip * side, bump.at[1], bump.at[2]];
    const length = Math.hypot(...at);
    return { at: at.map((value) => value / length), width: bump.width, height: bump.height };
  }));
  return {
    centre,
    reach: Math.max(sx, sy, sz) * (1 + Math.max(0, ...bumps.map((bump) => bump.height))),
    distance(x, y, z) {
      const dx = x - centre[0];
      const dy = y - centre[1];
      const dz = z - centre[2];
      const length = Math.hypot(dx, dy, dz);
      if (length < 1e-6) return -Math.min(sx, sy, sz);
      const ux = dx / length;
      const uy = dy / length;
      const uz = dz / length;
      let r = 1;
      for (const bump of bumps) {
        const angle = Math.acos(Math.min(1, Math.max(-1, ux * bump.at[0] + uy * bump.at[1] + uz * bump.at[2])));
        r *= 1 + bump.height * Math.exp(-((angle / bump.width) ** 2));
      }
      return length - r * Math.hypot(sx * ux, sy * uy, sz * uz);
    },
  };
}

/** A tube as pet-parts.js draws it: a Bezier path, a radius from r0 to r1 with round caps, a squashed cross-section. */
function tubeSamples(form, side, count = 14) {
  const points = form.points.map((point) => [point[0] * side, point[1], point[2]]);
  const [r0, r1] = form.radius;
  const samples = [];
  for (let index = 0; index <= count; index += 1) {
    const s = index / count;
    const p = bezier(points, s);
    samples.push({ p: [p.x, p.y, p.z], radius: (r0 + (r1 - r0) * s) * capped(s, form.cap) });
  }
  for (let index = 0; index <= count; index += 1) {
    const before = samples[Math.max(0, index - 1)].p;
    const after = samples[Math.min(count, index + 1)].p;
    const tangent = new Vector3(after[0] - before[0], after[1] - before[1], after[2] - before[2]).normalize();
    const reference = Math.abs(tangent.x) > 0.95 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0);
    const w = reference.clone().addScaledVector(tangent, -reference.dot(tangent)).normalize();
    samples[index].w = [w.x, w.y, w.z];
    samples[index].t = [tangent.x, tangent.y, tangent.z];
  }
  return samples;
}

function tubePrimitive(form, side) {
  const samples = tubeSamples(form, side);
  const [across, deep] = form.aspect ?? [1, 1];
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  let reach = 0;
  for (const sample of samples) {
    for (let axis = 0; axis < 3; axis += 1) {
      lo[axis] = Math.min(lo[axis], sample.p[axis]);
      hi[axis] = Math.max(hi[axis], sample.p[axis]);
    }
    reach = Math.max(reach, sample.radius * Math.max(across, deep));
  }
  const centre = lo.map((value, axis) => (value + hi[axis]) / 2);
  const bound = Math.hypot(...hi.map((value, axis) => (value - lo[axis]) / 2)) + reach;
  return {
    centre,
    reach: bound,
    distance(x, y, z, limit = Infinity) {
      if (Math.hypot(x - centre[0], y - centre[1], z - centre[2]) - bound > limit) return Infinity;
      let best = Infinity;
      for (let index = 0; index < samples.length - 1; index += 1) {
        const a = samples[index];
        const b = samples[index + 1];
        const abx = b.p[0] - a.p[0];
        const aby = b.p[1] - a.p[1];
        const abz = b.p[2] - a.p[2];
        const apx = x - a.p[0];
        const apy = y - a.p[1];
        const apz = z - a.p[2];
        const t = Math.min(1, Math.max(0, (apx * abx + apy * aby + apz * abz) / (abx * abx + aby * aby + abz * abz)));
        const ox = apx - abx * t;
        const oy = apy - aby * t;
        const oz = apz - abz * t;
        const wx = a.w[0] + (b.w[0] - a.w[0]) * t;
        const wy = a.w[1] + (b.w[1] - a.w[1]) * t;
        const wz = a.w[2] + (b.w[2] - a.w[2]) * t;
        const tx = a.t[0] + (b.t[0] - a.t[0]) * t;
        const ty = a.t[1] + (b.t[1] - a.t[1]) * t;
        const tz = a.t[2] + (b.t[2] - a.t[2]) * t;
        // d = t x w
        const dx = ty * wz - tz * wy;
        const dy = tz * wx - tx * wz;
        const dz = tx * wy - ty * wx;
        const value = Math.hypot((ox * wx + oy * wy + oz * wz) / across, (ox * dx + oy * dy + oz * dz) / deep, ox * tx + oy * ty + oz * tz) - (a.radius + (b.radius - a.radius) * t);
        if (value < best) best = value;
      }
      return best;
    },
  };
}

const smoothMin = (a, b, k) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};

/** The distance field of one form (a blob or a tube), or of a whole group when it is blended. */
export function groupField(sheet, group, only = null) {
  const forms = only ? [only] : sheet.forms.filter((form) => form.group === group && form.kind !== 'band');
  const primitives = forms.flatMap((form) => sidesOf(form).map((side) => (form.kind === 'blob' ? blobPrimitive(form, side) : tubePrimitive(form, side))));
  const k = only || !sheet.groups[group]?.blend ? 0 : meltRadius(sheet.groups[group].blend);
  const min = [0, 1, 2].map((axis) => Math.min(...primitives.map((prim) => prim.centre[axis] - prim.reach)) - k - 2 * CELL);
  const max = [0, 1, 2].map((axis) => Math.max(...primitives.map((prim) => prim.centre[axis] + prim.reach)) + k + 2 * CELL);
  const field = (x, y, z) => {
    let d = Infinity;
    for (const prim of primitives) {
      const value = prim.distance(x, y, z, d + k);
      if (value === Infinity) continue;
      d = d === Infinity ? value : k > 0 ? smoothMin(d, value, k) : Math.min(d, value);
    }
    return d;
  };
  return { field, min, max, forms, k };
}

/** The field's gradient at a point, as a unit vector. */
export function gradient(field, point, step = 0.008) {
  const [x, y, z] = point;
  const g = [field(x + step, y, z) - field(x - step, y, z), field(x, y + step, z) - field(x, y - step, z), field(x, y, z + step) - field(x, y, z - step)];
  const length = Math.hypot(...g) || 1;
  return g.map((value) => value / length);
}

/** Where a ray from origin meets the field's surface: found from inside (the first exit) or from outside. */
export function surfacePoint(field, origin, direction, reach = 3) {
  let t = 0;
  if (field(origin[0], origin[1], origin[2]) < 0) {
    // From inside: step out until the field turns positive, then bisect to the crossing.
    const step = 0.01;
    while (t < reach && field(origin[0] + direction[0] * t, origin[1] + direction[1] * t, origin[2] + direction[2] * t) < 0) t += step;
    let [inside, outside] = [t - step, t];
    for (let round = 0; round < 14; round += 1) {
      const middle = (inside + outside) / 2;
      if (field(origin[0] + direction[0] * middle, origin[1] + direction[1] * middle, origin[2] + direction[2] * middle) < 0) inside = middle;
      else outside = middle;
    }
    t = (inside + outside) / 2;
  } else {
    for (let step = 0; step < 64; step += 1) {
      const d = field(origin[0] + direction[0] * t, origin[1] + direction[1] * t, origin[2] + direction[2] * t);
      if (d < 1e-3) break;
      t += Math.max(d * 0.8, 0.003);
      if (t > reach) break;
    }
  }
  return [origin[0] + direction[0] * t, origin[1] + direction[1] * t, origin[2] + direction[2] * t];
}

// --- the mesher -------------------------------------------------------------------------------

const CORNERS = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];

/**
 * Surface nets over a distance field: one vertex per cell the surface crosses (at the mean of its
 * edge crossings), one quad per grid edge it crosses, normals from the field's gradient. The
 * winding faces away from the field's negative side.
 */
export function meshField(field, min, max, cell = CELL) {
  const nx = Math.ceil((max[0] - min[0]) / cell) + 1;
  const ny = Math.ceil((max[1] - min[1]) / cell) + 1;
  const nz = Math.ceil((max[2] - min[2]) / cell) + 1;
  const values = new Float32Array(nx * ny * nz);
  // Blocks of grid points far from the surface are filled with the sign of their centre and not
  // sampled: the field is a distance to within a factor of about two, so a block whose centre is
  // farther than that from the surface holds no crossing.
  const BLOCK = 4;
  const clear = 2.2 * (BLOCK / 2) * cell * Math.sqrt(3);
  for (let k0 = 0; k0 < nz; k0 += BLOCK) {
    for (let j0 = 0; j0 < ny; j0 += BLOCK) {
      for (let i0 = 0; i0 < nx; i0 += BLOCK) {
        const i1 = Math.min(nx, i0 + BLOCK);
        const j1 = Math.min(ny, j0 + BLOCK);
        const k1 = Math.min(nz, k0 + BLOCK);
        const centre = field(min[0] + (i0 + i1 - 1) * 0.5 * cell, min[1] + (j0 + j1 - 1) * 0.5 * cell, min[2] + (k0 + k1 - 1) * 0.5 * cell);
        const fill = Math.abs(centre) > clear ? Math.sign(centre) : null;
        for (let k = k0; k < k1; k += 1) {
          for (let j = j0; j < j1; j += 1) {
            for (let i = i0; i < i1; i += 1) values[(k * ny + j) * nx + i] = fill ?? field(min[0] + i * cell, min[1] + j * cell, min[2] + k * cell);
          }
        }
      }
    }
  }
  const vertexOf = new Int32Array((nx - 1) * (ny - 1) * (nz - 1)).fill(-1);
  const positions = [];
  const corner = new Float32Array(8);
  for (let k = 0; k < nz - 1; k += 1) {
    for (let j = 0; j < ny - 1; j += 1) {
      for (let i = 0; i < nx - 1; i += 1) {
        let mask = 0;
        for (let c = 0; c < 8; c += 1) {
          corner[c] = values[((k + CORNERS[c][2]) * ny + j + CORNERS[c][1]) * nx + i + CORNERS[c][0]];
          if (corner[c] < 0) mask |= 1 << c;
        }
        if (mask === 0 || mask === 255) continue;
        const sum = [0, 0, 0];
        let crossings = 0;
        for (const [a, b] of EDGES) {
          if ((corner[a] < 0) === (corner[b] < 0)) continue;
          const t = corner[a] / (corner[a] - corner[b]);
          for (let axis = 0; axis < 3; axis += 1) sum[axis] += CORNERS[a][axis] + (CORNERS[b][axis] - CORNERS[a][axis]) * t;
          crossings += 1;
        }
        vertexOf[(k * (ny - 1) + j) * (nx - 1) + i] = positions.length / 3;
        positions.push(min[0] + (i + sum[0] / crossings) * cell, min[1] + (j + sum[1] / crossings) * cell, min[2] + (k + sum[2] / crossings) * cell);
      }
    }
  }
  const indices = [];
  const at = (i, j, k) => vertexOf[(k * (ny - 1) + j) * (nx - 1) + i];
  const quad = (a, b, c, d, flip) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) indices.push(a, c, b, a, d, c);
    else indices.push(a, b, c, a, c, d);
  };
  for (let k = 0; k < nz; k += 1) {
    for (let j = 0; j < ny; j += 1) {
      for (let i = 0; i < nx; i += 1) {
        const here = values[(k * ny + j) * nx + i] < 0;
        if (i < nx - 1 && j > 0 && k > 0 && j < ny - 1 && k < nz - 1 && here !== (values[(k * ny + j) * nx + i + 1] < 0)) {
          quad(at(i, j - 1, k - 1), at(i, j, k - 1), at(i, j, k), at(i, j - 1, k), !here);
        }
        if (j < ny - 1 && i > 0 && k > 0 && i < nx - 1 && k < nz - 1 && here !== (values[((k) * ny + j + 1) * nx + i] < 0)) {
          quad(at(i - 1, j, k - 1), at(i, j, k - 1), at(i, j, k), at(i - 1, j, k), here);
        }
        if (k < nz - 1 && i > 0 && j > 0 && i < nx - 1 && j < ny - 1 && here !== (values[((k + 1) * ny + j) * nx + i] < 0)) {
          quad(at(i - 1, j - 1, k), at(i, j - 1, k), at(i, j, k), at(i - 1, j, k), !here);
        }
      }
    }
  }
  const normals = [];
  for (let index = 0; index < positions.length; index += 3) normals.push(...gradient(field, [positions[index], positions[index + 1], positions[index + 2]]));
  return { positions, normals, indices };
}

// --- paint ------------------------------------------------------------------------------------

/** The colour of a point: the base paint, then each region as a soft-edged ellipsoid of another paint (linear RGB). */
export function paintAt(sheet, base, regions, point) {
  let colour = paintOf(sheet, base);
  for (const region of regions) {
    const x = point[0] - region.centre[0];
    const y = point[1] - region.centre[1];
    const z = point[2] - region.centre[2];
    const [rx, ry, rz] = region.radii;
    const distance = region.radial
      ? (x * x + y * y + z * z) / Math.max(1e-8, Math.hypot(x * rx, y * ry, z * rz))
      : Math.hypot(x / rx, y / ry, z / rz);
    const mask = 1 - smooth(0.97, 1.03, distance);
    if (mask <= 0) continue;
    const other = paintOf(sheet, region.paint);
    colour = colour.map((value, channel) => value + (other[channel] - value) * mask);
  }
  return colour;
}

/** A form's regions in the creature frame, and, for a form melted into a group, a region over its own volume. */
function formRegions(form, side) {
  const origin = form.at ?? [0, 0, 0];
  const out = [];
  for (const region of form.regions ?? []) {
    for (const flip of region.mirror ? [1, -1] : [1]) out.push({ centre: [side * (origin[0] + flip * region.at[0]), origin[1] + region.at[1], origin[2] + region.at[2]], radii: region.radii, paint: region.paint });
  }
  return out;
}

function wholeFormRegions(form, side) {
  // Match blobPrimitive's radial scale on smooth forms. An ellipsoid cuts
  // through a flattened paw or muzzle and leaves flecks of the coat showing.
  if (form.kind === 'blob') return [{
    centre: [form.at[0] * side, form.at[1], form.at[2]],
    radii: form.scale.map((value) => value * 1.05), radial: !form.bumps?.length, paint: form.paint,
  }];
  const samples = tubeSamples(form, side, 10);
  return [2, 5, 8].map((index) => ({ centre: samples[index].p, radii: [samples[index].radius * 1.08, samples[index].radius * 1.08, samples[index].radius * 1.08], paint: form.paint }));
}

function groupPaint(sheet, forms) {
  const base = forms[0].paint;
  const regions = [];
  for (const form of forms) {
    for (const side of sidesOf(form)) {
      regions.push(...formRegions(form, side));
      if (form.paint !== base) regions.push(...wholeFormRegions(form, side));
    }
  }
  return { base, regions };
}

// --- building ---------------------------------------------------------------------------------

// Pack the base colour and count, then centre, scale and colour for each layer.
// Geometry stays in sheet space through posing and is shared by the water passes.
const surfacePaint = new WeakMap();
const vertexPaint = new Float32Array(4);

function bindSurfacePaint(mesh) {
  const { material, geometry } = mesh;
  if (!material?.uniforms) return;
  if (geometry.attributes.aContact) material.defines = { ...material.defines, VINYL: 1 };
  const data = surfacePaint.get(geometry) ?? vertexPaint;
  const uniforms = material.uniforms;
  uniforms.uRegions ??= { value: data };
  // Portraits reuse one material for every surface, including solid-colour
  // parts. Switch the paint with the draw, even when the next count is zero.
  mesh.onBeforeRender = () => {
    if (uniforms.uRegions.value === data) return;
    uniforms.uRegions.value = data;
    material.uniformsNeedUpdate = true;
  };
}

function geometryOf({ positions, normals, indices }, sheet, base, regions) {
  const colours = [];
  for (let index = 0; index < positions.length; index += 3) colours.push(...paintAt(sheet, base, regions, [positions[index], positions[index + 1], positions[index + 2]]));
  const geometry = geometryWithPaint(positions, normals, indices, colours);
  // Keep the full vertex paint for sheets beyond the shader's uniform budget.
  if (regions.length && regions.length <= MAX_PAINT_REGIONS) {
    const data = [...paintOf(sheet, base), regions.length];
    for (const { centre, radii, paint, radial } of regions) {
      const scale = radial ? radii : radii.map((radius) => 1 / radius);
      data.push(...centre, radial ? 1 : 0, ...scale, 0, ...paintOf(sheet, paint), 0);
    }
    surfacePaint.set(geometry, new Float32Array(data));
  }
  return geometry;
}

function geometryWithPaint(positions, normals, indices, colours) {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  geometry.setAttribute('aPaint', new Float32BufferAttribute(colours, 3));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();
  return geometry;
}

/** The toon outline: the surface pushed out along its normals, drawn from the far side (the caller sets material.side). */
function hullGeometryOf(painted, width) {
  const position = painted.getAttribute('position');
  const normal = painted.getAttribute('normal');
  const count = position.count;
  const out = new Float32Array(count * 3);
  for (let index = 0; index < count; index += 1) {
    out[index * 3] = position.getX(index) + normal.getX(index) * width;
    out[index * 3 + 1] = position.getY(index) + normal.getY(index) * width;
    out[index * 3 + 2] = position.getZ(index) + normal.getZ(index) * width;
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(out, 3));
  geometry.setAttribute('normal', normal.clone());
  geometry.setAttribute('aPaint', new Float32BufferAttribute(new Float32Array(count * 3), 3));
  geometry.setIndex(painted.index.clone());
  geometry.computeBoundingSphere();
  return geometry;
}

/** The band direction at a share of its sweep: height up the body, azimuth from the front in degrees. */
export function bandDirection({ height, from, to }, side, s) {
  const [a, b] = side < 0 ? [-to, -from] : [from, to];
  const phi = ((a + (b - a) * s) * Math.PI) / 180;
  const ring = Math.sqrt(1 - height * height);
  return [ring * Math.sin(phi), height, ring * Math.cos(phi)];
}

// Only CPU data lives here. Sheets can share an id across styles and costumes,
// so the caller installs a worker result on the exact sheet it sent.
const prepared = new Map();
const CACHE_LIMIT = 4;

/** Mesh a sheet without building its scene, materials or animated face. Transfer the typed arrays. */
export function prepareCharacterGeometry(sheet) {
  const parts = [];
  meshSurfaces(sheet, CELL, (group, geometry, ink) => {
    const { position, normal, aPaint, aContact } = geometry.attributes;
    parts.push({
      group, ink, positions: position.array, normals: normal.array,
      colours: aPaint.array, indices: geometry.index.array, regions: surfacePaint.get(geometry),
      contact: aContact?.array,
    });
  });
  return parts;
}

/** Take ownership of a transferred sheet. Evict whole sheets in least-recently-used order. */
export function installCharacterGeometry(sheet, parts) {
  prepared.delete(sheet);
  prepared.set(sheet, parts);
  if (prepared.size > CACHE_LIMIT) prepared.delete(prepared.keys().next().value);
}

export function hasCharacterGeometry(sheet) {
  return prepared.has(sheet);
}

export function clearCharacterGeometry() {
  prepared.clear();
}

function restoreSurface(part) {
  // Float32BufferAttribute copies its input. Three selects the index width from
  // an ordinary array, giving each build its own mutable index buffer too.
  const geometry = geometryWithPaint(part.positions, part.normals, Array.from(part.indices), part.colours);
  if (part.contact) geometry.setAttribute('aContact', new Float32BufferAttribute(part.contact, 1));
  if (part.regions) surfacePaint.set(geometry, part.regions.slice());
  return geometry;
}

/** A small smooth ball, scaled into an ellipsoid by the mesh that carries it. */
const ball = () => new IcosahedronGeometry(1, 2);
const FORWARD = new Vector3(0, 0, 1);

// Each ring and its normals sample the same path parameters many times.
// tube mutates the vector it receives, so keep the original private to this stroke.
function sampledPath(path) {
  const samples = new Map();
  return (s) => {
    if (!samples.has(s)) samples.set(s, path(s));
    return samples.get(s).clone();
  };
}

function faceMaterial(flat, { colour, glow, toon, kind, vinyl }) {
  const material = flat(colour, glow, kind);
  if (vinyl && material) material.defines = { ...material.defines, VINYL_FACE: 1 };
  if (toon && material?.uniforms?.uToon) material.uniforms.uToon.value = 1;
  return material;
}

/**
 * The house face (familiar-look.json) on a character's head. The rule owns
 * sizes, shapes and moods; the sheet says where on the head each part sits and
 * may add brows and a nose. `flat(colour, glow)` makes the material for a
 * flat-coloured part (the ink, the blush, a catchlight).
 */
export function buildFace(sheet, head, { mood = 'calm', style = 'toon', flat, holder }) {
  const radius0 = head.radius;
  const face = sheet.face;
  const pivot = holder.userData.pivot;
  const made = [];
  const vinyl = sheet.finish === 'vinyl';
  const toon = vinyl || style === 'toon';
  const place = (lateral, vertical, lift) => {
    const ahead = Math.sqrt(Math.max(0, 1 - lateral ** 2 - vertical ** 2));
    const point = surfacePoint(head.field, head.centre, [lateral, vertical, ahead]);
    const normal = gradient(head.field, point);
    return { point: point.map((value, axis) => value + normal[axis] * lift), normal: new Vector3(...normal) };
  };
  const faceMesh = (geometry, colour, glow = 0, kind = 3) => {
    const paint = { colour, glow, toon, kind, vinyl };
    const mesh = new Mesh(geometry, faceMaterial(flat, paint));
    mesh.userData.fixed = true;
    mesh.userData.flat = paint;
    made.push(mesh);
    return mesh;
  };
  const part = (point, normal, colour) => {
    const mesh = faceMesh(vinyl ? new IcosahedronGeometry(1, 5) : ball(), colour);
    mesh.position.set(point[0] - pivot[0], point[1] - pivot[1], point[2] - pivot[2]);
    mesh.quaternion.setFromUnitVectors(FORWARD, normal);
    holder.add(mesh);
    return mesh;
  };

  const rule = LOOK.moods[mood] ?? LOOK.moods.calm;
  const eyes = face.eyes ?? {};
  const eyeScale = LOOK.eyes.scale * (eyes.scale ?? 1);
  const width = (0.13 * radius0 * (5 + 3 * FERAL) / 5.6) * eyeScale;
  const height = eyes.ratio ? width * eyes.ratio : (0.19 * radius0 * (4 + (1 - FERAL) * 9) / 11.2) * eyeScale;
  const depth = vinyl ? width * 0.65 : LOOK.eyes.depth * radius0 * (eyes.ratio ? eyes.ratio : 1);
  const ink = sheet.palette.ink;
  for (const side of [1, -1]) {
    const lateral = side * (eyes.lateral ?? LOOK.eyes.lateral);
    const vertical = eyes.vertical ?? LOOK.eyes.vertical;
    const { point, normal } = place(lateral, vertical, 0.006);
    const rig = new Group();
    const home = point.map((value, axis) => value - pivot[axis]);
    rig.position.set(...home);
    rig.quaternion.setFromUnitVectors(FORWARD, normal);
    rig.userData.eye = { home, width, height };
    holder.add(rig);
    // Keep an explicit iris material when the face is cloned into the water.
    const iris = sheet.palette.iris ?? sheet.palette.trim ?? sheet.palette.coat
      ?? sheet.palette.accent ?? sheet.palette.body ?? ink;
    const eye = toon ? faceMesh(vinyl ? new IcosahedronGeometry(1, 6) : ball(), iris, 0, 3.25) : faceMesh(ball(), ink);
    eye.scale.set(width, height, depth);
    rig.add(eye);
    // Both layers share one pinprick on the bead, with a warm edge and white centre.
    const lights = vinyl ? [{ x: -0.29, y: 0.38, r: 0.22 }, { x: -0.29, y: 0.38, r: 0.075 }] : LOOK.catchlights;
    for (const [index, glint] of lights.entries()) {
      const front = Math.sqrt(Math.max(0, 1 - glint.x ** 2 - glint.y ** 2));
      const light = faceMesh(ball(), toon && !(vinyl && index) ? '#fff6db' : '#ffffff', 1.6);
      const radius = glint.r * width * (toon && !vinyl && index === 0 ? 1.28 : 1);
      const lift = vinyl ? width * (index ? 0.113 : 0.015) : 0.004;
      light.position.set(glint.x * width, glint.y * height, front * depth + lift);
      light.scale.set(radius, radius * (toon && !vinyl ? 0.9 : 1), radius * (vinyl ? 0.5 : 0.7));
      rig.add(light);
    }

    // Both lids are laid on the head's surface. The lid and its catchlights
    // travel together when the open eye blinks or watches something.
    for (const expression of ['happy', 'sleep']) {
      const sign = expression === 'happy' ? 1 : -1;
      const path = (s) => {
        const u = 2 * s - 1;
        const x = lateral + u * width / radius0;
        const y = vertical + sign * (1 - u ** 2) * height / radius0 * 0.42;
        const over = place(x, y, 0.008).point;
        return new Vector3(over[0] - pivot[0], over[1] - pivot[1], over[2] - pivot[2]);
      };
      const stroke = faceMesh(tube({ path: sampledPath(path), radius: (s) => width * 0.13 * capped(s, 0.15), segments: [20, 8] }), ink);
      stroke.userData.lid = expression;
      holder.add(stroke);
    }
  }
  if (face.brows) {
    const brows = face.brows;
    for (const side of [1, -1]) {
      const { point, normal } = place(side * brows.lateral, brows.vertical, -0.004);
      const brow = part(point, normal, sheet.palette[brows.paint]);
      brow.scale.set(brows.size[0] * radius0 * 0.9, brows.size[1] * radius0 * 0.9, 0.012 * radius0);
      brow.userData.brow = { y: brow.position.y, z: brow.rotation.z, height: radius0, side };
    }
  }
  if (face.nose) {
    const { point, normal } = place(0, face.nose.vertical, 0.004);
    const nose = part(point, normal, sheet.palette[face.nose.paint] ?? ink);
    nose.scale.set(...face.nose.size);
  }
  if (face.blush) {
    const cheeks = LOOK.cheeks;
    const size = cheeks.radius * radius0 * (face.blush.scale ?? 1);
    for (const side of [1, -1]) {
      const { point, normal } = place(side * face.blush.lateral, face.blush.vertical, 0.002);
      const blush = part(point, normal, toon ? cheeks.colour : '#ef94a7');
      blush.scale.set(size * (toon ? 0.98 : 0.9), size * (toon ? 0.61 : 0.57), (vinyl ? 0.046 : 0.006) * radius0);
    }
  }
  const mouth = face.mouth;
  if (mouth) {
    const smile = LOOK.mouth.arc * Math.max(0.05, rule.smile);
    const widthM = LOOK.mouth.width * radius0 * (mouth.width ?? 1);
    const thickness = LOOK.mouth.thickness * widthM * 0.5;
    const rise = widthM * (1 - Math.cos(smile / 2)) / Math.sin(smile / 2);
    const strokePath = (side) => (s) => {
      const u = mouth.omega ? s : 2 * s - 1;
      const lateral = side * u * widthM * (mouth.omega ? 0.52 : 0.5);
      const vertical = mouth.omega
        ? mouth.vertical * radius0 * 0.24 + rise * (0.22 - 0.34 * Math.sin(Math.PI * u) * Math.max(0.3, rule.smile) + 0.1 * u)
        : mouth.vertical * radius0 + rise * (2 * (s - 0.5)) ** 2;
      const ahead = Math.sqrt(Math.max(0.04, 1 - (lateral / radius0) ** 2 - (vertical / radius0) ** 2));
      const over = surfacePoint(head.field, head.centre, [lateral / radius0, vertical / radius0, ahead]);
      return new Vector3(over[0] - pivot[0], over[1] - pivot[1], over[2] - pivot[2] + 0.004);
    };
    for (const side of mouth.omega ? [1, -1] : [1]) {
      const stroke = faceMesh(tube({ path: sampledPath(strokePath(side)), radius: (s) => thickness * (mouth.omega ? 0.9 : 1) * capped(s, 0.09), segments: [22, 8] }), ink);
      holder.add(stroke);
    }
  }
  return made;
}

// Approximate the solid angle covered by nearby rounded parts at each vertex.
// Bake once in sheet space so even the worker, water and portrait passes agree.
function contactPainter(sheet) {
  const blockers = sheet.forms.filter(form => form.kind === 'blob').flatMap(form =>
    sidesOf(form).map(side => ({
      x: side * form.at[0], y: form.at[1], z: form.at[2],
      radius: (form.scale[0] + form.scale[1] + form.scale[2]) / 3,
    })));
  return (geometry) => {
    const { position, normal } = geometry.attributes;
    const contact = new Float32Array(position.count);
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
      const nx = normal.getX(i), ny = normal.getY(i), nz = normal.getZ(i);
      let shade = 0;
      for (const b of blockers) {
        const dx = b.x - x, dy = b.y - y, dz = b.z - z;
        const r2 = b.radius * b.radius;
        const d2 = dx * dx + dy * dy + dz * dz;
        const facing = dx * nx + dy * ny + dz * nz + b.radius * 0.48;
        if (facing <= 0) continue;
        shade += facing / Math.sqrt(d2 + 0.0001) * Math.min(1, r2 / d2);
      }
      contact[i] = 1 - Math.exp(-shade * 0.85);
    }
    geometry.setAttribute('aContact', new Float32BufferAttribute(contact, 1));
  };
}

function meshSurfaces(sheet, cell, output) {
  const vinyl = sheet.finish === 'vinyl';
  const contact = vinyl && contactPainter(sheet);
  const emit = (group, geometry, ink) => {
    if (contact) contact(geometry);
    output(group, geometry, ink && !vinyl);
  };
  const fields = {};
  for (const [group, spec] of Object.entries(sheet.groups)) {
    const members = sheet.forms.filter((form) => form.group === group && form.kind !== 'band');
    if (spec.blend) {
      const field = groupField(sheet, group);
      fields[group] = field;
      const { base, regions } = groupPaint(sheet, members);
      emit(group, geometryOf(meshField(field.field, field.min, field.max, cell), sheet, base, regions), true);
      continue;
    }
    for (const form of members) {
      for (const side of sidesOf(form)) {
        const regions = formRegions(form, side);
        if (form.kind === 'blob') {
          const field = groupField(sheet, group, form);
          emit(group, geometryOf(meshField(field.field, field.min, field.max, cell), sheet, form.paint, regions), form.ink !== false);
          continue;
        }
        const points = form.points.map((point) => [point[0] * side, point[1], point[2]]);
        const [r0, r1] = form.radius;
        // Tiny details like a beak have short tangents even at mid-span.
        // Reserve fallback cap normals for truly collapsed rings.
        const geometry = tube({
          path: sampledPath((s) => bezier(points, s)),
          radius: (s) => (r0 + (r1 - r0) * s) * capped(s, form.cap),
          aspect: form.aspect ?? [1, 1], segments: vinyl ? [36, 24] : [24, 12],
          normalFloor: vinyl ? 1e-28 : undefined,
        });
        const position = geometry.getAttribute('position');
        const normal = geometry.getAttribute('normal');
        const painted = geometryOf({ positions: position.array, normals: normal.array, indices: Array.from(geometry.index.array) }, sheet, form.paint, regions);
        geometry.dispose();
        emit(group, painted, form.ink !== false);
      }
    }
  }
  for (const form of sheet.forms.filter((candidate) => candidate.kind === 'band')) {
    const host = sheet.forms.find((candidate) => candidate.name === form.on);
    const hostField = fields[host.group] ?? groupField(sheet, host.group, host);
    for (const side of sidesOf(form)) {
      const path = (s) => {
        const point = surfacePoint(hostField.field, host.at, bandDirection(form, side, s));
        const normal = gradient(hostField.field, point);
        const lift = (form.lift ?? 0) + form.radius * capped(s, 0.08) * 0.55;
        return new Vector3(point[0] + normal[0] * lift, point[1] + normal[1] * lift, point[2] + normal[2] * lift);
      };
      const geometry = tube({ path: sampledPath(path), radius: (s) => form.radius * capped(s, 0.08),
        segments: vinyl ? [48, 20] : [28, 10], normalFloor: vinyl ? 1e-28 : undefined });
      const position = geometry.getAttribute('position');
      const normal = geometry.getAttribute('normal');
      const colour = paintOf(sheet, form.paint);
      const painted = geometryWithPaint(Array.from(position.array), Array.from(normal.array), Array.from(geometry.index.array), Array.from({ length: position.count * 3 }, (_, at) => colour[at % 3]));
      geometry.dispose();
      // A band follows a painted surface. Give it ink only when the sheet calls
      // for a separate silhouette, since a second shell cuts into the host.
      emit(form.group, painted, form.ink === true);
    }
  }
}

/**
 * Build a character from its sheet. `material()` makes the material for a painted surface, `hull()`
 * the one for its ink outline (omit it for none). The root is in the creature frame with the float
 * line at the origin; pivots are its groups' holders.
 */
export function buildCharacter(sheet, { material, hull = null, cell = CELL, outline = 0.0085, mood = 'calm', style = 'toon', flat = null }) {
  const root = new Group();
  const inner = new Group();
  root.add(inner);
  const holders = {};
  const geometries = [];
  const painted = [];
  const add = (holder, geometry, kind) => {
    const isHull = kind === 'hull';
    const surface = isHull && outline ? hullGeometryOf(geometry, outline) : geometry;
    const mesh = new Mesh(surface, isHull ? hull(geometries.length) : material());
    if (!isHull) bindSurfacePaint(mesh);
    mesh.userData.kind = kind;
    mesh.position.set(-holder.userData.pivot[0], -holder.userData.pivot[1], -holder.userData.pivot[2]);
    holder.add(mesh);
    if (kind === 'paint') painted.push(geometry);
    return mesh;
  };
  // A generated sheet has a body group with no pivot, and the vinyl sculpt
  // hangs boots from it. Follow a string pivot to its holder and fall back to
  // the origin when the host is a blended group rather than a joint.
  const pivotOf = (groups, spec, seen = new Set()) => {
    if (Array.isArray(spec?.pivot)) return spec.pivot;
    if (typeof spec?.pivot === 'string' && groups[spec.pivot] && !seen.has(spec.pivot)) {
      return pivotOf(groups, groups[spec.pivot], new Set([...seen, spec.pivot]));
    }
    return [0, 0, 0];
  };
  for (const [group, spec] of Object.entries(sheet.groups)) {
    const holder = new Group();
    holder.userData.pivot = pivotOf(sheet.groups, spec);
    holder.position.set(...holder.userData.pivot);
    holder.name = group;
    holders[group] = holder;
  }
  const addSurface = (group, geometry, ink) => {
    geometries.push(geometry);
    add(holders[group], geometry, 'paint');
    if (hull && ink) add(holders[group], geometry, 'hull');
  };
  const parts = cell === CELL && prepared.get(sheet);
  if (parts) {
    installCharacterGeometry(sheet, parts);
    for (const part of parts) addSurface(part.group, restoreSurface(part), part.ink);
  } else {
    meshSurfaces(sheet, cell, addSurface);
  }
  // The face still samples its head, including any forms blended into that group.
  const headForm = sheet.forms.find((form) => form.name === sheet.face.on);
  const headField = groupField(sheet, headForm.group, sheet.groups[headForm.group].blend ? null : headForm);
  const faceParts = buildFace(sheet, {
    field: headField.field,
    centre: headForm.at,
    radius: (headForm.scale[0] + headForm.scale[1] + headForm.scale[2]) / 3,
  }, { mood, style, flat: flat ?? (() => material()), holder: holders[headForm.group] });
  for (const mesh of faceParts) geometries.push(mesh.geometry);

  for (const [group, spec] of Object.entries(sheet.groups)) {
    const parent = typeof spec.pivot === 'string' ? holders[spec.pivot] : inner;
    if (parent !== inner) {
      // a holder that rides another holder sits at its pivot relative to that holder's
      const own = holders[group].userData.pivot;
      const there = parent.userData.pivot;
      holders[group].position.set(own[0] - there[0], own[1] - there[1], own[2] - there[2]);
    }
    parent.add(holders[group]);
  }

  // Measure the character, then stand it on its float line: the origin is where the water meets it.
  root.updateMatrixWorld(true);
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  const v = new Vector3();
  // the outline shell hangs below the body by its own width: the character is measured painted
  for (const geometry of painted) {
    const position = geometry.getAttribute('position');
    for (let index = 0; index < position.count; index += 1) {
      v.fromBufferAttribute(position, index);
      lo[0] = Math.min(lo[0], v.x); lo[1] = Math.min(lo[1], v.y); lo[2] = Math.min(lo[2], v.z);
      hi[0] = Math.max(hi[0], v.x); hi[1] = Math.max(hi[1], v.y); hi[2] = Math.max(hi[2], v.z);
    }
  }
  const height = hi[1] - lo[1];
  const float = sheet.float ?? FLOAT;
  inner.position.y = -(lo[1] + float * height);
  const built = {
    root,
    inner,
    pivots: holders,
    geometries,
    painted,
    height,
    bottom: -float * height,
    footprint: { x: (hi[0] - lo[0]) / 2, z: (hi[2] - lo[2]) / 2, cx: (hi[0] + lo[0]) / 2, cz: (hi[2] + lo[2]) / 2 },
    head: {
      group: headForm.group,
      field: headField.field,
      centre: headForm.at,
      radius: (headForm.scale[0] + headForm.scale[1] + headForm.scale[2]) / 3,
    },
  };
  poseCharacter(characterRig(root, built.head.group), { mood });
  return built;
}

/** Find the movable pieces once on each draw pass, including the reflection. */
export function characterRig(root, headGroup) {
  const head = root.getObjectByName(headGroup);
  const rig = { head, eyes: [], lids: [], brows: [] };
  for (const node of head.children) {
    if (node.userData.eye) rig.eyes.push(node);
    if (node.userData.lid) rig.lids.push(node);
    if (node.userData.brow) rig.brows.push(node);
  }
  return rig;
}

/** Pose an authored face without replacing its meshes or materials. */
export function poseCharacter(rig, { mood, blink = 0, joy = 0, alert = 0, gazeX = 0, gazeY = 0, yaw = 0, pitch = 0, roll = 0 }) {
  const rule = LOOK.moods[mood] ?? LOOK.moods.calm;
  const happy = Math.max(rule.happy, joy);
  const closed = Math.max(happy, rule.sleep) > 0.55;
  const opening = (1 - blink * 0.96) * (1 - happy * 0.6) * (1 - 0.45 * rule.lid);
  const scale = rule.eyes + alert * 0.14;
  rig.head.rotation.set(pitch, yaw, roll, 'YXZ');
  rig.head.updateMatrix();
  for (const lid of rig.lids) lid.visible = closed && lid.userData.lid === (rule.sleep > happy ? 'sleep' : 'happy');
  for (const eye of rig.eyes) {
    const { home, width, height } = eye.userData.eye;
    eye.visible = !closed;
    eye.position.set(home[0] + gazeX * width * 0.25, home[1] + height * (gazeY * 0.2 - (1 - opening) * 0.16), home[2]);
    eye.scale.set(scale, Math.max(0.035, scale * opening), 1);
    eye.updateMatrix();
  }
  for (const brow of rig.brows) {
    const { y, z, height, side } = brow.userData.brow;
    brow.position.y = y + height * (0.055 * alert - 0.025 * happy);
    brow.rotation.z = z + side * (0.1 * alert + 0.12 * happy);
    brow.updateMatrix();
  }
}

/** A copy of a built character that shares its geometries, with its own materials; the outline is off unless asked for. */
export function cloneCharacter(built, material, { hull = false, flat = null } = {}) {
  const root = built.root.clone();
  root.traverse((node) => {
    if (!node.isMesh) return;
    if (node.userData.fixed) {
      // a face part keeps its own look, remade for this pass when the caller can
      if (flat && node.userData.flat) node.material = faceMaterial(flat, node.userData.flat);
      return;
    }
    if (node.userData.kind === 'hull') {
      node.visible = hull;
      if (!hull) return;
    }
    node.material = material(node.userData.kind);
    if (node.userData.kind === 'paint') bindSurfacePaint(node);
  });
  return root;
}

/** Convert the ink's CSS width to world units, or sheet units at the given radius. */
export function hullWidth({ canvas, orthoScale, radius = 1, zoom = 1, pixels = OUTLINE_PIXELS }) {
  return (pixels * orthoScale) / (canvas * radius * zoom);
}

