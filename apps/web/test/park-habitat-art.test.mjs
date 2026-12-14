import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { TERRAIN_REV } from '../collector/pocket-habitat.js';
import { BIOME_ORDER } from '../collector/model.js';
import { habitatMapSvg, habitatRoomArt } from '../collector/views.js';

const plot = (biome, id) => ({ biome, resident: { id, name: id, symbol: 'ZOO' } });

test('18 individually modelled rooms share Home geometry and open their own detail tiles', async () => {
  const plots = BIOME_ORDER.map((biome) => plot(biome, 'sample'));
  const map = habitatMapSvg(plots);
  assert.doesNotMatch(map, /park-prop-|habitat-scenery/);
  const links = [...map.matchAll(/<a class="habitat-link"[\s\S]*?<\/a>/g)];
  assert.equal(links.length, plots.length);
  const scenes = new Set();
  for (const [link] of links) {
    const room = plots[Number(link.match(/data-slot="(\d+)"/)[1])];
    const { marker, tile } = habitatRoomArt(room, { x: 0, y: 0 });
    assert.match(link, /habitat-floor/);
    assert.match(marker, /park-critter/);
    const overview = `collector/terrain/rooms/${room.biome}.webp?v=${TERRAIN_REV}`;
    const detail = `collector/habitats/${room.biome}/tile.webp?v=${TERRAIN_REV}`;
    assert.ok(tile.includes(`data-src="${overview}"`));
    assert.ok(tile.includes(`data-detail-src="${detail}"`));
    const bytes = await readFile(new URL('../' + detail, import.meta.url));
    assert.equal(bytes.toString('ascii', 8, 12), 'WEBP');
    assert.equal(bytes.readUIntLE(24, 3) + 1, 704);
    assert.equal(bytes.readUIntLE(27, 3) + 1, 608);
    scenes.add(createHash('sha256').update(bytes).digest('hex'));
  }
  assert.equal(scenes.size, 18);
});

test('room art never puts an untrusted mint into a tile URL', () => {
  const tile = id => habitatRoomArt(plot('garden', id), { x: 0, y: 0 }).tile;
  assert.equal(tile('mint-1'), tile('"><script>'));
  assert.notEqual(tile('mint-1'), tile('usd-coin'));
});
