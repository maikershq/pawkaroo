import { PARK_TILE } from './park-map-geometry.js';
import { PARK_WORLD } from './park-window.js';

// Amplify deviations from the network's own recent pace. A fixed slot-time
// target would pin cars to one speed as the network changes over time.
const validDuration = value => Number.isFinite(value) && value > 0;
export function trafficSpeed(slotMs, baselineSlotMs) {
  if (!validDuration(slotMs) || !validDuration(baselineSlotMs)) return 1;
  return Math.min(1.55, Math.max(.55, 1 + 10 * (baselineSlotMs / slotMs - 1)));
}

export function createTrafficClock(readSample, status, now = Date.now) {
  let seconds = 0, speed = 1, target = 1;
  let latest, pending = false;
  let requestedAt = -Infinity;
  function apply() {
    if (latest && (now() - latest.sampledAt >= 150_000 || latest.sampledAt > now() + 15_000)) latest = null;
    target = trafficSpeed(latest?.slotMs, latest?.baselineSlotMs);
    if (status) {
      const label = latest ? `${Math.round(latest.slotMs)} ms/slot · ${target.toFixed(2)}×` : 'Standard speed';
      if (status.textContent !== label) status.textContent = label;
    }
  }
  return {
    get seconds() { return seconds; },
    advance(dt) {
      // Integrating a smoothed multiplier keeps every car in its lane and
      // preserves its position when a faster or slower reading arrives.
      speed += (target - speed) * (1 - Math.exp(-dt / 1.6));
      seconds += dt * speed;
    },
    async sample(visible) {
      apply();
      const time = now();
      if (!visible || !readSample || pending ||
          (time >= requestedAt && time - requestedAt < 60_000)) return;
      requestedAt = time;
      pending = true;
      try {
        const data = await readSample();
        if (Number.isSafeInteger(data?.slot) && data.slot > 0 &&
            validDuration(data.slotMs) && validDuration(data.baselineSlotMs) &&
            Number.isSafeInteger(data.sampledAt) && data.sampledAt <= now() + 15_000 &&
            now() - data.sampledAt < 150_000 && (!latest || data.slot > latest.slot)) latest = data;
      } catch {
        // Brief outages keep the last good reading until it expires.
      } finally {
        pending = false;
        apply();
      }
    },
  };
}

// Project the same road spline and lane offsets as scripts/blender/park_map.py.
// Its tangent is shallow but changes across the map, so horizontal tweening drifts.
const [xx, xy] = PARK_TILE.xStep.map(value => value / 5);
const [yx, yy] = PARK_TILE.yStep.map(value => value / 5.25);
const road = x => .65 * x - 26.05 + .58 * Math.sin((x - 13) * .24);
const span = PARK_WORLD.right - PARK_WORLD.left;
const lanes = [-1, 1].map(direction => Array.from({ length: span + 1 }, (_, index) => {
  const u = PARK_WORLD.left + index;
  let x = 14 + (u - 190) / 23;
  for (let i = 0; i < 4; i++) {
    const slope = .65 + .1392 * Math.cos((x - 13) * .24);
    x -= (200 + xx * x + yx * (road(x) - direction * .65) - u) / (xx + yx * slope);
  }
  return 405 + xy * x + yy * (road(x) - direction * .65);
}));

export function roadPoint(x, direction) {
  const u = Math.max(0, Math.min(span, x - PARK_WORLD.left));
  const lane = lanes[direction === 1 ? 1 : 0];
  const i = Math.min(span - 1, Math.floor(u));
  const slope = lane[i + 1] - lane[i];
  return { y: lane[i] + (u - i) * slope, angle: Math.atan(slope) * 180 / Math.PI };
}

const fleet = {
  pickup: [12.67, -1.5], shuttle: [14.85, -1.4], coupe: [11.76, -.7], wagon: [12.63, -1.2],
};
const streams = [
  { direction: -1, speed: 21, phase: 336, spacing: 238, models: ['wagon', 'shuttle'] },
  { direction: 1, speed: 24, phase: 49, spacing: 221, models: ['pickup', 'coupe'] },
];

function roadVisible(bounds) {
  // Both lanes slope down toward the east. Include the verge and headlights.
  return bounds && bounds.bottom >= roadPoint(bounds.left, -1).y - 28 &&
    bounds.top <= roadPoint(bounds.right, 1).y + 18;
}

export function trafficFrame(seconds, bounds) {
  const cars = [];
  if (!roadVisible(bounds)) return cars;
  for (const { direction, speed, phase, spacing, models } of streams) {
    const start = phase + direction * speed * seconds;
    const first = Math.ceil((bounds.left - 40 - start) / spacing);
    for (let i = first; start + i * spacing <= bounds.right + 40; i++) {
      const x = start + i * spacing;
      const { y, angle } = roadPoint(x, direction);
      if (y < bounds.top - 18 || y > bounds.bottom + 20) continue;
      cars.push({ key: `${direction}/${i}`, model: models[Math.abs(i % 2)], direction, x, y, angle });
    }
  }
  return cars;
}

const lamps = [[80, 633], [166, 637], [300, 641], [380, 648]];
// Cut out foreground tree crowns so passing vehicles disappear behind branches.
const treeLine = 'M-800 500H1200V830H400V675L392 672L387 674L379 680L371 675L365 676L359 683L354 706H344L336 674L329 704H70L61 657L55 670L42 668L35 651L27 671H14L11 656L6 650H0V830H-800Z';
const definitions = `<defs>
  <radialGradient id="park-lamp"><stop stop-color="#fff5aa" stop-opacity=".94"/><stop offset=".37" stop-color="#ffc04f" stop-opacity=".55"/><stop offset="1" stop-color="#ffac59" stop-opacity="0"/></radialGradient>
  <linearGradient id="park-beam"><stop stop-color="#fff6ad" stop-opacity=".85"/><stop offset="1" stop-color="#fff7c0" stop-opacity="0"/></linearGradient>
</defs>`;

function vehicle(model) {
  const [nose, light] = fleet[model];
  return `<g class="park-vehicle" data-model="${model}">
    <ellipse cx="1" cy="2.4" rx="${nose + 1.4}" ry="4.3" fill="#172032" opacity=".23"/>
    <ellipse cy="2.1" rx="${nose}" ry="3.1" fill="#13192d" opacity=".38"/>
    <path class="park-beacon" d="M${nose - 1} -5L${nose + 20} -8V5L${nose - 1} 1Z" fill="url(#park-beam)"/>
    <image href="collector/traffic/${model}.webp" x="-20" y="-15" width="40" height="24"/>
    <g class="park-beacon">
      <circle cx="${nose}" cy="${light}" r="3.3" fill="url(#park-lamp)"/>
      <circle cx="${nose}" cy="${light}" r=".86" fill="#ffffcd"/>
      <circle cx="${nose}" cy="${light - 5.3}" r=".76" fill="#ffffcd"/>
      <circle cx="${-nose}" cy="${light}" r=".86" fill="#ff543d"/>
    </g></g>`;
}

function street() {
  const lights = lamps.map(([x, y]) => `<g transform="translate(${x} ${y})">
    <ellipse cy="12" rx="14" ry="7" fill="url(#park-lamp)"/>
    <circle r="8" fill="url(#park-lamp)"/><circle r="1.55" fill="#fff5ba"/>
  </g>`).join('');
  return definitions + `<defs><clipPath id="park-street-window"><path d="${treeLine}"/></clipPath></defs>
    <g class="park-beacon">${lights}</g>
    <g class="park-lanes" clip-path="url(#park-street-window)"></g>`;
}

export function mountParkTraffic(layer) {
  let bounds;
  let lanesLayer;
  const mounted = new Map();
  return {
    get visible() { return Boolean(lanesLayer); },
    setView(next) {
      bounds = next;
      const visible = Boolean(roadVisible(bounds));
      if (visible === Boolean(lanesLayer)) return;
      mounted.clear();
      layer.innerHTML = visible ? street() : '';
      lanesLayer = layer.querySelector('.park-lanes');
    },
    draw(seconds) {
      if (!lanesLayer) return;
      const keep = new Set();
      for (const car of trafficFrame(seconds, bounds)) {
        let node = mounted.get(car.key);
        if (!node) {
          lanesLayer.insertAdjacentHTML('beforeend', vehicle(car.model));
          node = lanesLayer.lastElementChild;
          mounted.set(car.key, node);
        }
        keep.add(car.key);
        node.setAttribute('transform', `translate(${car.x.toFixed(2)} ${car.y.toFixed(2)}) rotate(${car.angle.toFixed(2)}) scale(${car.direction} 1)`);
      }
      for (const [key, node] of mounted) {
        if (keep.has(key)) continue;
        node.remove();
        mounted.delete(key);
      }
    },
  };
}
