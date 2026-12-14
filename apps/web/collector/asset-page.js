import { habitatFamily } from '../vendor/core/habitat.js';
import { resolveCharacterHabitat } from './character-habitat.js';
import { paintBrowsePosition } from './asset-context.js';
import { createHabitatZoom } from '../baked/gestures.js';
import { crestSvg } from './crests.js';
import { habitatSky } from './habitat-sky.js';
import { plateUrl, pocketHabitat, portraitPlacement } from './pocket-habitat.js';
import { HINT } from './pet-reactions.js';
import { residentArt } from './portraits.js';
import { isMint, SOL } from './wallet-amount.js';
import { SKR_MINT } from './skr-panel.js';
import { heading, levelHtml, typesHtml } from './views.js';
import { familiar as bundledFamiliar } from '../local-engine.js';

// Keep a ready proxy result, but never block the slide on a slow request.
// Both sources retain their attribution. A later proxy reply stays in the
// caller's cache for the next visit, without replacing the current scene.
export function readAssetPage(id, remote, embedded = bundledFamiliar) {
  return Promise.any([remote(id), embedded(id)]);
}

// The moving neighbour and the live page share their first frame.
export function paintAssetFace(root, { familiar, habitatSpec, crests, actionMint, generation = 1 }) {
  const $ = id => root.querySelector('#' + id);
  root.dataset.source = familiar.snapshot.source ?? 'catalogue';
  $('dock').hidden = !isMint(actionMint);
  const boostBtn = $('asset-boost');
  if (boostBtn) boostBtn.hidden = generation !== 1 || !isMint(actionMint);
  $('asset-unavailable').hidden = generation !== 1 || !$('dock').hidden;
  $('asset-native-note').hidden = actionMint !== SOL || familiar.snapshot.id === 'solana';
  $('asset-skr').hidden = actionMint !== SKR_MINT;
  $('stage').innerHTML = `<div class="stage-fallback"><div class="creature">${residentArt(familiar, 96)}<svg class="fallback-charm" viewBox="-32 -64 64 64" aria-hidden="true"></svg></div></div>`;
  const id = familiar.snapshot.id;
  const swimming = resolveCharacterHabitat(familiar).motion === 'swim';
  const pocket = pocketHabitat(id, habitatSpec.biome, swimming);
  root.dataset.habitatStyle = pocket ? 'pocket' : 'park';
  $('stage').style.setProperty('--plate', `url("${plateUrl(id, habitatSpec.biome)}")`);
  root.style.setProperty('--habitat-sky', `url("${habitatSky(habitatSpec.biome, id)}")`);
  if (pocket) {
    const { size, bottom, left } = portraitPlacement(pocket, swimming);
    const style = $('stage').querySelector('.creature').style;
    style.width = style.height = `${size}cqmin`;
    style.bottom = `${bottom}cqmin`;
    style.left = `calc(50% + ${left - 50}cqmin)`;
  }
  $('stage').closest('.hero').dataset.weather = habitatSpec.weather;
  $('crest').innerHTML = crests.map((crest) => crestSvg(crest, { scale: crests.length > 1 ? 2 : 3, className: `mood-${crest.mood}` })).join('');
  root.style.setProperty('--pat', `var(--pat-${crests[0].pattern})`);
  root.style.setProperty('--crest', crests[0].primary);
  root.style.setProperty('--b', `var(--b-${habitatFamily(habitatSpec.biome)})`);
  root.style.setProperty('--crest-2', (crests[1] ?? crests[0]).primary);
  $('name').innerHTML = heading(familiar.snapshot.name, { scale: 4, max: 340 });
  const symbol = $('asset-symbol');
  symbol.textContent = familiar.snapshot.symbol ?? '';
  symbol.hidden = !symbol.textContent || symbol.textContent === familiar.snapshot.name;
  $('types').innerHTML = typesHtml(habitatSpec);
}

export function paintCreatureIntro(root, familiar, sheet, generation = 1, preview = false) {
  const $ = id => root.querySelector(preview ? `[data-preview="${id}"]` : '#' + id);
  const discovered = familiar.snapshot.source === 'discovered';
  const species = sheet?.visualIdentity?.species ??
    (sheet?.id === 'solana' ? 'shorebird' : sheet?.plan ?? familiar.traits.speciesLabel);
  const assetClass = discovered ? 'Solana token' : familiar.snapshot.assetClass?.replaceAll('-', ' ');
  $('sub').textContent = [species, generation === 2 ? 'offspring' : assetClass].filter(Boolean).join(' · ');
  $('hint').textContent = sheet?.medium === 'water' || sheet?.plan === 'swimmer'
    ? 'Tap the water to call · tap again to play · hold to rest' : HINT;
  $('lore').hidden = !sheet?.lore;
  if (sheet?.lore) {
    const epithet = root.ownerDocument.createElement('b');
    epithet.textContent = sheet.epithet;
    $('lore').replaceChildren(epithet, ` · ${sheet.visualIdentity?.cue ?? sheet.lore}`);
  }
  $('level').innerHTML = levelHtml(familiar.traits.wisdom);
  $('level').hidden = discovered;
}

// Start with the unpopulated screen, never a copy of the active wallet form,
// WebGL canvas or previous token's numbers. Only the live page can take input.
export function assetPreview(template, { creature, face, sheet, saved, position, renderInformation }) {
  const page = template.cloneNode(true);
  const $ = id => page.querySelector('#' + id);
  const { familiar } = face;
  const discovered = familiar.snapshot.source === 'discovered';
  page.hidden = false;
  paintAssetFace(page, face);
  const zoom = createHabitatZoom(page.ownerDocument);
  zoom.zoomOut.disabled = true;
  $('stage').append(zoom.group);
  paintBrowsePosition(page, position);
  for (const id of ['photo-controls', 'card-open']) $(id).hidden = false;
  $('overview-tab').setAttribute('aria-selected', String(!creature));
  $('creature-tab').setAttribute('aria-selected', String(creature));
  $('asset-overview').hidden = creature;
  $('creature-profile').hidden = !creature;
  if (creature) {
    paintCreatureIntro(page, familiar, sheet);
    $('fieldwork-familiar').hidden = false;
    $('preview-offspring').hidden = discovered;
    $('chain').hidden = discovered;
    $('save-wildlife').setAttribute('aria-pressed', String(saved));
    if (saved) $('save-wildlife').textContent = 'Sighting logged';
  }
  renderInformation(page);
  // Keep the unique SVG clip paths. Scope all HTML hooks to this inert copy.
  page.removeAttribute('id');
  for (const element of page.querySelectorAll('[id]')) {
    if (element.closest('svg')) continue;
    element.dataset.preview = element.id;
    element.removeAttribute('id');
  }
  const layer = page.ownerDocument.createElement('div');
  layer.className = 'asset-preview';
  // The outer surface can accept the next swipe during the glide. All
  // controls inside remain inert, including the preview's wallet buttons.
  page.inert = true;
  layer.setAttribute('aria-hidden', 'true');
  layer.append(page);
  return layer;
}
