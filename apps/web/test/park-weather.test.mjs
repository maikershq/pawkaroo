import test from 'node:test';
import assert from 'node:assert/strict';
import { mountParkWeather, parkSky, weatherChoice, canvasSize } from '../collector/park-weather.js';

const clock = (hour, minute = 0, second = 0) => new Date(2026, 11, 12, hour, minute, second);

test('automatic park lighting follows the local clock through dawn, daylight, sunset and night', () => {
  assert.equal(parkSky(clock(0)).night, 1);
  assert.equal(parkSky(clock(6, 30)).sunrise, 1);
  assert.equal(parkSky(clock(12)).night, 0);
  assert.equal(parkSky(clock(18, 30)).sunset, 1);
  assert.equal(parkSky(clock(23, 59)).night, 1);
  for (let i = 0; i < 1440; i++) {
    const a = parkSky(clock(0, i));
    const b = parkSky(clock(0, i + 1));
    for (const key of ['night', 'sunrise', 'sunset']) {
      assert.ok(a[key] >= 0 && a[key] <= 1);
      assert.ok(Math.abs(a[key] - b[key]) < .02);
    }
  }
});

test('weather changes gradually offline and selections override local conditions', () => {
  const states = new Set();
  for (let i = 0; i <= 3600; i++) {
    const now = parkSky(clock(12, 0, i));
    const next = parkSky(clock(12, 0, i + 1));
    states.add(now.weather);
    for (const key of ['cloud', 'rain', 'snow']) {
      assert.ok(now[key] >= 0 && now[key] <= 1);
      assert.ok(Math.abs(now[key] - next[key]) < .16);
    }
  }
  assert.deepEqual(states, new Set(['clear', 'clouds', 'rain', 'snow']));
  assert.equal(parkSky(clock(12), 'night', 'rain').night, 1);
  assert.equal(parkSky(clock(12), 'night', 'rain').rain, 1);
  assert.equal(parkSky(clock(1), 'day', 'snow').snow, 1);
  assert.equal(parkSky(clock(1), 'day', 'snow').night, 0);
  assert.equal(parkSky(clock(1), 'sunset', 'clear').cloud, 0);
  assert.equal(weatherChoice('weather', '__proto__'), 'auto');
  assert.equal(weatherChoice('light', 'clear'), 'auto');
});

test('precipitation storage stays bounded independently of zoom and display density', () => {
  for (const [w, h] of [[393, 873], [1200, 2670], [3440, 1440]]) {
    const { width, height } = canvasSize(w, h);
    assert.ok(width * height <= 480000);
    assert.ok(Math.abs(width / height - w / h) < .01);
  }
});

test('panning coalesces weather draws, honors pause and releases the surface off Home', () => {
  const view = new EventTarget();
  const motion = new EventTarget();
  let draws = 0, transforms = 0, tick = null;
  view.matchMedia = () => motion;
  view.requestAnimationFrame = callback => { tick = callback; return 1; };
  view.cancelAnimationFrame = () => { tick = null; };
  const ctx = {
    setTransform() { transforms++; }, clearRect() { draws++; },
    save() {}, restore() {}, scale() {}, fillRect() {},
    createRadialGradient: () => ({ addColorStop() {} }),
  };
  const canvas = { ownerDocument: { defaultView: view }, getContext: () => ctx, style: {}, dataset: {} };
  const control = mountParkWeather({
    canvas, ground: { setAttribute() {}, style: {} }, street: { style: { setProperty() {} } },
    light: new EventTarget(), weather: new EventTarget(),
    store: { getItem: key => key.endsWith('light') ? 'day' : 'clear' },
  });
  const rect = { left: 0, right: 200, top: 0, bottom: 400 };
  const frame = { width: 200, height: 400, rect };
  control.setView(rect, frame, false);
  for (let i = 0; i < 12; i++) control.setView({ ...rect, left: i }, frame, false);
  assert.equal(draws, 1);
  tick(0);
  tick(45);
  assert.equal(draws, 2);
  control.setView(rect, { ...frame, width: 200.1 }, false);
  assert.equal(transforms, 2);
  control.setView(rect, frame, true);
  assert.equal(tick, null);
  control.setView(null);
  assert.equal(canvas.width * canvas.height, 0);
});
