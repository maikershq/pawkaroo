import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { join } from 'node:path';
import { argvFor, biomeScript, readJobs, runPool, STATE_FILES, DEFAULT_JOBS, DEFAULT_SAMPLES } from '../../../scripts/bake-all.mjs';

const BLENDER = '/Applications/Blender.app/Contents/MacOS/Blender';

test('each biome is baked by the script that composes it', () => {
  assert.equal(biomeScript('quarry'), 'quarry.py');
  assert.equal(biomeScript('garden'), 'habitat.py');
  assert.equal(biomeScript('shrine'), 'habitat.py');
});

test('every baked state in the lab is a job, and nothing else is', async () => {
  const jobs = await readJobs();
  const names = jobs.map((job) => `${job.biome}/${job.state}`);
  assert.equal(jobs.length, 18, `found ${jobs.length}: ${names.join(' ')}`);
  assert.ok(names.includes('garden/grown'));
  assert.ok(names.includes('quarry/young'));
  assert.ok(!names.some((name) => name.startsWith('characters')), 'characters are sheets, not bakes');
  for (const job of jobs) {
    assert.equal(job.habitat.biome, job.biome, `${job.biome}/${job.state} carries another biome's habitat`);
    assert.equal(typeof job.habitat.seed, 'number', `${job.biome}/${job.state} lost its seed`);
    assert.ok(job.size > 0);
    assert.ok(job.dir.endsWith(join(job.biome, job.state)));
  }
});

test('the age that shipped decides the order the states bake in', async () => {
  const jobs = await readJobs();
  const states = [...new Set(jobs.map((job) => job.state))];
  assert.deepEqual(states, ['young', 'grown', 'old']);
});

test('a job runs the composition its habitat belongs to', async () => {
  const [garden] = (await readJobs({ only: 'garden/grown' }));
  const argv = argvFor(garden, { blender: BLENDER, samples: DEFAULT_SAMPLES });
  assert.equal(argv[0], '-b');
  assert.ok(argv.includes('--biome'));
  assert.ok(argv.includes(JSON.stringify(garden.habitat)), 'the habitat travels as JSON on the command line');
  const flag = (name) => argv[argv.indexOf(name) + 1];
  assert.equal(flag('--biome'), 'garden');
  assert.equal(flag('--out'), garden.dir);
  assert.equal(flag('--size'), String(garden.size));
  assert.equal(flag('--samples'), String(DEFAULT_SAMPLES));
  assert.ok(!argv.includes('--png'), 'webp is what the app ships');
});

test('the quarry has no --biome to pass, because its script is the biome', async () => {
  const [quarry] = await readJobs({ only: 'quarry/grown' });
  const argv = argvFor(quarry, { blender: BLENDER, samples: 48, png: true });
  assert.ok(!argv.includes('--biome'));
  assert.ok(argv.some((part) => part.endsWith('quarry.py')), 'the quarry builds its own scene');
  assert.ok(argv.includes('--png'));
});

test('a state is only done when its six maps are on disk', () => {
  assert.deepEqual(STATE_FILES, ['meta.json', 'plate.webp', 'depth.webp', 'env.webp', 'mask.webp', 'ground.webp', 'sun.webp']);
});

test('the pool keeps its width and returns results in the order it was given', async () => {
  const work = [40, 5, 30, 10, 20, 1];
  let live = 0;
  let peak = 0;
  const started = [];
  const run = async (ms) => {
    live += 1;
    peak = Math.max(peak, live);
    started.push(ms);
    await new Promise((resolve) => setTimeout(resolve, ms));
    live -= 1;
    return ms * 2;
  };
  const results = await runPool(work, DEFAULT_JOBS, run);
  assert.deepEqual(results, work.map((ms) => ms * 2));
  assert.equal(peak, DEFAULT_JOBS, `ran ${peak} at a time`);
  assert.deepEqual(started.slice(0, DEFAULT_JOBS), work.slice(0, DEFAULT_JOBS), 'it fills the pool before queueing');
});

test('a pool narrower than the work still finishes everything', async () => {
  const results = await runPool(['a', 'b', 'c'], 1, async (value) => value.toUpperCase());
  assert.deepEqual(results, ['A', 'B', 'C']);
});
