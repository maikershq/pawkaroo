// Headless Chrome over the DevTools protocol, for the brand kit.
//
// `chrome --screenshot` fires before a page's module scripts finish, and the
// habitat renders draw asynchronously through WebGL. So the kit drives Chrome
// itself: open a page, wait until it sets document.title to 'ok' (or
// 'fail …'), then capture exactly width × height pixels. SwiftShader gives
// WebGL2 without a GPU, so renders match from machine to machine.

import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/**
 * Start Chrome, run `work(shoot)`, close Chrome. `shoot(url, width, height)`
 * resolves to PNG bytes; pass `settle` (ms) for a page that never sets its
 * title, such as the app itself.
 */
export async function withChrome(work, { port = 9555 } = {}) {
  const profile = mkdtempSync(join(tmpdir(), 'zoofolio-brand-'));
  const chrome = spawn(CHROME, [
    '--headless=new', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-web-security',
    '--allow-file-access-from-files', '--hide-scrollbars', '--no-first-run', `--user-data-dir=${profile}`,
    `--remote-debugging-port=${port}`, 'about:blank',
  ], { stdio: 'ignore' });
  try {
    const page = await pageTarget(port);
    const socket = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
    let next = 0;
    const waiting = new Map();
    socket.onmessage = ({ data }) => {
      const message = JSON.parse(data);
      const pending = waiting.get(message.id);
      if (!pending) return;
      waiting.delete(message.id);
      if (message.error) pending.reject(new Error(`${message.error.message} (${pending.method})`));
      else pending.resolve(message.result);
    };
    const call = (method, params = {}) => new Promise((resolve, reject) => {
      next += 1;
      waiting.set(next, { resolve, reject, method });
      socket.send(JSON.stringify({ id: next, method, params }));
    });
    const shoot = async (url, width, height, { timeout = 60_000, settle = 0 } = {}) => {
      await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
      await call('Page.navigate', { url });
      const started = Date.now();
      let title = settle ? 'ok' : '';
      if (settle) await sleep(settle);
      while (!settle && Date.now() - started < timeout) {
        await sleep(100);
        const { result } = await call('Runtime.evaluate', { expression: 'document.title', returnByValue: true });
        title = result.value ?? '';
        if (title === 'ok' || title.startsWith('fail')) break;
      }
      if (title !== 'ok') throw new Error(`${url}: ${title || 'timed out'}`);
      const { data } = await call('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width, height, scale: 1 } });
      return Buffer.from(data, 'base64');
    };
    const result = await work(shoot);
    socket.close();
    return result;
  } finally {
    chrome.kill();
    await sleep(300);
    rmSync(profile, { recursive: true, force: true });
  }
}

async function pageTarget(port) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      const page = targets.find((target) => target.type === 'page');
      if (page) return page;
    } catch {
      // Chrome is still starting.
    }
    await sleep(100);
  }
  throw new Error('Chrome did not open a debugging port');
}

/** Wait until an HTTP server answers at `url`. */
export async function waitForServer(url, { timeout = 15_000 } = {}) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    try {
      await fetch(url);
      return;
    } catch {
      await sleep(150);
    }
  }
  throw new Error(`no server at ${url}`);
}
