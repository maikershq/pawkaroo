import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { KEPT, SURFACES, scanRepository, scanText } from '../../../scripts/brand/audit.mjs';

// The product shipped as Zoofolio before it became Pawkaroo. Every surface a
// player reads now says Pawkaroo; this test fails when the old name comes back,
// and it fails loudly rather than quietly passing if a surface moves away.

const root = fileURLToPath(new URL('../../../', import.meta.url));

test('no brand surface shows the former product name', async () => {
  const { files, findings } = await scanRepository(root);
  assert.ok(files.length > 100, `expected to walk the brand surfaces, walked ${files.length}`);
  assert.deepEqual(
    findings.map((finding) => `${finding.file}:${finding.line} ${finding.kind}: ${finding.text}`),
    [],
    'rename the copy, or add the identifier to KEPT in scripts/brand/audit.mjs with the reason it cannot move',
  );
});

test('every declared brand surface still exists', async () => {
  for (const surface of SURFACES) {
    await assert.doesNotReject(stat(join(root, surface)), `${surface} exists, so the audit cannot skip it silently`);
  }
});

test('the audit catches display copy and unlisted identifiers', () => {
  const display = scanText('page.html', '<title>Zoofolio</title>');
  assert.equal(display.length, 1);
  assert.equal(display[0].kind, 'display-name');

  const unlisted = scanText('copy.md', 'Welcome to zoofolio');
  assert.equal(unlisted.length, 1);
  assert.equal(unlisted[0].kind, 'unlisted-identifier');

  assert.deepEqual(scanText('copy.md', 'Welcome to Pawkaroo'), []);
});

test('the identifiers that already shipped are still allowed', () => {
  const kept = [
    'const base = \'https://zoofolio.maikers.com\';',
    'const brand = \'https://app.pawkaroo.com\';',
    "return localStorage.getItem('zoofolio:api');",
    "store.setItem(`zoofolio:holdings:${owner}`, json);",
    "document.addEventListener('zoofolio:card-visibility', sync);",
    "const channel = globalThis.window?.zoofolioParkPhotos;",
    "const dbName = 'zoofolio-photo-book';",
    '<string name="package_name">xyz.zoofolio.app</string>',
    '<data android:host="zoofolio.maikers.com" android:pathPrefix="/app" />',
    ':TransferChecked + mk1:zoofolio:boost memo;',
  ];
  for (const line of kept) assert.deepEqual(scanText('kept', line), [], line);
});

test('every kept identifier explains why it cannot move', () => {
  for (const entry of KEPT) {
    assert.ok(entry.pattern instanceof RegExp, 'the pattern is a regular expression');
    assert.ok(entry.why && entry.why.length > 20, `${entry.pattern} carries a reason`);
    assert.ok(entry.pattern.flags.includes('g'), `${entry.pattern} strips every match on a line`);
  }
});
