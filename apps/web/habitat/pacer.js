// Frame pacing for the habitat, kept apart from WebGL so tests can drive it.
//
// Two jobs: draw at most 60 frames a second, and lower the render resolution
// when the GPU drops frames. The second needs care because the first shapes the
// intervals it measures: on the Seeker's 90 Hz panel the 60 fps cap lands on
// every second refresh, so a healthy frame arrives every 22.2 ms. Judging that
// against a fixed 20 ms limit read an idle GPU as a slow one and halved the
// resolution for nothing. The pacer learns the panel period from the callbacks
// it skips and only steps down when frames arrive later than that cadence.

/** Render-target size as a fraction of CSS pixels; the pacer steps down. */
export const PIXEL_SCALES = [0.8, 0.62, 0.5];
export const FRAME_MS = 1000 / 60;
const CAP_MS = FRAME_MS - 2;
/** Drawn frames per judgement, about two seconds. */
const WINDOW = 120;
/** Longer gaps are pauses (background, throttled pane), not frames. */
const PAUSE_MS = 200;
/**
 * Limit while the panel period is unknown (no callback was ever skipped: a
 * 60 Hz panel, or a GPU behind from the first frame). The cap's slowest healthy
 * cadence on a common panel is 22.2 ms (90 Hz); a dropped frame on 60, 90 or
 * 120 Hz arrives at 25 ms or later.
 */
const UNKNOWN_LIMIT_MS = 24;

const median = (values) => [...values].sort((a, b) => a - b)[values.length >> 1];

export function createPacer() {
  const s = { prev: null, last: null, samples: [], gaps: [], median: null, vsync: null, budget: null, scale: 0 };

  const judge = () => {
    // The period is kept once learned: a GPU that falls behind stops producing
    // the skipped callbacks it is read from.
    if (s.gaps.length) {
      s.vsync = median(s.gaps);
      s.budget = s.vsync * Math.ceil(CAP_MS / s.vsync);
    }
    s.median = median(s.samples);
    s.samples = [];
    s.gaps = [];
    // Intervals come in whole panel periods, so half a period over the budget
    // means most frames missed their refresh.
    const limit = s.vsync === null ? UNKNOWN_LIMIT_MS : s.budget + s.vsync / 2;
    if (s.median > limit && s.scale < PIXEL_SCALES.length - 1) s.scale += 1;
  };

  return {
    /** Called on every animation frame; true when this one should be drawn. */
    due(now) {
      const gap = s.prev === null ? Infinity : now - s.prev;
      s.prev = now;
      const interval = s.last === null ? Infinity : now - s.last;
      if (interval < CAP_MS) {
        if (gap > 1) s.gaps.push(gap);
        return false;
      }
      s.last = now;
      if (interval < PAUSE_MS) s.samples.push(interval);
      if (s.samples.length >= WINDOW) judge();
      return true;
    },
    /** Forget timing across a pause (hidden tab, stage off screen). */
    reset() {
      s.prev = null;
      s.last = null;
      s.samples = [];
      s.gaps = [];
    },
    get scale() {
      return s.scale;
    },
    get pixelScale() {
      return PIXEL_SCALES[s.scale];
    },
    readout() {
      const round = (value) => (value === null ? null : Number(value.toFixed(2)));
      return { pixelScale: PIXEL_SCALES[s.scale], medianFrameMs: round(s.median), vsyncMs: round(s.vsync), budgetMs: round(s.budget) };
    },
  };
}
