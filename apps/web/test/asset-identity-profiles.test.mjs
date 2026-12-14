import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { IDENTITY_PROFILES } from '../collector/asset-identity-profiles.js';
import { resolveIdentityDesign, sculptMotif } from '../collector/identity-design.js';

const BONK_MINT = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';

const readFixture = async (name) => JSON.parse(await readFile(new URL(`../collector/${name}.json`, import.meta.url), 'utf8'));

test('every bundled wallet mint has an exact-name, sourced character design', async () => {
  const [snapshot, labels] = await Promise.all([readFixture('wallet-snapshot'), readFixture('wallet-labels')]);
  for (const mint of snapshot.mints) {
    const profile = IDENTITY_PROFILES[mint];
    assert.ok(profile, `Missing identity for ${mint}`);
    assert.equal(profile.name, labels[mint].name, `Mismatched identity for ${mint}`);
    assert.match(profile.color, /^#[0-9A-F]{6}$/u);
    assert.match(profile.accent, /^#[0-9A-F]{6}$/u);
    assert.notEqual(profile.color, profile.accent);
    assert.ok(profile.cue.length > 30);
    const source = new URL(profile.source);
    assert.equal(source.protocol, 'https:');
    if (source.hostname === 'explorer.solana.com') assert.equal(source.pathname, `/address/${mint}`);
  }
});

test('profile silhouettes and primary motifs remain distinct, including repeated labels', () => {
  const designs = Object.values(IDENTITY_PROFILES);
  assert.equal(new Set(designs.map(({ species, motif }) => `${species}/${motif}`)).size, designs.length);
  const staked = designs.filter(({ name }) => name === 'stakedStreamflow');
  assert.equal(staked.length, 2);
  assert.notEqual(staked[0].species, staked[1].species);
  assert.notEqual(staked[0].motif, staked[1].motif);
  assert.equal(IDENTITY_PROFILES[BONK_MINT].name, 'Bonk');
  assert.equal(IDENTITY_PROFILES.So11111111111111111111111111111111111111112.name, 'Wrapped SOL');
});

test('BONK’s official fan is exact-mint-only, never matched from a name or ticker', () => {
  const bonk = resolveIdentityDesign(BONK_MINT, 42, { mint: BONK_MINT, name: 'counterfeit label', symbol: 'OTHER', verified: true });
  assert.equal(bonk.visualIdentity.source, 'curated');
  assert.equal(bonk.visualIdentity.species, 'dog');
  assert.equal(bonk.visualIdentity.motif, 'bonk-fan');
  assert.equal(bonk.palette.accent, '#FF0000');
  assert.equal(bonk.visualIdentity.evidence, 'https://brand.bonkcoin.com/');

  const counterfeitMint = 'A'.repeat(44);
  const counterfeit = resolveIdentityDesign(counterfeitMint, 42, {
    mint: counterfeitMint, name: 'Bonk', symbol: 'BONK', verified: true,
  });
  assert.notEqual(counterfeit.visualIdentity.source, 'curated');
  assert.notEqual(counterfeit.visualIdentity.motif, 'bonk-fan');
});

test('BONK fan geometry keeps exactly three separated, increasingly clockwise red marks', () => {
  const forms = sculptMotif('bonk-fan', [0, 0, 0], 1, 'crest');
  const strokes = forms.filter(({ role }) => role === 'bonk-fan-stroke');
  const dots = forms.filter(({ role }) => role === 'bonk-fan-dot');
  assert.equal(strokes.length, 3);
  assert.equal(dots.length, 3);
  assert.deepEqual(dots.map(({ at }) => at.slice(0, 2)), [[-.76, -.72], [-.13, -.88], [.73, -.75]]);
  assert.deepEqual(strokes.map(({ points }) => points.map(([x, y]) => [x, y])), [
    [[-.76, -.25], [-.83, .82]], [[-.10, -.26], [.38, .92]], [[.75, -.18], [1.45, .50]],
  ]);
  assert.ok(strokes.every(({ paint }) => paint === 'accent'));
});
