import { strict as assert } from 'node:assert';
import { test } from 'node:test';

import { ARENA, HOME, PARK_MENU, WILDLIFE, backTo, leaveParkOverlay, parseRoute, rememberParkParent } from '../collector/routes.js';

// Owner, 2026-12-12: "Move current Home screen to 'Wildlife' screen ... Add new
// Home screen". Two roots and one bar means every old hash has to keep landing
// somewhere real: `#/` was the shelf for two days, and an unknown hash must not
// leave an empty screen.

test('the two roots parse, and the old `#/` lands on the park', () => {
  assert.deepEqual(parseRoute('#/home'), { name: 'home', biome: null });
  assert.deepEqual(parseRoute('#/wildlife'), { name: 'wildlife', biome: null });
  assert.deepEqual(parseRoute(ARENA), { name: 'arena' });
  assert.deepEqual(parseRoute('#/arena/extra'), { name: 'home', biome: null }, 'the arena has no children');
  assert.deepEqual(parseRoute('#/home/garden'), { name: 'home', biome: 'garden' });
  assert.deepEqual(parseRoute('#/home/missing'), { name: 'home', biome: null });
  assert.deepEqual(parseRoute('#/'), { name: 'home', biome: null }, 'the old root is the park now');
  assert.deepEqual(parseRoute('#/f/%E2%9'), { name: 'home', biome: null }, 'damaged deep links recover to Home');
  assert.deepEqual(parseRoute(''), { name: 'home', biome: null }, 'no hash at all');
  assert.deepEqual(parseRoute('#/somewhere-else'), { name: 'home', biome: null }, 'a wrong hash costs a screen, not the app');
});

test('an island opens the wildlife of its own biome', () => {
  assert.deepEqual(parseRoute('#/wildlife/forge'), { name: 'wildlife', biome: 'forge' });
  assert.deepEqual(parseRoute('#/wildlife/quarry'), { name: 'wildlife', biome: 'quarry' });
  // A biome the app does not bake is not a filter, it is the whole shelf: the
  // filter would otherwise empty the screen with no way to see why.
  assert.deepEqual(parseRoute('#/wildlife/atlantis'), { name: 'wildlife', biome: null });
  assert.deepEqual(parseRoute('#/wildlife/constructor'), { name: 'wildlife', biome: null }, 'not a lookup by key');
});

test('a familiar and an offspring keep their ids through the hash', () => {
  assert.deepEqual(parseRoute('#/f/bonk'), { name: 'familiar', id: 'bonk' });
  assert.deepEqual(parseRoute('#/f/usd-coin'), { name: 'familiar', id: 'usd-coin' });
  assert.deepEqual(parseRoute('#/b/bonk/solana'), { name: 'offspring', id: 'bonk', mate: 'solana' });
  assert.deepEqual(parseRoute('#/b/bonk'), { name: 'home', biome: null }, 'half an offspring is not a route');
});

test('map routes open the directory and focused shelf search', () => {
  assert.deepEqual(parseRoute('#/home/residents'), { name: 'home', biome: null, residents: true });
  assert.deepEqual(parseRoute('#/wildlife/search'), { name: 'wildlife', biome: null, search: true });
});

test('the back arrow goes where the screen came from', () => {
  assert.equal(backTo(parseRoute('#/f/bonk')), WILDLIFE);
  assert.equal(backTo(parseRoute('#/b/bonk/solana')), '#/f/bonk', 'an offspring backs into its familiar');
  assert.equal(backTo(parseRoute('#/home')), HOME);
  assert.equal(backTo(parseRoute(ARENA)), HOME, 'the arena backs into the park');
  assert.equal(backTo(parseRoute('#/wildlife')), HOME, 'a root never backs into itself');
});

test('settings has a protected route with Home as its direct-entry return', () => {
  const settings = parseRoute('#/settings');
  assert.deepEqual(settings, { name: 'settings' });
  assert.equal(backTo(settings), HOME);
  assert.deepEqual(parseRoute('#/settings/unknown'), { name: 'home', biome: null });
});

test('the Park menu has its own Home route and direct-entry fallback', () => {
  const menu = parseRoute('#/home/menu');
  assert.deepEqual(menu, { name: 'home', biome: null, menu: true });
  assert.equal(backTo(menu), HOME);
  assert.deepEqual(parseRoute('#/home/menu/unknown'), { name: 'home', biome: null });
});

test('closing a guide or directory returns through the menu exactly once', () => {
  for (const child of ['#/home/guide', '#/home/residents']) {
    const stack = [{ hash: HOME }];
    const history = {
      get state() { return stack.at(-1).state; },
      replaceState(state) { stack.at(-1).state = state; },
      back() { stack.pop(); },
    };
    const location = { replace(hash) { stack[stack.length - 1] = { hash }; } };
    for (const hash of [PARK_MENU, child]) {
      const previous = stack.at(-1).hash;
      stack.push({ hash });
      rememberParkParent(parseRoute(hash), previous, history);
    }
    leaveParkOverlay(history, location);
    assert.equal(stack.at(-1).hash, PARK_MENU);
    rememberParkParent(parseRoute(PARK_MENU), child, history);
    leaveParkOverlay(history, location);
    assert.deepEqual(stack, [{ hash: HOME }]);
  }
});

test('a direct menu link closes to Home without leaving the app', () => {
  const history = { state: null, back: assert.fail, replaceState: assert.fail };
  let target;
  rememberParkParent(parseRoute(PARK_MENU), '', history);
  leaveParkOverlay(history, { replace(hash) { target = hash; } });
  assert.equal(target, HOME);
});
