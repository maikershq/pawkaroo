// The collector UI: engine and habitats dressed in trading-card language.
// Hash routes cover Home, Settings, Wildlife, familiars and offspring so Android's back
// button walks back inside the webview. Home is the park; the shelf moved to
// Wildlife (owner, 2026-12-12).

import { adoptRequestUrl, arena as arenaOf, assets as assetsOf, boosts as boostsOf, breed as breedOf, characterMarkets, cosmetics as cosmeticsOf, familiar as familiarOf, meta as metaOf, parkTraffic, parkWallet, walletRequest, reply as replyOf, solanaPayLink } from '../engine.js';
import { appearanceKey, createMarketBook } from './character-market-book.js';
import { characterAppearance } from './character-appearance.js';
import { appearanceFactsHtml } from './appearance-facts.js';
import { mountAssetInformation, unverifiedBalance } from './asset-information.js';
import { mountAssetSections } from './asset-sections.js';
import { mountAssetTurn } from './asset-turn.js';
import { assetPreview, paintAssetFace, paintCreatureIntro, readAssetPage } from './asset-page.js';
import { assetOrder, assetOrigin, browsePosition, filterAssets, paintBrowsePosition } from './asset-context.js';
import { createHoldingHistory } from './holding-history.js';
import { groupHistory, historyNotice, mountHabitatHistory } from './habitat-history-panel.js';
import { projectParkSnapshot } from './park-holding-snapshot.js';
import { deriveHabitat, habitatName } from '../vendor/core/habitat.js';
import { resolveCharacterHabitat } from './character-habitat.js';
import { plateUrl } from './pocket-habitat.js';
import { mountCollectorCard } from './collector-card.js';
import { assets as bundledAssets, clearResidents, registerResidents } from '../local-engine.js';
import { mountFieldwork } from './fieldwork-ui.js';
import { createPhotoBook } from './photo-book.js';
import { mountFieldCamera, mountIllustratedHabitat, photoSubjectKey } from './field-camera-ui.js';
import { mountPhotoAlbum } from './photo-album.js';
import { ensurePortrait, loadBundledPortraits, portraitUrl, rememberedPortraitUrl, residentArt } from './portraits.js';
import { BIOME_ORDER, biomesSeen, gradeOf, markSeen } from './model.js';
import { displayText, escapeHtml } from './type.js';
import { anatomyFor } from '../pets.js';
import { countUp, mountBooster } from './booster.js';
import { blendHex, crestOf, petCostume, revealLogos } from './crests.js';
import { swipeLanding } from './swipe-plan.js';
import { isWalletSnapshot, migrateCaptured, occupiedHabitats, toggleCapture } from './park.js';
import { isEmptyCamp, mountEmptyCamp } from './empty-camp.js';
import { mountParkAmbient } from './park-ambient.js';
import { mountParkWeather } from './park-weather.js';
import { mountParkGuide } from './park-guide.js';
import { mountParkCamera } from './park-camera.js';
import { clearParkLayout, loadParkLayout, moveHabitatCell, resolveParkLayout, saveParkLayout } from './park-layout.js';
import { mountParkDrag } from './park-drag.js';
import { mountGrove } from './park-frontage.js';
import { mountParkTerrain } from './park-window.js';
import { mountParkWalkers } from './park-walkers.js';
import { HOME, WILDLIFE, backTo, leaveParkOverlay, parseRoute, rememberParkParent } from './routes.js';
import { catalogueIdForMint, tradeMint } from './asset-mints.js';
import { isMint } from './wallet-amount.js';
import { connectWallet, disconnectWallet, onWalletSessionChange, restoreWalletSession, sendWalletTransaction } from './seeker-wallet.js';
import { mountSkrPanel, SKR_MINT } from './skr-panel.js';
import { mountBoostPanel } from './boost-panel.js';
import { mountCosmeticPanel } from './cosmetic-panel.js';
import { mountWalletActions } from './wallet-actions.js';
import { mountArena } from './arena.js';
import { parkInvitePrompt, swapButtonLabel } from './wallet-forms.js';
import { mountParkEntry } from './park-entry.js';
import { walletResidents } from './wallet-residents.js';
import { boostBannerHtml, characterOrnament, goalsHtml, habitatMapSvg, linesHtml, mateRowHtml, residentsHtml, shelfCountHtml, shelfTileHtml, slabHtml, sortWithBoosts, trackerHtml, walletSyncLabels } from './views.js';

const $ = (id) => document.getElementById(id);
const els = Object.fromEntries([
  'wallet-refresh', 'wordmark', 'count', 'tracker', 'search', 'shelf', 'wildlife', 'home', 'settings', 'habitats', 'park-count', 'habitat-sheet', 'habitat-title', 'habitat-count', 'habitat-members', 'habitat-close', 'park-habitats', 'park-bar', 'park-score', 'park-flag', 'park-sub', 'park-goals', 'park-list', 'park-residents-key', 'park-residents-n',
  'familiar', 'stage', 'seal', 'back', 'ribbon', 'crest', 'name', 'sub', 'types', 'level',
  'slab', 'asset-information', 'lines', 'ask', 'reply', 'reply-text', 'citations', 'chain', 'api-field', 'api-base', 'wallet', 'chain-prepare', 'lore',
  'chain-copy', 'chain-link', 'chain-note', 'attribution', 'dock', 'asset-swap', 'asset-pools', 'sheet', 'sheet-title', 'mates', 'sheet-note', 'sheet-close', 'announce', 'arena',
].map((id) => [id.replace(/-(\w)/g, (_, char) => char.toUpperCase()), $(id)]));

const previewTemplate = els.familiar.cloneNode(true);
const detailSections = mountAssetSections(els.familiar);
const information = mountAssetInformation(els.assetInformation);
const memory = new Map();
const store = (() => {
  try {
    const probe = globalThis.localStorage;
    probe.getItem('zoofolio:probe');
    return probe;
  } catch {
    return { getItem: (key) => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, String(value)), removeItem: (key) => memory.delete(key) };
  }
})();

const TOPIC_LABEL = { price: 'Price', health: 'Health', origin: 'Origin', lineage: 'Lineage' };
const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));

const state = {
  catalogue: [], residents: [], origin: null,
  assets: [], order: [], familiars: new Map(), stills: new Map(), route: { name: 'home' }, prevHash: '', current: null,
  owner: null, connected: false, walletEpoch: 0, walletSnapshot: null, walletLabels: {}, walletStatus: 'loading', walletPending: false, lastWalletAttempt: 0,
  sealNext: null, booster: null, replies: null, zooScroll: 0, stillsRunning: false, captured: [], biome: null,
  boosts: new Map(), boostTiers: [],
  cosmeticCatalog: [], unlockedCosmetics: new Set(), crownEquipped: false,
  customLayout: null, parkSite: null,
};

const shell = $('park-shell');
const parkMenu = $('park-menu');
let parkReady = false;
let entryIntent = 0;
let bundledReady;
const entry = mountParkEntry({ root: $('park-entry'), onConnect: connectPark });
const arena = mountArena({
  root: els.arena,
  getPool: () => [...state.residents, ...state.assets],
  getPreferred: () => state.residents[0]?.id ?? null,
  getProfile: () => state.owner ?? 'guest',
  storage: store,
  loadRoster: arenaOf,
});
const photoBook = createPhotoBook();
const collectorCard = mountCollectorCard($('collector-card'), $('card-open'), {
  isUnlocked: (itemId) => state.unlockedCosmetics.has(itemId),
  onUnlock: (itemId) => cosmeticPanel.open(itemId),
});
const photoProfile = () => 'wallet:' + state.owner;
const fieldCamera = mountFieldCamera({
  root: $('photo-controls'), illustration: $('photo-illustration'), book: photoBook, profile: photoProfile,
});
const album = mountPhotoAlbum({
  dialog: $('photo-album'), book: photoBook, profile: photoProfile,
  onClose() {
    if (state.prevHash && state.prevHash !== '#/home/photos') history.back();
    else location.replace(HOME);
  },
});
const canTurn = () => state.route.name === 'familiar' && !$('asset-neighbours').hidden
  && !document.querySelector('dialog[open]') && !els.familiar.querySelector('[data-camera]') && els.sheet.hidden;
const assetTurn = mountAssetTurn({
  surface: els.familiar, stage: els.stage, preview: previewNeighbour, onTurn: goToNeighbour, enabled: canTurn,
});
let turnTicket = 0;
let pendingAsset = null;
let neighbourTimer;
const neighbours = new Map();
const fieldwork = mountFieldwork({
  owner: 'signed-out',
  storage: globalThis.Storage && store instanceof globalThis.Storage ? store : undefined,
  homeTrigger: $('fieldwork-home'),
  familiarTrigger: $('fieldwork-familiar'),
  artFor: (asset) => portraitUrl(asset) ?? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(residentArt(asset, 80))}`,
  onReaction: ({ companion, expression }) => {
    if (state.current?.snapshot.id === companion.id) habitatModule?.[0]?.reactToCare?.(expression);
  },
});

// --- habitat (loaded lazily, absent without WebGL2) --------------------------

// The baked look (Blender habitat, live familiar) by default; `?look=live` keeps
// the older low-poly habitat drawn live, for comparison. Both offer the same calls.
const LIVE_LOOK = new URLSearchParams(location.search).get('look') === 'live';
let habitatModule = null;
const habitat = async () => {
  try {
    habitatModule ??= LIVE_LOOK ? await Promise.all([import('../habitat/index.js'), import('../habitat/still.js')]) : [await import('../baked/index.js')];
    return habitatModule[0].habitatSupported() ? Object.assign({}, ...habitatModule) : null;
  } catch (error) {
    console.warn('habitat unavailable', error);
    return null;
  }
};

const loadFamiliar = (id) => {
  if (!state.familiars.has(id)) state.familiars.set(id, familiarOf(id).catch((error) => { state.familiars.delete(id); throw error; }));
  return state.familiars.get(id);
};

// --- wildlife -----------------------------------------------------------------

function boostFor(asset) {
  const mint = tradeMint(asset);
  const entry = (mint && state.boosts.get(mint)) || state.boosts.get(asset?.id);
  return entry && entry.expiresAt > Date.now() ? entry : null;
}

function rowFor(asset) {
  return shelfTileHtml(asset, {
    kept: state.captured.includes(asset.id),
    still: state.stills.get(asset.id) ?? null,
    boost: boostFor(asset),
  });
}

function renderShelf() {
  const items = sortWithBoosts(filterAssets(state.assets, els.search.value, state.biome), boostFor);
  // The count line counts what is on screen, so it moves with the search and says
  // which island the park opened it on.
  els.count.innerHTML = `${state.biome ? `<span class="count-num">${state.biome}</span> · ` : ''}${shelfCountHtml(items.length)}`;
  els.shelf.innerHTML = items.length
    ? items.map((asset) => `<li data-row="${escapeHtml(asset.id)}">${rowFor(asset)}</li>`).join('')
    : `<li class="empty">${state.biome ? `Nothing caught in the ${state.biome} yet.` : 'No asset matches that search.'}</li>`;
  scheduleStills();
}

function updateRow(id) {
  const item = els.shelf.querySelector(`[data-row="${CSS.escape(id)}"]`);
  const asset = state.assets.find((entry) => entry.id === id);
  if (item && asset) item.innerHTML = rowFor(asset);
}

function renderTracker() {
  const reachable = new Set(state.assets.map((asset) => resolveCharacterHabitat(asset).biome));
  els.tracker.innerHTML = trackerHtml(biomesSeen(store), reachable, { assets: state.assets.length });
}

let shelfTimer;
function scheduleStills() {
  clearTimeout(shelfTimer);
  if (state.route.name === 'wildlife') shelfTimer = setTimeout(fillShelf, 160);
}
window.addEventListener('scroll', scheduleStills, { passive: true });

/** Only render nearby rows. The rest already have offline plates and toon portraits. */
async function fillShelf() {
  if (state.stillsRunning) return;
  state.stillsRunning = true;
  try {
    const renderer = await habitat();
    if (!renderer) return;
    const nearby = [...els.shelf.querySelectorAll('[data-row]')].filter((row) => {
      const rect = row.getBoundingClientRect();
      return rect.bottom > -120 && rect.top < innerHeight + 120 && !state.stills.has(row.dataset.row);
    });
    for (const row of nearby) {
      if (state.route.name !== 'wildlife') break;
      const asset = assetOf(row.dataset.row);
      if (!asset || !row.isConnected) continue;
      const familiar = await loadFamiliar(asset.id).catch(() => null);
      if (!familiar || state.route.name !== 'wildlife') continue;
      if (renderer && !state.stills.has(asset.id)) {
        const crest = crestOf(asset);
        // A tile is about 180 CSS px wide, so the still is rendered at that size
        // rather than upscaled from the old 72 px row thumbnail.
        const still = await renderer.habitatStill(habitatForFamiliar(familiar), { size: 176, assetId: asset.id, sheet: familiar.sheet, tint: crest.primary, costume: petCostume([crest]), species: familiar.traits.species });
        if (still) state.stills.set(asset.id, still);
      }
      updateRow(asset.id);
      await nextFrame();
    }
  } finally {
    state.stillsRunning = false;
  }
}

const walletCacheKey = (owner) => `zoofolio:holdings:${owner}`;
let holdingHistory = createHoldingHistory(store, state.owner);
let historicalEntries = new Map(holdingHistory.entries().map(entry => [entry.key, entry]));
let noticeTimer;
function selectHistory(owner) {
  clearTimeout(noticeTimer);
  $('park-movement').textContent = '';
  holdingHistory = createHoldingHistory(store, owner);
  historicalEntries = new Map(holdingHistory.entries().map(entry => [entry.key, entry]));
}

const markets = createMarketBook({ store, fetchMarkets: characterMarkets, onChange: updateAppearances });

function appearanceFor(asset) {
  const key = appearanceKey(asset);
  const snapshot = state.walletSnapshot?.owner === state.owner ? state.walletSnapshot : null;
  const holding = snapshot?.holdings?.[key];
  const market = markets.get(key);
  return { appearance: characterAppearance(holding, market), holding, market, checkedAt: snapshot?.checkedAt,
    connected: state.connected, symbol: asset?.symbol ?? asset?.snapshot?.symbol };
}

function detailAsset() {
  if (state.route.name !== 'familiar' || state.current?.snapshot?.id !== state.route.id) return null;
  return state.residents.find((entry) => entry.id === state.route.id) ?? assetOf(state.route.id) ?? state.current.snapshot;
}

function renderDetailFacts(root, panel, asset, familiar) {
  const $ = id => root.querySelector('#' + id);
  const record = historicalEntries.get(appearanceKey(asset));
  const away = record?.everHeld && record.status !== 'present';
  $('asset-away').hidden = !away;
  if (away) $('asset-away-reason').textContent = record.status === 'zero' ? 'Balance reached zero.' : 'No token account found.';
  const facts = appearanceFor(asset);
  const key = appearanceKey(asset);
  const snapshot = state.walletSnapshot;
  const observed = snapshot?.checkedAt && holdingHistory.lastScanAt() === snapshot.checkedAt && Array.isArray(snapshot.zeroMints);
  const uncertain = unverifiedBalance(snapshot, key);
  const absent = Boolean(observed && key && !uncertain && !(key === 'solana' ? snapshot.nativeSol : snapshot.mints.includes(key)));
  panel.render({ ...facts, asset, familiar, unverified: uncertain,
    record: observed ? record : null, absent,
  });
  const swappable = !$('dock')?.hidden;
  const invite = $('asset-invite-note');
  if (invite) {
    const prompt = parkInvitePrompt({
      symbol: asset?.symbol ?? familiar?.snapshot?.symbol,
      absent, connected: state.connected, swappable,
    });
    invite.textContent = prompt;
    invite.hidden = !prompt;
  }
  const swapBtn = $('asset-swap');
  if (swapBtn) {
    const adopt = Boolean(absent && state.connected && swappable);
    swapBtn.dataset.adopt = String(adopt);
    const label = swapBtn.querySelector('span');
    if (label) label.textContent = swapButtonLabel({ absent, connected: state.connected, swappable });
  }
  const boostBanner = $('asset-boost-banner');
  if (boostBanner) {
    const html = boostBannerHtml(boostFor(asset));
    boostBanner.innerHTML = html;
    boostBanner.hidden = !html;
  }
  const fallback = root.querySelector('.stage-fallback .creature');
  if (fallback) {
    fallback.style.transform = `scale(${facts.appearance.scale})`;
    const ornament = fallback.querySelector('.fallback-charm');
    if (ornament) ornament.innerHTML = characterOrnament(facts.appearance, 64, false, 40, { crown: state.crownEquipped && state.unlockedCosmetics.has('park-crown-charm') });
  }
  return facts;
}

function updateDetailAppearance() {
  const asset = detailAsset();
  if (!asset) return;
  const facts = renderDetailFacts(els.familiar, information, asset, state.current);
  const data = $('appearance-facts');
  const html = appearanceFactsHtml(facts);
  if (data._lastFacts !== html) {
    data.innerHTML = html;
    data._lastFacts = html;
  }
  habitatModule?.[0]?.updateCharacterAppearance?.(facts.appearance);
  fieldCamera.setAppearance(facts.appearance);
}

function updateAppearances() {
  if (!state.connected) return;
  neighbours.clear();
  const crown = state.crownEquipped && state.unlockedCosmetics.has('park-crown-charm');
  for (const resident of state.residents) {
    resident.appearance = appearanceFor(resident).appearance;
    resident.crown = crown;
  }
  if (state.route.name === 'home' && !els.home.hidden) renderPark();
  updateDetailAppearance();
}

function refreshVisibleMarkets() {
  if (!parkReady || document.hidden) return;
  if (state.route.name === 'home') void markets.refresh(state.residents.map(appearanceKey));
  else if (state.route.name === 'familiar') void markets.refresh([appearanceKey(detailAsset())]);
}

function useWallet(observation, { live = false, bundled = false, historyOnly = false } = {}) {
  const previousScan = holdingHistory.lastScanAt();
  const older = Date.parse(observation.checkedAt) < Date.parse(previousScan);
  if (live && (older || Date.parse(observation.checkedAt) < Date.parse(state.walletSnapshot?.checkedAt))) return false;
  const metadata = { ...state.walletLabels, ...observation.metadata };
  for (const mint of observation.zeroMints ?? []) {
    const id = catalogueIdForMint(mint);
    if (id && !metadata[mint]) metadata[mint] = state.catalogue.find(asset => asset.id === id);
  }
  const rawResidents = walletResidents(observation, state.catalogue, metadata);
  const fromHistory = historyOnly || (previousScan && (older || bundled));
  const rows = fromHistory || bundled ? holdingHistory.entries()
    : holdingHistory.observe(observation, rawResidents, { live, metadata });
  if (live && state.route.name === 'home' && !state.route.history && !state.route.guide && !document.hidden) {
    const notice = historyNotice(historicalEntries, rows);
    if (notice) {
      $('park-movement').textContent = notice;
      clearTimeout(noticeTimer);
      noticeTimer = setTimeout(() => { $('park-movement').textContent = ''; }, 9000);
    }
  }
  historicalEntries = new Map(rows.map(entry => [entry.key, entry]));
  const snapshot = projectParkSnapshot(observation, rows, { historyOnly: fromHistory, asOf: previousScan });
  // Keep the last known identity when a partial or offline read loses its metadata.
  for (const mint of snapshot.mints) {
    const remembered = historicalEntries.get(mint);
    if (remembered && !metadata[mint]) metadata[mint] = remembered;
  }
  const previous = new Map(state.residents.map((asset) => [asset.id, asset]));
  state.walletSnapshot = snapshot;
  state.residents = walletResidents(snapshot, state.catalogue, metadata);
  for (const asset of state.residents) {
    const earlier = previous.get(asset.id);
    if (!earlier || asset.catalogued) continue;
    if (earlier.identity?.name !== asset.identity?.name || earlier.identity?.symbol !== asset.identity?.symbol) {
      state.familiars.delete(asset.id);
      state.stills.delete(asset.id);
    } else if (earlier.sheet) asset.sheet = earlier.sheet;
  }
  registerResidents(state.residents, snapshot);
  state.assets = [...state.catalogue, ...state.residents.filter((asset) => !asset.catalogued)];
  refreshBrowseOrder();
  updateAppearances();
  refreshVisibleMarkets();
  fieldwork.update({ residents: state.residents, loading: false });
  if (state.route.name === 'wildlife') { renderTracker(); renderShelf(); }
  return true;
}

async function restoreWallet() {
  const { owner, walletEpoch } = state;
  const fetchJson = (path) => fetch(path).then((r) => r.ok ? r.json() : null).catch(() => null);
  let saved;
  try { saved = JSON.parse(store.getItem(walletCacheKey(owner))); } catch { /* Older or inaccessible storage. */ }
  const labels = await fetchJson('./collector/wallet-labels.json');
  if (walletEpoch !== state.walletEpoch) return;
  state.walletLabels = labels ?? {};
  const lastScan = holdingHistory.lastScanAt();
  if (isWalletSnapshot(saved, owner)) useWallet(saved);
  else if (lastScan) useWallet({ owner, checkedAt: lastScan, nativeSol: false, mints: [] }, { historyOnly: true });
}

let displayedPark = null;
let showGrove;
let parkShown = false;
let pendingParkRender = false;

function showParkNotice(text, duration = 2600) {
  clearTimeout(noticeTimer);
  $('park-movement').textContent = text;
  if (text && duration > 0) {
    noticeTimer = setTimeout(() => {
      if ($('park-movement').textContent === text) $('park-movement').textContent = '';
    }, duration);
  }
}

function renderPark() {
  if (!parkReady) return;
  if (parkDrag.isDragging()) {
    pendingParkRender = true;
    return;
  }
  pendingParkRender = false;
  const snapshot = state.walletSnapshot;
  const owned = state.residents;
  const rooms = occupiedHabitats(owned);
  const known = Boolean(snapshot);
  const biomeCount = new Set(rooms.map(({ biome }) => biome)).size;
  const share = 100 * biomeCount / BIOME_ORDER.length;
  const camp = isEmptyCamp(snapshot);
  if (state.route.name === 'home' && !els.home.hidden) {
    parkGuide.show({ open: state.route.guide === true, connected: state.connected, hasResidents: owned.length > 0, empty: camp });
    historyPanel.show(state.route.history === true);
    if (state.route.photos) album.show(true);
  }
  emptyCamp.show(state.owner, camp);
  els.home.toggleAttribute('data-camp', camp);
  const site = rooms.length ? resolveParkLayout(owned, state.customLayout) : null;
  state.parkSite = site;
  const resetLayoutBtn = $('park-reset-layout');
  if (resetLayoutBtn) resetLayoutBtn.hidden = !site?.custom;
  const map = habitatMapSvg(rooms, site);
  if (map !== displayedPark) {
    const focusedRoom = els.habitats.contains(document.activeElement) ? document.activeElement.getAttribute('href') : null;
    parkWalkers.clear();
    els.habitats.innerHTML = map;
    showGrove = mountGrove(els.habitats);
    displayedPark = map;
    parkCamera.refresh();
    if (focusedRoom) [...els.habitats.querySelectorAll('a')].find((link) => link.getAttribute('href') === focusedRoom)?.focus({ preventScroll: true });
  }
  parkWalkers.refresh(rooms, site);
  els.parkCount.textContent = known ? String(owned.length) : '–';
  $('park-history-key').setAttribute('aria-label', known ? `${owned.length} occupied habitats. Open habitat history` : 'Open habitat history');
  els.parkHabitats.textContent = known ? String(biomeCount) : '–';
  $('park-total').textContent = `/${BIOME_ORDER.length}`;
  els.parkBar.style.width = `${share}%`;
  els.parkFlag.style.left = `${share}%`;
  els.parkScore.textContent = known ? share.toFixed(1) : '–';
  els.parkResidentsN.textContent = known ? String(owned.length) : '–';
  els.parkGoals.innerHTML = known ? goalsHtml({ residents: owned.length, biomes: biomeCount }) : '';
  els.parkResidentsKey.hidden = !owned.length;
  const reading = state.walletStatus === 'loading';
  const { status, home } = walletSyncLabels(state.walletStatus, snapshot);
  for (const refresh of [els.walletRefresh, $('wallet-update')]) {
    refresh.disabled = reading;
    refresh.textContent = reading ? status : `${status} ↻`;
    refresh.setAttribute('aria-label', reading ? 'Reading wallet holdings' : `Refresh wallet holdings. ${status}`);
    refresh.title = known ? `Wallet checked ${new Date(snapshot.checkedAt).toLocaleString()}` : status;
    refresh.dataset.mode = state.walletStatus;
  }
  const syncNote = $('park-sync-note');
  syncNote.hidden = !home;
  if (syncNote.textContent !== home) syncNote.textContent = home;
  let notice = '';
  if (!known) notice = reading ? 'Reading wallet holdings…' : 'Wallet holdings unavailable. Retry to load your park.';
  else if (!owned.length && !camp) {
    notice = snapshot.unverifiedMints?.length ? 'Token balances unverified. Refresh to check your park.' : 'SKR staking balance unverified. Refresh to check your park.';
  }
  if (els.parkList.textContent !== notice) els.parkList.textContent = notice;
  // Keep old biome bookmarks usable as a resident directory. New rooms open directly.
  const biome = state.route.biome;
  const directory = state.route.residents === true;
  const members = directory ? owned : biome ? rooms.filter((room) => room.biome === biome).map((room) => room.resident) : [];
  if (directory || members.length) {
    els.habitatTitle.textContent = directory ? 'My pouch' : habitatName(biome);
    els.habitatClose.setAttribute('aria-label', directory ? 'Close wallet' : 'Close habitat');
    els.habitatCount.textContent = known ? `${members.length} ${members.length === 1 ? 'holding' : 'holdings'}` : status;
    $('wallet-summary').hidden = !directory;
    $('wallet-short-address').textContent = directory ? `${state.owner.slice(0, 5)}…${state.owner.slice(-5)}` : '';
    const focusedHref = els.habitatMembers.contains(document.activeElement) ? document.activeElement.getAttribute('href') : null;
    if (members.length) {
      els.habitatMembers.innerHTML = residentsHtml(members, { detailed: true, snapshot: directory ? snapshot : null });
    } else if (notice) {
      const message = document.createElement('li');
      message.textContent = notice;
      els.habitatMembers.replaceChildren(message);
    } else {
      els.habitatMembers.innerHTML = '<li>No holdings found. <a href="#/wildlife">Explore Wildlife</a></li>';
    }
    if (focusedHref) [...els.habitatMembers.querySelectorAll('a')].find((a) => a.getAttribute('href') === focusedHref)?.focus({ preventScroll: true });
    if (!els.habitatSheet.open) els.habitatSheet.showModal();
  } else if (els.habitatSheet.open) {
    els.habitatSheet.close();
    const previous = parseRoute(state.prevHash);
    if (previous.name === 'home' && previous.biome) els.habitats.querySelector(`[data-biome="${previous.biome}"]`)?.focus();
  }
}

async function refreshParkWallet(force = false) {
  if (!parkReady || !state.connected) return;
  if (state.walletPending) {
    if (force) state.walletRefreshQueued = true;
    return;
  }
  if (!force && Date.now() - state.lastWalletAttempt < 60_000) return;
  const { owner, walletEpoch } = state;
  state.walletPending = true;
  state.lastWalletAttempt = Date.now();
  state.walletStatus = 'loading';
  const redraw = () => { if (state.route.name === 'home') renderPark(); };
  redraw();
  try {
    const live = await parkWallet(owner, { fresh: force });
    if (walletEpoch !== state.walletEpoch) return;
    if (!isWalletSnapshot(live, owner)) throw new Error('Incomplete wallet snapshot');
    if (!useWallet(live, { live: true })) {
      state.walletStatus = 'offline';
      return;
    }
    state.walletStatus = live.stakingStatus === 'complete' && !live.unverifiedMints?.length ? 'live' : 'partial';
    try {
      store.setItem(walletCacheKey(owner), JSON.stringify(live));
    } catch { /* In-memory snapshot remains available. */ }
  } catch {
    if (walletEpoch === state.walletEpoch) state.walletStatus = 'offline';
  } finally {
    if (walletEpoch === state.walletEpoch) {
      state.walletPending = false;
      fieldwork.update({ loading: false });
      redraw();
      if (state.walletRefreshQueued) {
        state.walletRefreshQueued = false;
        void refreshParkWallet(true);
      }
    }
  }
}

function showScreen(screen) {
  els.home.hidden = screen !== els.home;
  els.wildlife.hidden = screen !== els.wildlife;
  els.familiar.hidden = screen !== els.familiar;
  els.settings.hidden = screen !== els.settings;
  els.arena.hidden = screen !== els.arena;
  shell.hidden = shell.inert = false;
  entry.enter();
}

async function showPark() {
  habitatModule?.[0]?.unmountHabitat();
  showScreen(els.home);
  refreshVisibleMarkets();
  renderPark();
  if (!parkShown) {
    parkCamera.refresh();
    parkShown = true;
    syncParkMotion();
  }
  void refreshParkWallet();
  window.scrollTo(0, 0);
}

function showSettings() {
  habitatModule?.[0]?.unmountHabitat();
  showScreen(els.settings);
  window.scrollTo(0, 0);
  $('settings-title').focus({ preventScroll: true });
}

async function showArena() {
  habitatModule?.[0]?.unmountHabitat();
  showScreen(els.arena);
  window.scrollTo(0, 0);
  await arena.show();
}

function leaveSettings() {
  if (state.prevHash && state.prevHash !== '#/settings') history.back();
  else location.replace(HOME);
}

async function showWildlife(returning) {
  habitatModule?.[0]?.unmountHabitat();
  showScreen(els.wildlife);
  renderTracker();
  renderShelf();
  const focusSearch = state.route.search && !returning;
  window.scrollTo(0, focusSearch ? 0 : state.zooScroll);
  if (focusSearch) els.search.focus({ preventScroll: true });
}

// --- familiar -----------------------------------------------------------------

function renderAsk(topics) {
  els.ask.innerHTML = topics.map((topic) => `<button type="button" data-topic="${topic}">${TOPIC_LABEL[topic] ?? topic}</button>`).join('');
}

function showReply(reply) {
  els.reply.hidden = false;
  els.replyText.textContent = reply.text;
  els.citations.replaceChildren(...reply.citations.map((citation) => {
    const item = document.createElement('li');
    item.textContent = `${citation.label}: ${citation.endpoint}`;
    return item;
  }));
}

function renderKeep(id) {
  const caught = state.captured.includes(id);
  const save = $('save-wildlife');
  save.setAttribute('aria-pressed', String(caught));
  save.textContent = caught ? 'Sighting logged' : 'Log sighting';
}

function habitatForFamiliar(familiar) {
  const habitat = deriveHabitat(familiar.traits);
  if (!familiar.snapshot?.id || familiar.snapshot.assetClass === 'hybrid') return habitat;
  return { ...habitat, biome: resolveCharacterHabitat(familiar).biome };
}

const assetOf = (id) => (state.assets ?? []).find((entry) => entry.id === id) ?? null;

async function renderFamiliar(familiar, { generation = 1, parents = [], crests = [crestOf(assetOf(familiar.snapshot.id) ?? familiar.snapshot)], seal = null, turning = false } = {}) {
  const visit = state.route;
  const resident = state.residents.find((asset) => asset.id === familiar.snapshot.id);
  if (resident && familiar.sheet && !resident.catalogued) {
    resident.sheet = familiar.sheet;
    void ensurePortrait(resident, loadFamiliar);
  }
  const habitatSpec = generation === 1 ? habitatForFamiliar(familiar) : deriveHabitat(familiar.traits);
  const discovered = familiar.snapshot.source === 'discovered';
  if (turning) habitatModule?.[0]?.unmountHabitat();
  state.current = familiar;
  $('asset-away').hidden = true;
  const disclosure = $('character-appearance');
  disclosure.hidden = generation !== 1;
  disclosure.open = false;
  const actionMint = generation === 1 ? tradeMint(resident ?? assetOf(familiar.snapshot.id) ?? familiar) : null;
  detailSections.show({ generation, turning });
  fieldwork.update({ familiar: generation === 1 ? { id: familiar.snapshot.id } : null });
  showScreen(els.familiar);
  window.scrollTo(0, 0);
  paintBrowsePosition(els.familiar, generation === 1 ? positionOf(familiar.snapshot.id) : null);

  paintAssetFace(els.familiar, { familiar, habitatSpec, crests, actionMint, generation });
  if (generation === 1) {
    updateDetailAppearance();
    refreshVisibleMarkets();
    void refreshParkWallet();
  }
  els.ribbon.hidden = generation !== 2;
  els.ribbon.innerHTML = generation === 2 ? displayText(`GEN 2 · ${parents.join(' × ')}`, { scale: 2 }) : '';
  const tint = crests.length > 1 ? blendHex(crests[0].primary, crests[1].primary) : crests[0].primary;
  // The same anatomy the stage will draw, so the hero can introduce it: the
  // epithet, then the line it was born with (no sheet, no introduction).
  const costume = petCostume(crests, familiar.genome.genomeHash);
  const sheet = familiar.sheet ?? await anatomyFor(familiar.snapshot.id, costume).catch(() => null);
  if (state.route !== visit || state.current !== familiar) return;
  if (generation === 1) collectorCard.setSubject({ snapshot: familiar.snapshot, sheet }, habitatSpec.biome);
  paintCreatureIntro(els.familiar, familiar, sheet, generation);
  els.slab.setAttribute('aria-label', discovered ? 'Wallet discovery' : 'Familiar health');
  els.slab.innerHTML = slabHtml(familiar, { generation });
  els.lines.innerHTML = discovered ? '' : linesHtml(familiar.traits);
  els.reply.hidden = true;
  els.chain.hidden = generation === 2 || discovered;
  $('collector-tools').hidden = generation === 2;
  $('preview-offspring').hidden = discovered;
  els.chainNote.hidden = true;
  els.chainLink.hidden = true;
  els.chainCopy.hidden = true;
  els.familiar.classList.toggle('sealed', Boolean(seal));
  state.booster?.destroy();
  state.booster = seal ? mountBooster(els.seal, { ...seal, onReveal: revealOffspring }) : null;
  if (!turning) renderTracker();
  markSeen(store, habitatSpec.biome);
  const renderer = await habitat();
  if (state.route !== visit || state.current !== familiar) return;
  // assetId: the familiar wears the anatomy drawn for this asset, downloaded by
  // id (apps/web/pets.js), not one derived from its asset class. inset: the name
  // sits under the stage now, not over it, so the plate fits the whole stage
  // (bottom-anchored, minus the sky the status bar needs).
  const stage = await renderer?.mountHabitat(els.stage, habitatSpec, {
    label: `${familiar.snapshot.name} familiar in its ${habitatSpec.biome}, ${habitatSpec.weather}`,
    appearance: generation === 1 ? appearanceFor(detailAsset()).appearance : null,
    tint, costume, species: familiar.traits.species, assetId: familiar.snapshot.id, sheet, inset: 0,
  });
  if (state.route !== visit || state.current !== familiar) return;
  if (generation === 1) {
    const asset = { ...familiar.snapshot, ...(assetOf(familiar.snapshot.id) ?? {}) };
    if (discovered) asset.sheet = sheet;
    const subject = {
      asset: { ...asset, sheet }, biome: habitatSpec.biome, key: photoSubjectKey(asset),
      swimming: resolveCharacterHabitat(asset, { sheet }).medium === 'water',
      appearance: appearanceFor(asset).appearance, renderer: stage && renderer?.setPhotoStudy ? renderer : null,
    };
    if (!stage) {
      const host = document.createElement('div');
      host.className = 'illustrated-habitat';
      els.stage.querySelector('.stage-fallback').append(host);
      subject.illustratedView = mountIllustratedHabitat(host, subject);
    }
    fieldCamera.setSubject(subject);
    clearTimeout(neighbourTimer);
    if (!navigator.connection?.saveData) neighbourTimer = setTimeout(() => {
      if (state.current !== familiar || document.hidden) return;
      for (const direction of ['next', 'prev']) {
        const id = neighbourOf(asset.id, direction);
        if (id) void prepareNeighbour(id).ready.catch(() => {});
      }
    }, 90);
  }
  updateDetailAppearance();
  say(`${familiar.snapshot.name}. ${familiar.snapshot.symbol}, ${familiar.snapshot.assetClass}, in the ${habitatSpec.biome}.`);
}

async function showFamiliar(id, turning = false, prepared) {
  const view = state.route;
  state.replies = null;
  try {
    const familiar = prepared?.snapshot.id === id ? prepared : await readAssetPage(id, loadFamiliar);
    if (state.route !== view) return;
    renderAsk(familiar.snapshot.source === 'discovered' ? ['origin'] : ['price', 'health', 'origin']);
    renderKeep(id);
    await renderFamiliar(familiar, { turning });
  } catch (error) {
    if (state.route !== view) return;
    showScreen(els.wildlife);
    const message = document.createElement('p');
    message.textContent = `Could not load ${id}: ${error.message}`;
    const back = document.createElement('a');
    back.href = HOME;
    back.textContent = 'Return to Home';
    els.shelf.replaceChildren(message, back);
  }
}

async function showOffspring(a, b) {
  const sealed = state.sealNext === `${a}/${b}`;
  state.sealNext = null;
  const routeAtStart = state.route;
  const hybrid = await breedOf(a, b);
  if (!parkReady || state.route !== routeAtStart) return;
  state.replies = hybrid.replies;
  renderAsk([...hybrid.topics]);
  const parents = hybrid.lineage.parents.map((parent) => parent.symbol);
  const crests = hybrid.lineage.parents.map(parentCrest);
  await renderFamiliar(hybrid, { generation: 2, parents, crests, seal: sealed ? sealOf(hybrid, parents) : null });
  if (!sealed && state.current === hybrid) showReply(hybrid.replies.lineage);
}

const parentCrest = (parent) => crestOf(state.assets.find((entry) => entry.id === parent.id) ?? parent);

/** What the pack shows: the parents' habitats and crests; confetti in all their colours. */
function sealOf(hybrid, parents) {
  const tone = gradeOf(hybrid.traits).tone;
  const art = hybrid.lineage.parents.map((parent) => {
    const asset = state.assets.find((entry) => entry.id === parent.id);
    return { still: state.stills.get(parent.id) ?? null, biome: asset ? resolveCharacterHabitat(asset).biome : 'quarry', crest: parentCrest(parent) };
  });
  const [a, b] = art.map((entry) => entry.crest);
  const palette = [a.primary, a.secondary, b.primary, b.secondary, `var(--${tone})`, '#fff3a6'];
  return { parents, art, genome: hybrid.genome.genomeHash, palette, tone };
}

/** The pack is open: the page shows the child, the grade counts up. */
function revealOffspring() {
  els.familiar.classList.remove('sealed');
  els.familiar.classList.add('revealed');
  countUp(els.slab.querySelector('.grade-score'));
  if (state.replies?.lineage) showReply(state.replies.lineage);
}

// --- breed sheet --------------------------------------------------------------

function openSheet() {
  const parent = state.route.id;
  const symbol = state.current?.snapshot.symbol ?? '';
  els.sheetTitle.textContent = `Preview ${symbol} offspring`;
  els.sheetNote.hidden = true;
  els.mates.innerHTML = state.catalogue
    .filter((asset) => asset.id !== parent)
    .map((asset) => `<li>${mateRowHtml(asset, state.stills.get(asset.id))}</li>`)
    .join('');
  els.sheet.hidden = false;
  els.mates.querySelector('button')?.focus();
}

const closeSheet = () => {
  els.sheet.hidden = true;
  $('preview-offspring').focus();
};

async function pickMate(id) {
  const parent = state.route.id;
  try {
    await breedOf(parent, id);
  } catch (error) {
    els.sheetNote.hidden = false;
    els.sheetNote.textContent = `Preview unavailable. ${error.message}`;
    return;
  }
  els.sheet.hidden = true;
  state.sealNext = `${parent}/${id}`;
  location.hash = `#/b/${encodeURIComponent(parent)}/${encodeURIComponent(id)}`;
}

// --- on-chain -----------------------------------------------------------------

const chainNote = (text) => {
  els.chainNote.hidden = false;
  els.chainNote.textContent = text;
};

async function prepareAdopt() {
  const subject = state.current;
  const account = state.owner;
  els.chainLink.hidden = els.chainCopy.hidden = true;
  if (!ADDRESS.test(account)) return chainNote('That does not look like a Solana address.');
  const api = els.apiBase.value.trim().replace(/\/+$/, '');
  if (api) store.setItem('zoofolio:api', api);
  else store.removeItem('zoofolio:api');
  const requestUrl = adoptRequestUrl({ baseUrl: api, account, asset: state.route.id, genome: subject?.genome.genomeHash ?? '' });
  const active = () => state.current === subject && account === state.owner && api === els.apiBase.value.trim().replace(/\/+$/, '');
  els.chainPrepare.disabled = true;
  chainNote('Creating wallet link…');
  try {
    const response = await fetch(requestUrl, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(12_000) });
    if (!response.ok) throw new Error(`the proxy answered ${response.status}`);
    const body = await response.json();
    if (!active()) return;
    const link = solanaPayLink(requestUrl);
    els.chainLink.href = link;
    els.chainLink.hidden = false;
    els.chainCopy.dataset.link = link;
    els.chainCopy.hidden = false;
    chainNote(`${body.message}. Open the link on the phone with the wallet.`);
  } catch (error) {
    if (active()) chainNote(`Could not create the link. ${error.message}.`);
  } finally {
    els.chainPrepare.disabled = false;
  }
}

// --- routing ------------------------------------------------------------------

async function route({ turning = false, prepared } = {}) {
  if (!parkReady || !state.connected) return;
  if (!turning) cancelAssetTurn();
  neighbours.clear();
  clearTimeout(neighbourTimer);
  if (state.route.name === 'wildlife') state.zooScroll = window.scrollY;
  if (!turning) state.prevHash = state.hash ?? '';
  // `#/` was the root until the park took the front door, so it lands there rather
  // than on an empty screen. An unknown hash lands there too.
  if (!location.hash || location.hash === '#/') history.replaceState(null, '', HOME);
  state.hash = location.hash || HOME;
  if (walletActions.close() === false || skrPanel.close() === false) {
    history.replaceState(null, '', state.prevHash || HOME);
    state.hash = location.hash;
    return;
  }
  const previous = state.route;
  state.route = parseRoute(state.hash);
  if (state.route.name !== 'familiar') habitatModule?.[0]?.clearPreparedCharacters?.();
  const returning = state.route.name === 'wildlife' && state.origin?.parent === state.hash;
  if (returning) {
    els.search.value = state.origin.query;
    state.zooScroll = state.origin.scroll;
  }
  if (!turning) {
    state.origin = null;
    if (state.route.name === 'familiar') {
      state.origin = assetOrigin({
        previous: state.prevHash, saved: history.state?.assetOrigin, owner: state.owner,
        held: state.residents.some(asset => asset.id === state.route.id),
        query: els.search.value, scroll: state.zooScroll,
      });
      history.replaceState({ ...history.state, assetOrigin: state.origin }, '');
      refreshBrowseOrder();
    }
  }
  rememberParkParent(state.route, state.prevHash, history);
  if (!state.route.menu && parkMenu.open) parkMenu.close();
  information.clear();
  collectorCard.setSubject(null);
  fieldCamera.setSubject(null);
  if (!state.route.photos) album.show(false);
  if (!state.route.history) historyPanel.show(false);
  if (state.route.name !== 'home') {
    parkDrag.cancel();
    parkGuide.leave();
    parkShown = false;
    syncParkMotion();
  }
  fieldwork.close();
  fieldwork.update({ familiar: null });
  state.current = null;
  state.biome = state.route.biome ?? null;
  if (state.route.name !== 'home' && els.habitatSheet.open) els.habitatSheet.close();
  els.sheet.hidden = true;
  state.booster?.destroy();
  state.booster = null;
  els.familiar.classList.remove('revealed', 'blooming');
  document.body.dataset.route = state.route.name;
  if (state.route.name === 'familiar') await showFamiliar(state.route.id, turning, prepared);
  else if (state.route.name === 'offspring') await showOffspring(state.route.id, state.route.mate).catch(() => { location.replace(WILDLIFE); });
  else if (state.route.name === 'wildlife') await showWildlife(returning);
  else if (state.route.name === 'settings') showSettings();
  else if (state.route.name === 'arena') await showArena();
  else {
    await showPark();
    if (state.route.menu && !parkMenu.open) {
      parkMenu.showModal();
      const lastLink = [...parkMenu.querySelectorAll('a[href]')].find(link => link.hash === state.prevHash);
      const focus = previous.residents ? els.parkResidentsKey : lastLink;
      if (focus && !focus.hidden) focus.focus();
      else parkMenu.scrollTop = 0;
    } else if (previous.residents && state.hash === HOME) {
      $('park-wallet').focus({ preventScroll: true });
    } else if (previous.menu && state.hash === HOME) {
      $('park-menu-key').focus({ preventScroll: true });
    } else if (previous.name === 'settings' && state.route.name === 'home') {
      (state.route.guide ? els.parkSub : $('park-settings-key')).focus({ preventScroll: true });
    }
  }
}

function goBack() {
  if (fieldCamera.dismiss()) return;
  if (state.route.name === 'familiar') {
    if (state.origin?.parent) history.back();
    else location.replace(WILDLIFE);
    return;
  }
  const target = backTo(state.route);
  if (state.prevHash === target) history.back();
  else location.hash = target;
}

// --- neighbours ---------------------------------------------------------------

const positionOf = id => browsePosition(state.origin, state.order, id);

function refreshBrowseOrder() {
  if (state.route.name !== 'familiar' || !state.origin) return;
  const present = state.origin.parent === '#/home/history' ? groupHistory(historicalEntries.values()).present : null;
  const order = assetOrder(state.origin, { residents: state.residents, assets: state.assets, present });
  // A fresh scan may remove the current resident or change its neighbour.
  // Never finish a pending turn into a different collection.
  if (order.length !== state.order.length || order.some((id, i) => state.order[i] !== id)) cancelAssetTurn();
  state.order = order;
  paintBrowsePosition(els.familiar, positionOf(state.route.id));
}

function neighbourOf(id, direction) {
  return swipeLanding({ order: state.order, id, steps: direction === 'next' ? 1 : -1 });
}

// Prepare the same familiar, identity and inert page once for drag and
// release. Reuse its exact sheet so a worker result never crosses mints.
function prepareNeighbour(id) {
  const creature = !$('creature-profile').hidden;
  const existing = neighbours.get(id);
  if (existing && existing.creature === creature) return existing;
  const visit = state.route;
  const entry = { creature };
  neighbours.set(id, entry);
  if (neighbours.size > 2) neighbours.delete(neighbours.keys().next().value);
  entry.ready = readAssetPage(id, loadFamiliar).then(familiar => {
    if (visit !== state.route) return null;
    const asset = state.residents.find(item => item.id === id) ?? assetOf(id) ?? familiar.snapshot;
    const crests = [crestOf(assetOf(id) ?? familiar.snapshot)];
    const habitatSpec = habitatForFamiliar(familiar);
    const renderer = habitatModule?.[0];
    const anatomy = familiar.sheet ?? anatomyFor(id, petCostume(crests, familiar.genome.genomeHash));
    void Promise.resolve(anatomy).then(sheet => {
      if (state.route === visit && renderer?.habitatSupported()) {
        void renderer.prepareCharacter?.(sheet);
      }
    }).catch(() => {});
    const plate = new Image();
    plate.src = plateUrl(id, habitatSpec.biome);
    void plate.decode?.().catch(() => {});
    entry.plate = plate;
    entry.familiar = familiar;
    entry.habitatSpec = habitatSpec;
    entry.page = assetPreview(previewTemplate, {
      creature, sheet: familiar.sheet, saved: state.captured.includes(id), position: positionOf(id),
      face: { familiar, habitatSpec, crests, actionMint: tradeMint(asset) },
      renderInformation(page) {
        renderDetailFacts(page, mountAssetInformation(page.querySelector('#asset-information')), asset, familiar);
      },
    });
    if (creature && !familiar.sheet) void Promise.resolve(anatomy).then(sheet => {
      if (sheet && visit === state.route) {
        paintCreatureIntro(entry.page, familiar, sheet, 1, true);
      }
    }).catch(() => {});
    return entry.page;
  }).catch(error => {
    if (neighbours.get(id) === entry) neighbours.delete(id);
    throw error;
  });
  return entry;
}

function previewNeighbour(direction) {
  const id = neighbourOf(pendingAsset ?? state.route.id, direction);
  if (!id) return null;
  const entry = prepareNeighbour(id);
  return entry.page ?? entry.ready;
}

function cancelAssetTurn() {
  neighbours.clear();
  turnTicket++;
  pendingAsset = null;
  assetTurn.cancel();
}

/**
 * Turn to the next habitat without growing the history: a swipe is not a
 * navigation, and forty assets should not cost forty presses of back.
 */
function goToNeighbour({ direction }) {
  if (!canTurn()) return false;
  const id = neighbourOf(pendingAsset ?? state.route.id, direction);
  if (!id) return false;
  const ticket = ++turnTicket;
  pendingAsset = id;
  const entry = prepareNeighbour(id);
  void entry.ready.then(page => {
    if (!page || ticket !== turnTicket) return;
    if (!canTurn()) return cancelAssetTurn();
    void habitatModule?.[0]?.prepareNextHabitat?.(entry.habitatSpec, entry.familiar.snapshot.id).catch(() => {});
    assetTurn.slide(direction, () => {
      if (ticket !== turnTicket) return;
      if (!canTurn()) return cancelAssetTurn();
      pendingAsset = null;
      history.replaceState(history.state, '', `#/f/${encodeURIComponent(id)}`);
      // Keep the landed page in place through the live canvas's first paint.
      return route({ turning: true, prepared: entry.familiar })
        .then(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    }, page);
  }).catch(() => {
    if (ticket !== turnTicket) return;
    pendingAsset = null;
    assetTurn.cancel();
    say('Could not open that creature. Try again.');
  });
  return true;
}

const say = (text) => {
  if (els.announce) els.announce.textContent = text;
};

// --- events -------------------------------------------------------------------

els.search.addEventListener('input', renderShelf);
els.shelf.addEventListener('click', (event) => {
  // The class here is the one shelfTileHtml emits: a rename on one side only
  // made every tile dead on the device while the markup tests stayed green.
  const tile = event.target.closest('.tile');
  if (tile) location.hash = `#/f/${encodeURIComponent(tile.dataset.id)}`;
});
els.back.addEventListener('click', goBack);
$('settings-back').addEventListener('click', event => {
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
  event.preventDefault();
  leaveSettings();
});
$('asset-neighbours').addEventListener('click', event => {
  const arrow = event.target.closest('button[data-direction]');
  if (arrow) goToNeighbour({ direction: arrow.dataset.direction });
});
$('preview-offspring').addEventListener('click', openSheet);
els.assetPools.addEventListener('click', () => openWalletAction('pools'));
els.assetSwap.addEventListener('click', () => openWalletAction('swap'));
els.sheetClose.addEventListener('click', closeSheet);
els.sheet.addEventListener('click', (event) => {
  if (event.target === els.sheet) closeSheet();
});
els.mates.addEventListener('click', (event) => {
  const mate = event.target.closest('.mate');
  if (mate) pickMate(mate.dataset.id);
});
document.addEventListener('keydown', (event) => {
  if (document.querySelector('dialog[open]')) return;
  if (event.key === 'Escape' && !els.sheet.hidden) closeSheet();
  else if (event.key === 'Escape' && fieldCamera.dismiss()) event.preventDefault();
  if (event.target.closest?.('input, textarea, select, [contenteditable="true"]') || event.altKey || event.metaKey || event.ctrlKey) return;
  // Swiping is invisible to a keyboard and to a screen reader, so the arrows do
  // the same thing and every turn is announced.
  if (els.sheet.hidden && event.key === 'ArrowRight') goToNeighbour({ direction: 'next' });
  if (els.sheet.hidden && event.key === 'ArrowLeft') goToNeighbour({ direction: 'prev' });
});
window.addEventListener('zoofolio:back', (event) => {
  if (!parkReady) return;
  const dialogs = [...document.querySelectorAll('dialog[open]')];
  const top = document.activeElement?.closest('dialog[open]') ?? dialogs.at(-1);
  if (top) {
    event.preventDefault();
    if (top.dispatchEvent(new Event('cancel', { cancelable: true }))) top.close();
  } else if (!els.sheet.hidden) {
    closeSheet();
    event.preventDefault();
  } else if (fieldCamera.dismiss()) {
    event.preventDefault();
  } else if (state.route.name === 'settings') {
    event.preventDefault();
    leaveSettings();
  } else if (state.route.name === 'arena') {
    event.preventDefault();
    location.hash = HOME;
  }
});
els.ask.addEventListener('click', async (event) => {
  const topic = event.target.closest('button')?.dataset.topic;
  if (!topic) return;
  const subject = state.current;
  try {
    const reply = state.replies?.[topic] ?? await replyOf(state.route.id, topic);
    if (state.current === subject) showReply(reply);
  } catch (error) {
    if (state.current !== subject) return;
    els.reply.hidden = false;
    els.replyText.textContent = `The familiar is quiet: ${error.message}`;
    els.citations.replaceChildren();
  }
});
$('save-wildlife').addEventListener('click', () => {
  const id = state.route.id;
  state.captured = toggleCapture(store, id);
  renderKeep(id);
  say(state.captured.includes(id) ? 'Sighting logged in Wildlife.' : 'Sighting removed from Wildlife.');
});
function closeParkOverlay() {
  leaveParkOverlay(history, location);
}
$('park-menu-close').addEventListener('click', closeParkOverlay);
parkMenu.addEventListener('cancel', event => {
  event.preventDefault();
  closeParkOverlay();
});
function closeHabitat() {
  if (state.route.biome && state.prevHash === HOME) history.back();
  else closeParkOverlay();
}
els.habitatClose.addEventListener('click', closeHabitat);
els.habitatSheet.addEventListener('cancel', (event) => {
  event.preventDefault();
  closeHabitat();
});
const walletActions = mountWalletActions({
  getOwner: () => state.connected ? state.owner : null,
  connect: connectPark,
  send: sendWalletTransaction,
  assetMint: tradeMint,
  request: walletRequest,
  onConfirmed: () => { void refreshParkWallet(true); },
});

const skrPanel = mountSkrPanel({
  dialog: $('skr-panel'),
  getAccount: () => state.connected ? state.owner : null,
  connect: connectPark,
  request: walletRequest,
  signAndSend: sendWalletTransaction,
  onConfirmed: () => { void refreshParkWallet(true); },
});
$('account-skr').addEventListener('click', event => skrPanel.open(event.currentTarget));
$('asset-skr').addEventListener('click', (event) => skrPanel.open(event.currentTarget));

async function refreshBoosts() {
  const data = await boostsOf();
  state.boostTiers = data.tiers ?? [];
  const next = new Map();
  for (const item of data.active ?? []) {
    if (item?.mint) next.set(item.mint, item);
    if (item?.assetId) next.set(item.assetId, item);
  }
  state.boosts = next;
  if (parkReady && state.route.name === 'wildlife') renderShelf();
  if (parkReady && state.route.name === 'familiar') updateDetailAppearance();
}

const boostPanel = mountBoostPanel({
  getOwner: () => state.connected ? state.owner : null,
  connect: connectPark,
  send: sendWalletTransaction,
  request: walletRequest,
  getTiers: () => state.boostTiers,
  onBoosted: () => refreshBoosts(),
});
$('asset-boost')?.addEventListener('click', () => {
  const asset = detailAsset();
  const mint = asset && tradeMint(asset);
  if (asset && isMint(mint)) boostPanel.open(asset, mint);
});

const cosmeticsKey = (owner) => `zoofolio:cosmetics:${owner}`;
const crownKey = (owner) => `zoofolio:crown:${owner}`;

function syncCosmeticsUi() {
  const hasCrown = state.unlockedCosmetics.has('park-crown-charm');
  const toggle = $('settings-crown');
  if (toggle) {
    toggle.disabled = !hasCrown;
    toggle.checked = hasCrown && state.crownEquipped;
  }
  const summary = $('cosmetics-summary');
  if (summary) {
    const count = state.unlockedCosmetics.size;
    summary.textContent = count
      ? `${count} digital cosmetic${count === 1 ? '' : 's'} unlocked for this wallet.`
      : 'Digital card finishes and park charms. Visual flair only, zero stat bonus.';
  }
  collectorCard.refresh();
  updateAppearances();
}

function applyUnlockedCosmetics(owner, list) {
  if (!owner || owner !== state.owner) return;
  state.unlockedCosmetics = new Set(Array.isArray(list) ? list : []);
  try { store.setItem(cosmeticsKey(owner), JSON.stringify([...state.unlockedCosmetics])); } catch { /* ignore */ }
  syncCosmeticsUi();
}

function loadLocalCosmetics(owner) {
  if (!owner) {
    state.unlockedCosmetics = new Set();
    state.crownEquipped = false;
    syncCosmeticsUi();
    return;
  }
  try {
    const saved = JSON.parse(store.getItem(cosmeticsKey(owner)) ?? '[]');
    state.unlockedCosmetics = new Set(Array.isArray(saved) ? saved : []);
    state.crownEquipped = store.getItem(crownKey(owner)) === '1';
  } catch {
    state.unlockedCosmetics = new Set();
    state.crownEquipped = false;
  }
  syncCosmeticsUi();
}

async function refreshWalletCosmetics(owner) {
  if (!owner) return;
  try {
    const data = await walletRequest(`/api/wallet/cosmetics?owner=${encodeURIComponent(owner)}`);
    if (Array.isArray(data?.unlocked)) applyUnlockedCosmetics(owner, data.unlocked);
  } catch { /* Offline keeps local cache. */ }
}

const cosmeticPanel = mountCosmeticPanel({
  getOwner: () => state.connected ? state.owner : null,
  connect: connectPark,
  send: sendWalletTransaction,
  request: walletRequest,
  getCatalog: () => state.cosmeticCatalog,
  getUnlocked: () => [...state.unlockedCosmetics],
  onUnlocked: (unlocked) => applyUnlockedCosmetics(state.owner, unlocked),
});
$('account-cosmetics')?.addEventListener('click', () => cosmeticPanel.open());
$('settings-crown')?.addEventListener('change', (event) => {
  if (!state.owner || !state.unlockedCosmetics.has('park-crown-charm')) return;
  state.crownEquipped = Boolean(event.target.checked);
  try { store.setItem(crownKey(state.owner), state.crownEquipped ? '1' : '0'); } catch { /* ignore */ }
  syncCosmeticsUi();
});

async function selectWallet(account) {
  const owner = ADDRESS.test(account?.address ?? '') ? account.address : null;
  if (owner && owner === state.owner && parkReady) return;
  const previous = state.owner;
  const epoch = ++state.walletEpoch;
  parkReady = false;
  shell.hidden = shell.inert = true;
  if (owner) entry.restoring();
  state.owner = owner;
  $('account-address').textContent = owner ?? '';
  $('wallet-short-address').textContent = '';
  els.habitatCount.textContent = '';
  els.habitatMembers.replaceChildren();
  $('account-message').textContent = '';
  els.wallet.value = owner ?? '';
  state.connected = Boolean(owner);
  state.current = null;
  state.sealNext = state.replies = null;
  state.route = { name: 'home' };
  state.hash = undefined;
  state.prevHash = '';
  if (!owner || previous) history.replaceState(null, '', HOME);
  cancelAssetTurn();
  clearTimeout(neighbourTimer);
  habitatModule?.[0]?.clearPreparedCharacters?.();
  habitatModule?.[0]?.unmountHabitat();
  fieldCamera.setSubject(null);
  collectorCard.setSubject(null);
  album.show(false);
  historyPanel.show(false);
  parkGuide.leave();
  fieldwork.close();
  parkShown = false;
  pendingParkRender = false;
  parkDrag.cancel();
  syncParkMotion();
  parkWalkers.clear();
  showGrove = null;
  els.habitats.replaceChildren();
  walletActions.accountChanged();
  skrPanel.accountChanged();
  boostPanel.accountChanged();
  cosmeticPanel.accountChanged();
  loadLocalCosmetics(owner);
  state.customLayout = loadParkLayout(store, owner);
  state.parkSite = null;
  for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
  els.home.hidden = els.wildlife.hidden = els.familiar.hidden = els.settings.hidden = els.arena.hidden = true;
  els.sheet.hidden = true;
  state.booster?.destroy();
  state.booster = null;
  information.clear();
  els.search.value = '';
  state.origin = null;
  state.order = [];
  state.zooScroll = 0;
  state.familiars.clear();
  state.stills.clear();
  clearResidents();
  selectHistory(owner);
  state.walletRefreshQueued = state.walletPending = false;
  state.walletSnapshot = null;
  state.walletLabels = {};
  state.lastWalletAttempt = 0;
  state.walletStatus = 'loading';
  state.residents = [];
  state.assets = [...state.catalogue];
  displayedPark = null;
  fieldwork.setOwner(owner ?? 'signed-out');
  fieldwork.update({ residents: [], loading: true, familiar: null });
  if (!owner) {
    entry.requireWallet();
    return;
  }
  await bundledReady;
  if (epoch !== state.walletEpoch) return;
  await restoreWallet();
  if (epoch !== state.walletEpoch) return;
  parkReady = true;
  void refreshPublicCatalogue();
  void refreshWalletCosmetics(owner);
  await route();
  if (epoch === state.walletEpoch) void refreshParkWallet();
}

async function connectPark() {
  const intent = ++entryIntent;
  const account = await connectWallet();
  if (intent !== entryIntent) throw new Error('Wallet session changed.');
  if (!ADDRESS.test(account?.address ?? '')) throw new Error('Wallet returned an invalid account.');
  await selectWallet(account);
  return account;
}

function openWalletAction(mode) {
  const asset = detailAsset();
  if (asset && isMint(tradeMint(asset))) {
    walletActions.open(mode, asset, { adopt: mode === 'swap' && els.assetSwap.dataset.adopt === 'true' });
  }
}

$('account-action').addEventListener('click', async event => {
  const action = event.currentTarget;
  if (action.disabled || !state.connected) return;
  const intent = ++entryIntent;
  action.disabled = true;
  try {
    await disconnectWallet();
    if (entryIntent === intent) await selectWallet(null);
  } catch (error) {
    if (entryIntent === intent) $('account-message').textContent = error.message || 'Could not log out.';
  } finally { action.disabled = false; }
});
const parkGuide = mountParkGuide({
  store, trigger: $('park-menu-key'), dismiss: $('park-intro-dismiss'), intro: $('park-intro'),
  nextStep: $('park-intro-step'), guideContext: $('park-guide-step'), dialog: $('park-guide'),
  closeButton: $('park-guide-close'), onRequestClose: closeParkOverlay,
});
const historyPanel = mountHabitatHistory({
  dialog: $('habitat-history'), trigger: $('park-history-key'),
  onClose() { if (state.prevHash === HOME) history.back(); else location.replace(HOME); },
  getModel() {
    const snapshot = state.walletSnapshot;
    const residents = new Map(state.residents.map(asset => [appearanceKey(asset), asset]));
    return { entries: [...historicalEntries.values()], checkedAt: holdingHistory.lastScanAt(), connected: state.connected,
      offline: state.walletStatus === 'offline', details(entry) {
        const asset = residents.get(entry.key) ?? state.catalogue.find(item => item.id === entry.id);
        return { holding: snapshot?.holdings?.[entry.key], portrait: asset ? portraitUrl(asset) : entry.everHeld ? rememberedPortraitUrl(entry.id) : null,
          balanceUnknown: snapshot?.unverifiedMints?.includes(entry.key),
          stakeUnknown: entry.key === SKR_MINT && snapshot?.stakingStatus !== 'complete' };
      } };
  },
});
const terrain = mountParkTerrain($('park-landscape'));
const emptyCamp = mountEmptyCamp({
  card: $('camp-card'), garden: $('camp-garden'), button: $('camp-plant'),
  message: $('camp-message'), landscape: terrain, store,
});
const parkAmbient = mountParkAmbient($('home'), $('park-ambient'));
const parkWeather = mountParkWeather({
  canvas: $('park-weather'), ground: $('park-ground-light'), street: $('park-traffic'),
  readTraffic: parkTraffic, trafficStatus: $('settings-traffic'),
  light: $('settings-light'), weather: $('settings-weather'), store,
});
const parkWalkers = mountParkWalkers($('park-camera'), els.habitats, asset => ensurePortrait(asset, loadFamiliar));
const motionKey = 'zoofolio:park-motion-paused';
const pauseMotion = $('settings-pause');
pauseMotion.checked = store.getItem(motionKey) === '1';

let parkBounds;
let parkViewport;
let inspectRooms = false;
function syncParkMotion() {
  const bounds = parkReady && parkShown && !document.hidden ? parkBounds : null;
  terrain.setView(bounds);
  showGrove?.(bounds);
  parkWalkers.setView(bounds, inspectRooms, pauseMotion.checked);
  parkAmbient.setView(bounds, pauseMotion.checked);
  parkWeather.setView(bounds, parkViewport, pauseMotion.checked);
}

pauseMotion.addEventListener('change', () => {
  try { store.setItem(motionKey, pauseMotion.checked ? '1' : '0'); } catch { /* Keep this session's preference. */ }
  syncParkMotion();
});
window.addEventListener('storage', event => {
  if (event.key === motionKey || event.key === null) {
    pauseMotion.checked = store.getItem(motionKey) === '1';
    syncParkMotion();
  }
});
const parkCamera = mountParkCamera({
  onView(bounds, detail, viewport) {
    parkBounds = bounds;
    parkViewport = viewport;
    inspectRooms = detail;
    syncParkMotion();
  },
  viewport: $('park-camera'),
  world: document.querySelector('.park-world'),
  zoomIn: $('park-zoom-in'),
  zoomOut: $('park-zoom-out'),
  reset: $('park-fit'),
});
const parkDrag = mountParkDrag({
  viewport: $('park-camera'),
  map: document.querySelector('.park-map'),
  habitats: els.habitats,
  getContext: () => (state.route.name === 'home' && !els.home.hidden && state.parkSite
    ? { residents: state.residents, layout: state.parkSite }
    : null),
  cancelCameraDrag: () => parkCamera.cancelDrag(),
  onStatus: (text) => showParkNotice(text, 0),
  onCommit({ fromIndex, resident, swappedWith, target, layout }) {
    const updated = moveHabitatCell(state.residents, layout, fromIndex, target);
    if (!updated) return;
    state.customLayout = Object.keys(updated).length
      ? saveParkLayout(store, state.owner, updated)
      : (clearParkLayout(store, state.owner), null);
    renderPark();
    showParkNotice(swappedWith
      ? `Swapped ${resident.name} and ${swappedWith.name}.`
      : `Moved ${resident.name}.`);
  },
  onCancel() {
    if (pendingParkRender) renderPark();
  },
});
$('park-reset-layout')?.addEventListener('click', () => {
  clearParkLayout(store, state.owner);
  state.customLayout = null;
  renderPark();
  if (parkMenu.open) closeParkOverlay();
  showParkNotice('Habitat layout reset.');
});
for (const refresh of [els.walletRefresh, $('wallet-update')]) {
  refresh.addEventListener('click', () => void refreshParkWallet(true));
}
document.addEventListener('visibilitychange', () => {
  syncParkMotion();
  if (!document.hidden) { updateAppearances(); refreshVisibleMarkets(); }
  if (!document.hidden && ['home', 'familiar'].includes(state.route.name) && state.assets.length) void refreshParkWallet();
});
window.setInterval(() => {
  if (!document.hidden && ['home', 'familiar'].includes(state.route.name) && state.assets.length) void refreshParkWallet();
}, 60_000);
window.setInterval(() => {
  if (document.hidden || !['home', 'familiar'].includes(state.route.name)) return;
  updateAppearances();
  refreshVisibleMarkets();
}, 300_000);
els.parkResidentsKey.addEventListener('click', () => { location.hash = '#/home/residents'; });
els.chainPrepare.addEventListener('click', prepareAdopt);
els.apiBase.addEventListener('input', () => {
  els.chainLink.hidden = els.chainCopy.hidden = els.chainNote.hidden = true;
});
els.chainCopy.addEventListener('click', () => {
  navigator.clipboard?.writeText(els.chainCopy.dataset.link ?? '').then(
    () => chainNote('Link copied.'),
    () => chainNote('Could not copy. Long-press the link instead.'),
  );
});
window.addEventListener('hashchange', route);
els.assetInformation.addEventListener('click', async event => {
  const button = event.target.closest('[data-copy-mint]');
  if (!button) return;
  const status = els.assetInformation.querySelector('[data-mint-copy-status]');
  try {
    await navigator.clipboard.writeText(button.dataset.copyMint);
    status.textContent = 'Mint address copied.';
  } catch {
    const code = button.closest('dd').querySelector('code');
    const range = document.createRange();
    range.selectNodeContents(code);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    status.textContent = 'Mint address selected. Use Copy to keep it.';
  }
});
revealLogos(document);

let catalogueRequest;
function refreshPublicCatalogue() {
  catalogueRequest ??= Promise.all([
    metaOf().then(meta => {
      els.attribution.textContent = meta.attribution;
      els.apiField.hidden = meta.origin !== 'embedded';
    }).catch(() => { els.apiField.hidden = false; }),
    assetsOf().then(({ items }) => {
      if (!Array.isArray(items) || !items.length) return;
      state.catalogue = items;
      state.assets = [...items, ...state.residents.filter(asset => !asset.catalogued)];
      refreshBrowseOrder();
      if (parkReady && state.route.name === 'wildlife') { renderTracker(); renderShelf(); }
    }).catch(() => {}),
    refreshBoosts().catch(() => {}),
    cosmeticsOf().then(({ items }) => { if (Array.isArray(items)) state.cosmeticCatalog = items; }).catch(() => {}),
  ]);
  return catalogueRequest;
}

async function boot() {
  els.apiBase.value = store.getItem('zoofolio:api') ?? '';
  state.captured = migrateCaptured(store);
  bundledReady = Promise.all([
    bundledAssets().then(items => { state.assets = state.catalogue = items; }).catch(() => {}),
    loadBundledPortraits().catch(() => {}),
  ]);
  onWalletSessionChange(account => {
    ++entryIntent;
    void selectWallet(account);
  });
  const intent = entryIntent;
  const prompt = setTimeout(() => {
    if (entryIntent === intent && !state.connected) entry.requireWallet();
  }, 800);
  const session = await restoreWalletSession().catch(() => null);
  clearTimeout(prompt);
  if (entryIntent !== intent) return;
  if (ADDRESS.test(session?.address ?? '')) await selectWallet(session);
  else entry.requireWallet();
}

boot();
