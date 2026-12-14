import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, sep } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

// A leaked CoinGecko key disqualifies the Long Tail entry, so the check the
// hackathon asks for runs here rather than in someone's memory: every tracked
// file is read and searched for a key-shaped string, and the only .env file in
// the tree may be the example. The proxy reads the real key from the
// environment; nothing in a commit needs it.

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

const tracked = () =>
  execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' })
    .split('\0')
    .filter(Boolean);

// CoinGecko Pro keys are `CG-` followed by a long run of letters and digits.
// The dummy in the tests is `test-key-not-a-real-one` and cannot match.
const KEY_SHAPE = /CG-[A-Za-z0-9]{20,}/;

const BINARY = /\.(png|jpe?g|webp|gif|ico|apk|aab|jar|so|dex|zip|mp4|mov|woff2?|ttf)$/i;
const UNREADABLE = new Set(['.git']);

test('no tracked file carries a CoinGecko key', () => {
  const hits = [];
  for (const relative of tracked()) {
    if (BINARY.test(relative) || relative.split(sep).some((part) => UNREADABLE.has(part))) continue;
    let text;
    try {
      text = readFileSync(join(ROOT, relative), 'utf8');
    } catch {
      continue;
    }
    const match = text.match(KEY_SHAPE);
    if (match) hits.push(`${relative}: ${match[0].slice(0, 6)}…`);
  }
  assert.deepEqual(hits, [], `a key-shaped string is tracked:\n${hits.join('\n')}`);
});

test('the only environment file in the tree is the example', () => {
  const envFiles = tracked().filter((path) => /(^|\/)\.env/.test(path));
  assert.deepEqual(envFiles, ['.env.example']);
});

test('the example names the key and leaves it empty', () => {
  const example = readFileSync(join(ROOT, '.env.example'), 'utf8');
  assert.match(example, /COINGECKO_API_KEY=/);
  assert.doesNotMatch(example, /COINGECKO_API_KEY=\S+/);
});
