import { PHOTO_MAX_BYTES } from './photo-book.js';

export const PHOTO_MAX_EDGE = 640;
const JPEG_QUALITIES = [0.86, 0.72, 0.56, 0.4, 0.24];

/** Snapshot the displayed pixels once and retry compression on that same frame. */
export async function capturePhotoFrame(source, isCurrent) {
  try {
    const edge = Math.max(source.width, source.height);
    if (!edge || !isCurrent()) return null;
    const scale = Math.min(1, PHOTO_MAX_EDGE / edge);
    const snapshot = source.ownerDocument.createElement('canvas');
    snapshot.width = Math.max(1, Math.round(source.width * scale));
    snapshot.height = Math.max(1, Math.round(source.height * scale));
    const context = snapshot.getContext('2d', { alpha: false });
    if (!context) return null;
    context.fillStyle = '#e4ecd2';
    context.fillRect(0, 0, snapshot.width, snapshot.height);
    // The WebGL drawing buffer can be discarded between animation frames, so
    // this copy runs synchronously before encoding yields.
    context.drawImage(source, 0, 0, snapshot.width, snapshot.height);
    for (const quality of JPEG_QUALITIES) {
      const photo = await new Promise((resolve) => snapshot.toBlob(resolve, 'image/jpeg', quality));
      if (!isCurrent() || photo?.type !== 'image/jpeg' || !photo.size) return null;
      if (photo.size <= PHOTO_MAX_BYTES) return photo;
    }
  } catch {
    return null;
  }
  return null;
}
