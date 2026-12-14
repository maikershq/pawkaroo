import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groupField, mergeSheet } from '../pet-character.js';
import { OVERLAYS, SHEETS } from '../pet-library.js';
import penguin from '../characters/pudgy-penguins.character.json' with { type: 'json' };
import agent from '../characters/virtual-protocol.character.json' with { type: 'json' };

// A loose tuft or feather can look attached when seen straight on. Check the
// actual host surface at both ends, including the shorter toon proportions.
function checkSilhouette(sheet, hostName, group) {
  const host = sheet.forms.find(form => form.name === hostName);
  const { field } = groupField(sheet, host.group, host);
  const accents = sheet.forms.filter(form => form.group === group);
  assert.ok(accents.length > 0);
  for (const form of accents) {
    assert.ok(field(...form.points[0]) < 0, `${form.name} starts inside ${hostName}`);
    assert.ok(field(...form.points.at(-1)) > 0, `${form.name} extends beyond ${hostName}`);
  }
  return accents;
}

test('the penguin has paired feet, flippers and a white bib outside the dark torso', () => {
  const bib = penguin.forms.find(form => form.name === 'belly');
  const torso = penguin.forms.find(form => form.name === 'torso');
  const foot = penguin.forms.find(form => form.role === 'paw');
  assert.ok(foot.mirror && penguin.forms.find(form => form.role === 'wing').mirror);
  assert.ok(foot.at[1] - foot.scale[1] < torso.at[1] - torso.scale[1]);
  assert.equal(penguin.palette[bib.paint], '#FFFFFF');
  assert.notEqual(bib.group, torso.group);
  const chest = groupField(penguin, torso.group, torso).field;
  assert.ok(chest(0, bib.at[1], bib.at[2] + bib.scale[2]) > .05);
});

test('the Virtuals visor and eyes sit in front of both the hood and its dark lining', () => {
  const visor = agent.forms.find(form => form.name === agent.face.on);
  assert.equal(visor.role, 'eye-mark');
  assert.equal(visor.paint, 'light');
  assert.equal(agent.groups.hood.pivot, visor.group);
  for (const name of ['head', 'hood']) {
    const host = agent.forms.find(form => form.name === name);
    const shell = groupField(agent, host.group, host).field;
    assert.ok(shell(0, visor.at[1], visor.at[2] + visor.scale[2]) > .035);
  }
  assert.ok(agent.forms.find(form => form.role === 'fold').mirror);
});

for (const style of ['toy', 'toon']) {
  const sheetFor = id => style === 'toon' ? mergeSheet(SHEETS[id], OVERLAYS[id]) : SHEETS[id];
  test(`BONK’s cream-and-ginger ruff turns with the ${style} head`, () => {
    const sheet = sheetFor('bonk');
    const ruff = checkSilhouette(sheet, 'head', 'ruff');
    assert.equal(sheet.groups.ruff.pivot, 'head');
    assert.ok(ruff.every(form => form.mirror));
    assert.deepEqual(new Set(ruff.map(form => form.paint)), new Set(['coat', 'cream']));
  });

  test(`Solana carries three swept bars on each ${style} wing and a head-mounted crest`, () => {
    const sheet = sheetFor('solana');
    const bars = checkSilhouette(sheet, 'wing', 'plumage');
    assert.equal(bars.length, 3);
    assert.equal(new Set(bars.map(form => form.paint)).size, 3);
    assert.ok(bars.every(form => form.mirror && form.role === 'wing'));
    checkSilhouette(sheet, 'head', 'crown');
    assert.equal(sheet.groups.crown.pivot, 'head');
  });
}
