const FILE_NAME = 'pawkaroo-park-photo.jpg';
const MIME_TYPE = 'image/jpeg';
const MAX_BYTES = 5 * 1024 * 1024;
const URL_LIFETIME_MS = 15_000;

let exportingToAndroid = false;

/**
 * Export a JPEG from the local album. A browser can report only that the download was triggered.
 * @returns {Promise<'saved'|'cancelled'|'download'>}
 */
export async function exportPhoto(photo) {
  const blob = photo?.blob;
  await checkJpeg(blob);
  if (globalThis.window?.Capacitor?.isNativePlatform?.()) {
    return saveOnAndroid(blob);
  }
  return downloadInBrowser(blob);
}

async function checkJpeg(blob) {
  if (!(blob instanceof Blob) || blob.type !== MIME_TYPE || blob.size < 5 || blob.size > MAX_BYTES) {
    throw new Error('This photo cannot be exported as a JPEG.');
  }
  const [start, end] = await Promise.all([blob.slice(0, 3).arrayBuffer(), blob.slice(-2).arrayBuffer()]);
  const head = new Uint8Array(start);
  const tail = new Uint8Array(end);
  if (head[0] !== 0xff || head[1] !== 0xd8 || head[2] !== 0xff || tail[0] !== 0xff || tail[1] !== 0xd9) {
    throw new Error('This photo cannot be exported as a JPEG.');
  }
}

async function saveOnAndroid(blob) {
  const channel = globalThis.window?.zoofolioParkPhotos;
  if (typeof channel?.postMessage !== 'function') throw new Error('Photo export is unavailable on this device.');
  if (exportingToAndroid) throw new Error('A photo export is already open.');
  exportingToAndroid = true;
  try {
    const data = await jpegBase64(blob);
    return await new Promise((resolve, reject) => {
      channel.onmessage = ({ data: status }) => {
        switch (status) {
          case 'saved':
          case 'cancelled':
            resolve(status);
            break;
          case 'unsupported':
            reject(new Error('The system file picker is unavailable.'));
            break;
          case 'invalid':
            reject(new Error('This photo cannot be exported as a JPEG.'));
            break;
          case 'busy':
            reject(new Error('A photo export is already open.'));
            break;
          default:
            reject(new Error('Could not save this photo.'));
        }
      };
      channel.postMessage(data);
    });
  } finally {
    channel.onmessage = null;
    exportingToAndroid = false;
  }
}

function jpegBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    const fail = () => reject(new Error('Could not read this photo.'));
    reader.onerror = fail;
    reader.onabort = fail;
    reader.onload = () => {
      const prefix = 'data:image/jpeg;base64,';
      if (typeof reader.result !== 'string' || !reader.result.startsWith(prefix)) {
        fail();
        return;
      }
      resolve(reader.result.slice(prefix.length));
    };
    reader.readAsDataURL(blob);
  });
}

function downloadInBrowser(blob) {
  const link = globalThis.document?.createElement('a');
  if (!link || !('download' in link) || typeof URL.createObjectURL !== 'function') {
    throw new Error('Photo downloads are unavailable in this browser.');
  }
  const url = URL.createObjectURL(blob);
  try {
    link.href = url;
    link.download = FILE_NAME;
    link.hidden = true;
    document.body.append(link);
    link.click();
  } catch (failure) {
    URL.revokeObjectURL(url);
    throw failure;
  } finally {
    link.remove();
  }
  setTimeout(() => URL.revokeObjectURL(url), URL_LIFETIME_MS);
  return 'download';
}
