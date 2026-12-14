import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';

import * as views from '../collector/views.js';
import { BIOME_ORDER } from '../collector/model.js';
import { occupiedHabitats } from '../collector/park.js';
import { parseRoute } from '../collector/routes.js';
import { walletResidents } from '../collector/wallet-residents.js';
import { familiar, registerResidents } from '../local-engine.js';
import { resolveCharacterHabitat } from '../collector/character-habitat.js';

// The reference composition (2026-12-11): media first, the name as a caption
// under it, one sheet, one wide action, and a two-up collection grid. A screenshot
// shows the result but not the rule, so these read the markup, the stylesheet and
// the view module and hold the bones: the name outside the stage, the three panels
// in one sheet, the shelf in two columns, the dock as two keys of one shape, and no
// measured inset left over from the old overlaid label.

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');
const CSS = await read('../collector.css');
const HTML = await read('../index.html');
const APP = await read('../collector/app.js');
const DISCOVERED_MINT = '2DMMamkkxQ6zDMBtkFp8KH7FoWzBMBA1CGTYwom4QH6Z';

/** The contents of the first `tag` element matching `start`, by tag balancing. */
function innerOf(markup, start, tag = 'div') {
  const at = markup.search(start);
  assert.notEqual(at, -1, `the markup has ${start}`);
  const from = markup.indexOf('>', at) + 1;
  const open = new RegExp(`<${tag}\\b`, 'g');
  const close = new RegExp(`</${tag}>`, 'g');
  let depth = 1;
  let cursor = from;
  for (;;) {
    open.lastIndex = cursor;
    close.lastIndex = cursor;
    const opened = open.exec(markup);
    const closed = close.exec(markup);
    assert.ok(closed, `${start} closes`);
    if (!opened || closed.index < opened.index) {
      depth -= 1;
      cursor = closed.index + closed[0].length;
      if (depth === 0) return markup.slice(from, closed.index);
    } else {
      depth += 1;
      cursor = opened.index + opened[0].length;
    }
  }
}

test('the name is a caption under the plate, not a label on it', () => {
  const hero = innerOf(HTML, /<div class="hero"/);
  assert.doesNotMatch(hero, /id="foot"/, 'the name block left the stage');
  assert.match(HTML, /<section class="name-block" id="foot"/, 'and sits right under it');
  assert.ok(HTML.indexOf('name-block') > HTML.indexOf('class="hero"'), 'after the media');
  // The media is shorter now that it carries no text.
  assert.match(CSS, /\.hero \{[^}]*height: min\(50dvh, 460px\)/, 'the media band is 50dvh');
});

test('the certificate is one sheet with hairline rows', () => {
  const sheet = innerOf(HTML, /<div class="sheet"/);
  const order = ['id="slab"', 'id="lines"'].map((id) => sheet.indexOf(id));
  assert.ok(order[0] >= 0 && order[1] > order[0], 'grade and traits belong to the creature');
  assert.match(HTML, /id="asset-information" aria-label="Token information"/, 'market and wallet facts have their own disclosure');
  // Inside the sheet a panel is a row, not a card: the surface belongs to the sheet.
  assert.doesNotMatch(HTML, /class="slab panel"/, 'the grade lost its own surface');
  assert.doesNotMatch(HTML, /class="market panel"/, 'so did the price');
  assert.doesNotMatch(HTML, /class="lines panel"/, 'and the traits');
  assert.match(CSS, /\.sheet \{[^}]*background: var\(--panel\)[^}]*overflow: hidden/, 'the sheet owns the glass');
  assert.match(CSS, /\.sheet > \* \+ \* \{[^}]*border-top: 1px solid var\(--line\)/, 'rows divided by a hairline');
});

test('the shelf is two columns of plates', () => {
  assert.match(CSS, /\.shelf \{[^}]*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/, 'two up');
  assert.match(CSS, /\.tile-art \{[^}]*aspect-ratio: 1/, 'the plate is square');
  const html = views.shelfTileHtml(
    { id: 'sol', name: 'Solana', symbol: 'SOL', assetClass: 'layer 1', priceUsd: 139.18, change24hPct: 3.2 },
    { still: 'data:image/png;base64,AA' },
  );
  assert.match(html, /class="tile"/, 'a tile, not a row');
  assert.match(html, /class="tile-art/, 'with its plate');
  assert.match(html, /data-id="sol"/, 'and its route');
  assert.match(html, /\$139\.18/, 'the price');
  assert.match(html, /tile-class[^>]*>layer 1</, 'the class in small caps');
});

test('the count line says what the shelf is showing', () => {
  assert.match(views.shelfCountHtml(12), /class="count-num">12<\/span>[\s\S]*assets/);
  assert.match(views.shelfCountHtml(1), /asset$/, 'one asset is singular');
  assert.doesNotMatch(views.shelfCountHtml(1), /assets$/);
  assert.match(views.shelfCountHtml(0), /class="count-num">0<\/span>[\s\S]*assets/, 'an empty search still counts');
});

test('the habitats block is the collector block: share, bar, foot', () => {
  const html = views.trackerHtml(['garden', 'reef'], new Set(['garden', 'reef', 'quarry']), { assets: 12 });
  assert.match(html, /class="dt share"[^>]*>2\/18</, 'the big share');
  assert.equal((html.match(/class="track"/g) ?? []).length, 1, 'one bar');
  const track = innerOf(html, /<div class="track"/);
  assert.equal((track.match(/<i[^>]*><\/i>/g) ?? []).length, 18, 'one segment per habitat');
  assert.equal((track.match(/class="on"/g) ?? []).length, 2, 'only visited habitats fill a segment');
  assert.match(html, /2 of 18 biomes/, 'the foot says it in words');
  assert.match(html, /12 assets/, 'and how many assets are listed');
  assert.match(html, /reef: seen/);
  assert.match(html, /sea: no asset lives here yet/);
});

test('Overview separates wallet actions from saving, pairing and recording a creature', () => {
  const body = innerOf(HTML, /<div class="body">/);
  const dock = innerOf(body, /<div class="dock" id="dock"/);
  assert.match(dock, /id="asset-swap"[^>]*aria-haspopup="dialog"[\s\S]*?>Pouch trade</);
  assert.match(dock, /id="asset-pools"[^>]*aria-haspopup="dialog"[\s\S]*?>Oasis Pool</);
  assert.match(body, /id="asset-boost"[^>]*>Rally in Wildlife</);
  assert.match(body, /id="asset-skr"[^>]*>Nest SKR</);
  assert.match(body, /id="save-wildlife"[^>]*>Log sighting</);
  assert.match(body, /id="preview-offspring"[^>]*>Hatch preview</);
  assert.match(body, /<summary>Park passport<\/summary>/);
  assert.match(HTML, /id="history-title">Visitor log</);
  assert.match(HTML, /id="park-wallet"[\s\S]*?>Pouch</);
  assert.doesNotMatch(HTML, /\b(Capture|Breed)\b/);
  const creature = body.indexOf('id="creature-profile"');
  assert.ok(creature > 0);
  for (const id of ['chain', 'preview-offspring', 'save-wildlife']) {
    assert.ok(body.indexOf(`id="${id}"`) > creature, id);
  }
  assert.match(body, /id="asset-unavailable"/);
  assert.ok(body.indexOf('id="dock"') < body.indexOf('aria-label="Asset facts"'));
});

test('the credit belongs to the shelf, not to the foot of the page', () => {
  // Owner, 2026-12-12: "fix/remove bottom content with 'classic look'". The two lines sat
  // outside both screens, so they followed every route: on a familiar they repeated the
  // credit the price sheet already draws, and the line carrying the link to the old page
  // was read against the fixed dock.
  const zoo = innerOf(HTML, /<section class="screen zoo"/, 'section');
  assert.match(zoo, /<footer class="foot">/, 'the foot lives inside the shelf screen');
  assert.match(zoo, /id="attribution"/, 'and still carries the id app.js writes');
  const foot = innerOf(HTML, /<footer class="foot">/, 'footer');
  assert.doesNotMatch(foot, /classic\.html/, 'the app no longer points at the page it replaced');
  assert.doesNotMatch(foot, /<a\b/, 'the foot holds text only');
  // Nothing floats over the shelf, so the bar's clearance goes with the bar. The gesture
  // inset stays: the foot is still the last thing on the page.
  const rule = /\.foot \{([^}]+)\}/.exec(CSS);
  assert.ok(rule, '.foot is a block of its own');
  assert.doesNotMatch(rule[1], /110px/, 'no room reserved for a bar that is not there');
  assert.match(rule[1], /env\(safe-area-inset-bottom\)/, 'and still clears the gesture bar');
  // The familiar screen builds its own credit inside the price sheet, so writing the
  // shelf's line from there would only feed a hidden node.
  assert.doesNotMatch(APP, /els\.attribution\.textContent = familiar\.attribution/, 'one credit per screen');
});

test('both wallet actions share a single inline row and have large touch targets', async () => {
  const detail = await read('../collector/asset-detail.css');
  assert.match(detail, /\.familiar \.dock \{[^}]*position: static;[^}]*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/);
  assert.match(detail, /\.familiar \.dock > button,[^{]*\{[^}]*min-height: 54px;[^}]*border-radius: 15px/);
  assert.match(detail, /\.familiar \.dock > button:active[^{]*\{[^}]*translateY\(2px\)/);
  assert.doesNotMatch(CSS, /\.dock \{[^}]*position: fixed/);
});

test('the plate keeps no inset now that nothing floats over the stage', () => {
  assert.doesNotMatch(APP, /getBoundingClientRect\(\)\.height \+ 12/, 'the stale measurement is gone');
  assert.match(APP, /inset: 0/, 'the plate fits the whole stage');
});

test('a tap on a tile opens it: the shelf listens for the class the tile carries', () => {
  // Shipped to the device as dead tiles on 2026-12-11: the markup changed to
  // `.tile` and the one delegated listener kept asking for `.row`.
  const html = views.shelfTileHtml({ id: 'sol', name: 'Solana', symbol: 'SOL', assetClass: 'coin', priceUsd: 1, change24hPct: 0 });
  const carried = /class="(tile[^"]*)"/.exec(html);
  assert.ok(carried, 'the tile names itself');
  const listened = /els\.shelf\.addEventListener\('click',[\s\S]*?closest\('\.([a-z-]+)'\)/.exec(APP);
  assert.ok(listened, 'the shelf has a delegated click listener');
  assert.equal(listened[1], 'tile', 'and it looks for the tile');
  assert.doesNotMatch(APP, /closest\('\.row'\)/, 'the old row selector is gone');
});

test('Home keeps Wallet and Wildlife one tap from the park', () => {
  assert.doesNotMatch(HTML, /<nav[^>]*id="tabs"/);
  assert.doesNotMatch(APP, /els\.tabs/);
  const home = innerOf(HTML, /<section[^>]*id="home"/, 'section');
  const wildlife = innerOf(HTML, /<section[^>]*id="wildlife"/, 'section');
  assert.match(home, /<h1[^>]*><img src="lockup\.svg"[^>]+alt="Pawkaroo Park"><\/h1>/);
  assert.match(home, /id="park-wallet"[^>]*href="#\/home\/residents"/);
  assert.match(home, /id="park-history-key"/);
  assert.match(home, /id="park-settings-key"[^>]*href="#\/settings"/);
  assert.match(home, /id="park-wildlife"[^>]*href="#\/wildlife"/);
  assert.match(home, /id="park-menu-key"[^>]*href="#\/home\/menu"/);
  assert.match(wildlife, /href="#\/home"/);
});

test('resident links open familiar details and escape names', () => {
  const mint = DISCOVERED_MINT;
  assert.match(views.residentsHtml([]), /wallet has no holdings/);
  assert.match(views.residentsHtml([{ catalogued: true, name: 'Bonk', symbol: 'BONK', id: 'bonk' }]), /href="#\/f\/bonk"/);
  const unknown = views.residentsHtml([{ catalogued: false, name: 'Outside <Wildlife>', symbol: 'O', id: mint, mint }], { detailed: true });
  assert.ok(unknown.includes(`href="#/f/${mint}"`));
  assert.match(unknown, /Outside &lt;Wildlife&gt;/);
  assert.match(unknown, /Meet discovered familiar/);
});

test('Wallet shows native SOL even when the offline catalogue is missing', () => {
  const snapshot = { nativeSol: true, mints: [], holdings: { solana: { amountRaw: '3500000000', decimals: 9 } } };
  const html = views.residentsHtml(walletResidents(snapshot, []), { detailed: true, snapshot });
  assert.match(html, /href="#\/f\/solana"/);
  assert.match(html, /<small>SOL<\/small>/);
  assert.match(html, /class="resident-balance">3\.5<\/strong>/);
});

test('an uncatalogued wallet mint gets its own map room and exact familiar route', async () => {
  const mint = DISCOVERED_MINT;
  const bonk = { id: 'bonk', name: 'Bonk', symbol: 'BONK', assetClass: 'onchain-token' };
  const snapshot = {
    nativeSol: false,
    mints: [mint],
    metadata: { [mint]: { name: 'Another Bonk', symbol: 'BONK' } },
  };
  const residents = walletResidents(snapshot, [bonk], snapshot.metadata);
  assert.equal(residents.length, 1);
  assert.equal(residents[0].catalogued, false, 'a matching ticker does not assign a catalogue identity');
  const rooms = occupiedHabitats(residents);
  assert.equal(rooms.length, 1);
  assert.equal(rooms[0].resident, residents[0]);

  const roomLink = /href="(#[^"]+)"/.exec(views.habitatMapSvg(rooms))?.[1];
  const route = parseRoute(roomLink);
  assert.deepEqual(route, { name: 'familiar', id: mint });

  registerResidents(residents, snapshot);
  const discovered = await familiar(route.id);
  assert.equal(discovered.snapshot.id, mint);
  assert.equal(discovered.snapshot.source, 'discovered');
  assert.equal(resolveCharacterHabitat(discovered).biome, rooms[0].biome, 'the map and detail use the same habitat');
  assert.equal(discovered.snapshot.priceUsd, null);
  assert.equal(discovered.traits.securityScore, null);

  const detail = views.slabHtml(discovered, { generation: 1 });
  assert.match(detail, /Wallet discovery/);
  assert.match(detail, /Found on Solana mainnet/);
  assert.match(detail, /Security score unavailable/);
  assert.doesNotMatch(detail, /market.*unavailable/i);
  assert.ok(detail.includes(`href="https://explorer.solana.com/address/${mint}"`));
  assert.doesNotMatch(detail, /class="grade|security score \d/);

  const tile = views.shelfTileHtml(residents[0]);
  assert.ok(tile.includes(`data-id="${mint}"`));
  assert.match(tile, /Wallet discovery/);
  assert.doesNotMatch(tile, /class="(?:price|chg)\b/);
});

test('a full-bleed block cannot bleed, or the page pans sideways', () => {
  // Owner, 2026-12-12: "Horizontal overflow (ie user can scroll horizontally) on
  // familiar screen". `.name-block` already spans the viewport, so `inset: 0 -16px`
  // did not bleed into a padding edge: its right edge went 16px past the screen and
  // Android widened the layout viewport to 416 to fit it. Hiding the pseudo-element
  // on the Seeker put innerWidth back to 400, which is how it was found.
  const rule = /\.name-block::before \{([^}]+)\}/.exec(CSS);
  assert.ok(rule, '.name-block::before is a block of its own');
  assert.match(rule[1], /inset: 0;/, 'it covers the block and no more');
  assert.doesNotMatch(rule[1], /inset:[^;]*-/, 'no negative sideways inset where there is no padding to bleed into');
  // And nothing else in the sheet does it either.
  for (const [body] of CSS.matchAll(/\{[^}]*\}/g)) {
    assert.doesNotMatch(body, /inset:[^;]*\s-\d/, `no rule bleeds sideways: ${body.slice(0, 40)}`);
  }
});

test('all personal rooms stay connected by paths or shared sides and open their own character, including repeated biomes', () => {
  assert.match(HTML, /<g class="park-terrain" id="park-landscape"[^>]*><\/g>/);
  assert.equal(views.habitatMapSvg([]), '');
  for (const count of [...Array.from({ length: 19 }, (_, i) => i + 1), 22, 48, 49, 50, 100]) {
    const rooms = Array.from({ length: count }, (_, i) => ({
      biome: BIOME_ORDER[i % BIOME_ORDER.length],
      resident: { id: `asset-${i}`, name: 'Same & safe', symbol: 'SAME' },
    }));
    const map = views.habitatMapSvg(rooms);
    const links = [...map.matchAll(/<a class="habitat-link" href="#\/f\/([^"]+)"[^>]*translate\(([^ ]+) ([^)]+)\)[^>]*>[\s\S]*?<polygon class="habitat-floor" points="([^"]+)"/g)];
    assert.equal(links.length, count);
    assert.deepEqual(new Set(links.map(([, id]) => id)), new Set(rooms.map(({ resident }) => resident.id)));
    const art = rooms.map(room => views.habitatRoomArt(room, { x: 0, y: 0 }));
    assert.ok(art.every(({ marker }) => marker.includes('class="park-critter"')));
    assert.match(map, /aria-label="Same &amp; safe · /);
    const crops = [...art.map(({ tile }) => tile).join('').matchAll(/class="habitat-art"[^>]*viewBox="([^"]+)"/g)];
    assert.equal(new Set(crops.map(([, crop]) => crop)).size, new Set(rooms.map(({ biome }) => biome)).size);
    const centers = [];
    const owners = new Map();
    for (const [, id, x, y, points] of links) {
      centers.push({ id, x: Number(x), y: Number(y) });
      const corners = points.split(' ').map((point) => {
        const [cx, cy] = point.split(',').map(Number);
        return [Math.round((Number(x) + cx) * 10), Math.round((Number(y) + cy) * 10)].join(',');
      });
      assert.equal(new Set(corners).size, 4);
      for (const [i, corner] of corners.entries()) {
        const edge = [corner, corners[(i + 1) % 4]].sort().join(' ');
        if (!owners.has(edge)) owners.set(edge, []);
        owners.get(edge).push(id);
      }
    }
    if (count >= 37) {
      const connected = new Set([rooms[0].resident.id]);
      for (const id of connected) {
        for (const neighbours of owners.values()) {
          if (neighbours.includes(id)) neighbours.forEach((other) => connected.add(other));
        }
      }
      assert.equal(connected.size, count, `all ${count} compact rooms connect by shared sides`);
    } else if (count > 1) {
      const gravelPaths = map.match(/fill="url\(#park-walk-gravel\)"/g) ?? [];
      assert.ok(gravelPaths.length >= count, `spaced ${count}-room park draws entrance + garden footpaths`);
    }
  }
});

test('Home only flags offline data while Wallet explains incomplete checks', () => {
  const saved = { checkedAt: '2026-12-13T10:00:00Z' };
  for (const [snapshot, status] of [
    [{ ...saved, stakingStatus: 'unavailable' }, 'SKR stake unverified'],
    [saved, 'SKR stake unverified'],
    [{ ...saved, stakingStatus: 'complete', unverifiedMints: ['mint'] }, 'Some tokens unverified'],
    [{ ...saved, unverifiedMints: ['mint'] }, 'Tokens and stake unverified'],
  ]) {
    assert.deepEqual(views.walletSyncLabels('partial', snapshot), { status, home: '' });
  }
  assert.deepEqual(views.walletSyncLabels('live', saved), { status: 'Wallet live', home: '' });
  assert.deepEqual(views.walletSyncLabels('loading', null), { status: 'Updating…', home: '' });
  assert.equal(views.walletSyncLabels('offline', saved).home, 'Saved balances');
  assert.deepEqual(views.walletSyncLabels('offline', null), { status: 'Retry wallet', home: 'Wallet offline' });
});

test('Home secondary controls live exclusively in the native park menu', () => {
  const home = innerOf(HTML, /<section[^>]*id="home"/, 'section');
  const menu = innerOf(HTML, /<dialog[^>]*id="park-menu"/, 'dialog');
  for (const id of [
    'park-bar', 'park-flag', 'park-score', 'park-goals', 'wallet-refresh',
    'park-guide-key', 'park-residents-key', 'fieldwork-home', 'park-list',
  ]) {
    assert.match(menu, new RegExp(`id="${id}"`), `${id} is in the menu`);
    assert.doesNotMatch(home, new RegExp(`id="${id}"`), `${id} is not direct on Home`);
  }
  assert.match(menu, /href="#\/wildlife\/search"/, 'search is in the menu');
  assert.doesNotMatch(home, /href="#\/wildlife\/search"/, 'search is not direct on Home');
});

test('map zoom controls stay direct on Home', () => {
  const home = innerOf(HTML, /<section[^>]*id="home"/, 'section');
  const menu = innerOf(HTML, /<dialog[^>]*id="park-menu"/, 'dialog');
  for (const id of ['park-zoom-out', 'park-zoom-in', 'park-fit']) {
    assert.match(home, new RegExp(`id="${id}"`), `${id} remains map-direct`);
    assert.doesNotMatch(menu, new RegExp(`id="${id}"`), `${id} is not in the menu`);
  }
});

test('Settings and wallet controls remain available behind wallet onboarding', () => {
  const settings = innerOf(HTML, /<section [^>]*id="settings"/, 'section');
  assert.match(settings, /id="settings-pause"/);
  assert.match(settings, /id="account-address"/);
  assert.match(settings, /id="account-action"[^>]*>Log out/);
  assert.match(HTML, /id="park-shell" hidden inert/);
  assert.match(innerOf(HTML, /<section id="park-entry"/, 'section'), /data-connect-wallet>Connect wallet/);
});

test('park goals report actual resident and biome targets', () => {
  const goals = views.goalsHtml({ residents: 1, biomes: 1 });
  assert.equal((goals.match(/class="goal-ribbon"/g) || []).length, 2);
  assert.match(goals, /Hold 5 assets/);
  assert.match(goals, /Reach 3 biomes/);
});
