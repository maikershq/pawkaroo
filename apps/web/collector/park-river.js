import { PARK_TILE } from './park-map-geometry.js';
import { PARK_WORLD } from './park-window.js';

// Interior of the baked 400 × 800 river, inset from the stones and banks.
// The notch at x≈210 follows the evergreen that covers the near bank.
const CHANNEL = 'M0 704L30 708L60 713L90 720L120 727L150 733L180 737L210 739L250 741L280 740L320 739L360 738L400 738'
  + 'L400 758L370 758L358 755L355 749L352 749L348 754L330 756L310 756L301 754L300 750L296 750L293 754'
  + 'L250 754L230 749L223 752L218 753L214 744L211 739L208 742L195 742L184 746L160 748L140 745L110 740L80 733L50 727L20 723L0 720Z';

// Each glint follows the local current. Coordinates and drift are map units.
const GLINTS = [
  [-5, 710, 24, 3.8, 15, 7.8, -1.8],
  [10, 718, 27, 5.3, 18, 8.9, -6.2],
  [44, 715, 27, 6.1, 15, 8.0, -2.5],
  [69, 728, 25, 6.6, 18, 8.4, -5.8],
  [92, 726, 28, 6.2, 17, 7.1, -3.4],
  [111, 738, 27, 6.2, 13, 9.3, -6.7],
  [136, 735, 28, 4.7, 17, 8.5, -2.4],
  [158, 741, 17, 2.2, 12, 6.8, -4.5],
  [219, 743, 28, .8, 17, 9.1, -4.9],
  [228, 749, 27, .7, 12, 7.0, -1.4],
  [253, 745, 32, -.1, 17, 8.7, -5.5],
  [282, 748, 32, -.6, 16, 9.4, -2.9],
  [297, 741, 28, -1, 17, 7.4, -5.2],
  [324, 746, 29, -.5, 19, 8.3, -2.6],
  [352, 747, 29, .1, 18, 9.6, -6.1],
  [367, 742, 25, -.1, 15, 7.9, -3.8],
];

function glintPaths(points) {
  return points.map(([x, y, dx, dy, length, seconds, delay]) => {
    const angle = Math.atan2(dy, dx) * 180 / Math.PI;
    return `<g transform="translate(${x} ${y})">
      <g class="park-river__current" style="--current-x:${dx}px;--current-y:${dy}px;--current-time:${seconds}s;--current-delay:${delay}s">
        <g transform="rotate(${angle.toFixed(2)})">
          <path d="M0 0 Q${length * .5} -1.45 ${length} 0"/>
          <path class="park-river__echo" d="M${length * .25} 2.45 Q${length * .48} 1.75 ${length * .73} 2.35"/>
        </g>
      </g>
    </g>`;
  }).join('');
}

export function parkRiverSvg() {
  return `<g class="park-river" aria-hidden="true" pointer-events="none">
    <defs><clipPath id="park-river-channel"><path d="${CHANNEL}"/></clipPath></defs>
    <g clip-path="url(#park-river-channel)" fill="none" stroke="#d7f0ee" stroke-width="1.08" stroke-linecap="round">
      ${glintPaths(GLINTS)}
    </g>
  </g>`;
}

// Project the extended river spline from park_map.py, sampling the local
// tangent for each glint. The central, tree-occluded reach uses its own mask.
function riverPoint(t) {
  const y = .66 * t - 34.2 + 1.18 * Math.sin((t - 3.1) * .31) - .66 * Math.cos(t * .18);
  const [u, v] = PARK_TILE.xStep.map((step, i) => step * t / 5 + PARK_TILE.yStep[i] * y / 5.25);
  return [200 + u, 405 + v];
}

export const riverGlints = [];
for (let t = -36; t < 72; t += 1.55) {
  const [x, y] = riverPoint(t);
  const [end, bottom] = riverPoint(t + .86);
  if (end < PARK_WORLD.left || x > PARK_WORLD.right || (end + 14 > 0 && x < 400)) continue;
  const point = [x, y + 2.5 * Math.sin(t * 3), end - x, bottom - y, 13, 8 + Math.cos(t), -4 + 3 * Math.sin(t)];
  riverGlints.push({ x, y, point });
}

export function outerGlintSvg(glint) {
  return `<g class="park-river park-river--outer" fill="none" stroke="#d7f0ee" stroke-width="1.08" stroke-linecap="round">
    ${glintPaths([glint.point])}
  </g>`;
}
