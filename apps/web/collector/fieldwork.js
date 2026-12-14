const MINUTE = 60_000;
export const CARE_INTERVAL = 4 * 60 * MINUTE;
export const MAX_BOND = 6;
export const FIELDWORK_PREFIX = 'zoofolio:fieldwork:';

const MINT = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const KEY = /^(?:native:solana|mint:[1-9A-HJ-NP-Za-km-z]{32,44})$/;
const MOODS = ['calm', 'playful'];

export const CARE = {
  brush: { label: 'Brush', expression: 'content', mood: 'calm', reaction: 'leans into the brush.' },
  toss: { label: 'Toss a pebble', expression: 'eager', mood: 'playful', reaction: 'bounds after the pebble.' },
  pinecone: { label: 'Roll the pinecone', expression: 'delighted', mood: 'playful', reaction: 'pounces on the pinecone.' },
};

export const TRAILS = [
  {
    id: 'gate', name: 'Gate Loop', scene: 'courtyard', minutes: 0, bond: 0, reward: 1,
    hint: 'First journal page', underway: 'Following the flags around the gate.',
    finds: { first: { name: 'Brass gate tag', story: 'A gust sent a brass tag skittering across the entrance path. Your companion pinned it with one paw and carried it back by its ribbon.' } },
  },
  {
    id: 'fern', name: 'Fern Walk', scene: 'garden', minutes: 3, bond: 0, reward: 1,
    hint: 'Unlocks pinecone play', underway: 'Following the footprints between the ferns.',
    finds: {
      calm: { name: 'Pressed fiddlehead', story: 'Your companion sat so still among the ferns that a snail crossed right over a paw. When it had passed, your companion brought back a curled leaf and the pinecone it was resting on.' },
      playful: { name: 'Fircone trail', story: 'One nudge sent a fircone bouncing downhill. Your companion took the shortcut through the ferns and was waiting when it reached the bottom.' },
    },
  },
  {
    id: 'tide', name: 'Tide Pools', scene: 'sea', minutes: 15, bond: 2, reward: 2,
    hint: 'Maps the path to Lantern Ridge', underway: 'Picking a way past the tide marks.',
    finds: {
      calm: { name: 'Blue tide glass', story: 'When the water settled, a blue sliver flashed between two stones. Moving it uncovered an arrow pointing up the hill, with a tiny lantern carved beside it.' },
      playful: { name: 'Crab’s stepping stone', story: 'Your companion raced a crab from pool to pool. The crab vanished under a ledge, beside an old trail marker pointing toward Lantern Ridge.' },
    },
  },
  {
    id: 'ridge', name: 'Lantern Ridge', scene: 'shrine', minutes: 45, bond: 4, requires: 'tide', reward: 2,
    hint: 'Ridge journal pages', underway: 'Climbing toward the lanterns.',
    finds: {
      calm: { name: 'Lantern reflection', story: 'Your companion curled up beside the last lantern. From there it could see every light in the park reflected in the water below.' },
      playful: { name: 'Moth parade', story: 'A pale moth rose from each lantern as your companion bounded past. At the top, the whole line of moths drifted over the park like a tiny parade.' },
    },
  },
];

export const JOURNAL_SIZE = TRAILS.reduce((count, trail) => count + Object.keys(trail.finds).length, 0);
const trails = new Map(TRAILS.map((trail) => [trail.id, trail]));

export function companionKey(resident) {
  if (typeof resident?.mint === 'string' && MINT.test(resident.mint)) return `mint:${resident.mint}`;
  if (resident?.mint === null && resident.id === 'solana') return 'native:solana';
  return null;
}

export function familiarCompanion(residents, familiar) {
  if (!familiar) return null;
  const key = companionKey(familiar);
  if (key) return residents.find((resident) => companionKey(resident) === key) ?? null;
  const matches = residents.filter((resident) => resident.id === familiar.id || resident.mint === familiar.id);
  return matches.find((resident) => companionKey(resident) === 'native:solana') ?? (matches.length === 1 ? matches[0] : null);
}

function safeName(value, key) {
  if (typeof value === 'string' && value.length <= 64 && value.trim() && !/[\p{Cc}\p{Bidi_Control}<>]/u.test(value)) return value.trim();
  return key === 'native:solana' ? 'Solana' : `${key.slice(5, 10)}…${key.slice(-5)}`;
}

const number = (value) => Number.isSafeInteger(value) && value >= 0 ? value : 0;
const timestamp = (value) => Math.min(number(value), 8_640_000_000_000_000 - CARE_INTERVAL);
const emptyPet = () => ({ bond: 0, mood: 'calm', lastCare: null, action: null });
const emptyState = () => ({ version: 1, revision: 0, clock: 0, selected: null, active: null, pets: {}, journal: {} });

function readPet(pet) {
  return {
    bond: Math.min(MAX_BOND, number(pet?.bond)),
    mood: MOODS.includes(pet?.mood) ? pet.mood : 'calm',
    lastCare: pet?.lastCare == null ? null : number(pet.lastCare),
    action: Object.hasOwn(CARE, pet?.action) ? pet.action : null,
  };
}

function readTrip(trip) {
  const trail = trails.get(trip?.trail);
  if (!trail || typeof trip.key !== 'string' || !KEY.test(trip.key) || !Object.hasOwn(trail.finds, trip.find)) return null;
  if (typeof trip.id !== 'string' || !trip.id || trip.started !== timestamp(trip.started)) return null;
  const { id, key, find, started } = trip;
  return { id, key, name: safeName(trip.name, key), trail: trail.id, find, started, ends: started + trail.minutes * MINUTE };
}

function readState(value) {
  const state = emptyState();
  state.revision = number(value.revision);
  state.clock = timestamp(value.clock);
  state.selected = typeof value.selected === 'string' && KEY.test(value.selected) ? value.selected : null;
  state.active = readTrip(value.active);
  for (const [key, pet] of Object.entries(value.pets ?? {})) {
    if (KEY.test(key)) state.pets[key] = readPet(pet);
  }
  for (const [id, entry] of Object.entries(value.journal ?? {})) {
    const trip = readTrip(entry);
    if (trip && id === `${trip.trail}:${trip.find}`) state.journal[id] = { ...trip, recorded: Math.max(trip.ends, timestamp(entry.recorded)) };
  }
  return state;
}

function trailStatus(trail, { pet, journal, active }) {
  const find = trail.minutes ? pet.mood : 'first';
  const recorded = Object.hasOwn(journal, `${trail.id}:${find}`);
  const requirements = [];
  if (!trail.minutes && recorded) requirements.push('First loop complete');
  if (pet.bond < trail.bond) requirements.push(`Bond ${trail.bond}`);
  if (trail.requires && !Object.values(journal).some((entry) => entry.trail === trail.requires)) requirements.push('Tide Pools page');
  const locked = requirements.join(' + ');
  return { ...trail, recorded, locked, available: !active && !locked };
}

/** Local, wallet-scoped fieldwork. Only wallet residents can start new actions. */
export function createFieldwork({ owner, storage, now = Date.now } = {}) {
  if (typeof owner !== 'string' || !owner.trim()) throw new TypeError('Fieldwork requires a wallet owner');
  const storageKey = `${FIELDWORK_PREFIX}${encodeURIComponent(owner)}`;
  const clockKey = `${storageKey}:clock`;
  let state = emptyState();
  let roster = new Map();
  let sessionOnly = !storage;
  let clockFloor = 0;
  let observed = 0;

  function sync() {
    if (!sessionOnly) {
      try {
        const saved = JSON.parse(storage.getItem(storageKey) ?? 'null');
        if (saved?.version !== undefined && saved.version !== state.version) sessionOnly = true;
        else {
          if (saved?.version === state.version && number(saved.revision) > state.revision) state = readState(saved);
          observed = Math.max(observed, timestamp(Number(storage.getItem(clockKey))));
        }
      } catch {
        sessionOnly = true;
      }
    }
    clockFloor = Math.max(clockFloor, state.clock, observed, timestamp(now()));
    return clockFloor;
  }

  function save(at) {
    state.revision += 1;
    state.clock = at;
    if (!sessionOnly) {
      try {
        storage.setItem(storageKey, JSON.stringify(state));
      } catch {
        sessionOnly = true;
      }
    }
  }

  function setResidents(residents) {
    roster = new Map();
    for (const resident of residents) {
      const key = companionKey(resident);
      if (key) roster.set(key, { ...resident, key, name: safeName(resident.name, key) });
    }
  }

  const selectedKey = () => roster.has(state.selected) ? state.selected : (roster.keys().next().value ?? null);
  const hasFernFind = () => Object.values(state.journal).some((entry) => entry.trail === 'fern');

  function view() {
    const at = sync();
    // Keep readiness across a clock rollback without rewriting concurrent game actions.
    if (state.active && at >= state.active.ends && Math.max(state.clock, observed) < state.active.ends) {
      observed = state.active.ends;
      if (!sessionOnly) {
        try { storage.setItem(clockKey, String(observed)); } catch { sessionOnly = true; }
      }
    }
    const selected = roster.get(selectedKey()) ?? null;
    const pet = state.pets[selected?.key] ?? emptyPet();
    const journal = Object.values(state.journal).sort((a, b) => b.recorded - a.recorded || b.started - a.started);
    const active = state.active && {
      ...state.active,
      name: roster.get(state.active.key)?.name ?? state.active.name,
      remaining: Math.max(0, state.active.ends - at),
    };
    return {
      selected, pet: { ...pet }, residents: [...roster.values()], active, journal,
      trailOptions: TRAILS.map((trail) => trailStatus(trail, { pet, active, journal: state.journal })),
      careRemaining: pet.lastCare === null ? 0 : Math.max(0, pet.lastCare + CARE_INTERVAL - at),
      pinecone: hasFernFind(), sessionOnly,
    };
  }

  function select(key) {
    const at = sync();
    if (!roster.has(key)) return false;
    if (state.selected !== key) {
      state.selected = key;
      save(at);
    }
    return true;
  }

  function care(action, selection) {
    const at = sync();
    const key = selection ?? selectedKey();
    if (!roster.has(key) || !Object.hasOwn(CARE, action) || (action === 'pinecone' && !hasFernFind()) || state.active?.key === key) return null;
    const pet = state.pets[key] ?? emptyPet();
    const { mood, expression, reaction } = CARE[action];
    const earned = pet.bond < MAX_BOND && (pet.lastCare === null || at >= pet.lastCare + CARE_INTERVAL);
    state.selected = key;
    state.pets[key] = { bond: pet.bond + Number(earned), mood, lastCare: earned ? at : pet.lastCare, action };
    save(at);
    return { companion: roster.get(key), expression, reaction, earned };
  }

  function send(trailId, selection) {
    const at = sync();
    const key = selection ?? selectedKey();
    const trail = trails.get(trailId);
    if (!roster.has(key) || !trail) return null;
    const pet = state.pets[key] ?? emptyPet();
    const { available } = trailStatus(trail, { pet, journal: state.journal, active: state.active });
    if (!available) return null;
    const id = `${state.revision + 1}:${at}:${key}:${trail.id}`;
    state.selected = key;
    state.active = { id, key, name: roster.get(key).name, trail: trail.id, find: trail.minutes ? pet.mood : 'first', started: at, ends: at + trail.minutes * MINUTE };
    save(at);
    return { ...state.active };
  }

  function claim(id) {
    const at = sync();
    const trip = state.active;
    if (!trip || trip.id !== id || at < trip.ends) return null;
    const entryId = `${trip.trail}:${trip.find}`;
    const entry = { ...trip, recorded: at };
    const isNew = !Object.hasOwn(state.journal, entryId);
    const pet = state.pets[trip.key] ?? emptyPet();
    const earned = isNew ? Math.min(MAX_BOND - pet.bond, trails.get(trip.trail).reward) : 0;
    const unlockedPinecone = isNew && trip.trail === 'fern' && !hasFernFind();
    if (isNew) {
      state.journal[entryId] = entry;
      state.pets[trip.key] = { ...pet, bond: pet.bond + earned };
    }
    state.active = null;
    save(at);
    return { entry, isNew, earned, unlockedPinecone };
  }

  return { setResidents, view, select, care, send, claim };
}
