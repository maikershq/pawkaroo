// Geometry kit: everything static in a habitat is pushed into a few builders and
// merged into one mesh each, so a whole diorama costs a handful of draw calls on
// the Seeker's two-core Mali. Colour is per vertex (no textures to download or
// decode) and ambient occlusion is baked into that colour when a face is added.

import { BufferGeometry, Color, Float32BufferAttribute, Matrix4, Quaternion, Vector3 } from '../lib/three.js';

const scratch = { a: new Vector3(), b: new Vector3(), c: new Vector3(), n: new Vector3(), e1: new Vector3(), e2: new Vector3() };

/** sRGB hex or Color to a linear Color, with an optional lightness nudge. */
export function tint(value, factor = 1) {
  const colour = value instanceof Color ? value.clone() : new Color(value);
  return colour.multiplyScalar(factor);
}

export function hsl(h, s, l) {
  return new Color().setHSL((((h % 360) + 360) % 360) / 360, s, l);
}

export class MeshBuilder {
  constructor({ sway = false } = {}) {
    this.positions = [];
    this.normals = [];
    this.colors = [];
    this.sway = sway ? [] : null;
  }

  get triangles() {
    return this.positions.length / 9;
  }

  /** One flat-shaded triangle. Colours may differ per corner. */
  tri(a, b, c, ca, cb = ca, cc = ca, sway = [0, 0, 0]) {
    const { e1, e2, n } = scratch;
    e1.subVectors(b, a);
    e2.subVectors(c, a);
    n.crossVectors(e1, e2).normalize();
    for (const [p, col] of [[a, ca], [b, cb], [c, cc]]) {
      this.positions.push(p.x, p.y, p.z);
      this.normals.push(n.x, n.y, n.z);
      this.colors.push(col.r, col.g, col.b);
    }
    if (this.sway) this.sway.push(...sway);
  }

  /** Quad a-b-c-d, counter-clockwise seen from the side it faces. */
  quad(a, b, c, d, ca, cb = ca, cc = ca, cd = ca) {
    this.tri(a, b, c, ca, cb, cc);
    this.tri(a, c, d, ca, cc, cd);
  }

  /**
   * Append any Three geometry, transformed. `colourAt(position, normal)` lets a
   * prop shade itself: a trunk darker at the root, a canopy lighter on top.
   */
  add(geometry, { position = [0, 0, 0], rotation = null, scale = [1, 1, 1], colour, colourAt = null, sway = 0 }) {
    const source = geometry.index ? geometry.toNonIndexed() : geometry;
    const matrix = new Matrix4().compose(
      new Vector3(...position),
      rotation ?? new Quaternion(),
      new Vector3(...(Array.isArray(scale) ? scale : [scale, scale, scale])),
    );
    const attribute = source.getAttribute('position');
    const { a, b, c } = scratch;
    const base = colour instanceof Color ? colour : new Color(colour ?? 0xffffff);
    const vertices = [new Vector3(), new Vector3(), new Vector3()];
    for (let index = 0; index < attribute.count; index += 3) {
      vertices[0].fromBufferAttribute(attribute, index).applyMatrix4(matrix);
      vertices[1].fromBufferAttribute(attribute, index + 1).applyMatrix4(matrix);
      vertices[2].fromBufferAttribute(attribute, index + 2).applyMatrix4(matrix);
      a.copy(vertices[0]);
      b.copy(vertices[1]);
      c.copy(vertices[2]);
      const pick = (vertex) => (colourAt ? colourAt(vertex, base) : base);
      const swayFor = (vertex) => (sway ? sway * Math.max(0, vertex.y - position[1]) : 0);
      this.tri(a.clone(), b.clone(), c.clone(), pick(a), pick(b), pick(c), [swayFor(a), swayFor(b), swayFor(c)]);
    }
    if (source !== geometry) source.dispose();
    geometry.dispose();
    return this;
  }

  /** Axis-aligned box from min corner to max corner, only the faces asked for. */
  box(min, max, colour, { faces = 'all', bottomShade = 0.72 } = {}) {
    const [x0, y0, z0] = min;
    const [x1, y1, z1] = max;
    const top = colour instanceof Color ? colour : new Color(colour);
    const low = top.clone().multiplyScalar(bottomShade);
    const v = (x, y, z) => new Vector3(x, y, z);
    const want = (face) => faces === 'all' || faces.includes(face);
    if (want('y')) this.quad(v(x0, y1, z0), v(x0, y1, z1), v(x1, y1, z1), v(x1, y1, z0), top);
    if (want('x')) this.quad(v(x1, y0, z1), v(x1, y0, z0), v(x1, y1, z0), v(x1, y1, z1), low, low, top, top);
    if (want('z')) this.quad(v(x0, y0, z1), v(x1, y0, z1), v(x1, y1, z1), v(x0, y1, z1), low, low, top, top);
    if (want('-x')) this.quad(v(x0, y0, z0), v(x0, y0, z1), v(x0, y1, z1), v(x0, y1, z0), low, low, top, top);
    if (want('-z')) this.quad(v(x1, y0, z0), v(x0, y0, z0), v(x0, y1, z0), v(x1, y1, z0), low, low, top, top);
    return this;
  }

  build() {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('normal', new Float32BufferAttribute(this.normals, 3));
    geometry.setAttribute('color', new Float32BufferAttribute(this.colors, 3));
    if (this.sway) geometry.setAttribute('sway', new Float32BufferAttribute(this.sway, 1));
    geometry.computeBoundingSphere();
    return geometry;
  }
}

/**
 * A heightfield of square columns: the terraced block every reference shares.
 * `cell(i, j)` returns null for a hole, or { top, bottom, colour } where colour
 * is the top colour. Only faces the fixed camera can see are emitted: tops,
 * the +x and +z sides, and the outer front faces, which get the strata bands.
 */
export function buildTerrain(builder, { n, size, cell, strata, rng }) {
  const step = size / n;
  const half = size / 2;
  const columns = [];
  for (let i = 0; i < n; i += 1) {
    columns.push([]);
    for (let j = 0; j < n; j += 1) columns[i].push(cell(i, j, -half + (i + 0.5) * step, -half + (j + 0.5) * step));
  }
  const at = (i, j) => (i >= 0 && j >= 0 && i < n && j < n ? columns[i][j] : null);
  const v = (x, y, z) => new Vector3(x, y, z);

  for (let i = 0; i < n; i += 1) {
    for (let j = 0; j < n; j += 1) {
      const column = columns[i][j];
      if (!column) continue;
      const x0 = -half + i * step;
      const z0 = -half + j * step;
      const x1 = x0 + step;
      const z1 = z0 + step;
      // Baked occlusion: every taller neighbour darkens this top a little.
      let occluders = 0;
      for (let di = -1; di <= 1; di += 1) {
        for (let dj = -1; dj <= 1; dj += 1) {
          const other = at(i + di, j + dj);
          if (other && other.top > column.top + 0.08) occluders += di && dj ? 0.5 : 1;
        }
      }
      const jitter = 0.94 + rng() * 0.12;
      const top = column.colour.clone().multiplyScalar(jitter * Math.max(0.55, 1 - occluders * 0.11));
      builder.quad(v(x0, column.top, z0), v(x0, column.top, z1), v(x1, column.top, z1), v(x1, column.top, z0), top);

      for (const [di, dj] of [[1, 0], [0, 1]]) {
        const other = at(i + di, j + dj);
        const face = di
          ? (y0, y1) => [v(x1, y0, z1), v(x1, y0, z0), v(x1, y1, z0), v(x1, y1, z1)]
          : (y0, y1) => [v(x0, y0, z1), v(x1, y0, z1), v(x1, y1, z1), v(x0, y1, z1)];
        const spans = [];
        if (!other) spans.push([column.bottom, column.top, true]);
        else {
          if (column.top > other.top) spans.push([Math.max(other.top, column.bottom), column.top, false]);
          if (column.bottom < other.bottom) spans.push([column.bottom, Math.min(other.bottom, column.top), true]);
        }
        for (const [y0, y1, outer] of spans) {
          if (y1 - y0 < 1e-4) continue;
          if (!outer) {
            const upper = (column.side ?? column.colour).clone().multiplyScalar(0.86 * jitter);
            const lower = upper.clone().multiplyScalar(0.62);
            const [a, b, c, d] = face(y0, y1);
            builder.quad(a, b, c, d, lower, lower, upper, upper);
            continue;
          }
          // Outer faces are the cutaway: split into strata bands by height.
          // A grass or sand top folds over the edge by a lip, like the stills.
          const lip = column.lip ? column.top - column.lip : Infinity;
          const marks = [...strata.map((band) => band.below), lip];
          const cuts = [y0, ...marks.filter((y) => y > y0 && y < y1), y1].sort((p, q) => p - q);
          for (let k = 0; k < cuts.length - 1; k += 1) {
            const mid = (cuts[k] + cuts[k + 1]) / 2;
            const band = strata.find((layer) => mid >= layer.below) ?? strata.at(-1);
            const source = mid > lip ? column.colour : (column.wall && mid > 0 ? column.wall : band.colour);
            const shade = source.clone().multiplyScalar(jitter * (di ? 0.82 : 0.96));
            const [a, b, c, d] = face(cuts[k], cuts[k + 1]);
            builder.quad(a, b, c, d, shade.clone().multiplyScalar(0.9), shade.clone().multiplyScalar(0.9), shade, shade);
          }
        }
      }
    }
  }
  return { at, step, half };
}

/** Value noise on a lattice, smooth enough for rock and coastline. */
export function noise2(rng, size = 16) {
  const grid = Array.from({ length: (size + 1) * (size + 1) }, () => rng());
  const lattice = (x, y) => grid[(((y % size) + size) % size) * (size + 1) + (((x % size) + size) % size)];
  return (x, y) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const fx = x - xi;
    const fy = y - yi;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const top = lattice(xi, yi) * (1 - sx) + lattice(xi + 1, yi) * sx;
    const bottom = lattice(xi, yi + 1) * (1 - sx) + lattice(xi + 1, yi + 1) * sx;
    return top * (1 - sy) + bottom * sy;
  };
}

/** Strata bands, top to bottom: `below` is the height where a band ends. */
export const strata = (...bands) => bands.map(([below, colour]) => ({ below, colour: tint(colour) }));
