import { outerGlintSvg, parkRiverSvg, riverGlints } from './park-river.js';

// Coordinates follow flower beds on the north and south margins of the baked lawn.
const BUTTERFLIES = [
  { x: 329, y: 189, hue: '#f99b47', tips: '#fff2a1', time: 8.6, phase: -3.1, direction: -1 },
  { x: 48, y: 611, hue: '#f690ad', tips: '#fff2da', time: 7.6, phase: -1.7, direction: 1 },
  { x: 314, y: 623, hue: '#78dcca', tips: '#e1ffcf', time: 9.1, phase: -5.3, direction: -1 },
];

function butterfly({ x, y, hue, tips, time, phase, direction }) {
  return `<g transform="translate(${x} ${y}) scale(${direction} 1)">
    <g class="park-butterfly" style="--flight-time:${time}s;--flight-delay:${phase}s">
      <g class="park-butterfly-wings" stroke="#674e45" stroke-width=".55" stroke-linejoin="round">
        <path fill="${hue}" d="M0 0C-2-5-6-4-4.9-1.6Q-4.2 .1-2.9 .7C-4.3 2.2-1.6 3.4 0 .4C1.7 3.4 4.2 2.1 3 .6Q5.3-.5 5.2-2.7C4.8-4.7 1.5-3.8 0 0Z"/>
        <path fill="${tips}" stroke="none" d="M-4.6-2.8q1.5-.4 2.3 1.2-1.9-.2-2.3-1.2m9 .1q-1.5-.4-2.2 1.2 1.6-.2 2.2-1.2"/>
      </g>
      <path d="M.2-1.2 0 1.4" stroke="#624739" stroke-linecap="round" stroke-width=".85"/>
    </g>
  </g>`;
}

function visibleScenery(bounds) {
  const visible = new Set();
  if (!bounds) return visible;
  if (bounds.left < 400 && bounds.right > 0 && bounds.top < 758 && bounds.bottom > 704) visible.add('channel');
  for (const glint of riverGlints) {
    if (glint.x + 48 > bounds.left && glint.x < bounds.right &&
        glint.y + 16 > bounds.top && glint.y - 16 < bounds.bottom) visible.add(glint);
  }
  for (const visitor of BUTTERFLIES) {
    if (visitor.x + 26 > bounds.left && visitor.x - 26 < bounds.right &&
        visitor.y + 12 > bounds.top && visitor.y - 12 < bounds.bottom) visible.add(visitor);
  }
  return visible;
}

export function mountParkAmbient(home, layer) {
  const page = home.ownerDocument;
  const preference = page.defaultView.matchMedia('(prefers-reduced-motion: reduce)');
  let moving = false;
  const mounted = new Map();
  function sync() {
    const state = moving && !preference.matches ? 'active' : 'paused';
    if (home.dataset.ambient !== state) home.dataset.ambient = state;
  }
  function add(key, svg) {
    layer.insertAdjacentHTML('beforeend', svg);
    mounted.set(key, layer.lastElementChild);
  }
  preference.addEventListener('change', sync);
  sync();
  return {
    setView(bounds, paused) {
      moving = Boolean(bounds) && !paused;
      sync();
      const visible = visibleScenery(bounds);
      // Retain running CSS animations as the viewport crosses tile boundaries.
      for (const item of visible) {
        if (mounted.has(item)) continue;
        if (item === 'channel') add(item, parkRiverSvg());
        else add(item, item.point ? outerGlintSvg(item) : butterfly(item));
      }
      for (const [key, node] of mounted) {
        if (visible.has(key)) continue;
        node.remove();
        mounted.delete(key);
      }
    },
  };
}
