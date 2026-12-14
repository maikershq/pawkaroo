import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { WEATHER_LOOK, weatherLook, weatherUniform } from '../weather-look.js';
import { WEATHERS } from '../../web/vendor/core/habitat.js';

// The five weathers the core can produce must each have a look, and the look has to
// stay mild: it is applied to a painted plate, not to a photograph.

const SHADER = await readFile(new URL('../plate-shaders.js', import.meta.url), 'utf8');
const PET = await readFile(new URL('../live-pet.js', import.meta.url), 'utf8');

test('every weather the core can name has a look, and nothing else does', () => {
  assert.deepEqual(Object.keys(WEATHER_LOOK).sort(), [...WEATHERS].sort(), 'one look per weather');
});

test('the grade rises from a clear day to a storm, and never becomes a filter', () => {
  const order = ['clear', 'breeze', 'overcast', 'rain', 'storm'];
  const grades = order.map((weather) => weatherLook(weather).grade);
  assert.deepEqual([...grades].sort((a, b) => a - b), grades, 'monotonic');
  for (const weather of order) {
    const look = weatherLook(weather);
    assert.ok(look.grade >= 0 && look.grade <= 0.4, `${weather} grade stays mild`);
    assert.ok(look.streaks >= 0 && look.streaks <= 1, `${weather} streaks stay in range`);
    assert.equal(look.tint.length, 3, `${weather} tints three channels`);
    for (const channel of look.tint) assert.ok(channel > 0.7 && channel < 1.2, `${weather} tint stays near white`);
  }
  assert.ok(weatherLook('storm').streaks > weatherLook('rain').streaks, 'a storm rains harder than rain');
});

test('an unknown or missing weather is a clear day, not a guess', () => {
  assert.deepEqual(weatherLook('hurricane'), WEATHER_LOOK.clear);
  assert.deepEqual(weatherLook(undefined), WEATHER_LOOK.clear);
  assert.deepEqual(weatherLook(null), WEATHER_LOOK.clear);
});

test('the uniform is the four floats the shader declares', () => {
  const uniform = weatherUniform('storm');
  assert.equal(uniform.length, 4);
  assert.deepEqual(uniform.slice(0, 3), [...WEATHER_LOOK.storm.tint]);
  assert.equal(uniform[3], WEATHER_LOOK.storm.grade);
  assert.match(SHADER, /uniform vec4 uWeather;/, 'the plate shader takes the look');
  assert.match(SHADER, /uWeather\.w/, 'and applies its grade');
  assert.match(PET, /uWeather/, 'the renderer sets it');
  assert.match(PET, /weatherUniform\(/, 'from the weather the habitat carries');
});
