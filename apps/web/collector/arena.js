// The Arena mount: routing-free state, a lazy roster and a local record.
//
// The roster is every token the public Solana lists publish
// (apps/proxy/fixtures/arena.json), while the keeper's side can be any creature
// already in the park. A roster of thousands is not a `<select>`: the champion
// is found by search, and only the handful of cards on screen are actually drawn.

import { buildFighter, selectOpponents, simulateDuel } from '../vendor/core/combat.js';
import { arenaHtml, EMPTY_CAREER, readCareer } from './arena-views.js';

export {
  arenaHtml,
  careerHtml,
  championResultHtml,
  fighterCardHtml,
  opponentHtml,
  readCareer,
  reportHtml,
  statsHtml,
  stancesHtml,
  svgDataUrl,
} from './arena-views.js';

const RESULT_LIMIT = 12;

const keyFor = (profile) => `zoofolio:arena:${profile || 'guest'}`;

function loadCareer(storage, profile) {
  try {
    return readCareer(JSON.parse(storage.getItem(keyFor(profile)) ?? 'null'));
  } catch {
    return { ...EMPTY_CAREER };
  }
}

function saveCareer(storage, profile, career) {
  try {
    storage.setItem(keyFor(profile), JSON.stringify(career));
  } catch {
    // A blocked store keeps the record for this visit only.
  }
}

/**
 * Mount the screen. The caller owns routing; this module owns the roster, the
 * selection and the local fight record. It never writes to the app's state.
 */
export function mountArena({
  root,
  getPool = () => [],
  getPreferred = () => null,
  getProfile = () => 'guest',
  storage = globalThis.localStorage,
  loadRoster = async () => ({ assets: [] }),
} = {}) {
  if (!root) throw new TypeError('mountArena needs a root element');
  const state = {
    roster: [], pool: [], suggestions: [], championId: null, opponentId: null,
    stance: 'read', result: null, career: { ...EMPTY_CAREER }, seed: 0, query: '',
    loading: false, loaded: false, shown: false,
  };
  const records = new Map();
  const assets = new Map();
  const metas = new Map();
  const cards = new Map();

  /** The fighting data, without an SVG. Cheap enough for the whole roster. */
  function metaFor(asset) {
    if (!asset?.id) return null;
    if (!metas.has(asset.id)) {
      assets.set(asset.id, asset);
      try {
        metas.set(asset.id, buildFighter(asset, { requirePrice: false, draw: false }));
      } catch {
        metas.set(asset.id, null);
      }
    }
    return metas.get(asset.id);
  }

  /** The complete card, drawn only for the handful on screen. */
  function cardFor(id) {
    if (!id || !assets.has(id)) return null;
    if (!cards.has(id)) {
      try {
        cards.set(id, buildFighter(assets.get(id), { requirePrice: false }));
      } catch {
        cards.set(id, null);
      }
    }
    return cards.get(id);
  }

  function career() {
    const profile = getProfile();
    if (!records.has(profile)) records.set(profile, loadCareer(storage, profile));
    state.career = records.get(profile);
    return state.career;
  }

  function champion() {
    return state.pool.find((fighter) => fighter.id === state.championId) ?? state.pool[0] ?? null;
  }

  function opponent() {
    return state.suggestions.find((pick) => pick.fighter.id === state.opponentId)?.fighter
      ?? state.suggestions[0]?.fighter
      ?? null;
  }

  function buildPool() {
    const incoming = [...(getPool() ?? []), ...state.roster];
    const seen = new Set();
    const pool = [];
    for (const asset of incoming) {
      if (!asset?.id || seen.has(asset.id)) continue;
      const fighter = metaFor(asset);
      if (!fighter) continue;
      seen.add(asset.id);
      pool.push(fighter);
    }
    state.pool = pool;
    const preferred = getPreferred();
    state.championId = pool.some((fighter) => fighter.id === preferred) ? preferred
      : pool.some((fighter) => fighter.id === state.championId) ? state.championId
        : pool[0]?.id ?? null;
  }

  function refreshSuggestions(reset = false) {
    const champ = champion();
    if (!champ) {
      state.suggestions = [];
      return;
    }
    if (reset) state.seed = state.career.battles;
    const picks = selectOpponents(state.pool, champ, { seed: state.seed });
    state.suggestions = picks.length ? picks : selectOpponents(state.roster.map(metaFor).filter(Boolean), champ, { seed: state.seed });
    if (!state.suggestions.some((pick) => pick.fighter.id === state.opponentId)) {
      state.opponentId = state.suggestions[0]?.fighter.id ?? null;
    }
  }

  function searchResults() {
    const needle = state.query.trim().toLowerCase();
    const pool = state.pool;
    if (!needle) return pool.slice(0, RESULT_LIMIT);
    const relevance = (fighter) => {
      const name = fighter.name.toLowerCase();
      const symbol = fighter.symbol.toLowerCase();
      if (name === needle || symbol === needle) return 0;
      if (name.startsWith(needle) || symbol.startsWith(needle)) return 1;
      return 2;
    };
    return pool
      .map((fighter, index) => ({ fighter, index }))
      .filter(({ fighter }) => `${fighter.name} ${fighter.symbol} ${fighter.id}`.toLowerCase().includes(needle))
      .sort((left, right) => relevance(left.fighter) - relevance(right.fighter) || left.index - right.index)
      .slice(0, RESULT_LIMIT)
      .map(({ fighter }) => fighter);
  }

  function paint(focus = '') {
    const champ = champion();
    if (!champ) {
      root.innerHTML = `<header class="arena-head"><a class="arena-back" href="#/home">Park</a><h1>The Arena</h1></header><main class="arena-body"><p class="arena-empty">The arena is being stocked. Come back with a wallet holding a token.</p></main>`;
      return;
    }
    const championCard = cardFor(champ.id);
    if (!championCard) {
      root.innerHTML = `<header class="arena-head"><a class="arena-back" href="#/home">Park</a><h1>The Arena</h1></header><main class="arena-body"><p class="arena-empty">That familiar could not be drawn.</p></main>`;
      return;
    }
    const suggestions = state.suggestions.map((pick) => ({ ...pick, card: cardFor(pick.fighter.id) })).filter((pick) => pick.card);
    const rival = opponent();
    const rivalCard = rival ? cardFor(rival.id) : null;
    root.innerHTML = arenaHtml(state, championCard, suggestions, rivalCard, searchResults());
    if (focus) root.querySelector(focus)?.focus({ preventScroll: true });
  }

  function fight() {
    const champ = champion();
    const rival = opponent();
    if (!champ || !rival) return;
    const left = cardFor(champ.id);
    const right = cardFor(rival.id);
    if (!left || !right) return;
    const result = simulateDuel(left, right, {
      seed: null,
      leftStance: state.stance,
      nonce: String(state.career.battles),
    });
    state.result = result;
    const won = result.winner === 'left';
    const next = {
      ...state.career,
      battles: state.career.battles + 1,
      wins: state.career.wins + (won ? 1 : 0),
      losses: state.career.losses + (won ? 0 : 1),
      streak: won ? state.career.streak + 1 : 0,
      best: Math.max(state.career.best, won ? state.career.streak + 1 : 0),
    };
    const profile = getProfile();
    records.set(profile, next);
    saveCareer(storage, profile, next);
    state.career = next;
    paint('#arena-result-title');
  }

  function choose(id) {
    if (!state.pool.some((fighter) => fighter.id === id)) return;
    state.championId = id;
    state.result = null;
    state.opponentId = null;
    state.query = '';
    state.seed = state.career.battles;
    refreshSuggestions(true);
    paint('#arena-fight');
  }

  function reset() {
    state.result = null;
    state.seed = state.career.battles;
    refreshSuggestions(true);
    paint('#arena-champion-title');
  }

  async function show() {
    state.shown = true;
    root.hidden = false;
    if (!state.loaded && !state.loading) {
      state.loading = true;
      root.innerHTML = `<header class="arena-head"><a class="arena-back" href="#/home">Park</a><h1>The Arena</h1></header><main class="arena-body"><p class="arena-empty" role="status">Reading the Solana roster…</p></main>`;
      try {
        const roster = await loadRoster();
        state.roster = (Array.isArray(roster?.assets) ? roster.assets : []).filter((asset) => asset?.id);
        state.loaded = true;
      } catch {
        state.roster = [];
        state.loaded = true;
      } finally {
        state.loading = false;
      }
    }
    if (!state.shown) return;
    career();
    buildPool();
    refreshSuggestions(true);
    paint('#arena-title');
  }

  function hide() {
    state.shown = false;
    root.hidden = true;
  }

  root.addEventListener('click', (event) => {
    const target = event.target.closest('button');
    if (!target) return;
    if (target.dataset.champion) {
      choose(target.dataset.champion);
    } else if (target.dataset.opponent) {
      state.opponentId = target.dataset.opponent;
      state.result = null;
      paint('#arena-fight');
    } else if (target.dataset.stance) {
      state.stance = target.dataset.stance;
      paint(`[data-stance="${state.stance}"]`);
    } else if (target.id === 'arena-fight') {
      fight();
    } else if (target.id === 'arena-new') {
      reset();
    } else if (target.id === 'arena-again') {
      state.result = null;
      state.seed = state.career.battles;
      fight();
    }
  });

  root.addEventListener('input', (event) => {
    if (event.target.id !== 'arena-search') return;
    state.query = event.target.value ?? '';
    paint('#arena-search');
  });

  return { show, hide, state };
}
