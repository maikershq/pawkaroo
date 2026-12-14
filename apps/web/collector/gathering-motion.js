/** Deterministic, independently phased paths for the welcome-clearing guests. */
export const GATHERING_LOOP_SECONDS = 24;

const TAU = Math.PI * 2;

// All nodes are foot positions, as percentages of the square clearing. The
// routes intentionally leave the lantern rectangle (x 44–56, y 58–68) empty.
const ROLES = {
  scout: {
    nodes: [[16, 75], [42, 71], [26, 76]], legs: [5.7, 6.4, 5.9], rests: [1.8, 2.2, 2],
    phase: 0, bend: -.3, strideLength: 4, idleCycles: 3, kind: 'scout',
  },
  wader: {
    nodes: [[37, 39], [73, 33], [53, 40]], legs: [4.8, 6.5, 6.6], rests: [2.1, 1.8, 2.2],
    phase: 15.4, bend: -.35, strideLength: 4.7, idleCycles: 5, kind: 'wader',
  },
  waddler: {
    nodes: [[66, 75], [85, 70], [73, 77]], legs: [6.2, 5.5, 6.3], rests: [2.2, 1.6, 2.2],
    phase: 2.7, bend: .35, strideLength: 2.8, idleCycles: 4, kind: 'waddler',
  },
  grazer: {
    nodes: [[18, 59], [37, 54], [25, 60]], legs: [6.4, 5.6, 5.8], rests: [2.3, 1.8, 2.1],
    phase: 5.1, bend: .4, strideLength: 3.65, idleCycles: 4, kind: 'grazer',
  },
  hopper: {
    nodes: [[31, 87], [52, 84], [40, 89]], legs: [5.2, 6.6, 6.1], rests: [1.7, 2.5, 1.9],
    phase: 8.3, bend: .25, strideLength: 5.3, idleCycles: 2, kind: 'hopper',
  },
  watcher: {
    nodes: [[62, 59], [82, 54], [70, 60]], legs: [5.9, 6.1, 5.8], rests: [2.2, 2, 2],
    phase: 11.9, bend: -.25, strideLength: 3.4, idleCycles: 3, kind: 'watcher',
  },
};

// One cycle plays the full four-frame strip. Round to whole cycles so the
// final planted frame lands at the endpoint of every leg, including short ones.
for (const plan of Object.values(ROLES)) {
  plan.cycles = plan.nodes.map(([x, y], index) => {
    const [nextX, nextY] = plan.nodes[(index + 1) % plan.nodes.length];
    return Math.max(1, Math.round(Math.hypot(nextX - x, nextY - y) / plan.strideLength));
  });
}

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const smooth = value => {
  const t = clamp(value, 0, 1);
  return t * t * (3 - 2 * t);
};
const wave = value => Math.sin(TAU * value);
const loopTime = seconds => {
  const wrapped = ((seconds % GATHERING_LOOP_SECONDS) + GATHERING_LOOP_SECONDS) % GATHERING_LOOP_SECONDS;
  return Math.round(wrapped * 1e9) / 1e9;
};

function routeState(plan, seconds) {
  const time = loopTime(seconds + plan.phase);
  let elapsed = 0;
  for (let index = 0; index < plan.nodes.length; index++) {
    const here = plan.nodes[index];
    const next = plan.nodes[(index + 1) % plan.nodes.length];
    const previous = plan.nodes[(index + plan.nodes.length - 1) % plan.nodes.length];
    const rest = plan.rests[index];
    const incomingFacing = Math.sign(here[0] - previous[0]) || 1;
    const outgoingFacing = Math.sign(next[0] - here[0]) || 1;
    if (time < elapsed + rest) {
      const restProgress = (time - elapsed) / rest;
      return {
        x: here[0], y: here[1], moving: false, active: false, stride: 0, restProgress,
        facing: restProgress < .5 ? incomingFacing : outgoingFacing,
        turn: smooth(1 - Math.abs(restProgress - .5) * 2), progress: 0,
      };
    }
    elapsed += rest;
    const duration = plan.legs[index];
    if (time < elapsed + duration) {
      const raw = (time - elapsed) / duration;
      const smoothProgress = smooth(raw);
      const stepPhase = smoothProgress * plan.cycles[index];
      const stride = stepPhase - Math.floor(stepPhase);
      const planted = plan.kind === 'hopper' && (stride <= .13 || stride >= .87);
      const hopProgress = smooth((stride - .13) / .74);
      const progress = plan.kind === 'hopper'
        ? (Math.floor(stepPhase) + hopProgress) / plan.cycles[index]
        : smoothProgress;
      const x = here[0] + (next[0] - here[0]) * progress;
      const y = here[1] + (next[1] - here[1]) * progress + plan.bend * Math.sin(Math.PI * progress);
      return {
        x, y, moving: !planted, active: true, stride, restProgress: 0,
        facing: outgoingFacing, turn: 0, progress,
      };
    }
    elapsed += duration;
  }
  // Rounding can land precisely on the seam. It is the same planted footfall
  // as the start of the loop, never a coordinate jump.
  const [x, y] = plan.nodes[0];
  return { x, y, moving: false, active: false, stride: 0, restProgress: 0, facing: 1, turn: 0, progress: 0 };
}

/**
 * Return one pose for a roaming clearing guest.
 * x/y are absolute foot positions in percent of the clearing square. `lift` is
 * positive, upward percent of the portrait height. `airborne` ranges from
 * zero at foot contact to one at the top of a hop.
 */
export function sampleGatheringPose(roleName, seconds) {
  const plan = ROLES[roleName];
  if (!plan) throw new RangeError(`Unknown gathering role: ${roleName}`);
  if (!Number.isFinite(seconds)) throw new TypeError('Gathering seconds must be finite');

  const route = routeState(plan, seconds);
  const rhythm = loopTime(seconds + plan.phase);
  const stride = route.active ? route.stride : 0;
  const foot = wave(stride);
  const restEnvelope = route.active ? 0 : smooth(route.restProgress / .24) * smooth((1 - route.restProgress) / .24);
  const idle = wave(rhythm * plan.idleCycles / GATHERING_LOOP_SECONDS) * restEnvelope;
  const { x, y } = route;
  let lift = 0;
  let airborne = 0;
  let lean = 0;
  let scaleX = 1;
  let scaleY = 1;
  const frame = route.moving ? Math.floor(stride * 4) : 0;
  const usingStrip = route.moving;

  if (plan.kind === 'scout') {
    lift = route.moving ? Math.max(0, foot) * .65 : 0;
    lean = route.moving ? -route.facing * foot * 2.8 : idle * .55;
    scaleX += route.moving ? -Math.abs(foot) * .018 : 0;
    scaleY += route.moving ? Math.abs(foot) * .022 : idle * .006;
  } else if (plan.kind === 'wader') {
    lift = route.moving ? Math.abs(foot) * .8 : 0;
    lean = route.moving ? -route.facing * foot * 1.8 : idle * .45;
  } else if (plan.kind === 'waddler') {
    const roll = route.moving ? foot : idle * .26;
    lift = route.moving ? Math.max(0, foot) * .28 : 0;
    lean = -route.facing * roll * 6.1;
    scaleX = 1 + Math.abs(roll) * .032;
    scaleY = 1 - Math.abs(roll) * .022;
  } else if (plan.kind === 'grazer') {
    const nibble = restEnvelope * (.5 + .5 * wave(rhythm * 4 / GATHERING_LOOP_SECONDS));
    lift = route.moving ? Math.max(0, foot) * .2 : 0;
    lean = route.moving ? -route.facing * foot * 1.5 : nibble * 6.9;
    scaleX = 1 + nibble * .014;
    scaleY = 1 - nibble * .032 + (route.moving ? Math.abs(foot) * .01 : 0);
  } else if (plan.kind === 'hopper') {
    // Crouch and landing remain planted. The middle of every stride is ballistic.
    const airborneStride = smooth((stride - .13) / .74);
    const arc = route.active ? 4 * airborneStride * (1 - airborneStride) : 0;
    airborne = arc;
    const contact = route.active ? Math.pow(1 - arc, 3) : 0;
    lift = arc * 7.4;
    lean = route.active ? -route.facing * (stride - .5) * 4 * arc : idle * .65;
    scaleX = 1 + contact * .075 - arc * .018;
    scaleY = 1 - contact * .075 + arc * .055 + (!route.moving ? idle * .004 : 0);
  } else {
    const watching = route.moving ? 0 : idle;
    lift = route.moving ? Math.max(0, foot) * .14 : 0;
    lean = route.moving ? -route.facing * foot * 1.1 : watching * 2.15;
    scaleX = 1 + (route.moving ? Math.abs(foot) * .01 : 0);
    scaleY = 1 - (route.moving ? Math.abs(foot) * .012 : 0);
  }

  // The mirror changes only while planted. A shallow squeeze masks the pivot.
  scaleX *= 1 - route.turn * .11;
  return { x, y, lift, airborne, lean, scaleX, scaleY, facing: route.facing, frame, usingStrip };
}
