import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { PIXEL_SCALES, createPacer } from '../habitat/pacer.js';

// The habitat draws at most 60 frames a second and lowers its resolution when
// frames are dropped. These tests drive the pacer with the callback times a
// panel of a given refresh rate produces, so the device-specific cases (the
// Seeker panel runs at 90 Hz) are checked without a device.

/**
 * Feeds `seconds` of animation-frame callbacks from a `hz` panel. A drawn frame
 * holds the panel for `drawVsyncs` refreshes, which is how a GPU that cannot
 * keep up shows itself to requestAnimationFrame.
 */
function run(pacer, { hz, seconds, drawVsyncs = 1, jitter = 0, start = 1000 }) {
  const period = 1000 / hz;
  let seed = 7;
  const noise = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed / 2147483647 - 0.5) * 2 * jitter;
  };
  let draws = 0;
  let vsync = 0;
  const total = Math.round(seconds * hz);
  while (vsync < total) {
    const drawn = pacer.due(start + vsync * period + noise());
    draws += drawn ? 1 : 0;
    vsync += drawn ? drawVsyncs : 1;
  }
  return { draws, end: start + vsync * period };
}

test('keeps full resolution on a healthy 60, 90 and 120 Hz panel', () => {
  for (const [hz, cadence] of [[60, 16.7], [90, 22.2], [120, 16.7]]) {
    const pacer = createPacer();
    run(pacer, { hz, seconds: 8 });
    const readout = pacer.readout();
    assert.equal(readout.pixelScale, PIXEL_SCALES[0], `${hz} Hz dropped resolution with nothing dropped`);
    assert.ok(Math.abs(readout.medianFrameMs - cadence) < 0.2, `${hz} Hz median ${readout.medianFrameMs}`);
  }
});

test('draws at most 60 frames a second whatever the panel', () => {
  assert.equal(run(createPacer(), { hz: 120, seconds: 1 }).draws, 60);
  assert.equal(run(createPacer(), { hz: 90, seconds: 1 }).draws, 45);
  assert.equal(run(createPacer(), { hz: 60, seconds: 1 }).draws, 60);
});

test('reads the panel period from the frames it skips', () => {
  const pacer = createPacer();
  run(pacer, { hz: 90, seconds: 4 });
  const { vsyncMs, budgetMs } = pacer.readout();
  assert.ok(Math.abs(vsyncMs - 11.1) < 0.1, `vsync ${vsyncMs}`);
  assert.ok(Math.abs(budgetMs - 22.2) < 0.1, `budget ${budgetMs}`);
});

test('steps resolution down one level per slow window when frames are dropped', () => {
  for (const hz of [60, 90, 120]) {
    const pacer = createPacer();
    let { end } = run(pacer, { hz, seconds: 2, drawVsyncs: 3 });
    const first = pacer.scale;
    ({ end } = run(pacer, { hz, seconds: 5, drawVsyncs: 3, start: end }));
    run(pacer, { hz, seconds: 10, drawVsyncs: 3, start: end });
    assert.ok(first <= 1, `${hz} Hz stepped ${first} levels in one window`);
    assert.equal(pacer.scale, PIXEL_SCALES.length - 1, `${hz} Hz never reached the lowest scale`);
  }
});

test('keeps the learned panel period when the GPU falls behind later', () => {
  for (const hz of [90, 120]) {
    const pacer = createPacer();
    const { end } = run(pacer, { hz, seconds: 6 });
    assert.equal(pacer.scale, 0);
    run(pacer, { hz, seconds: 6, drawVsyncs: 3, start: end });
    assert.ok(pacer.scale > 0, `${hz} Hz kept full resolution while dropping frames`);
    assert.ok(Math.abs(pacer.readout().vsyncMs - 1000 / hz) < 0.1);
  }
});

test('does not treat its own 45 fps cadence on a 90 Hz panel as slow', () => {
  const pacer = createPacer();
  run(pacer, { hz: 90, seconds: 8, drawVsyncs: 2 });
  assert.equal(pacer.scale, 0);
});

test('tolerates timestamp jitter', () => {
  for (const hz of [60, 90, 120]) {
    const pacer = createPacer();
    run(pacer, { hz, seconds: 8, jitter: 0.4 });
    assert.equal(pacer.scale, 0, `${hz} Hz with jitter`);
  }
});

test('a pause neither counts as a slow frame nor as the panel period', () => {
  const pacer = createPacer();
  const { end } = run(pacer, { hz: 90, seconds: 1.9 });
  pacer.reset();
  run(pacer, { hz: 90, seconds: 4, start: end + 5000 });
  assert.equal(pacer.scale, 0);
  assert.ok(Math.abs(pacer.readout().vsyncMs - 11.1) < 0.1);
});
