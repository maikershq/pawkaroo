import { PARK_TILE } from './park-map-geometry.js';

const { corners: TILE_CORNERS, xStep: [xx, xy], yStep: [yx, yy] } = PARK_TILE;
const determinant = xx * yy - xy * yx;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const add = ([x, y], [u, v], distance) => [x + u * distance, y + v * distance];
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const difference = (a, b) => [a[0] - b[0], a[1] - b[1]];
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const dot = ([x, y], [u, v]) => x * u + y * v;
const position = (point) => point.map((part) => part.toFixed(2)).join(' ');
const ring = (points) => `M${points.map(position).join('L')}Z`;

function lattice(x, y) {
  return [(x * yy - y * yx) / determinant, (y * xx - x * xy) / determinant];
}

function roomEdges(plot, { scale, tx, ty }) {
  const pts = TILE_CORNERS.map(([cx, cy]) => [tx + (plot.x + cx) * scale, ty + (plot.y + cy) * scale]);
  return pts.map((a, side) => {
    const b = pts[(side + 1) % 4];
    const length = distance(a, b);
    return {
      side,
      a,
      b,
      mid: mix(a, b, 0.5),
      length,
      normal: [(b[1] - a[1]) / length, (a[0] - b[0]) / length],
    };
  });
}

function buildRibbon(samples, width, insetStart, insetEnd) {
  const half = width / 2;
  const sections = samples.map((center, index) => {
    const prev = samples[Math.max(0, index - 1)];
    const next = samples[Math.min(samples.length - 1, index + 1)];
    const [dx, dy] = difference(next, prev);
    const len = Math.hypot(dx, dy) || 1;
    const sideways = [-dy / len, dx / len];
    return { center, left: add(center, sideways, -half), right: add(center, sideways, half) };
  });

  // Slightly tuck the rendered ends under the facing aprons so path & apron fuse without seams.
  const firstDir = difference(samples[1], samples[0]);
  const firstLen = Math.hypot(firstDir[0], firstDir[1]) || 1;
  const lastDir = difference(samples.at(-1), samples.at(-2));
  const lastLen = Math.hypot(lastDir[0], lastDir[1]) || 1;
  const startShift = [-firstDir[0] / firstLen, -firstDir[1] / firstLen];
  const endShift = [lastDir[0] / lastLen, lastDir[1] / lastLen];

  const leftPts = sections.map((s, i) => {
    if (i === 0) return add(s.left, startShift, insetStart);
    if (i === sections.length - 1) return add(s.left, endShift, insetEnd);
    return s.left;
  });
  const rightPts = sections.map((s, i) => {
    if (i === 0) return add(s.right, startShift, insetStart);
    if (i === sections.length - 1) return add(s.right, endShift, insetEnd);
    return s.right;
  });
  const polygon = [...leftPts, ...rightPts.reverse()];

  let totalLength = 0;
  const stones = [];
  for (let i = 1; i < samples.length; i++) totalLength += distance(samples[i - 1], samples[i]);
  if (totalLength >= 10) {
    const step = totalLength < 22 ? 2 : 3;
    for (let i = 1; i < sections.length - 1; i += step) {
      const { left, right } = sections[i];
      const p = mix(left, right, (i / step) % 2 ? 0.34 : 0.66);
      stones.push({ x: p[0], y: p[1], rx: Math.min(2.2, width * 0.23), ry: Math.min(1.4, width * 0.14) });
    }
  }
  return { sections, polygon, stones };
}

function latticePath(from, to, edgeA, edgeB, width) {
  const steps = 6;
  const samples = Array.from({ length: steps + 1 }, (_, i) => mix(edgeA.mid, edgeB.mid, i / steps));
  const inset = Math.min(2.2, edgeA.length * 0.08);
  return { from, to, kind: 'lattice', ...buildRibbon(samples, width, inset, inset) };
}

function bezierSamples(p0, p1, p2, p3, steps = 16) {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    const ab = mix(p0, p1, t);
    const bc = mix(p1, p2, t);
    const cd = mix(p2, p3, t);
    return mix(mix(ab, bc, t), mix(bc, cd, t), t);
  });
}

function bridgePath(from, to, edgeA, edgeB, width, isRoomPoint) {
  const p0 = edgeA.mid;
  const p3 = edgeB.mid;
  const dist = distance(p0, p3);
  const reach = Math.min(34, Math.max(10, dist * 0.36));
  const dir = difference(p3, p0);
  const len = Math.hypot(dir[0], dir[1]) || 1;
  const perp = [-dir[1] / len, dir[0] / len];
  const inset = Math.min(2.2, Math.min(edgeA.length, edgeB.length) * 0.08);

  let fallback = null;
  for (const bend of [0, 18, -18, 36, -36, 56, -56]) {
    const p1 = add(add(p0, edgeA.normal, reach), perp, bend);
    const p2 = add(add(p3, edgeB.normal, reach), perp, bend);
    const samples = bezierSamples(p0, p1, p2, p3, 16);
    const ribbon = buildRibbon(samples, width, inset, inset);
    if (!fallback) fallback = ribbon;
    const clear = ribbon.sections.slice(1, -1).every(({ center, left, right }) =>
      !isRoomPoint(center) && !isRoomPoint(left) && !isRoomPoint(right));
    if (clear) return { from, to, kind: 'bridge', ...ribbon };
  }
  return { from, to, kind: 'bridge', ...fallback };
}

function bestFacingEdge(edges, targetPoint) {
  let best = edges[0];
  let bestScore = -Infinity;
  for (const edge of edges) {
    const toTarget = difference(targetPoint, edge.mid);
    const len = Math.hypot(toTarget[0], toTarget[1]) || 1;
    const score = dot(edge.normal, [toTarget[0] / len, toTarget[1] / len]) - len * 0.0005;
    if (score > bestScore) {
      bestScore = score;
      best = edge;
    }
  }
  return best;
}

const STEP_SIDES = new Map([
  ['1,0', [1, 3]],
  ['-1,0', [3, 1]],
  ['0,1', [0, 2]],
  ['0,-1', [2, 0]],
]);

/**
 * Build inter-habitat gravel footpaths linking adjacent spaced habitats on the
 * lattice and bridging any detached custom islands via Prim's MST.
 */
export function buildParkPaths(plots, transform, isRoomPoint) {
  const count = plots.length;
  if (count < 2) return [];
  const spacing = transform.spacing ?? 1;
  const spaced = spacing > 1.03;
  const width = clamp(transform.scale * 10.8, 5.2, 11.4);
  const edgesByPlot = plots.map((plot) => roomEdges(plot, transform));
  const cells = plots.map(({ x, y }) => lattice(x / spacing, y / spacing).map(Math.round));

  const parent = Array.from({ length: count }, (_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const unite = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra === rb) return false;
    parent[ra] = rb;
    return true;
  };

  const paths = [];
  for (let i = 0; i < count; i++) {
    for (let j = i + 1; j < count; j++) {
      const du = cells[j][0] - cells[i][0];
      const dv = cells[j][1] - cells[i][1];
      const sides = STEP_SIDES.get(`${du},${dv}`);
      if (!sides) continue;
      if (spaced) {
        paths.push(latticePath(i, j, edgesByPlot[i][sides[0]], edgesByPlot[j][sides[1]], width));
      }
      unite(i, j);
    }
  }

  // Bridge any disconnected components (e.g., user dragged a habitat onto a separate lawn spot).
  const centers = plots.map(({ x, y }) => [transform.tx + x * transform.scale, transform.ty + y * transform.scale]);
  while (true) {
    let bestPair = null;
    let bestDist = Infinity;
    for (let i = 0; i < count; i++) {
      for (let j = i + 1; j < count; j++) {
        if (find(i) === find(j)) continue;
        const d = distance(centers[i], centers[j]);
        if (d < bestDist) {
          bestDist = d;
          bestPair = [i, j];
        }
      }
    }
    if (!bestPair) break;
    const [a, b] = bestPair;
    const edgeA = bestFacingEdge(edgesByPlot[a], centers[b]);
    const edgeB = bestFacingEdge(edgesByPlot[b], centers[a]);
    paths.push(bridgePath(a, b, edgeA, edgeB, width, isRoomPoint));
    unite(a, b);
  }

  return paths;
}

/** Render inter-habitat path shadows, gravel fill, and stepping-stone pebbles. */
export function renderParkPaths(paths) {
  if (!paths.length) return { shadows: '', fills: '', stones: '' };
  const shapes = paths.map((p) => ring(p.polygon));
  const shadows = shapes.map((d) => `<path d="${d}" fill="#6b7049" opacity=".22" transform="translate(.9 1.4)"/>`).join('');
  const fills = shapes.map((d) => `<path d="${d}" fill="url(#park-walk-gravel)"/>`).join('');
  const stones = paths.flatMap((p) => p.stones)
    .map(({ x, y, rx, ry }) => `<ellipse cx="${x.toFixed(2)}" cy="${y.toFixed(2)}" rx="${rx.toFixed(2)}" ry="${ry.toFixed(2)}" fill="#fff6dc" opacity=".68"/>`)
    .join('');
  return { shadows, fills, stones };
}
