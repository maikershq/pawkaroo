// Build the one Three.js file the habitat renderer imports.
//
// The app has no bundler and no install step, so Three.js is vendored as a
// single minified ES module holding only the classes `apps/web/habitat/*.js`
// import from `../lib/three.js`. Tree-shaking keeps the APK lean; the import
// list is read from the source, so adding a class to a habitat file and running
// this script is the whole upgrade path. Like the brand assets, only a change
// needs the tools: the output is committed.
//
//   ESBUILD=/path/to/esbuild node scripts/vendor-three.mjs
//
// Needs `npm pack` (network) and an esbuild binary, once per change.

import { execFileSync } from 'node:child_process';
import { BAKED_FILES } from './bundle-web.mjs';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const THREE_VERSION = '0.187.0';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
export const HABITAT = join(ROOT, 'apps/web/habitat');
export const OUT = join(ROOT, 'apps/web/lib');
/** The lab (apps/lab) gets its own cut, so the app's build stays exactly what the habitat uses. */
export const LAB = join(ROOT, 'apps/lab');

/** Every name the habitat files import from the vendored module. */
export function importedNames(sources) {
  const names = new Set();
  const pattern = /import\s*\{([^}]+)\}\s*from\s*'\.{1,2}\/lib\/three\.js'/g;
  for (const source of sources) {
    for (const match of source.matchAll(pattern)) {
      for (const name of match[1].split(',').map((part) => part.trim()).filter(Boolean)) names.add(name);
    }
  }
  return [...names].sort();
}

const sourcesIn = (directory) =>
  readdirSync(directory).filter((name) => name.endsWith('.js')).map((name) => readFileSync(join(directory, name), 'utf8'));

export const habitatSources = () => sourcesIn(HABITAT);

/**
 * The lab modules the app vendors (BAKED_FILES in bundle-web.mjs). The app's cut
 * used to be the habitat's imports alone; once the baked renderer became the
 * page's renderer, those files' imports became the app's imports too, and a
 * missing one is a load-time failure that leaves the SVG on screen — the
 * `DataTexture` bug of 2026-12-11.
 */
export const bakedSources = () =>
  BAKED_FILES.filter((name) => name.endsWith('.js')).map((name) => readFileSync(join(LAB, name), 'utf8'));

/** Every name the app's renderer asks its one Three.js for. */
export const appNames = () => importedNames([...habitatSources(), ...bakedSources()]);

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const esbuild = process.env.ESBUILD;
  if (!esbuild) {
    console.error('Set ESBUILD to an esbuild binary, e.g. one from another project\'s node_modules.');
    process.exit(1);
  }
  const lab = process.argv[2] === 'lab';
  const names = lab ? importedNames(sourcesIn(LAB)) : appNames();
  const out = lab ? join(LAB, 'lib') : OUT;
  mkdirSync(out, { recursive: true });
  const work = mkdtempSync(join(tmpdir(), 'vendor-three-'));
  execFileSync('npm', ['pack', `three@${THREE_VERSION}`, '--silent'], { cwd: work, stdio: ['ignore', 'ignore', 'inherit'] });
  execFileSync('tar', ['xzf', `three-${THREE_VERSION}.tgz`], { cwd: work });
  writeFileSync(join(work, 'entry.js'), `export { ${names.join(', ')} } from './package/build/three.module.js';\n`);
  execFileSync(esbuild, [
    'entry.js',
    '--bundle',
    '--minify',
    '--format=esm',
    '--target=es2020',
    '--legal-comments=none',
    `--outfile=${join(out, 'three.js')}`,
    `--banner:js=/* three.js ${THREE_VERSION}, MIT (three.LICENSE). Exports: ${names.join(' ')} */`,
  ], { cwd: work, stdio: 'inherit' });
  copyFileSync(join(work, 'package/LICENSE'), join(out, 'three.LICENSE'));
  console.log(`vendored three ${THREE_VERSION} into ${out}: ${names.length} exports, ${Math.round(statSync(join(out, 'three.js')).size / 1024)} KB`);
}
