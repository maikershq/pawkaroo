import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { mountAssetSections } from '../collector/asset-sections.js';

function fixture() {
  const disclosure = { open: false };
  const panels = new Map();
  const tabs = ['asset-overview', 'creature-profile'].map(id => {
    const tab = new EventTarget();
    tab.getAttribute = key => key === 'aria-controls' ? id : tab[key];
    tab.setAttribute = (key, value) => { tab[key] = value; };
    tab.focus = () => { tab.focused = true; };
    panels.set(id, {});
    return tab;
  });
  const bar = { querySelectorAll: () => tabs };
  const root = {
    querySelector: id => id === '[role="tablist"]' ? bar : panels.get(id.slice(1)),
    querySelectorAll: () => [disclosure],
  };
  const sections = mountAssetSections(root);
  return { sections, bar, tabs, disclosure, overview: panels.get('asset-overview'), profile: panels.get('creature-profile') };
}

test('Overview opens first, a neighbour keeps the tab and a fresh visit resets it', () => {
  const { sections, tabs, overview, profile, disclosure } = fixture();
  sections.show({ generation: 1 });
  assert.equal(overview.hidden, false);
  assert.equal(profile.hidden, true);
  tabs[1].dispatchEvent(new Event('click'));
  disclosure.open = true;
  sections.show({ generation: 1, turning: true });
  assert.equal(profile.hidden, false);
  assert.equal(overview.hidden, true);
  assert.equal(disclosure.open, false);
  sections.show({ generation: 1 });
  assert.equal(overview.hidden, false);
});

test('keyboard tab navigation does not turn the asset and has one focus stop', () => {
  const { sections, tabs, overview } = fixture();
  sections.show({ generation: 1 });
  for (const [index, key] of [[0, 'ArrowLeft'], [1, 'Home'], [0, 'End'], [1, 'ArrowRight']]) {
    const event = Object.assign(new Event('keydown', { cancelable: true }), { key });
    tabs[index].dispatchEvent(event);
    assert.ok(event.defaultPrevented);
    assert.equal(tabs[index].tabIndex, -1);
    assert.equal(tabs[1 - index].tabIndex, 0);
    assert.equal(tabs[1 - index]['aria-selected'], 'true');
    assert.ok(tabs[1 - index].focused);
    assert.equal(overview.hidden, index === 0);
  }
});

test('offspring bypasses market and wallet actions until a regular asset opens', () => {
  const { sections, bar, overview, profile } = fixture();
  sections.show({ generation: 2 });
  assert.ok(bar.hidden && overview.hidden && !profile.hidden);
  sections.show({ generation: 1 });
  assert.ok(!bar.hidden && !overview.hidden && profile.hidden);
});

test('overview prioritizes money and actions, keeping creature tools out of the way', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const start = html.indexOf('id="asset-overview"');
  const end = html.indexOf('id="creature-profile"');
  assert.ok(start > 0 && end > start);
  const overview = html.slice(start, end);
  assert.match(overview, /id="asset-summary"[\s\S]*id="dock"[\s\S]*id="asset-extra"/);
  assert.match(overview, /id="asset-skr"/);
  for (const id of ['fieldwork-familiar', 'ask', 'lines', 'lore', 'save-wildlife', 'preview-offspring']) {
    assert.ok(html.indexOf(`id="${id}"`) > end);
  }
});
