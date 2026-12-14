import { createTrafficClock, mountParkTraffic } from './park-traffic.js';
import { PARK_WORLD } from './park-window.js';

const LIGHTS = { sunrise: 6.5, day: 12, sunset: 18.5, night: 0 };
const WEATHER = {
  clear: [0, 0, 0], clouds: [.78, 0, 0], rain: [1, 1, 0], snow: [.6, 0, 1],
};
const SKIES = ['clear', 'clouds', 'rain', 'clouds', 'clear', 'clear', 'clouds', 'snow'];
const STORAGE = { light: 'zoofolio:park-light', weather: 'zoofolio:park-weather' };
const FRAME = 1000 / 24;
const fraction = n => n - Math.floor(n);
const clamp = n => Math.min(1, Math.max(0, n));
function smooth(n) {
  const x = clamp(n);
  return x * x * (3 - 2 * x);
}

export function weatherChoice(key, value) {
  return Object.hasOwn(key === 'light' ? LIGHTS : WEATHER, value) ? value : 'auto';
}

/** Park weather is decorative and local. No location, server clock or wallet data. */
export function parkSky(date, light = 'auto', weather = 'auto') {
  const hour = Object.hasOwn(LIGHTS, light) ? LIGHTS[light] :
    date.getHours() + date.getMinutes() / 60 + date.getSeconds() / 3600;
  const night = 1 - smooth((hour - 5) / 2.5) + smooth((hour - 17.5) / 2.5);
  const sunrise = smooth(1 - Math.abs(hour - 6.5) / 1.8);
  const sunset = smooth(1 - Math.abs(hour - 18.5) / 2);
  // Three-minute fronts overlap for twelve seconds. Snow is seasonal in Auto.
  const slot = date.getTime() / 180000;
  function forecast(index) {
    const kind = SKIES[(index % SKIES.length + SKIES.length) % SKIES.length];
    return kind === 'snow' && date.getMonth() > 1 && date.getMonth() < 11 ? 'clear' : kind;
  }
  const time = Math.floor(slot);
  const kind = Object.hasOwn(WEATHER, weather) ? weather : forecast(time);
  const old = Object.hasOwn(WEATHER, weather) ? kind : forecast(time - 1);
  const mix = smooth(fraction(slot) * 15);
  const [cloud, rain, snow] = WEATHER[kind].map((n, i) => n * mix + WEATHER[old][i] * (1 - mix));
  return { night, sunrise, sunset, cloud, rain, snow, weather: kind };
}

export function canvasSize(w, h) {
  const ratio = Math.min(1.25, Math.sqrt(480000 / (w * h)));
  return { width: Math.max(1, Math.floor(w * ratio)), height: Math.max(1, Math.floor(h * ratio)) };
}

function lightScene(ground, canvas, traffic, sky) {
  const { night, sunrise, sunset, cloud, snow, rain } = sky;
  const warmth = sunrise + sunset;
  const shade = .54 * night + .15 * cloud + .1 * warmth;
  ground.style.fill = `rgba(${Math.round(11 + 173 * warmth + 80 * snow)}, ${Math.round(29 + 55 * warmth + 72 * snow)}, ${Math.round(87 + 58 * snow)}, ${shade.toFixed(3)})`;
  traffic.style.setProperty('--park-lamps', Math.min(1, 1.4 * night + .65 * rain + .28 * snow).toFixed(2));
  canvas.dataset.weather = sky.weather;
}

// Blend light on the capped weather buffer. Full-resolution CSS gradients
// behind a transparent canvas can retain multiple screen-sized GPU surfaces.
function lightLayers(ctx, { night, sunrise, sunset, cloud, snow }) {
  const layers = [];
  const warmth = sunrise + sunset;
  if (cloud || snow || warmth) {
    const light = ctx.createLinearGradient(0, 0, .33, 1);
    // Interpolate each channel continuously as fronts cross at sunrise or dusk.
    const blend = (from, to, p) => Math.round(from + (to - from) * p);
    const tint = [blend(44, 223, snow), blend(79, 242, snow), blend(128, 255, snow)];
    const stop = (offset, color, alpha, mist) => {
      const rgb = color.map((n, i) => blend(tint[i], n, warmth));
      light.addColorStop(offset, `rgba(${rgb},${alpha * warmth + mist * (1 - .6 * warmth)})`);
    };
    stop(0, [255, 195, 104], .46, .22 * snow + .17 * cloud);
    stop(.48, [255, 132, 89], .11, .17 * snow + .11 * cloud);
    stop(1, [116, 57, 116], .28 * sunset, .12 * snow + .06 * cloud);
    layers.push(light);
  }
  if (night) {
    const shadow = ctx.createRadialGradient(.5, .49, 0, .5, .49, .63);
    shadow.addColorStop(0, `rgba(21,27,83,${.16 * night})`);
    shadow.addColorStop(1, `rgba(6,18,65,${.42 * night})`);
    layers.push(shadow);
  }
  return layers;
}

// Reuse the same irregular distribution at every frame. Large near flakes fall
// faster than distant ones and cross the screen on the same prevailing wind.
const seeds = Array.from({ length: 112 }, (_, i) => ({
  u: fraction((i + 1) * .754877666), v: fraction((i + 1) * .569840296),
  depth: fraction((i + 1) * .414213562), phase: i * 2.39996,
}));

// Keep fireflies anchored to the tree belts and scatter a second population
// across the outer groves. The road and the lawn stay clear.
const fireflies = seeds.slice(0, 34).map(({ u, v, phase }, i) => ({
  x: u * 400, y: (i % 2 ? 80 : 560) + v * 120, phase,
}));
for (const { u, v, phase } of seeds) {
  const x = PARK_WORLD.left + u * (PARK_WORLD.right - PARK_WORLD.left);
  const y = PARK_WORLD.top + v * (PARK_WORLD.bottom - PARK_WORLD.top);
  if ((x > 0 && x < 400 && y > 0 && y < 800) || (y > 540 && y < 850)) continue;
  fireflies.push({ x, y, phase });
}

function glow(ctx, x, y, radius, color) {
  const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
  gradient.addColorStop(0, color);
  gradient.addColorStop(1, 'transparent');
  ctx.fillStyle = gradient;
  ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
}

function drawWeather(ctx, w, h, seconds, sky, rect, layers) {
  ctx.clearRect(0, 0, w, h);
  if (layers.length) {
    ctx.save();
    ctx.scale(w, h);
    for (const layer of layers) {
      ctx.fillStyle = layer;
      ctx.fillRect(0, 0, 1, 1);
    }
    ctx.restore();
  }
  const { night, rain, snow, cloud } = sky;
  // Broad shadows and fireflies drift with the landscape. Precipitation is
  // closer to the lens, so a pinch never magnifies a drop to habitat size.
  const unit = w / (rect.right - rect.left);
  const size = Math.min(w, h);
  ctx.save();
  ctx.scale(1, .58);
  ctx.globalAlpha = (.075 + .16 * cloud) * (1 - night * .65);
  for (let i = 0; i < 5; i++) {
    const x = (fraction(i * .377 + seconds / (54 + i * 4) - rect.left / 1200) * 2 - .5) * w;
    const y = (.14 + .18 * i + .065 * Math.sin(seconds * .15 + i)) * h / .58;
    glow(ctx, x, y, size * (.44 + .16 * (i % 2)), '#142a49');
  }
  ctx.restore();

  if (rain > 0) {
    ctx.strokeStyle = '#dbf4ff';
    ctx.lineCap = 'round';
    const wind = .24 + .085 * Math.sin(seconds * .8);
    for (const { u, v, depth } of seeds) {
      const t = fraction(v + seconds * (.74 + depth * .62));
      const x = fraction(u - t * wind * h / w) * w;
      const y = t * h;
      const length = 5 + depth * 12;
      ctx.globalAlpha = rain * (.24 + depth * .35);
      ctx.lineWidth = .65 + depth * .55;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + length * wind, y - length);
      ctx.stroke();
    }
    for (let i = 0; i < 22; i++) {
      const { u, v, phase } = seeds[i];
      const p = fraction(seconds * 1.16 + phase);
      const r = 1 + p * 5;
      ctx.globalAlpha = rain * (1 - p) * .68;
      ctx.beginPath();
      ctx.ellipse(w * u, h * v, r, r * .42, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  if (snow > 0) {
    ctx.fillStyle = '#faffff';
    for (const { u, v, depth, phase } of seeds) {
      const x = fraction(u + (seconds * 13 + Math.sin(seconds * 1.1 + phase) * 14) / w) * w;
      const y = fraction(v + seconds * (24 + depth * 41) / h) * h;
      ctx.globalAlpha = snow * (.55 + depth * .43);
      ctx.beginPath();
      ctx.arc(x, y, .9 + depth * 1.9, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  if (night > 0 && rain + snow < 1) {
    for (const { x: u, y: v, phase } of fireflies) {
      if (u + 22 < rect.left || u - 22 > rect.right || v + 20 < rect.top || v - 20 > rect.bottom) continue;
      const x = (u + 6 * Math.sin(seconds * .7 + phase) - rect.left) * unit;
      const y = (v + 4 * Math.cos(seconds * .93 + phase) - rect.top) * unit;
      if (x < -16 || x > w + 16 || y < -16 || y > h + 16) continue;
      ctx.globalAlpha = night * (1 - rain - snow) * (.58 + .4 * Math.sin(seconds * 1.85 + phase));
      const r = Math.min(2.6, 1.25 * unit);
      glow(ctx, x, y, r * 6, '#ffd557');
      ctx.fillStyle = '#fffad0';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
}

export function mountParkWeather({ canvas, ground, street, light, weather, store, readTraffic, trafficStatus }) {
  const view = canvas.ownerDocument.defaultView;
  const motion = view.matchMedia('(prefers-reduced-motion: reduce)');
  const traffic = mountParkTraffic(street);
  const clock = createTrafficClock(readTraffic, trafficStatus);
  const ctx = canvas.getContext('2d');
  let frame, sky, layers, paused, last, request, sampledAt;
  let elapsed = 0;
  const choices = { light, weather };
  for (const [key, select] of Object.entries(choices)) {
    select.value = weatherChoice(key, store.getItem(STORAGE[key]));
    select.addEventListener('change', () => {
      try { store.setItem(STORAGE[key], select.value); } catch { /* Use the session choice. */ }
      sync();
    });
  }
  view.addEventListener('storage', event => {
    for (const [key, select] of Object.entries(choices)) {
      if (event.key === STORAGE[key] || event.key === null) select.value = weatherChoice(key, event.newValue);
    }
    sync();
  });

  function draw() {
    const { width, height, rect } = frame;
    traffic.draw(clock.seconds);
    if (ctx) drawWeather(ctx, width, height, elapsed, sky, rect, layers);
  }
  function sample() {
    clock.sample(traffic.visible && !paused && !motion.matches);
    const now = new Date();
    sampledAt = Math.floor(now.getTime() / 1000);
    const next = parkSky(now, light.value, weather.value);
    if (!sky || Object.keys(next).some(key => next[key] !== sky[key])) {
      sky = next;
      if (ctx) layers = lightLayers(ctx, sky);
      lightScene(ground, canvas, street, sky);
    }
  }
  function tick(now) {
    if (last == null) last = now;
    if (now - last >= FRAME) {
      const dt = now - last;
      const step = Math.min(dt - dt % FRAME, 150) / 1000;
      elapsed += step;
      clock.advance(step);
      last = now - (dt % FRAME);
      if (Math.floor(Date.now() / 1000) !== sampledAt) sample();
      draw();
    }
    request = view.requestAnimationFrame(tick);
  }
  function sync() {
    if ((!frame || paused || motion.matches) && request) {
      view.cancelAnimationFrame(request);
      request = last = null;
    }
    if (!frame) return;
    sample();
    draw();
    if (!paused && !motion.matches && !request) request = view.requestAnimationFrame(tick);
  }
  motion.addEventListener('change', sync);
  return {
    setView(bounds, viewport, freeze) {
      const resized = viewport?.width !== frame?.width || viewport?.height !== frame?.height;
      frame = bounds ? viewport : null;
      paused = freeze;
      traffic.setView(bounds);
      if (frame) {
        if (resized) {
          const { width, height } = canvasSize(frame.width, frame.height);
          if (canvas.width !== width) canvas.width = width;
          if (canvas.height !== height) canvas.height = height;
          ctx?.setTransform(width / frame.width, 0, 0, height / frame.height, 0, 0);
        }
        ground.setAttribute('x', bounds.left);
        ground.setAttribute('y', bounds.top);
        ground.setAttribute('width', bounds.right - bounds.left);
        ground.setAttribute('height', bounds.bottom - bounds.top);
        // The animation loop already has the latest bounds. Avoid drawing
        // a second weather frame on every pointermove during a pinch or drag.
        if (request && !paused && !resized && !motion.matches) return;
      } else {
        if (canvas.width || canvas.height) canvas.width = canvas.height = 0;
        ground.setAttribute('width', 0);
      }
      sync();
    },
  };
}
