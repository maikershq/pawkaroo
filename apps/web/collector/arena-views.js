// The Arena's HTML, kept out of the mount so a ten-thousand-token roster can be
// reasoned about without scrolling past the card markup. Every value here is
// escaped and every function is pure.

import { duelSummary, STANCES, STANCE_ORDER } from '../vendor/core/combat.js';
import { escapeHtml } from './type.js';

const FAMILY_LABEL = Object.freeze({
  quarry: 'Quarry',
  courtyard: 'Courtyard',
  garden: 'Garden',
  forge: 'Forge',
  shrine: 'Shrine',
  sea: 'Sea',
});

const STAT_MAX = Object.freeze({ attack: 80, defense: 50, speed: 30, health: 200 });
export const EMPTY_CAREER = Object.freeze({ wins: 0, losses: 0, streak: 0, best: 0, battles: 0 });

export const svgDataUrl = (svg) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

export function readCareer(raw) {
  if (!raw || typeof raw !== 'object') return { ...EMPTY_CAREER };
  const number = (value) => (Number.isFinite(value) && value >= 0 ? Math.trunc(value) : 0);
  return {
    wins: number(raw.wins),
    losses: number(raw.losses),
    streak: number(raw.streak),
    best: number(raw.best),
    battles: number(raw.battles),
  };
}

function statBar(label, value, max) {
  const share = Math.max(0, Math.min(1, value / max));
  return `<span class="arena-stat"><span class="arena-stat-label">${label}</span><span class="arena-stat-track" aria-hidden="true"><i style="width:${(share * 100).toFixed(1)}%"></i></span><b>${value}</b></span>`;
}

export function statsHtml(fighter) {
  return [
    statBar('ATK', fighter.stats.attack, STAT_MAX.attack),
    statBar('DEF', fighter.stats.defense, STAT_MAX.defense),
    statBar('SPD', fighter.stats.speed, STAT_MAX.speed),
    statBar('HP', fighter.stats.health, STAT_MAX.health),
  ].join('');
}

export function fighterCardHtml(fighter, { side = '', compact = false } = {}) {
  const name = escapeHtml(fighter.name);
  const symbol = escapeHtml(fighter.symbol);
  const family = FAMILY_LABEL[fighter.family] ?? fighter.family;
  return `
    <article class="arena-card${compact ? ' compact' : ''}" data-side="${escapeHtml(side)}" data-fighter="${escapeHtml(fighter.id)}">
      <header class="arena-card-head">
        <span class="arena-card-family">${escapeHtml(family)}</span>
        <span class="arena-card-rating">${fighter.rating}</span>
      </header>
      <div class="arena-card-art">
        <img src="${svgDataUrl(fighter.svg)}" alt="${name} familiar" width="160" height="160" loading="lazy" decoding="async">
      </div>
      <div class="arena-card-name"><strong>${name}</strong><span>${symbol}</span></div>
      <div class="arena-card-stats" aria-label="Attack ${fighter.stats.attack}, defence ${fighter.stats.defense}, speed ${fighter.stats.speed}, health ${fighter.stats.health}">
        ${statsHtml(fighter)}
      </div>
      <p class="arena-move"><span>${escapeHtml(fighter.signature.name)}</span>${escapeHtml(fighter.signature.text)}</p>
    </article>`;
}

export function opponentHtml(fighter, why, { selected = false } = {}) {
  return `
    <button class="arena-opponent" type="button" data-opponent="${escapeHtml(fighter.id)}" aria-pressed="${selected ? 'true' : 'false'}">
      <img src="${svgDataUrl(fighter.svg)}" alt="" width="72" height="72" loading="lazy" decoding="async">
      <span class="arena-opponent-copy">
        <strong>${escapeHtml(fighter.name)}</strong>
        <span>${escapeHtml(FAMILY_LABEL[fighter.family] ?? fighter.family)} · rating ${fighter.rating}</span>
        <small>${escapeHtml(why)}</small>
      </span>
      <span class="arena-opponent-mark" aria-hidden="true">${selected ? '✓' : '›'}</span>
    </button>`;
}

export function championResultHtml(meta, { selected = false } = {}) {
  return `<button class="arena-search-result" type="button" data-champion="${escapeHtml(meta.id)}" aria-pressed="${selected ? 'true' : 'false'}">
    <span><strong>${escapeHtml(meta.name)}</strong><small>${escapeHtml(meta.symbol)} · ${escapeHtml(FAMILY_LABEL[meta.family] ?? meta.family)} · rating ${meta.rating}</small></span>
    <span aria-hidden="true">${selected ? '✓' : '›'}</span>
  </button>`;
}

export function stancesHtml(selected) {
  return STANCE_ORDER.map((id) => {
    const stance = STANCES[id];
    return `<button class="arena-stance" type="button" data-stance="${id}" aria-pressed="${id === selected ? 'true' : 'false'}">
      <strong>${escapeHtml(stance.label)}</strong>
      <span>${escapeHtml(stance.blurb)}</span>
    </button>`;
  }).join('');
}

export function careerHtml(career) {
  return `<span><b>${career.wins}</b> won</span><span><b>${career.losses}</b> lost</span><span>best streak <b>${career.best}</b></span>${career.streak > 1 ? `<span><b>${career.streak}</b> in a row</span>` : ''}`;
}

function hpBar(side, name, hp, maxHp) {
  const pct = Math.max(0, Math.min(100, (hp / maxHp) * 100));
  return `<div class="arena-hp" data-side="${side}">
    <span class="arena-hp-name">${escapeHtml(name)}</span>
    <span class="arena-hp-track" role="img" aria-label="${hp} of ${maxHp} health"><i style="width:${pct.toFixed(1)}%"></i></span>
    <b>${hp}/${maxHp}</b>
  </div>`;
}

export function reportHtml(result, champion, opponent, career) {
  const won = result.winner === 'left';
  const heading = result.winner === 'draw' ? 'Neither familiar gives ground.' : won ? 'Your familiar holds the ground.' : 'Your familiar yields the ground.';
  const kicker = result.winner === 'draw' ? 'Draw' : won ? 'Victory' : 'Defeat';
  const log = result.log.map((entry) => {
    if (entry.kind === 'round') return `<li class="arena-round">${escapeHtml(entry.text)}</li>`;
    const side = entry.side === 'left' ? 'you' : 'them';
    return `<li class="arena-log ${escapeHtml(entry.kind)}" data-side="${side}">${escapeHtml(entry.text)}</li>`;
  }).join('');
  return `
    <section class="arena-report" aria-labelledby="arena-result-title">
      <div class="arena-report-top">
        <div>
          <p class="arena-kicker">${kicker}</p>
          <h2 id="arena-result-title" tabindex="-1">${heading}</h2>
          <p>${escapeHtml(duelSummary(result, champion.name, opponent.name))}</p>
        </div>
        <span class="arena-seed" title="Reproduce this exact fight">seed ${result.seed}</span>
      </div>
      <div class="arena-hp-pair">
        ${hpBar('left', champion.name, result.left.hp, result.left.maxHp)}
        ${hpBar('right', opponent.name, result.right.hp, result.right.maxHp)}
      </div>
      <div class="arena-lineup">
        ${fighterCardHtml(champion, { side: 'left', compact: true })}
        <span class="arena-versus" aria-hidden="true">vs</span>
        ${fighterCardHtml(opponent, { side: 'right', compact: true })}
      </div>
      <ol class="arena-log-list" aria-label="Fight log">${log}</ol>
      <p class="arena-career">${careerHtml(career)}</p>
      <div class="arena-report-actions">
        <button type="button" class="arena-primary" id="arena-again">Fight again</button>
        <button type="button" class="arena-secondary" id="arena-new">New challengers</button>
      </div>
    </section>`;
}

function pickerHtml(state, champion, suggestions, opponent, results) {
  return `
    <section class="arena-pick" aria-labelledby="arena-champion-title">
      <div class="arena-section-head">
        <div><p class="arena-kicker">Your familiar</p><h2 id="arena-champion-title">Choose a fighter</h2></div>
        <span class="arena-band">${escapeHtml(FAMILY_LABEL[champion.family] ?? champion.family)}</span>
      </div>
      ${fighterCardHtml(champion, { side: 'left' })}
      <label class="arena-search" for="arena-search">Find a familiar
        <input id="arena-search" type="search" value="${escapeHtml(state.query)}" placeholder="Search ${state.pool.length.toLocaleString('en-US')} tokens by name, symbol or id" autocomplete="off" spellcheck="false">
      </label>
      <div class="arena-search-results" role="list" aria-label="Familiar search results">${results.map((meta) => championResultHtml(meta, { selected: meta.id === champion.id })).join('')}</div>
    </section>
    <section class="arena-challengers" aria-labelledby="arena-challengers-title">
      <div class="arena-section-head">
        <div><p class="arena-kicker">Every token the market lists</p><h2 id="arena-challengers-title">Three challengers</h2></div>
        <span class="arena-band">${state.roster.length.toLocaleString('en-US')} in the pen</span>
      </div>
      <div class="arena-opponent-list">${suggestions.map((pick) => opponentHtml(pick.card, pick.why, { selected: pick.fighter.id === opponent?.id })).join('')}</div>
    </section>
    <section class="arena-orders" aria-labelledby="arena-orders-title">
      <div class="arena-section-head">
        <div><p class="arena-kicker">Before the bell</p><h2 id="arena-orders-title">Choose your order</h2></div>
      </div>
      <div class="arena-stance-list" role="group" aria-label="Fight order">${stancesHtml(state.stance)}</div>
      <button type="button" class="arena-primary" id="arena-fight"${opponent ? '' : ' disabled'}>Fight ${opponent ? escapeHtml(opponent.name) : 'a challenger'}</button>
      <p class="arena-career" id="arena-status" role="status">${careerHtml(state.career)}</p>
    </section>`;
}

export function arenaHtml(state, champion, suggestions, opponent, results = []) {
  return `
    <header class="arena-head">
      <a class="arena-back" href="#/home">Park</a>
      <div><p class="arena-kicker">What is living in your wallet?</p><h1 id="arena-title" tabindex="-1">The Arena</h1></div>
      <span class="arena-record" aria-label="Arena record">${state.career.wins}–${state.career.losses}</span>
    </header>
    <main class="arena-body">
      ${state.result ? reportHtml(state.result, champion, opponent, state.career) : pickerHtml(state, champion, suggestions, opponent, results)}
    </main>
    <p class="arena-foot">Every fighter is generated from its own token. No stake, no wallet signature, no server clock. Data by <a href="https://www.coingecko.com/en/api" target="_blank" rel="noopener noreferrer">Coingecko API</a>.</p>`;
}

