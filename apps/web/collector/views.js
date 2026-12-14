// HTML for the collector screens. Every value goes through escapeHtml or
// displayText (which escapes it), because asset names come from a network.

import { habitatName, habitatFamily } from '../vendor/core/habitat.js';
import { BIOME_ORDER, changeOf, gradeOf, money, snapshotTime, statLines } from './model.js';
import { displayText, escapeHtml as esc, icon } from './type.js';
import { crestOf, crestSvg } from './crests.js';
import { PARK_TILE } from './park-map-geometry.js';
import { resolveCharacterHabitat } from './character-habitat.js';
import { parkFrontage } from './park-frontage.js';
import { habitatDirectory, plateUrl, pocketHabitat, portraitPlacement, TERRAIN_REV } from './pocket-habitat.js';
import { layoutParkRooms } from './park-site.js';
import { residentArt, walkingArt } from './portraits.js';
import { walletRowBalance } from './asset-information.js';

/** A name in the display face; a long one wraps instead of shrinking to fit. */
export function heading(text, { scale = 3 } = {}) {
  return displayText(text, { scale, className: 'head' });
}

const TONE_OF_BIOME = (biome) => `var(--b-${BIOME_ORDER.includes(biome) ? biome : 'quarry'})`;

export function trackerHtml(seen, reachable, { assets = 0 } = {}) {
  const slots = BIOME_ORDER.map((biome) => {
    const lit = seen.includes(biome);
    const locked = !lit && !reachable.has(biome);
    const state = lit ? 'seen' : locked ? 'locked' : 'unseen';
    const label = lit ? `${biome}: seen` : locked ? `${biome}: no asset lives here yet` : `${biome}: not seen yet`;
    return `<li class="slot ${state}" style="--tone:${TONE_OF_BIOME(biome)}" aria-label="${esc(label)}">${icon(locked ? 'lock' : biome, { scale: 4 })}</li>`;
  }).join('');
  const track = BIOME_ORDER.map((biome) => `<i class="${seen.includes(biome) ? 'on' : ''}"></i>`).join('');
  const total = BIOME_ORDER.length;
  const count = `${assets} ${assets === 1 ? 'asset' : 'assets'}`;
  // The collector block: a label and the big share, the bar, the six biomes, then
  // the foot that says both numbers in words. Nothing here is computed twice.
  return `
    <div class="tracker-head">
      <span class="label">Habitats</span>
      ${displayText(`${seen.length}/${total}`, { scale: 3, className: 'share' })}
    </div>
    <div class="track" aria-hidden="true">${track}</div>
    <ol class="slots">${slots}</ol>
    <div class="tracker-foot"><span>${seen.length} of ${total} biomes</span><span>${esc(count)}</span></div>`;
}

/** The count line under the top bar: what the shelf is showing, pluralised. */
export function shelfCountHtml(count) {
  const shown = Math.max(0, Math.trunc(Number(count) || 0));
  return `<span class="count-num">${shown}</span> ${shown === 1 ? 'asset' : 'assets'}`;
}

/** Sort active boosted tokens first by weight, preserving organic order below. */
export function sortWithBoosts(items, boostFor) {
  if (!Array.isArray(items) || !boostFor) return items ?? [];
  return items
    .map((asset, index) => ({ asset, index, boost: boostFor(asset) }))
    .sort((a, b) => (b.boost?.weight ?? 0) - (a.boost?.weight ?? 0) || (b.boost?.expiresAt ?? 0) - (a.boost?.expiresAt ?? 0) || a.index - b.index)
    .map(({ asset }) => asset);
}

const BOOST_LABELS = { spotlight: 'Spotlight', featured: 'Featured', crown: 'Park Crown' };

export function boostBannerHtml(boost) {
  if (!boost) return '';
  const tier = BOOST_LABELS[boost.tier] ?? 'Boosted';
  const until = Number.isFinite(boost.expiresAt)
    ? new Date(boost.expiresAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' }) + ' UTC'
    : '';
  const note = boost.tagline ? `<p class="boost-tagline">${esc(boost.tagline)}</p>` : '';
  return `<div class="boost-banner-head"><strong>Boosted in Wildlife</strong><span>${esc(tier)}${until ? ` · until ${esc(until)}` : ''}</span></div>${note}`;
}

/** A plate in the collection grid: its habitat, its class, its name, its price. */
export function shelfTileHtml(asset, { kept = false, still = null, boost = null } = {}) {
  const { biome, motion } = resolveCharacterHabitat(asset);
  const swimming = motion === 'swim';
  const pocket = pocketHabitat(asset.id, biome, swimming);
  const placement = pocket && portraitPlacement(pocket, swimming);
  const position = placement ? ` style="width:${placement.size}%;left:${placement.left}%;bottom:${placement.bottom}%"` : '';
  const change = changeOf(asset.change24hPct);
  const crest = crestOf(asset);
  const picture = still
    ? `<img src="${esc(still)}" alt="" width="176" height="176" loading="lazy" decoding="async">`
    : `<span class="tile-portrait"${position}>${residentArt(asset, 78)}</span>`;
  return `
    <button class="tile" type="button" data-id="${esc(asset.id)}" style="--tone:${TONE_OF_BIOME(biome)};--crest:${crest.primary}"${pocket ? ' data-habitat-style="pocket"' : ''}${boost ? ' data-boosted="true"' : ''}>
      <span class="tile-art${still ? ' has-still' : ''}" style="--plate:url('${plateUrl(asset.id, biome)}')">${picture}${crestSvg(crest, { scale: 2.4, className: 'crest-badge' })}${boost ? '<span class="boost-tag">Boosted</span>' : ''}${kept ? `<span class="kept-tag">${icon('check')}kept</span>` : ''}</span>
      <span class="tile-class">${asset.catalogued === false ? esc(habitatName(biome)) : esc(asset.assetClass)}</span>
      <span class="tile-name">${esc(asset.name)}</span>
      <span class="tile-px">${asset.catalogued === false ? 'Wallet discovery' : `
        <span class="price">${esc(money(asset.priceUsd))}</span>
        <span class="chg ${change.dir}">${change.dir === 'flat' ? '' : icon(change.dir)}${esc(change.text)}</span>
      `}</span>
    </button>`;
}

export function typesHtml(habitat) {
  return [['biome', habitat.biome], ['weather', habitat.weather]]
    .map(([kind, value]) => `<span class="type ${kind}" style="--tone:${kind === 'biome' ? TONE_OF_BIOME(value) : 'var(--muted)'}">${icon(value)}${displayText(kind === 'biome' ? habitatName(value) : value, { scale: 2 })}</span>`)
    .join('');
}

export function slabHtml(familiar, { generation }) {
  if (familiar.snapshot.source === 'discovered') {
    const { mint, metadataSource, discoveredAt } = familiar.provenance;
    const date = discoveredAt && Number.isFinite(Date.parse(discoveredAt))
      ? `<p class="discovery-date">First seen <time datetime="${esc(discoveredAt)}">${esc(new Date(discoveredAt).toLocaleDateString(undefined, { dateStyle: 'medium' }))}</time></p>`
      : '';
    return `<div class="discovery-note"><strong>Wallet discovery</strong><p>${metadataSource === 'coingecko' ? 'Token metadata verified by CoinGecko.' : 'Found on Solana mainnet.'} Security score unavailable.</p>${date}<a href="https://explorer.solana.com/address/${encodeURIComponent(mint)}">Inspect mint ${esc(mint.slice(0, 5))}…${esc(mint.slice(-5))}</a></div>`;
  }
  const grade = gradeOf(familiar.traits);
  const missing = (familiar.snapshot.missing ?? []).filter((key) => key !== 'priceUsd' && key !== 'change24hPct');
  const rows = generation === 2
    ? [
      ['Parents', familiar.lineage.parents.map((parent) => parent.symbol).join(' + ')],
      ['Lineage', `${familiar.lineage.lineageHash.slice(0, 16)}…`],
      ['Genome', `${familiar.genome.genomeHash.slice(0, 16)}…`],
    ]
    : [
      ['Genome', `${familiar.genome.genomeHash.slice(0, 16)}…`],
      ['Snapshot', snapshotTime(familiar.snapshot.capturedAt)],
    ];
  if (missing.length) rows.push(['Fallback', missing.join(', ')]);
  return `
    <div class="grade tone-${grade.tone}">
      <span class="grade-score" data-count="${esc(grade.score)}">${displayText(grade.score, { scale: 5 })}</span>
      ${displayText(grade.word, { scale: 2, className: 'grade-word' })}
    </div>
    <dl class="cert">
      <div><dt>Health</dt><dd>security score ${esc(grade.score)}/100</dd></div>
      ${rows.map(([label, value]) => `<div><dt>${esc(label)}</dt><dd class="mono">${esc(value)}</dd></div>`).join('')}
    </dl>`;
}

export function marketHtml(snapshot, modeLabel, attribution) {
  const change = changeOf(snapshot.change24hPct);
  return `
    <span class="label">Price${modeLabel ? ` · ${esc(modeLabel)}` : ''}</span>
    <span class="market-row">
      ${heading(money(snapshot.priceUsd), { scale: 3, max: 230 })}
      <span class="chg ${change.dir}">${change.dir === 'flat' ? '' : icon(change.dir)}${esc(change.text)} <small>24h</small></span>
    </span>
    ${attribution ? `<span class="credit">${esc(attribution)}</span>` : ''}`;
}

const SEGMENTS = 10;

/**
 * The level bar under the creature's name: wisdom, 1 to 5, as five segments.
 * A toy's progress bar, filled from the familiar's own age, not from decoration.
 */
export function levelHtml(wisdom) {
  const filled = Math.max(1, Math.min(5, Math.round(Number(wisdom) || 1)));
  const segments = Array.from({ length: 5 }, (_, index) => `<i class="${index < filled ? 'on' : ''}"></i>`).join('');
  return `<span class="level-track" aria-hidden="true">${segments}</span><span class="level-num">level ${filled}</span>`;
}

export function linesHtml(traits) {
  return statLines(traits).map((line) => {
    const cost = line.pips
      ? line.pips.map((on) => `<i class="${on ? 'on' : ''}"></i>`).join('')
      : Array.from({ length: SEGMENTS }, (_, index) => `<i class="${index < Math.round(line.bar * SEGMENTS) ? 'on' : ''}"></i>`).join('');
    return `
      <li class="line ${line.key}">
        <span class="line-main">
          <span class="line-name">${esc(line.label)}</span>
          <span class="line-detail">${esc(line.detail)}</span>
          <span class="cost ${line.pips ? 'pips' : 'bar'}" aria-hidden="true">${cost}</span>
        </span>
        <span class="line-value">${displayText(line.value, { scale: 2 })}</span>
      </li>`;
  }).join('');
}

export function mateRowHtml(asset, still) {
  const biome = resolveCharacterHabitat(asset).biome;
  const crest = crestOf(asset);
  return `
    <button class="mate" type="button" data-id="${esc(asset.id)}" style="--tone:${TONE_OF_BIOME(biome)};--crest:${crest.primary};--pat:var(--pat-${crest.pattern})">
      <span class="thumb small${still ? ' has-still' : ''}">${still ? `<img src="${esc(still)}" alt="" width="72" height="72">` : icon(biome, { scale: 4 })}${crestSvg(crest, { scale: 2, className: 'crest-badge' })}</span>
      <span class="row-main"><span class="row-name">${esc(asset.name)}</span><span class="row-sub">${esc(asset.symbol)} · ${esc(asset.assetClass)}</span></span>
      ${icon('breed', { scale: 3, className: 'mate-go' })}
    </button>`;
}

// --- the park ---------------------------------------------------------------

const sparkPips = [[4, -5.8], [7, -1.6], [5.1, 3.2]];
export function characterOrnament({ gemTier = 0, gemColor, sparks = 0 } = {}, size, swimming, roomSize, { crown = false } = {}) {
  if (!gemTier && !sparks && !crown) return '';
  const gem = gemTier ? `<g class="park-gem" data-gem-tier="${esc(gemTier)}">
    <path d="M0-4.3 3.6-1.6 2.5 2.1 0 3.9-2.5 2.1-3.6-1.6Z" fill="${esc(gemColor)}" stroke="#3b3049" stroke-width=".65"/>
    ${gemTier >= 2 ? '<path d="M0-4.3 1-1 0 3.9-3.6-1.6Z" fill="#fff9e3" opacity=".55"/>' : ''}
    ${gemTier >= 3 ? '<path d="M1-1 3.6-1.6 2.5 2.1 0 3.9Z" fill="#3b3049" opacity=".22"/>' : ''}
    <path d="m-1.6-1.2 .9-.6" fill="none" stroke="#fffdf5" stroke-width=".8" stroke-linecap="round"/>
  </g>` : '';
  const pips = sparkPips.slice(0, sparks).map(([x, y]) => `<path class="park-spark" transform="translate(${x} ${y})" d="M0-1.6.45-.45 1.6 0 .45.45 0 1.6-.45.45-1.6 0-.45-.45Z" fill="#fff4bc" stroke="#655343" stroke-width=".35"/>`).join('');
  const crownMark = crown ? `<g class="park-crown" transform="translate(${-size * .37} ${-size * .34}) scale(${size / roomSize})">
    <path d="M-5.2 2.2-6-3.2-2.4-.5 0-4.2 2.4-.5 6-3.2 5.2 2.2Z" fill="#ffcc4d" stroke="#533912" stroke-width=".75" stroke-linejoin="round"/>
    <circle cx="0" cy="-4.6" r=".85" fill="#fff7d6"/>
    <circle cx="-6" cy="-3.5" r=".7" fill="#fff7d6"/>
    <circle cx="6" cy="-3.5" r=".7" fill="#fff7d6"/>
  </g>` : '';
  const ornament = (gem || pips)
    ? `<g class="park-ornament" pointer-events="none" transform="translate(${size * (swimming ? .38 : .37)} ${size * (swimming ? -.48 : -.60)}) scale(${size / roomSize})">${gem}${pips}</g>`
    : '';
  return `${crownMark}${ornament}`;
}

/** Only construct the expensive layers when the camera reaches this room. */
export function habitatRoomArt({ biome, resident, motion = 'walk', plan }, { x, y }) {
  const { xStep, yStep, sprite, slots } = PARK_TILE;
  const roomSize = (xStep[0] + yStep[0]) * .36;
  const swimming = motion === 'swim';
  const size = roomSize * (swimming ? .70 : 1) * (resident.appearance?.scale ?? 1);
  const wake = swimming ? '<path d="M-10 -.7Q-5 3 2 2.4M-8 1.8Q-4 4.2 .5 4" fill="none" stroke="#dcfff6" stroke-width="1.2" stroke-linecap="round" opacity=".8"/>' : '';
  const tile = Object.hasOwn(slots, biome) ? biome : habitatFamily(biome);
  const pocket = pocketHabitat(resident.id, tile);
  const detail = `collector/${habitatDirectory(resident.id, tile)}/tile.webp?v=${TERRAIN_REV}`;
  const overview = pocket?.signature ? detail : `collector/terrain/rooms/${tile}.webp?v=${TERRAIN_REV}`;
  const [sx, sy] = slots[tile];
  const symbol = Array.from(resident.symbol || resident.name);
  const label = symbol.length > 9 ? symbol.slice(0, 8).join('') + '…' : symbol.join('');
  // Keep the atlas outside the anchor so assistive focus follows the floor,
  // instead of including the uncropped sprite sheet in every link's bounds.
  return {
    tile: `<svg transform="translate(${x} ${y})" class="habitat-art" aria-hidden="true" x="${-sprite.originX / sprite.scale}" y="${-sprite.originY / sprite.scale}" width="${sprite.width / sprite.scale}" height="${sprite.height / sprite.scale}" viewBox="${sx} ${sy} ${sprite.width} ${sprite.height}" overflow="hidden">
        <image href="${overview}" data-src="${overview}" x="${sx}" y="${sy}" width="${sprite.width}" height="${sprite.height}"/>
        <image data-detail-src="${detail}" x="${sx}" y="${sy}" width="${sprite.width}" height="${sprite.height}"/>
      </svg>`,
    marker: `<g class="habitat-marker" aria-hidden="true">
        <g class="park-critter" data-resident="${esc(resident.id)}" data-motion="${esc(motion)}" data-body-plan="${esc(plan ?? '')}">
          ${wake}<g transform="translate(${-size / 2} ${-size * (swimming ? .70 : .875)})"${swimming ? ' mask="url(#park-swim-surface)"' : ''}>${walkingArt(resident, size)}</g>
          ${characterOrnament(resident.appearance, size, swimming, roomSize, { crown: Boolean(resident.crown) })}
          ${swimming ? '<path d="M-4.8 .5Q-.8 2.4 4.1 .6" fill="none" stroke="#dcfff6" stroke-width=".8" opacity=".8"/>' : ''}
        </g>
        <text class="habitat-name" x="0" y="21">${esc(label)}</text>
      </g>`,
  };
}

/** Permanent floor geometry preserves painter order, keyboard focus and every wallet link. */
export function habitatMapSvg(habitats, layout = habitats.length && layoutParkRooms(habitats.length)) {
  if (!habitats.length) return '';
  const { positions, left, right, top, bottom, scale, tx, ty } = layout;
  const plots = habitats.map((habitat, index) => ({ ...habitat, ...positions[index], index }));
  const points = PARK_TILE.corners.map((corner) => corner.join(',')).join(' ');
  const waterline = plots.some(({ motion }) => motion === 'swim') ? `<defs>
    <linearGradient id="park-swim-fade" x2="0" y2="1" gradientUnits="userSpaceOnUse">
      <stop offset=".68" stop-color="white"/><stop offset=".77" stop-color="white" stop-opacity=".48"/>
      <stop offset=".90" stop-color="white" stop-opacity="0"/>
    </linearGradient>
    <mask id="park-swim-surface" maskContentUnits="objectBoundingBox">
      <rect width="1" height="1" fill="url(#park-swim-fade)"/>
    </mask></defs>` : '';
  const rooms = [...plots].sort((a, b) => a.y - b.y).map(({ biome, resident, index, x, y }) => {
    const title = esc(`${resident.name} · ${habitatName(biome)}`);
    return `<a class="habitat-link" href="#/f/${esc(encodeURIComponent(resident.id))}" data-slot="${index}" data-biome="${esc(biome)}" data-resident-id="${esc(resident.id)}" transform="translate(${x} ${y})" aria-label="${title}">
      <title>${title}</title>
      <polygon class="habitat-floor" points="${points}"/>
    </a>`;
  }).join('');
  return `${waterline}${parkFrontage(plots, { scale, tx, ty, spacing: layout.spacing ?? 1 })}<g class="park-rooms" transform="translate(${tx} ${ty}) scale(${scale})">
    <rect class="park-extent" x="${left}" y="${top}" width="${right - left}" height="${bottom - top}" fill="none" pointer-events="none" aria-hidden="true"/>
    ${rooms}</g>`;
}

// A missing stake check can leave every visible balance intact. Explain it
// beside Refresh in Wallet and Menu. Reserve Home's extra row for outages.
export function walletSyncLabels(mode, snapshot) {
  if (mode === 'loading') return { status: 'Updating…', home: '' };
  if (mode === 'live') return { status: 'Wallet live', home: '' };
  if (mode === 'partial') {
    const tokens = snapshot?.unverifiedMints?.length;
    const stake = snapshot?.stakingStatus !== 'complete';
    const status = tokens && stake ? 'Tokens and stake unverified'
      : tokens ? 'Some tokens unverified' : 'SKR stake unverified';
    return { status, home: '' };
  }
  if (!snapshot) return { status: 'Retry wallet', home: 'Wallet offline' };
  const date = new Date(snapshot.checkedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  return { status: `Saved · ${date}`, home: 'Saved balances' };
}

export function residentsHtml(owned, { detailed = false, snapshot } = {}) {
  if (!owned.length) return '<li class="park-notice">This wallet has no holdings.</li>';
  return owned.map((asset) => {
    const href = `#/f/${encodeURIComponent(asset.id)}`;
    const caption = asset.catalogued ? 'Open familiar' : 'Meet discovered familiar';
    const ticker = !asset.catalogued && asset.mint ? `${asset.mint.slice(0, 5)}…${asset.mint.slice(-5)}` : asset.symbol;
    const subtitle = snapshot ? ticker : caption;
    const balance = snapshot ? `<strong class="resident-balance">${walletRowBalance(asset, snapshot)}</strong>` : '';
    return `<li><a class="resident" href="${esc(href)}">
      ${residentArt(asset, detailed ? 44 : 26)}
      <span class="resident-name">${esc(asset.name)}${detailed ? `<small>${esc(subtitle)}</small>` : ''}</span>
      ${balance}
    </a></li>`;
  }).join('');
}

/**
 * The two goals the reference puts under its patronage bar: a green key with its
 * count, and the label hanging from it on a ribbon. Filled from the same counts as
 * everything else — catch five creatures, live in three places — and a goal that is
 * met says so instead of asking again.
 */
export function goalsHtml({ residents = 0, biomes = 0 } = {}) {
  const goal = (done, label, have, want, mark = 'spark') => `
      <li class="goal${done ? ' done' : ''}">
        <span class="goal-key">
          ${icon(done ? 'check' : mark, { scale: 2.2, className: 'goal-ic' })}
          <b class="goal-n">${Math.min(have, want)}/${want}</b>
        </span>
        <span class="goal-ribbon">${esc(label)}</span>
      </li>`;
  return [
    goal(residents >= 5, 'Hold 5 assets', residents, 5, 'spark'),
    goal(biomes >= 3, 'Reach 3 biomes', biomes, 3, 'garden'),
  ].join('');
}
