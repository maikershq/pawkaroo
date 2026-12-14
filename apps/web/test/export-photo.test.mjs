import assert from 'node:assert/strict';
import test from 'node:test';
import { exportPhoto } from '../collector/export-photo.js';

// A 1 × 1 JPEG fixture.
const jpeg = Buffer.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0' +
  'Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACP/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AP7//2Q==',
  'base64',
);
const photo = {
  blob: new Blob([jpeg], { type: 'image/jpeg' }),
  name: '91eBEzV19owPXDU4th8ZfqCj1tbEuFFd6jCwbShodBv2/park',
  moment: 'at play',
};

function installGlobal(t, name, value) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, name, previous);
    else delete globalThis[name];
  });
}

function mockAndroid(t, channel) {
  installGlobal(t, 'window', {
    Capacitor: { isNativePlatform: () => true },
    zoofolioParkPhotos: channel,
  });
  installGlobal(t, 'FileReader', class {
    async readAsDataURL(blob) {
      const bytes = Buffer.from(await blob.arrayBuffer());
      this.result = `data:${blob.type};base64,${bytes.toString('base64')}`;
      this.onload();
    }
  });
}

test('browser downloads the original JPEG under a fixed filename and revokes its object URL', async t => {
  const events = [];
  const link = {
    download: '',
    click() { events.push('click'); },
    remove() { events.push('remove'); },
  };
  installGlobal(t, 'document', {
    createElement(tag) {
      assert.equal(tag, 'a');
      return link;
    },
    body: {
      append(element) {
        assert.equal(element, link);
        events.push('append');
      },
    },
  });
  const callbacks = [];
  t.mock.method(globalThis, 'setTimeout', callback => callbacks.push(callback));
  assert.equal(await exportPhoto(photo), 'download');
  assert.equal(link.download, 'pawkaroo-park-photo.jpg');
  assert.deepEqual(events, ['append', 'click', 'remove']);
  const response = await fetch(link.href);
  assert.equal(response.headers.get('Content-Type'), 'image/jpeg');
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), jpeg);
  assert.equal(callbacks.length, 1);
  callbacks[0]();
  await assert.rejects(fetch(link.href));
});

test('export rejects invalid or oversized JPEGs before opening a destination', async () => {
  await assert.rejects(exportPhoto({ blob: new Blob([jpeg], { type: 'image/png' }) }), /as a JPEG/);
  await assert.rejects(exportPhoto({ blob: new Blob(['fake jpeg'], { type: 'image/jpeg' }) }), /as a JPEG/);
  await assert.rejects(exportPhoto({ blob: new Blob([new Uint8Array(5 * 1024 * 1024 + 1)], {
    type: 'image/jpeg',
  }) }), /as a JPEG/);
});

test('Android sends only JPEG bytes and reports picker cancellation or confirmed success', async t => {
  const sent = [];
  let status = 'cancelled';
  const channel = {
    postMessage(data) {
      sent.push(data);
      this.onmessage({ data: status });
    },
  };
  mockAndroid(t, channel);
  assert.equal(await exportPhoto(photo), 'cancelled');
  assert.equal(channel.onmessage, null);
  status = 'saved';
  assert.equal(await exportPhoto(photo), 'saved');
  assert.equal(channel.onmessage, null);
  assert.deepEqual(sent, [jpeg.toString('base64'), jpeg.toString('base64')]);
});

test('Android reports unavailable and failed exports', async t => {
  mockAndroid(t);
  await assert.rejects(exportPhoto(photo), /unavailable on this device/);
  window.zoofolioParkPhotos = {
    postMessage() { this.onmessage({ data: 'failed' }); },
  };
  await assert.rejects(exportPhoto(photo), /Could not save this photo/);
  assert.equal(window.zoofolioParkPhotos.onmessage, null);
});

test('Android keeps the active picker response when another export is attempted', async t => {
  let posted;
  const opened = new Promise(resolve => { posted = resolve; });
  const channel = { postMessage() { posted(); } };
  mockAndroid(t, channel);
  const first = exportPhoto(photo);
  await opened;
  await assert.rejects(exportPhoto(photo), /already open/);
  channel.onmessage({ data: 'saved' });
  assert.equal(await first, 'saved');
});
