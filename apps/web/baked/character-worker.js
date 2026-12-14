import { prepareCharacterGeometry } from '../vendor/baked/pet-character.js';

self.onmessage = ({ data: sheet }) => {
  try {
    const parts = prepareCharacterGeometry(sheet);
    const buffers = new Set();
    for (const part of parts) {
      for (const value of Object.values(part)) {
        if (ArrayBuffer.isView(value)) buffers.add(value.buffer);
      }
    }
    self.postMessage(parts, [...buffers]);
  } catch {
    // Let the regular renderer handle a sheet the worker cannot prepare.
    self.postMessage(null);
  }
};
