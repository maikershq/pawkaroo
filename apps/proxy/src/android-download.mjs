import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const releaseDirectory = fileURLToPath(new URL('../../../infra/android/', import.meta.url));
const page = { file: 'index.html', type: 'text/html; charset=utf-8' };
// Keep existing install links and the signed release pipeline on the same file.
const apk = { file: 'zoofolio.apk', type: 'application/vnd.android.package-archive' };
const routes = new Map([
  ['/android', page],
  ['/android/', page],
  ['/android/pawkaroo.apk', apk],
  ['/android/zoofolio.apk', apk],
  ['/android/release.json', { file: 'release.json', type: 'application/json; charset=utf-8' }],
]);
const headers = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };

function reply(request, response, status, message, extra = {}) {
  response.writeHead(status, {
    ...headers,
    ...extra,
    'content-type': 'text/plain; charset=utf-8',
    'content-length': Buffer.byteLength(message),
  });
  response.end(request.method === 'HEAD' ? undefined : message);
}

export async function serveAndroidDownload(pathname, request, response, directory = releaseDirectory) {
  const route = routes.get(pathname);
  if (!route) return false;
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    reply(request, response, 405, 'Method not allowed.', { allow: 'GET, HEAD' });
    return true;
  }

  const handle = await open(join(directory, route.file), constants.O_RDONLY | constants.O_NOFOLLOW)
    .catch((error) => {
      if (error.code === 'ENOENT' || error.code === 'ELOOP') return null;
      throw error;
    });
  if (!handle) {
    reply(request, response, 404, 'Android release file unavailable.');
    return true;
  }

  try {
    const info = await handle.stat();
    if (!info.isFile()) {
      reply(request, response, 404, 'Android release file unavailable.');
      return true;
    }

    response.writeHead(200, {
      ...headers,
      'content-type': route.type,
      'content-length': info.size,
      ...(route === apk ? { 'content-disposition': 'attachment; filename="pawkaroo.apk"' } : {}),
    });
    if (request.method === 'HEAD') response.end();
    else await pipeline(handle.createReadStream(), response);
  } catch (error) {
    if (error.code !== 'ERR_STREAM_PREMATURE_CLOSE') throw error;
  } finally {
    await handle.close();
  }
  return true;
}
