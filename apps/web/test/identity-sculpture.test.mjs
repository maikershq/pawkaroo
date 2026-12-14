import test from 'node:test';
import assert from 'node:assert/strict';
import { IDENTITY_PROFILES } from '../collector/asset-identity-profiles.js';
import { discoveryAnimalSheet } from '../collector/discovery-animals.js';
import { sheetProblems } from '../../../scripts/build-pets.mjs';

const residents = Object.entries(IDENTITY_PROFILES).map(([mint]) => discoveryAnimalSheet(mint, 42));

test('owl facial discs stay below the eyes and Buttercat ears anchor in the head', () => {
  for (const owl of residents.filter(({ visualIdentity }) => visualIdentity.species === 'owl')) {
    assert.ok(!owl.forms.some(({ name }) => name === 'owl.mask'));
    const head = owl.forms.find(({ role }) => role === 'head');
    assert.ok(head.regions.some(({ paint, mirror }) => paint === 'belly' && mirror));
  }
  const cat = residents.find(({ name }) => name === 'Buttercat');
  const head = cat.forms.find(({ role }) => role === 'head');
  for (const ear of cat.forms.filter(({ role }) => role === 'ear' || role === 'ear-inner')) {
    const distance = Math.hypot(...ear.points[0].map((value, i) => (value - head.at[i]) / head.scale[i]));
    assert.ok(distance < 1, ear.name + ' root sits inside the head');
  }
});

test('related creatures express their identity through anatomy as well as color', () => {
  const expectForm = (name, formName) => {
    const sheet = residents.find((resident) => resident.name === name);
    assert.ok(sheet.forms.some((form) => form.name === formName), name + ' needs ' + formName);
  };
  expectForm('Barbie Dogs', 'ear.poodle');
  expectForm('Super Dawg', 'cape.mantle');
  expectForm('Chapter 2 - Diamond', 'diamond.spire');
  expectForm('Dragon', 'whisker.flame');
  expectForm('Blockbuster Video', 'tape.loop');
  expectForm('h2w6gm6jz', 'pixel.fringe');
  expectForm('TolyBot', 'antenna.twin');
  expectForm('BEMO', 'screen.bezel');
  expectForm('Blinks Minihack', 'spark.lantern');
  expectForm('Send', 'paper-plane.wing');
  expectForm('CELIO', 'ribbon.streamer');
  expectForm('Chapter 2 - Tanzanite', 'tail.tanzanite');
});

test('each exact-mint sheet keeps readable signatures, valid anatomy and a patterned coat', () => {
  for (const sheet of residents) {
    const { mint, motif, secondary } = sheet.visualIdentity;
    assert.deepEqual(sheetProblems(sheet), [], sheet.name);
    assert.equal(sheet.designVersion, 5);
    if (motif !== 'bonk-fan') assert.ok(sheet.signature.includes(motif));
    assert.ok(sheet.signature.includes(secondary));
    assert.deepEqual(sheet, discoveryAnimalSheet(mint, 42), 'deterministic ' + sheet.name);
    const torso = sheet.forms.find((form) => form.role === 'torso');
    assert.ok(torso.regions.some((region) => region.paint === 'accent'), sheet.name);
    assert.ok(sheet.forms.every((form) => form.kind !== 'tube' || (form.points.length >= 2 && form.points.length <= 4)), sheet.name);
  }
  const bonk = residents.find(({ name }) => name === 'Bonk');
  assert.equal(bonk.forms.filter(({ role }) => role === 'bonk-fan-dot').length, 3);
  assert.equal(bonk.forms.filter(({ role }) => role === 'bonk-fan-stroke').length, 3);
});
