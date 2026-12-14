// Where a familiar can stand in a baked habitat and how it gets there.
//
// Blender bakes ground.png beside each plate: the block seen from straight above,
// with the height of every walkable surface and whether it is stone or water
// (scripts/blender/look_maps.py). This module turns it into a coarse grid, finds
// paths over it with A*, and moves the familiar along them the way a small round
// creature moves: hops on stone (one hop per step or ledge), a dive when it drops
// into the pool, a glide while it swims half under the surface, and a hop out up
// the steps. Nothing here draws; it returns a pose that live-pet.js renders.
// Coordinates are three.js world units: y is up, the map's Blender y is -z.

/**
 * The walker's clock step, in seconds: one update never advances it further than
 * this, so a phone that dropped frames does not teleport the familiar across a
 * ledge, and a clock that was reset cannot extrapolate a hop off the block.
 */
export const STEP_MAX = 0.05;

/**
 * How much of an unwatched gap is walked again when the familiar is looked at
 * (live-pet.js resume()): an absence longer than this costs what this costs, so a
 * week away is a minute of walking, not a week of it.
 */
export const AWAY_CAP = 45;

export const RULES = {
  stepUp: 0.32, // highest ledge a familiar hops up onto
  dropToStone: 0.5, // highest ledge it hops down from onto stone
  dropToWater: 0.85, // highest dive into the pool
  hop: 0.24, // longest hop on flat stone
  hopSeconds: 0.36,
  restSeconds: 0.1, // pause between hops
  swimSpeed: 0.3,
  turnRate: 7,
  grid: 64,
  leap: 5, // cells a familiar clears when it drops off a ledge or dives
};

/** Height and surface under a point, from the baked map (nearest texel). */
export class Ground {
  constructor({ data, width }, meta, waterLevel) {
    this.data = data;
    this.size = width;
    this.meta = meta;
    this.water = waterLevel;
  }

  sample(x, z) {
    const { x0, x1, y0, y1, low, high } = this.meta;
    const c = Math.floor(((x - x0) / (x1 - x0)) * this.size);
    const r = Math.floor(((y1 + z) / (y1 - y0)) * this.size);
    if (c < 0 || r < 0 || c >= this.size || r >= this.size) return { height: low, kind: 'none' };
    const at = (r * this.size + c) * 4;
    const flag = this.data[at + 2];
    const kind = flag > 200 ? 'stone' : flag > 64 ? 'water' : 'none';
    const height = kind === 'water' ? this.water : low + ((this.data[at] * 256 + this.data[at + 1]) / 65535) * (high - low);
    return { height, kind };
  }

  /** True when no water texel sits within `radius` of a point: a footprint, not a guess. */
  dryCircle(x, z, radius) {
    const { x0, x1, y0, y1 } = this.meta;
    const spanX = x1 - x0;
    const spanZ = y1 - y0;
    const reach = Math.ceil((radius / spanX) * this.size);
    const c = Math.floor(((x - x0) / spanX) * this.size);
    const r = Math.floor(((y1 + z) / spanZ) * this.size);
    for (let j = r - reach; j <= r + reach; j += 1) {
      for (let i = c - reach; i <= c + reach; i += 1) {
        if (i < 0 || j < 0 || i >= this.size || j >= this.size) continue;
        const flag = this.data[(j * this.size + i) * 4 + 2];
        if (flag > 64 && flag <= 200) return false;
      }
    }
    return true;
  }
}

/**
 * Can a body of this radius stand here without its sides sinking into a wall?
 * `dry` adds the owner's rule that a familiar which cannot swim does not hang
 * over the water either ("Ensure character doesn't walk on water :)", 2026-12-11):
 * a dry body keeps its whole footprint on dry ground, a swimmer may lean over
 * the pond it belongs in.
 */
export function standable(ground, x, z, radius, { dry = false, waterOnly = false } = {}) {
  const centre = ground.sample(x, z);
  if (centre.kind === 'none') return null;
  if (waterOnly && centre.kind !== 'water') return null;
  if (dry && !ground.dryCircle(x, z, radius * 0.85)) return null;
  for (let index = 0; index < 8; index += 1) {
    const angle = (index / 8) * Math.PI * 2;
    const side = ground.sample(x + Math.cos(angle) * radius * 0.85, z + Math.sin(angle) * radius * 0.85);
    if (waterOnly && side.kind !== 'water') return null;
    if (side.kind === 'none' || side.height > centre.height + RULES.stepUp) return null;
  }
  return centre;
}

/** The one rule for a move between two spots: up a step, down a ledge, or a dive. */
export function canMove(from, to) {
  const rise = to.height - from.height;
  if (rise > RULES.stepUp) return false;
  return to.kind === 'water' ? rise >= -RULES.dropToWater : rise >= -RULES.dropToStone;
}

class Heap {
  constructor() { this.items = []; }
  push(item, key) {
    const items = this.items;
    items.push([key, item]);
    for (let i = items.length - 1; i > 0;) {
      const parent = (i - 1) >> 1;
      if (items[parent][0] <= items[i][0]) break;
      [items[parent], items[i]] = [items[i], items[parent]];
      i = parent;
    }
  }
  pop() {
    const items = this.items;
    const top = items[0];
    const last = items.pop();
    if (items.length) {
      items[0] = last;
      for (let i = 0; ;) {
        const left = i * 2 + 1;
        const right = left + 1;
        let small = i;
        if (left < items.length && items[left][0] < items[small][0]) small = left;
        if (right < items.length && items[right][0] < items[small][0]) small = right;
        if (small === i) break;
        [items[small], items[i]] = [items[i], items[small]];
        i = small;
      }
    }
    return top[1];
  }
  get size() { return this.items.length; }
}

/** A coarse walk grid over the ground map, built once per habitat state. */
export class WalkGrid {
  constructor(ground, radius, n = RULES.grid, allow = null, walk = null) {
    this.ground = ground;
    this.walk = walk;
    // The authored area already allows for overhanging wings and tails.
    // Check foot clearance here without changing the body's swimming draft.
    this.radius = walk ? Math.min(radius, walk.clearance) : radius;
    this.n = n;
    // A walker that refuses water is dry: it may not leap across water either,
    // however narrow the strip (a brook used to be no obstacle at all). The
    // swimmer's rule is the mirror of it: a body that lives in the pond does not
    // hop the fountain's rim, so a leap has to stay on water too.
    this.dry = allow ? !allow({ height: ground.water, kind: 'water' }) : false;
    this.waterOnly = allow ? !allow({ height: 0, kind: 'stone' }) : false;
    this.cellX = (ground.meta.x1 - ground.meta.x0) / n;
    this.cellZ = (ground.meta.y1 - ground.meta.y0) / n;
    this.x0 = ground.meta.x0;
    this.z0 = -ground.meta.y1;
    this.build(allow);
    if (walk) {
      // Never loosen the surface rule on a pocket plate. A mismatched map
      // must use the illustrated fallback rather than stand on scenery.
      if (!this.spots.length) throw new RangeError('No valid floor in the habitat walk area');
      return;
    }
    // A dock can be lower than stepUp. Prefer a full body of open water,
    // then fit the clearance to a smaller pool before allowing dry ground.
    if (this.waterOnly && !this.spots.length) this.build(allow, radius * .5);
    if (this.waterOnly && !this.spots.length) this.build(allow, 0);
    // A habitat whose water is too small to stand in (a basin narrower than the
    // body, a dry biome) would otherwise freeze a water familiar where it stands:
    // better to walk on stone than to be a statue.
    if (allow && !this.spots.length) this.build(null);
  }

  /** Fill the grid; `allow` keeps only the surfaces it accepts. */
  build(allow, radius = this.radius) {
    const { ground, n } = this;
    this.cells = [];
    this.surface = [];
    this.spots = [];
    for (let j = 0; j < n; j += 1) {
      for (let i = 0; i < n; i += 1) {
        const x = this.x0 + (i + 0.5) * this.cellX;
        const z = this.z0 + (j + 0.5) * this.cellZ;
        const surface = ground.sample(x, z);
        const inside = !this.walk || (this.walk.contains(x, z) && this.walk.accepts(surface));
        const spot = inside && standable(ground, x, z, radius, { dry: this.dry, waterOnly: !!allow && this.waterOnly });
        const cell = spot ? { x, z, height: spot.height, kind: spot.kind } : null;
        const keep = cell && (!allow || allow(cell));
        if (keep) this.spots.push(this.cells.length);
        this.cells.push(keep ? cell : null);
        this.surface.push(surface);
      }
    }
  }

  index(x, z) {
    const i = Math.floor((x - this.x0) / this.cellX);
    const j = Math.floor((z - this.z0) / this.cellZ);
    return i < 0 || j < 0 || i >= this.n || j >= this.n ? -1 : j * this.n + i;
  }

  /** The standable cell nearest to a point, within a few cells. */
  nearest(x, z, reach = 4) {
    let best = -1;
    let bestDistance = Infinity;
    // A zoomed-out tap can be beyond the ground texture. Search the small
    // clearing directly and keep the original direction to the target.
    if (this.walk && reach >= this.n) {
      for (const index of this.spots) {
        const cell = this.cells[index];
        const distance = (cell.x - x) ** 2 + (cell.z - z) ** 2;
        if (distance < bestDistance) [best, bestDistance] = [index, distance];
      }
      return best;
    }
    const home = this.index(x, z);
    if (home < 0) return -1;
    const hi = home % this.n;
    const hj = Math.floor(home / this.n);
    for (let j = Math.max(0, hj - reach); j <= Math.min(this.n - 1, hj + reach); j += 1) {
      for (let i = Math.max(0, hi - reach); i <= Math.min(this.n - 1, hi + reach); i += 1) {
        const cell = this.cells[j * this.n + i];
        const distance = cell ? Math.hypot(cell.x - x, cell.z - z) : Infinity;
        if (distance < bestDistance) [best, bestDistance] = [j * this.n + i, distance];
      }
    }
    return best;
  }

  /** A* from one cell to another; a list of cells, or null when it cannot get there. */
  path(start, goal) {
    const { cells, n } = this;
    if (start < 0 || goal < 0 || !cells[start] || !cells[goal]) return null;
    const cost = new Map([[start, 0]]);
    const from = new Map();
    const open = new Heap();
    const target = cells[goal];
    open.push(start, 0);
    while (open.size) {
      const current = open.pop();
      if (current === goal) break;
      const here = cells[current];
      const ci = current % n;
      const cj = Math.floor(current / n);
      for (let dj = -1; dj <= 1; dj += 1) {
        for (let di = -1; di <= 1; di += 1) {
          if (!di && !dj) continue;
          // reach 1 is a plain step; further cells are a leap over the strip a body
          // cannot stand on (the foot of a wall, the pool's rim, a narrow step's edge),
          // allowed when nothing it clears stands higher than both ends.
          let between = -Infinity;
          for (let reach = 1; reach <= RULES.leap; reach += 1) {
            const i = ci + di * reach;
            const j = cj + dj * reach;
            if (i < 0 || j < 0 || i >= n || j >= n) break;
            const next = j * n + i;
            const there = cells[next];
            const surface = this.surface[next];
            if (surface.kind === 'none' || surface.height > here.height + RULES.stepUp) break;
            // A body that cannot swim does not leap across the water it refuses to
            // stand in: the surface is lower than the bank, so the height gate above
            // used to wave a leap straight over a channel the body cannot enter.
            if (this.dry && surface.kind === 'water') break;
            if (this.waterOnly && surface.kind !== 'water') break;
            if (!there || !canMove(here, there) || (reach > 1 && between > Math.max(here.height, there.height) + 0.05)) {
              between = Math.max(between, surface.height);
              continue;
            }
            if (reach === 1 && di && dj && (!cells[cj * n + i] || !cells[j * n + ci])) break; // no cutting corners
            const leap = reach > 1 ? 0.3 : 0;
            const step = Math.hypot(di * reach * this.cellX, dj * reach * this.cellZ) * (there.kind === 'water' ? 1.4 : 1) + (Math.abs(there.height - here.height) > 0.05 ? 0.15 : 0) + leap;
            const total = cost.get(current) + step;
            if (total < (cost.get(next) ?? Infinity)) {
              cost.set(next, total);
              from.set(next, current);
              open.push(next, total + Math.hypot(there.x - target.x, there.z - target.z));
            }
            break;
          }
        }
      }
    }
    if (!from.has(goal) && start !== goal) return null;
    const route = [goal];
    while (route[0] !== start) route.unshift(from.get(route[0]));
    return route.map((index) => cells[index]);
  }
}

const ease = (t) => t * t * (3 - 2 * t);

/**
 * One-shot performances a tap can ask for (pet-reactions.js picks which one).
 * `seconds: 0` holds until something else asks for the body: a long press makes
 * the familiar sit, and the next tap gets it up and walking again.
 */
export const ACTS = {
  hop: { seconds: 0.42, lift: 0.17, spins: 0 },
  spin: { seconds: 0.66, lift: 0.06, spins: 1 },
  // The third rung: two turns with a bounce between them, about two seconds of
  // show. It is motion, not a flash over the plate, because a CSS overlay cannot
  // be trusted above a WebGL canvas on the phone's WebView.
  delight: { seconds: 1.9, lift: 0.2, spins: 2 },
  sit: { seconds: 0, lift: 0, spins: 0 },
};

const TEMPERAMENTS = {
  eager: { pause: 0.13, head: 0.54, eyes: 0.5, tilt: 1.15, speed: 1.12, lift: 1.04, actTime: 0.9, anticipation: 0.19, spins: true },
  watchful: { pause: 0.48, head: 0.16, eyes: 1, tilt: 0.7, speed: 1.52, lift: 0.78, actTime: 1.15, anticipation: 0.32, spins: true },
  gentle: { pause: 0.32, head: 0.34, eyes: 0.75, tilt: 0.55, speed: 0.9, lift: 0.34, actTime: 1.3, anticipation: 0.22, spins: false },
  airy: { pause: 0.22, head: 0.28, eyes: 0.85, tilt: 0.85, speed: 1.23, lift: 0.68, actTime: 1.16, anticipation: 0.12, spins: true },
};

/** Attention and response timing follow the authored animal or the generated body plan. */
export function temperamentOf(sheet) {
  if (sheet.id === 'solana' || sheet.id === 'pudgy-penguins' || sheet.plan === 'wader') return TEMPERAMENTS.watchful;
  if (sheet.id === 'usd-coin' || sheet.plan === 'hauler' || ((sheet.gait?.pause ?? 1) >= 1.4 && sheet.medium === 'land')) return TEMPERAMENTS.gentle;
  if (sheet.medium === 'air' || sheet.medium === 'water') return TEMPERAMENTS.airy;
  return TEMPERAMENTS.eager;
}

function actOf(kind, temperament) {
  const act = ACTS[kind];
  if (!temperament || kind === 'sit') return act;
  return {
    seconds: act.seconds * temperament.actTime,
    lift: act.lift * temperament.lift,
    spins: temperament.spins ? act.spins : 0,
    sway: temperament.spins ? 0 : act.spins * 0.32,
  };
}

const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** Moves one familiar: rests, wanders, hops, dives, swims, climbs out. */
export class Walker {
  constructor(ground, { radius, squash, start, restHeading = 0, random = Math.random, gait = {}, allow = null, walk = null, temperament = null, draft = squash * 1.05 }) {
    this.ground = ground;
    this.setGait(gait);
    this.radius = radius;
    this.draft = draft;
    this.random = random;
    this.allow = allow;
    this.walk = walk;
    this.grid = new WalkGrid(ground, radius, RULES.grid, allow, walk);
    if (walk && (!walk.contains(start.x, start.z) || !walk.accepts(ground.sample(start.x, start.z)))) {
      start = walk.spawn;
    }
    // A water familiar left on the deck starts in the water instead: the nearest
    // surface its grid accepts, which is the pond it belongs in.
    const snapped = allow || walk ? this.grid.cells[this.grid.nearest(start.x, start.z, this.grid.n)] ?? null : null;
    const spot = snapped ?? ground.sample(start.x, start.z);
    this.feet = { x: snapped ? snapped.x : start.x, y: spot.height, z: snapped ? snapped.z : start.z };
    this.kind = spot.kind ?? 'stone';
    if (this.kind === 'water') this.feet.y = this.swimDepth();
    this.heading = restHeading;
    this.restHeading = restHeading;
    this.route = [];
    this.hop = null;
    this.mode = 'rest';
    this.restUntil = 0;
    this.splash = { x: start.x, z: start.z, at: -1e9 };
    this.clock = null;
    this.act = null;
    this.want = null;
    this.temperament = temperament;
    this.readyAt = -Infinity;
  }

  /** A species' gait: multipliers on hop length, hop time, hop height, the rest after a hop and the pause between walks. */
  setGait(gait = {}) {
    this.gait = { hop: 1, seconds: 1, arc: 1, rest: 1, pause: 1, ...gait };
  }

  /** A new body size: the grid is rebuilt only when it changes enough to matter. */
  resize(radius) {
    if (Math.abs(radius - this.radius) < 0.03) return;
    this.radius = radius;
    if (this.walk && Math.min(radius, this.walk.clearance) === this.grid.radius) return;
    this.grid = new WalkGrid(this.ground, radius, RULES.grid, this.allow, this.walk);
  }

  /**
   * Ask for a performance (hop, spin, sit). A hop in flight finishes first, so a
   * tap never freezes the body in mid-air; walking somewhere settles it instead
   * (goTo), which is what gets a sitting familiar back on its feet.
   */
  perform(kind) {
    if (!Object.hasOwn(ACTS, kind)) return false;
    this.want = kind;
    this.readyAt = -Infinity;
    // A performance stops the walk: it is not going anywhere while it plays, and
    // clearing the route means it does not hop away the moment the act ends.
    this.route = [];
    this.mode = 'rest';
    return true;
  }

  /** Drop whatever the familiar was performing: it is going somewhere instead. */
  settle() {
    this.act = null;
    this.want = null;
    this.readyAt = -Infinity;
  }

  /** Send the familiar to a spot (a tap); false when it cannot reach it. */
  goTo(x, z, { pause } = {}) {
    this.settle();
    const from = this.grid.nearest(this.feet.x, this.feet.z);
    // Six cells is enough on a surface the walker may use, but a water familiar
    // tapped on the deck has no cell up there at all: look wider and swim as
    // close as the pond allows rather than ignoring the tap.
    const near = this.grid.nearest(x, z, 6);
    const to = near >= 0 ? near : this.grid.nearest(x, z, this.grid.n);
    const route = this.grid.path(from, to);
    if (!route || route.length < 2) return false;
    this.route = route.slice(1);
    this.mode = 'travel';
    if (pause !== undefined) {
      this.restUntil = this.clock ?? 0;
      this.readyAt = this.restUntil + pause;
    }
    return true;
  }

  wander() {
    // A spot the walker may actually reach, not a bearing: a water familiar's
    // grid has no cells on the deck, so a bearing would send it nowhere.
    const { spots, cells } = this.grid;
    if (!spots.length) return false;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const cell = cells[spots[Math.floor(this.random() * spots.length)]];
      if (!cell || Math.hypot(cell.x - this.feet.x, cell.z - this.feet.z) < 0.3) continue;
      if (this.goTo(cell.x, cell.z)) return true;
    }
    return false;
  }

  swimDepth() {
    return this.ground.water - this.radius * this.draft;
  }

  /** The next hop along the route: one ledge at a time, at most RULES.hop on flat stone. */
  nextHop(now) {
    const start = { ...this.feet };
    const level = this.kind === 'water' ? this.ground.water : this.feet.y;
    let end = null;
    let travelled = 0;
    let previous = start;
    while (this.route.length) {
      const cell = this.route[0];
      travelled += Math.hypot(cell.x - previous.x, cell.z - previous.z);
      if (end && travelled > RULES.hop * this.gait.hop) break;
      end = this.route.shift();
      previous = cell;
      if (Math.abs(cell.height - level) > 0.05 || cell.kind !== this.kind) break;
    }
    if (!end) return null;
    const rise = end.height - level;
    const toY = end.kind === 'water' ? this.ground.water : end.height;
    return { from: start, to: { x: end.x, y: toY, z: end.z }, kind: end.kind, start: now, seconds: (RULES.hopSeconds + Math.abs(rise) * 0.35) * this.gait.seconds, arc: 0.07 * this.gait.arc + Math.max(0, rise) * 1.15 };
  }

  turnTo(target, dt) {
    this.heading += wrapAngle(target - this.heading) * Math.min(1, dt * RULES.turnRate);
  }

  /** Advance to time now (seconds) and return the pose to draw. */
  update(time) {
    // Never backwards, never a long jump (a tab asleep, a clock reset). Everything
    // below reads the walker's own clock: a hop timed from a raw clock that went
    // back would be extrapolated far off the block.
    const dt = this.clock === null ? 0 : Math.max(0, Math.min(STEP_MAX, time - this.clock));
    this.clock = Math.max(time, this.clock ?? time);
    const now = this.clock;
    let lift = 0;
    let squash = 1;
    let actProgress = 0;
    if (this.want && !this.hop) {
      this.act = { kind: this.want, base: this.heading, start: now, ...actOf(this.want, this.temperament) };
      this.want = null;
    }
    const acting = this.act;
    if (acting) {
      const t = acting.seconds > 0 ? Math.min(1, (now - acting.start) / acting.seconds) : 1;
      actProgress = t;
      const anticipation = this.temperament?.anticipation ?? 0;
      const launch = Math.max(0, (t - anticipation) / (1 - anticipation));
      const arc = Math.sin(Math.PI * launch);
      const crouch = anticipation && t < anticipation ? Math.sin(Math.PI * t / anticipation) : 0;
      const bounce = acting.kind === 'delight' && this.temperament ? Math.sin(Math.PI * launch * 2) ** 2 : arc;
      lift = bounce * acting.lift;
      squash = acting.kind === 'sit' ? 0.8 : 1 + 0.12 * bounce - 0.15 * crouch;
      if (acting.spins) this.heading = acting.base + Math.PI * 2 * acting.spins * ease(t);
      if (acting.sway) this.heading = acting.base + Math.sin(2 * Math.PI * launch) * acting.sway * arc;
      if (acting.seconds > 0 && now - acting.start >= acting.seconds) {
        // A spin that lands in water is worth a splash; so is a hop on the deck.
        if (this.kind === 'water') this.splash = { x: this.feet.x, z: this.feet.z, at: now };
        this.act = null;
        this.restUntil = now + 0.4;
      }
    }
    // A performance owns the body: while one is waiting or playing, no wander
    // starts behind its back (which would also cancel the act it queued).
    if (!acting && !this.want && this.mode === 'rest' && now > this.restUntil) {
      if (!this.wander()) this.restUntil = now + 1;
    }
    const waiting = now < this.readyAt;
    const travelling = !acting && !this.want && !waiting && this.mode === 'travel';
    if (travelling && !this.hop && this.kind === 'water' && this.route.length && this.route[0].kind === 'water') {
      // Swim: glide along the route at the surface.
      const cell = this.route[0];
      const dx = cell.x - this.feet.x;
      const dz = cell.z - this.feet.z;
      const distance = Math.hypot(dx, dz);
      const step = RULES.swimSpeed * dt;
      this.turnTo(Math.atan2(dx, dz), dt);
      if (distance <= step) {
        this.feet.x = cell.x;
        this.feet.z = cell.z;
        this.route.shift();
      } else {
        this.feet.x += (dx / distance) * step;
        this.feet.z += (dz / distance) * step;
      }
    } else if (travelling && !this.hop && now > this.restUntil) {
      this.hop = this.nextHop(now);
      if (!this.hop) this.arrive(now);
    }
    if (this.hop) {
      const hop = this.hop;
      const t = Math.min(1, (now - hop.start) / hop.seconds);
      const k = ease(t);
      this.feet.x = hop.from.x + (hop.to.x - hop.from.x) * k;
      this.feet.z = hop.from.z + (hop.to.z - hop.from.z) * k;
      this.feet.y = hop.from.y + (hop.to.y - hop.from.y) * t;
      lift = Math.sin(Math.PI * t) * hop.arc;
      squash = t < 0.18 ? 1 - 0.14 * Math.sin((t / 0.18) * Math.PI) : 1 + 0.08 * Math.sin(((t - 0.18) / 0.82) * Math.PI);
      this.turnTo(Math.atan2(hop.to.x - hop.from.x, hop.to.z - hop.from.z), dt);
      if (t >= 1) {
        this.hop = null;
        if (hop.kind === 'water' && this.kind !== 'water') this.splash = { x: hop.to.x, z: hop.to.z, at: now };
        this.kind = hop.kind;
        this.restUntil = now + RULES.restSeconds * this.gait.rest;
        this.landed = now;
        if (!this.route.length) this.arrive(now);
      }
    }
    if (!this.hop) {
      if (this.kind === 'water') this.feet.y += (this.swimDepth() - this.feet.y) * Math.min(1, dt * 5);
      if (!acting && this.mode === 'rest' && now - this.restUntil < -0.6) this.turnTo(this.restHeading, dt * 0.4);
    }
    const sinceLanding = now - (this.landed ?? -10);
    if (!this.hop && sinceLanding < 0.16) squash = 1 - 0.16 * Math.sin((sinceLanding / 0.16) * Math.PI);
    const below = this.ground.sample(this.feet.x, this.feet.z);
    const swimming = this.kind === 'water' && !this.hop;
    return {
      x: this.feet.x, y: this.feet.y + lift + (swimming ? Math.sin(now * 2.6) * 0.012 : 0), z: this.feet.z,
      groundY: below.kind === 'water' ? this.ground.water : below.height, onWater: below.kind === 'water',
      heading: this.heading, squash, swimming, moving: travelling, splash: this.splash, mode: this.hop ? 'hop' : swimming ? 'swim' : waiting ? 'watch' : this.mode,
      acting: this.act?.kind ?? null,
      actProgress,
    };
  }

  arrive(now) {
    this.mode = 'rest';
    this.route = [];
    this.restUntil = now + (1.5 + this.random() * 3) * this.gait.pause;
  }
}
