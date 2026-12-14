import { pocketHabitat } from './pocket-habitat.js';

// Keep the warm studio light of the signature scenes. A faint reflected
// colour at the edges ties each shared room to its floor material.
const bounce = {
  quarry: '#f8e3e3', mesa: '#ffead2', geode: '#f3e5fb',
  shrine: '#ffebd4', lantern: '#ffe2d4', glacier: '#e1f3fc',
  sea: '#def4f4', reef: '#e4f7f3', tidepool: '#e6f4f9',
  garden: '#edf5d8', mushroom: '#f6f3ce', canopy: '#ebf4d8',
  courtyard: '#fff0d6', observatory: '#ebe7fa', sanctuary: '#f7f1d8',
  forge: '#ffe8d9', steamworks: '#e6f6e5', foundry: '#ffe1d8',
};
const cache = new Map();

export function habitatSky(biome, assetId) {
  if (pocketHabitat(assetId, biome)?.signature) return new URL('./pocket-backdrop.svg', import.meta.url).href;
  const id = Object.hasOwn(bounce, biome) ? biome : 'quarry';
  if (!cache.has(id)) {
    const picture = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="640" preserveAspectRatio="none" viewBox="0 0 640 640">
      <radialGradient id="warm" cx=".48" cy=".35" r=".72">
        <stop stop-color="#fffaf0"/><stop offset="1" stop-color="${bounce[id]}"/>
      </radialGradient>
      <path fill="url(#warm)" d="M0 0h640v640H0z"/>
    </svg>`;
    cache.set(id, 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(picture));
  }
  return cache.get(id);
}
