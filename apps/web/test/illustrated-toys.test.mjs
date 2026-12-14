import { strict as assert } from 'node:assert';
import { test } from 'node:test';

import { drawPlayToy } from '../collector/illustrated-toys.js';

function frame(kind, props = {}) {
  const calls = [];
  let depth = 0;
  const ctx = {
    save() { depth++; },
    restore() { assert.ok(depth > 0); depth--; },
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
  };
  for (const name of ['translate', 'scale', 'rotate', 'ellipse', 'arc', 'moveTo', 'lineTo',
    'beginPath', 'closePath', 'fill', 'stroke']) {
    ctx[name] = (...args) => {
      assert.ok(depth > 0, 'all transforms stay inside save/restore');
      assert.ok(args.every(Number.isFinite), name);
      calls.push([name, ...args]);
    };
  }
  drawPlayToy(ctx, { kind, x: 80, y: 50, radius: 10, ...props });
  assert.equal(depth, 0, 'toy leaves no state on the camera stack');
  return calls;
}

test('all eight toys draw distinct, repeatable silhouettes at phone and tablet sizes', () => {
  const kinds = ['ball', 'butterfly', 'top', 'disc', 'ring', 'bubble', 'boat', 'duck'];
  for (const radius of [10, 30]) {
    const drawings = kinds.map(kind => {
      const calls = frame(kind, { radius });
      assert.deepEqual(calls, frame(kind, { radius }));
      const body = calls.slice(calls.findIndex(([name]) => name === 'translate'));
      assert.deepEqual(body[0], ['translate', 80, 50]);
      assert.ok(body.some(([name]) => name === 'fill' || name === 'stroke'));
      return JSON.stringify(body);
    });
    assert.equal(new Set(drawings).size, kinds.length);
  }
});

test('lift moves the toy once and leaves the shadow or ripple on its surface', () => {
  for (const water of [false, true]) {
    const calls = frame(water ? 'duck' : 'ball', { water, lift: 23, y: 27 });
    const surface = calls.find(([name]) => name === 'ellipse');
    assert.deepEqual(surface.slice(1, 3), [80, water ? 50 : 60]);
    assert.deepEqual(calls.find(([name]) => name === 'translate'), ['translate', 80, 27]);
  }
});

test('spin changes the pattern, flap changes wing spread and bubbles drift', () => {
  for (const kind of ['ball', 'disc', 'ring', 'top']) {
    assert.notDeepEqual(frame(kind), frame(kind, { spin: .7 }), kind);
  }
  assert.notDeepEqual(frame('butterfly', { flap: -1 }), frame('butterfly', { flap: 1 }));
  assert.notDeepEqual(frame('bubble'), frame('bubble', { time: .4 }));
});
