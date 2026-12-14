// Audit the surfaces a player reads for the product name the app carried before
// Pawkaroo. Run it before a release, or after touching copy:
//
//   node scripts/brand/audit.mjs
//
// The rename is done when this reports nothing. A handful of identifiers still
// say the old name on purpose, because they are baked into things that already
// shipped: an Android application ID that installed APKs update through, the
// host those APKs deep-link to, local storage keys that hold saved progress, the
// WebView bridge channels the native shell answers on, and the treasury memo
// prefix that attributes revenue. Those are listed once, with the reason, in
// KEPT below. Everything else on a brand surface must say Pawkaroo.

import { readFile, readdir, stat } from 'node:fs/promises';
import { extname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));

// Where a player can meet the name: the app's own copy and artwork, the store
// listing, the install page, the shared brand kit, and the diagram sources that
// render into the docs.
export const SURFACES = [
  'README.md',
  'apps/web',
];

// Identifiers from the original name that must not change. Each one is load
// bearing: renaming it orphans installs, breaks a deep link, loses saved
// progress, or splits the revenue ledger.
export const KEPT = [
  {
    pattern: /xyz\.zoofolio\.app(?:\.lab)?/g,
    why: 'Android application ID, release signer and App Links package',
  },
  {
    pattern: /zoofolio\.maikers\.com/g,
    why: 'deployed origin installed apps deep-link to and the web build defaults to',
  },
  {
    pattern: /app\.pawkaroo\.com/g,
    why: 'public address of the web app, served by the edge Worker in infra/cloudflare',
  },
  {
    pattern: /~\/\.zoofolio\//g,
    why: 'release keystore directory, kept outside the repository',
  },
  {
    pattern: /zoofolio:[a-z0-9:-]*/g,
    why: 'local storage keys, DOM events and the treasury memo source prefix',
  },
  {
    pattern: /zoofolio-photo-book/g,
    why: 'IndexedDB database that holds saved photo albums',
  },
  {
    pattern: /zoofolio(?:Wallet|ParkDisplay|ParkPhotos)/g,
    why: 'Android WebView bridge channel the native shell answers on',
  },
];

const LEGACY = /zoofolio/i;
const DISPLAY = /Zoofolio/;

// Vendored copies, tests, build output and render scratch are not surfaces.
const SKIP_DIRS = new Set(['node_modules', 'vendor', 'test', 'tests', '.build', 'build', 'dist', 'target', '.git']);
const TEXT = new Set(['.md', '.mjs', '.js', '.html', '.css', '.svg', '.json', '.xml', '.puml', '.txt']);

/** Report the legacy name in one file's text, line by line. */
export function scanText(file, text) {
  const findings = [];
  text.split('\n').forEach((line, index) => {
    if (DISPLAY.test(line)) {
      findings.push({ file, line: index + 1, kind: 'display-name', text: line.trim() });
      return;
    }
    let rest = line;
    for (const { pattern } of KEPT) rest = rest.replace(pattern, '');
    if (LEGACY.test(rest)) findings.push({ file, line: index + 1, kind: 'unlisted-identifier', text: line.trim() });
  });
  return findings;
}

async function collect(root, entry) {
  const absolute = join(root, entry);
  const info = await stat(absolute);
  if (info.isFile()) return [absolute];
  const names = await readdir(absolute, { withFileTypes: true });
  const files = [];
  for (const name of names.sort((a, b) => a.name.localeCompare(b.name))) {
    if (name.isDirectory() && SKIP_DIRS.has(name.name)) continue;
    if (name.isFile() && !TEXT.has(extname(name.name))) continue;
    files.push(...await collect(root, join(relative(root, absolute), name.name)));
  }
  return files;
}

/** Walk every brand surface and return what still says the old name. */
export async function scanRepository(root = ROOT, surfaces = SURFACES) {
  const files = [...new Set((await Promise.all(surfaces.map((surface) => collect(root, surface)))).flat())];
  const findings = [];
  for (const file of files) findings.push(...scanText(relative(root, file), await readFile(file, 'utf8')));
  return { files, findings };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { files, findings } = await scanRepository();
  if (findings.length === 0) {
    process.stdout.write(`Pawkaroo brand audit: ${files.length} surfaces, no legacy name.\n`);
  } else {
    for (const finding of findings) {
      process.stderr.write(`${finding.file}:${finding.line} ${finding.kind}: ${finding.text}\n`);
    }
    process.stderr.write(`\n${findings.length} legacy name(s) on ${files.length} surfaces. Rename the copy, or add the identifier to KEPT in ${relative(ROOT, fileURLToPath(import.meta.url))} with the reason it cannot move.\n`);
    process.exitCode = 1;
  }
}
