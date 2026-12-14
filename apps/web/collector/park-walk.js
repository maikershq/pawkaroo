import { PARK_TILE } from './park-map-geometry.js';
import { SWIM_BIOMES } from './character-habitat.js';
import { pocketHabitat } from './pocket-habitat.js';

// Unit-disc control points leave space for the seeded variation. The full
// Bézier remains in the convex area, including between sampled positions.
const LANE = [[-.88, .18], [-.46, -.69], [.2, -.47], [.88, .15]];
const { xStep, yStep } = PARK_TILE;
const VERTICAL = Math.sqrt((xStep[0] / 5) ** 2 + (yStep[0] / 5.25) ** 2
  - (xStep[1] / 5) ** 2 - (yStep[1] / 5.25) ** 2);

const LAND_STEP_MIN = 5;

function seededRandom(key) {
  let state = 2166136261;
  for (let i = 0; i < key.length; i++) state = Math.imul(state ^ key.charCodeAt(i), 16777619);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let bits = Math.imul(state ^ (state >>> 15), state | 1);
    bits ^= bits + Math.imul(bits ^ (bits >>> 7), bits | 61);
    return ((bits ^ (bits >>> 14)) >>> 0) / 4294967296;
  };
}

function projectLane(walk, offsetX, offsetY) {
  const lift = (walk.height - .075) * VERTICAL;
  const points = [];
  const samples = 16;
  let distance = 0;
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const s = 1 - t;
    const weights = [s ** 3, 3 * s * s * t, 3 * s * t * t, t ** 3];
    let u = offsetX;
    let v = offsetY;
    for (let j = 0; j < weights.length; j++) {
      u += LANE[j][0] * weights[j];
      v += LANE[j][1] * weights[j];
    }
    const contact = walk.point(u, v);
    const x = contact.x / 5 * xStep[0] - contact.z / 5.25 * yStep[0];
    const y = contact.x / 5 * xStep[1] - contact.z / 5.25 * yStep[1] - lift;
    const previous = points[i - 1];
    if (previous) distance += Math.hypot(x - previous.x, y - previous.y);
    points.push({ x, y, distance });
  }
  return points;
}

function facingAtDistance(points, distance, direction) {
  let index = 1;
  while (points[index].distance < distance && index < points.length - 1) index++;
  const a = points[index - 1];
  const b = points[index];
  return (b.x - a.x) * direction < 0 ? -1 : 1;
}

/** Prepare a repeating route seeded by resident id and room. */
export function parkWalkPlan(residentId, biome, motion = 'walk', bodyPlan = '') {
  const random = seededRandom(`${biome}:${residentId}`);
  const swimming = motion === 'swim';
  const walking = motion === 'walk';
  if (swimming && !SWIM_BIOMES.includes(biome)) throw new RangeError(`The ${biome} habitat has no swim route`);
  const { walk } = pocketHabitat(residentId, biome, swimming) ?? pocketHabitat(null, 'quarry');
  const points = projectLane(walk, (random() - .5) * .10, (random() - .5) * .10);
  const length = points.at(-1).distance;
  const stops = [random() * .12, .44 + random() * .25, .88 + random() * .12, .23 + random() * .22];
  if (random() < .5) stops.reverse();
  const speed = (swimming ? 10 : 13) + random() * 6;
  const stride = (swimming ? 7 : 9) + random() * 3;
  let duration = 0;
  const legs = stops.map((stop, index) => {
    const from = stop * length;
    const next = (index + 1) % stops.length;
    const to = stops[next] * length;
    const start = duration;
    const distance = Math.abs(to - from);
    const travelSeconds = distance / speed;
    // Leave enough time for a short shuffle to read at the map's 24 Hz cadence.
    const arrive = start + (walking ? Math.max(.32, travelSeconds) : travelSeconds);
    const reversing = (stops[next] - stop) * (stops[(next + 1) % stops.length] - stops[next]) < 0;
    duration = arrive + (reversing ? .76 + random() * 1.35 : .18 + random() * .62);
    // Land steps close on an integer number of planted contacts. This lets the
    // pause inherit frame zero instead of snapping there from a mid-stride pose.
    const steps = Math.max(1, Math.round(distance / stride));
    return {
      from,
      to,
      start,
      arrive,
      end: duration,
      next,
      direction: Math.sign(to - from) || 1,
      steps,
      stride: walking ? distance / steps : stride,
    };
  });
  for (const leg of legs) {
    leg.arriveFacing = facingAtDistance(points, leg.to, leg.direction);
    leg.departFacing = facingAtDistance(points, leg.from, leg.direction);
  }
  for (const leg of legs) {
    const next = legs[leg.next];
    leg.turning = walking && leg.arriveFacing !== next.departFacing;
  }
  return { points, legs, stride, duration, offset: random() * duration, motion, bodyPlan };
}

/** Ground or water contact in map units, relative to the center of the floor. */
export function sampleParkWalk(plan, seconds = 0) {
  const { duration, offset, points, legs, motion, bodyPlan } = plan;
  const elapsed = (seconds + offset) % duration;
  const time = elapsed < 0 ? elapsed + duration : elapsed;
  const leg = legs.find(({ end }) => time < end) ?? legs.at(-1);
  const moving = time < leg.arrive - 1e-10;
  const progress = Math.min(1, (time - leg.start) / (leg.arrive - leg.start));
  const eased = progress * progress * (3 - 2 * progress);
  const distance = leg.from + (leg.to - leg.from) * eased;
  let index = 1;
  while (points[index].distance < distance && index < points.length - 1) index++;
  const a = points[index - 1];
  const b = points[index];
  const along = (distance - a.distance) / (b.distance - a.distance);
  const next = legs[leg.next];
  const pause = (time - leg.arrive) / (leg.end - leg.arrive);
  const turning = !moving && leg.turning;
  const turnProgress = turning ? Math.max(0, Math.min(1, pause)) : 0;
  const travelFacing = (b.x - a.x) * (leg.to - leg.from) < 0 ? -1 : 1;
  const phase = moving ? (Math.abs(distance - leg.from) / leg.stride) % 1 : 0;
  // A short shuffle still moves the feet; the body barely rises.
  const beat = motion === 'walk' ? Math.sin(phase * Math.PI * 2) * Math.min(1, leg.stride / LAND_STEP_MIN) : 0;
  const pose = bodyPlan === 'waddle'
    ? { lift: Math.abs(beat) * .45, lean: 0, roll: beat * 2.4 }
    : bodyPlan === 'quadruped'
      ? { lift: Math.abs(beat) * .7, lean: beat * .7, roll: 0 }
      : bodyPlan === 'wader'
        ? { lift: Math.max(0, beat) * 1.05, lean: beat * 1.15, roll: 0 }
        : { lift: 0, lean: 0, roll: 0 };
  return {
    x: a.x + (b.x - a.x) * along,
    y: a.y + (b.y - a.y) * along,
    facing: turning ? (turnProgress >= .5 ? next.departFacing : leg.arriveFacing) : travelFacing,
    moving,
    phase,
    // A planted lean makes the direction change legible without shrinking the
    // sprite through zero width to fake a turn.
    turn: turning ? leg.arriveFacing * 5 * Math.sin(turnProgress * Math.PI) : 0,
    ...pose,
  };
}
