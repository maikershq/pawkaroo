import { PARK_SITE, PARK_TILE } from './park-map-geometry.js';
import { buildParkPaths, renderParkPaths } from './park-paths.js';

// Center of the pedestrian landing in park-map.webp, just inside its north lip.
const LANDING = [201.4, 619.4];
const { corners: TILE_CORNERS, xStep: [xx, xy], yStep: [yx, yy] } = PARK_TILE;
const determinant = xx * yy - xy * yx;
const PERP_HEIGHT = Math.abs(determinant) / Math.hypot(xx, xy);
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const key = (u, v) => `${u},${v}`;
const add = ([x, y], [u, v], distance) => [x + u * distance, y + v * distance];
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const dot = ([x, y], [u, v]) => x * u + y * v;
const difference = (a, b) => [a[0] - b[0], a[1] - b[1]];
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function lattice(x, y) {
  return [(x * yy - y * yx) / determinant, (y * xx - x * xy) / determinant];
}

function isRoom(point, transform, plots) {
  const { scale, tx, ty } = transform;
  const rx = (point[0] - tx) / scale;
  const ry = (point[1] - ty) / scale;
  for (const plot of plots) {
    const [du, dv] = lattice(rx - plot.x, ry - plot.y);
    if (Math.abs(du) < .499999 && Math.abs(dv) < .499999) return true;
  }
  return false;
}

function boundary(plots, transform) {
  const { scale, tx, ty, spacing = 1 } = transform;
  if (spacing > 1.03) {
    const edges = [];
    const loops = [];
    for (const plot of plots) {
      const pts = TILE_CORNERS.map(([cx, cy]) => [tx + (plot.x + cx) * scale, ty + (plot.y + cy) * scale]);
      loops.push(pts);
      for (let side = 0; side < 4; side++) {
        const a = pts[side];
        const b = pts[(side + 1) % 4];
        const length = distance(a, b);
        edges.push({ side, a, b, length, normal: [(b[1] - a[1]) / length, (a[0] - b[0]) / length] });
      }
    }
    return { edges, loops, plots };
  }

  const cells = plots.map(({ x, y }) => lattice(x, y).map(Math.round));
  const rooms = new Set(cells.map(([u, v]) => key(u, v)));
  const edges = [];
  const outgoing = new Map();
  const project = ([u, v]) => [tx + (u * xx + v * yx) * scale / 2, ty + (u * xy + v * yy) * scale / 2];
  for (const [u, v] of cells) {
    // Double lattice coordinates to keep shared vertices exact between tiles.
    const corners = [[2 * u - 1, 2 * v + 1], [2 * u + 1, 2 * v + 1], [2 * u + 1, 2 * v - 1], [2 * u - 1, 2 * v - 1]];
    const neighbors = [[u, v + 1], [u + 1, v], [u, v - 1], [u - 1, v]];
    for (let side = 0; side < corners.length; side++) {
      if (rooms.has(key(...neighbors[side]))) continue;
      const start = key(...corners[side]);
      const end = key(...corners[(side + 1) % 4]);
      const a = project(corners[side]);
      const b = project(corners[(side + 1) % 4]);
      const length = distance(a, b);
      const edge = { start, end, side, a, b, length, normal: [(b[1] - a[1]) / length, (a[0] - b[0]) / length] };
      if (!outgoing.has(start)) outgoing.set(start, []);
      outgoing.get(start).push(edge);
      edges.push(edge);
    }
  }

  // Follow clockwise around outside corners when two areas touch at a point.
  const used = new Set();
  const loops = [];
  for (const edge of edges) {
    if (used.has(edge)) continue;
    const loop = [];
    let current = edge;
    do {
      used.add(current);
      loop.push(current.a);
      if (current.end === edge.start) break;
      const next = outgoing.get(current.end);
      current = [1, 0, 3].map((turn) => (current.side + turn) % 4)
        .map((side) => next.find((candidate) => candidate.side === side && !used.has(candidate)))
        .find(Boolean);
    } while (current);
    loops.push(loop);
  }
  return { edges, loops, plots };
}

function cross(a, b, c) {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

function crosses(a, b, c, d) {
  return cross(a, b, c) * cross(a, b, d) < -.00001 && cross(c, d, a) * cross(c, d, b) < -.00001;
}

function trailTo(entry, edge, width, reach) {
  const rise = LANDING[1] - entry[1];
  const a = LANDING;
  const b = [a[0], a[1] - Math.min(42, rise * .49)];
  const c = add(entry, edge.normal, Math.min(38, rise * reach));
  const d = entry;
  const halfStart = width / 2;
  const halfEnd = Math.min(halfStart, edge.length * .22);
  const sections = Array.from({ length: 25 }, (_, index) => {
    const t = index / 24;
    const ab = mix(a, b, t);
    const bc = mix(b, c, t);
    const cd = mix(c, d, t);
    const first = mix(ab, bc, t);
    const second = mix(bc, cd, t);
    const center = mix(first, second, t);
    const [dx, dy] = difference(second, first);
    const length = Math.hypot(dx, dy);
    const sideways = [-dy / length, dx / length];
    const taper = Math.max(0, (t - .47) / .53);
    const half = halfStart + (halfEnd - halfStart) * taper * taper;
    return { center, left: add(center, sideways, -half), right: add(center, sideways, half) };
  });
  const polygon = [...sections.map(({ left }) => left), ...sections.map(({ right }) => right).reverse()];
  return { entry, edge, sections, polygon, halfEnd };
}

function clearTrail(trail, site, transform) {
  if (trail.sections.slice(0, -1).some(({ center, left, right }) =>
    [center, left, right].some((point) => isRoom(point, transform, site.plots)))) return false;
  return trail.polygon.every((a, index) => {
    const b = trail.polygon[(index + 1) % trail.polygon.length];
    return site.edges.every((edge) => !crosses(a, b, edge.a, edge.b));
  });
}

function selectTrail(site, transform) {
  const choices = [];
  for (const edge of site.edges) {
    if (edge.normal[1] < .3) continue;
    for (const fraction of [.5, .31, .69]) {
      const entry = mix(edge.a, edge.b, fraction);
      const rise = LANDING[1] - entry[1];
      if (rise < 10 || dot(difference(LANDING, entry), edge.normal) <= 0) continue;
      const rank = distance(LANDING, entry) + 10 * Math.abs(fraction - .5);
      choices.push({ entry, edge, rank });
    }
  }
  choices.sort((a, b) => a.rank - b.rank);
  for (const width of [19, 15, 11]) {
    for (const { entry, edge } of choices) {
      for (const reach of [.45, .26]) {
        const trail = trailTo(entry, edge, width, reach);
        if (clearTrail(trail, site, transform)) return trail;
      }
    }
  }
  return null;
}

export function parkFrontageLayout(plots, transform) {
  const site = boundary(plots, transform);
  const trail = selectTrail(site, transform);
  const paths = buildParkPaths(plots, transform, (point) => isRoom(point, transform, plots));
  const trees = woodland({ ...site, trail, paths }, transform, plots.length);
  return { ...site, trail, paths, trees };
}

const position = (point) => point.map((part) => part.toFixed(2)).join(' ');
const ring = (points) => `M${points.map(position).join('L')}Z`;

const inBox = ([x, y], { left, top, right, bottom }) => x >= left && x <= right && y >= top && y <= bottom;

function boxHits(box, segments, contains) {
  const corners = [[box.left, box.top], [box.right, box.top], [box.right, box.bottom], [box.left, box.bottom]];
  return corners.some(contains) || segments.some(([a, b]) => inBox(a, box) || corners.some((c, i) =>
    crosses(a, b, c, corners[(i + 1) % corners.length])));
}

function insidePolygon([x, y], polygon) {
  let inside = false;
  for (let i = 0, prev = polygon.length - 1; i < polygon.length; prev = i++) {
    const [a, b] = polygon[i];
    const [c, d] = polygon[prev];
    if ((b > y) !== (d > y) && x < (c - a) * (y - b) / (d - b) + a) inside = !inside;
  }
  return inside;
}

function pavedSurfaces(trail, paths = []) {
  const polygons = [trail?.polygon, ...paths.map((path) => path.polygon)].filter((p) => p?.length);
  return polygons.map((polygon) => ({
    polygon,
    segments: polygon.map((point, index) => [point, polygon[(index + 1) % polygon.length]]),
  }));
}

function woodland(geometry, transform, count) {
  if (!count) return [];
  const { edges, plots, trail, paths } = geometry;
  const floor = edges.map(({ a, b }) => [a, b]);
  const surfaces = pavedSurfaces(trail, paths);
  const trees = [];
  const limit = Math.min(20, 10 + Math.floor(Math.sqrt(count) * 1.5));
  const candidates = [];
  // Plant in pockets next to the rooms first, then in the wings of the lawn.
  for (const [index, edge] of edges.entries()) {
    for (const reach of [27, 44, 60]) {
      const base = mix(edge.a, edge.b, index % 2 ? .22 : .72);
      const point = add(base, edge.normal, reach + index % 7);
      candidates.push({ point, score: reach + index % 7 });
    }
  }
  for (const [index, section] of (trail?.sections ?? []).entries()) {
    if (index % 5 || section.center[1] > 574 || section.center[1] < 490) continue;
    for (const side of [-1, 1]) {
      candidates.push({ point: add(section.center, [side, .25], 36 + index % 3 * 5), score: 31 });
    }
  }
  for (const [index, point] of [[52, 321], [349, 327], [55, 489], [346, 507], [97, 257], [305, 269], [119, 565], [289, 566]].entries()) {
    candidates.push({ point, score: 55 + index });
  }
  for (let index = 0; index < 12; index++) {
    const x = 26 + index * 31 + index * 7 % 13;
    const y = 247 + index * 28 + index * 5 % 11;
    for (const point of [[x, 213 + index * 7 % 15], [x, 590 + index * 5 % 11], [26 + index * 7 % 13, y], [370 - index * 3 % 9, y]]) {
      candidates.push({ point, score: 58 + index % 4 });
    }
  }
  candidates.sort((a, b) => a.score - b.score);
  for (const [index, { point }] of candidates.entries()) {
    if (trees.length >= limit) break;
    const [x, y] = point;
    const tone = (index * 7 + trees.length * 3) % 9;
    const size = .82 + (index * 11 % 19) * .019;
    const bounds = { left: x - 15 * size, top: y - 33 * size, right: x + 17 * size, bottom: y + 6 * size };
    if (bounds.left < 6 || bounds.right > 394 || y < 204
      || bounds.top < PARK_SITE.top + 2 || bounds.bottom > PARK_SITE.bottom - 1) continue;
    // The baked grove flanks the entrance at the far corners of the frontage.
    if (bounds.bottom > 590 && (bounds.left < 96 || bounds.right > 321)) continue;
    const buffer = { left: bounds.left - 3, top: bounds.top - 3, right: bounds.right + 3, bottom: bounds.bottom + 3 };
    if (trees.some((other) => distance(other.point, point) < 30)) continue;
    if (boxHits(buffer, floor, (part) => isRoom(part, transform, plots))) continue;
    if (surfaces.some(({ polygon, segments }) => boxHits(buffer, segments, (part) => insidePolygon(part, polygon)))) continue;
    trees.push({ point, size, tone, bounds });
  }
  return trees.sort((a, b) => a.point[1] - b.point[1]);
}

// Shared paint keeps the animated crowns small. Highlights face the same
// upper-left softbox as the trees baked into the surrounding landscape.
const PAINT = {
  apple: ['#dbf792', '#99d348', '#5a982c'],
  pear: ['#b2ffb3', '#65d97a', '#31904c'],
  blossom: ['#ffd4d9', '#ff9eb2', '#cb637e'],
  mint: ['#8ce9c6', '#37c5a6', '#198877'],
  aqua: ['#a4f5c5', '#4ad498', '#269867'],
  berry: ['#ffb290', '#ff6658', '#c53f37'],
  ivory: ['#fff8df', '#ffe6ba', '#dfad78'],
  gold: ['#ffe889', '#ffc444', '#e99729'],
};
const paints = Object.entries(PAINT).map(([name, [light, main, dark]]) =>
  `<radialGradient id="park-${name}" cx="30%" cy="20%" r="80%">
    <stop stop-color="${light}"/><stop offset=".48" stop-color="${main}"/><stop offset="1" stop-color="${dark}"/>
  </radialGradient>`).join('');

export function groveTree({ point, size, tone }, index) {
  const deciduous = tone % 4 < 2;
  const fill = deciduous ? (tone === 8 ? 'blossom' : tone % 2 ? 'pear' : 'apple') : tone % 2 ? 'mint' : 'aqua';
  const pivot = deciduous ? -9 : -4;
  const duration = (5.2 + (index * 11 + tone * 5) % 17 * .17).toFixed(2);
  const delay = (-.31 - (index * 17 + tone * 11) % 23 * .23).toFixed(2);
  return `<g class="park-grove-tree" transform="translate(${position(point)}) scale(${size.toFixed(3)})">
    <ellipse cx="4" cy="1" rx="13" ry="5" fill="url(#park-leaf-shadow)"/>
    <rect x="-2.3" y="-13" width="4.6" height="14" rx="2" fill="url(#park-bark)"/>
    <g transform="translate(0 ${pivot})"><g class="park-grove-crown" style="--park-wind-duration:${duration}s;--park-wind-delay:${delay}s">
      <g transform="translate(0 ${-pivot})" fill="url(#park-${fill})">${deciduous
    ? `<circle cx="-6" cy="-15" r="7.5"/><circle cx="6" cy="-15.8" r="7.5"/>
       <ellipse cy="-20" rx="9.5" ry="11.5"/>
       ${tone % 4 === 0 && tone !== 8 ? '<g fill="url(#park-berry)"><circle cx="-6" cy="-17" r="2"/><circle cx="4" cy="-23" r="2"/><circle cx="6" cy="-14" r="2"/></g>' : ''}`
    : '<ellipse cy="-12.5" rx="10" ry="8.5"/><ellipse cy="-20.5" rx="7.85" ry="12.25"/>'}
      </g>
    </g></g>
  </g>`;
}

/** Keep painter order without running animations on distant trees. */
export function mountGrove(layer) {
  const sites = [...layer.querySelectorAll('[data-tree]')].map((node, index) => {
    const tree = JSON.parse(node.dataset.tree);
    return { node, tree, index };
  });
  return bounds => {
    for (const { node, tree, index } of sites) {
      const { left, top, right, bottom } = tree.bounds;
      const near = bounds && left < bounds.right && right > bounds.left && top < bounds.bottom && bottom > bounds.top;
      if (near && !node.firstChild) node.innerHTML = groveTree(tree, index);
      else if (!near && node.firstChild) node.replaceChildren();
    }
  };
}

function planting(geometry, transform) {
  const accepted = [];
  const allPathSections = [
    ...(geometry.trail?.sections ?? []),
    ...(geometry.paths ?? []).flatMap((path) => path.sections),
  ];
  for (const edge of geometry.edges) {
    if (edge.length < 10) continue;
    const center = mix(edge.a, edge.b, edge.side % 2 ? .35 : .65);
    const point = add(center, edge.normal, 13 + edge.side * 1.5);
    if (isRoom(point, transform, geometry.plots) || point[0] < 8 || point[0] > 392) continue;
    if (accepted.some((other) => distance(other, point) < 27)) continue;
    if (allPathSections.some(({ center: c }) => distance(c, point) < 16)) continue;
    if (geometry.trees.some((tree) => distance(tree.point, point) < 8)) continue;
    accepted.push(point);
  }
  return accepted.map((point, index) => `<g transform="translate(${position(point)})">
    <ellipse cx="1" cy="1.1" rx="6" ry="3" fill="url(#park-leaf-shadow)"/>
    ${index % 3 === 0
    ? '<ellipse rx="3.7" ry="2.5" fill="url(#park-ivory)"/>'
    : '<g fill="url(#park-apple)"><circle cx="-2.8" cy="-.7" r="2.8"/><circle cx="2.8" cy="-.7" r="2.8"/><circle cy="-2.2" r="3.5"/></g>'}
  </g>`).join('');
}

function vergeFlowers(geometry, transform) {
  if (!geometry.trail) return '';
  const { sections } = geometry.trail;
  const beds = [];
  const floor = geometry.edges.map(({ a, b }) => [a, b]);
  const surfaces = pavedSurfaces(geometry.trail, geometry.paths);
  for (const [index, { center, left, right }] of sections.entries()) {
    if (center[1] > 602 || index % 4 !== 2) continue;
    for (const [side, border] of [left, right].entries()) {
      const length = distance(center, border);
      const point = add(border, difference(border, center), (6.8 + (index + side) % 4) / length);
      const [x, y] = point;
      const bed = { left: x - 5, right: x + 5, top: y - 3, bottom: y + 3 };
      if (beds.some((other) => distance(other, point) < 15)) continue;
      if (geometry.trees.some((tree) => distance(tree.point, point) < 11)) continue;
      if (boxHits(bed, floor, (part) => isRoom(part, transform, geometry.plots))
        || surfaces.some(({ polygon, segments }) => boxHits(bed, segments, (part) => insidePolygon(part, polygon)))) continue;
      beds.push(point);
    }
  }
  return beds.map((point, index) => `<g class="park-verge-flowers" transform="translate(${position(point)})">
    <ellipse cy="1" rx="5" ry="2.5" fill="url(#park-leaf-shadow)"/>
    <g fill="url(#park-${index % 2 ? 'ivory' : 'blossom'})">
      <circle cx="-2.2" r="1.8"/><circle cx="2.2" r="1.8"/>
      <circle cy="-1.7" r="1.8"/><circle cy="1.6" r="1.8"/>
    </g>
    <circle cy="-.45" r="1.6" fill="url(#park-gold)"/>
  </g>`).join('');
}

function walkway(trail) {
  if (!trail) return '';
  const shape = ring(trail.polygon);
  const posts = [-1, 1].map((side) => {
    const tangent = [-trail.edge.normal[1], trail.edge.normal[0]];
    const foot = add(add(trail.entry, trail.edge.normal, 6), tangent, side * (trail.halfEnd + 1.5));
    const size = Math.min(1, trail.edge.length / 28);
    return `<g transform="translate(${position(foot)}) scale(${size.toFixed(2)})">
      <ellipse cx="1" cy=".6" rx="2.7" ry="1.3" fill="#687454" opacity=".35"/>
      <rect x="-1.5" y="-5" rx="1.5" width="3" height="6" fill="#3c57ce"/>
      <circle cy="-5" r="2.45" fill="url(#park-ivory)"/>
    </g>`;
  }).join('');
  const marks = trail.sections.filter((_, index) => index > 1 && index < 23 && index % 3 === 0)
    .map(({ left, right }, index) => {
      const p = mix(left, right, index % 2 ? .26 : .70);
      return `<ellipse cx="${p[0].toFixed(2)}" cy="${p[1].toFixed(2)}" rx="2.4" ry="1.5" fill="#fff6dc" opacity=".65"/>`;
    }).join('');
  return `<path d="${shape}" fill="#6b7049" opacity=".25" transform="translate(1 1.6)"/>
    <path d="${shape}" fill="url(#park-walk-gravel)"/>
    ${marks}${posts}`;
}

/** Use outer map units so the site shares the baked entrance at any zoom. */
export function parkFrontage(plots, transform) {
  if (!plots.length) return '';
  const geometry = parkFrontageLayout(plots, transform);
  const outline = geometry.loops.map(ring).join('');
  const spacing = transform.spacing ?? 1;
  const spaced = spacing > 1.03;
  const gapMap = spaced ? (spacing - 1) * PERP_HEIGHT * transform.scale : 0;
  const sandStroke = spaced ? clamp(Math.min(transform.scale * 10.5, gapMap * 0.42), 4.2, 12.5) : 16;
  const shadowStroke = spaced ? sandStroke + clamp(transform.scale * 6.5, 3.2, 8.5) : 27;
  const glowStroke = spaced ? shadowStroke + clamp(transform.scale * 5.5, 2.8, 6.5) : 36;
  const rimStroke = spaced ? clamp(transform.scale * 4.2, 2.5, 5) : 5;
  const gardenPaths = renderParkPaths(geometry.paths);
  return `<g class="park-frontage" aria-hidden="true" pointer-events="none" fill-rule="evenodd" stroke-linejoin="round">
    <defs>${paints}
      <radialGradient id="park-leaf-shadow">
        <stop stop-color="#34502a" stop-opacity=".48"/><stop offset="1" stop-color="#476226" stop-opacity="0"/>
      </radialGradient>
      <linearGradient id="park-bark">
        <stop stop-color="#c88e54"/><stop offset="1" stop-color="#905538"/>
      </linearGradient>
      <linearGradient id="park-walk-gravel" x1="0%" y1="100%" x2="0%" y2="0%">
        <stop stop-color="#f8dca6"/><stop offset="1" stop-color="#ffeac5"/>
      </linearGradient>
    </defs>
    <path d="${outline}" fill="none" stroke="#677b43" stroke-width="${glowStroke.toFixed(2)}" opacity=".12" transform="translate(2 3)"/>
    <path d="${outline}" fill="#5a7043" stroke="#677b43" stroke-width="${shadowStroke.toFixed(2)}" opacity=".26" transform="translate(2 3)"/>
    ${gardenPaths.shadows}
    ${gardenPaths.fills}
    <path d="${outline}" fill="#ffe4ae" stroke="#ffe8be" stroke-width="${sandStroke.toFixed(2)}"/>
    ${gardenPaths.stones}
    <path d="${outline}" fill="#985a37" stroke="#bf8156" stroke-width="${rimStroke.toFixed(2)}" opacity=".21" transform="translate(2.4 3.5)"/>
    ${planting(geometry, transform)}
    ${walkway(geometry.trail)}
    ${vergeFlowers(geometry, transform)}
    ${geometry.trees.map(tree => `<g data-tree='${JSON.stringify(tree)}'></g>`).join('')}
  </g>`;
}
