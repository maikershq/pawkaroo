import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { OUT, appNames, importedNames } from '../../../scripts/vendor-three.mjs';

// The habitat runs in a browser with no bundler, so a name imported from the
// vendored Three.js that the vendored file does not export fails at runtime and
// silently leaves the SVG on screen. These checks catch that before a device does.

const vendoredExports = async () => {
  const source = await readFile(join(OUT, 'three.js'), 'utf8');
  const banner = source.match(/Exports: ([^*]+)\*\//);
  assert.ok(banner, 'apps/web/lib/three.js has no export banner; run scripts/vendor-three.mjs');
  return new Set(banner[1].trim().split(/\s+/));
};

test('every Three.js class the app renders with is in the vendored build', async () => {
  const exported = await vendoredExports();
  // The habitat and the vendored baked renderer share one Three.js instance:
  // two copies would give the page two Vector3s and break instanceof quietly.
  const missing = appNames().filter((name) => !exported.has(name));
  assert.deepEqual(missing, [], `re-run scripts/vendor-three.mjs: missing ${missing.join(', ')}`);
});

test('the vendored build carries no unused classes', async () => {
  const exported = await vendoredExports();
  const used = new Set(appNames());
  const unused = [...exported].filter((name) => !used.has(name));
  assert.deepEqual(unused, [], `re-run scripts/vendor-three.mjs to drop ${unused.join(', ')}`);
});

test('the three.js licence ships beside the build', async () => {
  const licence = await readFile(join(OUT, 'three.LICENSE'), 'utf8');
  assert.match(licence, /MIT License/);
});

test('habitat files stay under the 420-line limit', async () => {
  const directory = join(OUT, '..', 'habitat');
  for (const name of (await readdir(directory)).filter((file) => file.endsWith('.js'))) {
    const lines = (await readFile(join(directory, name), 'utf8')).split('\n').length;
    assert.ok(lines <= 420, `${name} has ${lines} lines`);
  }
});

test('the import parser reads multi-line import lists', () => {
  const names = importedNames([`import {\n  Mesh,\n  Scene,\n} from '../lib/three.js';\nimport { Color } from '../lib/three.js';`]);
  assert.deepEqual(names, ['Color', 'Mesh', 'Scene']);
});
