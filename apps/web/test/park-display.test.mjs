import test from 'node:test';
import assert from 'node:assert/strict';
import { setParkDisplay } from '../collector/park-display.js';

function withWindow(window, run) {
  const prior = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { value: window, configurable: true, writable: true });
  try {
    run();
  } finally {
    if (prior) Object.defineProperty(globalThis, 'window', prior);
    else delete globalThis.window;
  }
}

test('native display changes only between Connect and Home', () => {
  const modes = [];
  withWindow({ zoofolioParkDisplay: { postMessage: mode => modes.push(mode) } }, () => {
    assert.equal(setParkDisplay('connect'), true);
    assert.equal(setParkDisplay('home'), true);
    assert.equal(setParkDisplay('unknown'), false);
  });
  assert.deepEqual(modes, ['immersive', 'normal']);
});

test('browser and failed channel fall back without a fullscreen prompt', () => {
  withWindow({}, () => assert.equal(setParkDisplay('connect'), false));
  withWindow({ zoofolioParkDisplay: { postMessage() { throw new Error('unavailable'); } } }, () => {
    assert.equal(setParkDisplay('connect'), false);
  });
});
