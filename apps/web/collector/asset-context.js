import { sha256Hex } from '../vendor/core/sha256.js';
import { resolveCharacterHabitat } from './character-habitat.js';
import { parseRoute } from './routes.js';

// Keep the source on the browser entry, independent of the last screen seen.
// Store neither an address nor a copy of the wallet's holdings in history.
export function assetOrigin({ previous, owner, saved, held, query = '', scroll = 0 }) {
  const account = sha256Hex('asset-navigation:' + owner).slice(0, 24);
  const returning = saved?.account === account;
  const from = returning ? saved.parent : previous;
  const route = parseRoute(from);
  const wallet = (from === '#/home' || route.residents || route.history || (route.name === 'home' && route.biome))
    && (returning || held);
  const shelf = route.name === 'wildlife';
  return {
    account,
    kind: wallet ? 'wallet' : 'wildlife',
    parent: wallet || shelf ? from : null,
    biome: wallet || shelf ? route.biome : null,
    query: shelf ? (returning ? saved.query : query) : '',
    scroll: shelf ? (returning ? saved.scroll : scroll) : 0,
  };
}

export function filterAssets(items, query, biome) {
  const needle = query.trim().toLowerCase();
  if (!needle && !biome) return items;
  return items.filter(asset => (!biome || resolveCharacterHabitat(asset).biome === biome)
    && `${asset.symbol} ${asset.name} ${asset.id} ${asset.assetClass}`.toLowerCase().includes(needle));
}

export function assetOrder(origin, { residents, assets, present }) {
  let items = origin.kind === 'wallet' ? residents : assets;
  if (origin.parent === '#/home/history') {
    const held = new Set(residents.map(asset => asset.id));
    items = present.filter(entry => held.has(entry.id));
  }
  return filterAssets(items, origin.query, origin.biome).map(asset => asset.id);
}

export function browsePosition(origin, order, id) {
  return { label: origin.kind === 'wallet' ? 'Wallet' : 'Wildlife', number: order.indexOf(id) + 1, total: order.length };
}

export function paintBrowsePosition(page, position) {
  const back = page.querySelector('#back');
  const controls = page.querySelector('#asset-neighbours');
  const label = back.querySelector('.asset-source');
  const count = back.querySelector('.asset-index');
  back.classList.toggle('has-source', Boolean(position));
  label.textContent = position?.label ?? '';
  count.textContent = position?.number ? `${position.number}/${position.total}` : '';
  controls.hidden = !position?.number || position.total < 2;
  const index = position?.number ? `, asset ${position.number} of ${position.total}` : '';
  back.setAttribute('aria-label', position ? `Back to ${position.label}${index}` : 'Back');
  controls.setAttribute('aria-label', position ? `Browse ${position.label} assets` : 'Browse assets');
}
