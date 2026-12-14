import { createPhotoBook, PHOTO_MAX_BYTES, PHOTO_PAGE_SIZE } from '../collector/photo-book.js';

const inBrowser = typeof document !== 'undefined';
const test = inBrowser ? null : (await import('node:test')).default;
const wallet = 'wallet:AbCd';
const preview = 'preview:AbCd';
const storage = globalThis.indexedDB;

function check(condition, message) {
  if (!condition) throw new Error(message);
}

function photo(overrides = {}) {
  return {
    key: 'subject-A',
    assetId: 'asset-1',
    name: 'Familiar',
    biome: 'forest',
    moment: 'habitat',
    blob: new Blob(['original'], { type: 'image/jpeg' }),
    takenAt: 100,
    ...overrides,
  };
}

async function rejectsWith(promise, code) {
  try {
    await promise;
  } catch (error) {
    check(error.code === code, `Expected ${code}, got ${error.code}: ${error.message}`);
    return;
  }
  throw new Error(`Expected ${code} rejection`);
}

async function verify(name, run, { requiresIndexedDB = false } = {}) {
  // Serve the repository over HTTP and import this module to run against real IndexedDB.
  if (inBrowser) await run();
  else test(name, { skip: requiresIndexedDB && !storage }, run);
}

async function withBook(run) {
  const dbName = `zoofolio-photo-test-${crypto.randomUUID()}`;
  const connect = () => createPhotoBook({ dbName });
  try {
    await run(connect(), connect);
  } finally {
    await new Promise((resolve, reject) => {
      const request = storage.deleteDatabase(dbName);
      request.onsuccess = resolve;
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error('Photo database did not close on version change'));
    });
  }
}

await verify('invalid photo writes and pagination reject before opening storage', async () => {
  const book = createPhotoBook({ indexedDB: null });
  await rejectsWith(book.save('', photo()), 'invalid');
  await rejectsWith(book.save(wallet, photo({ moment: 'idle' })), 'invalid');
  await rejectsWith(book.save(wallet, photo({ blob: new Blob(['x']) })), 'invalid');
  await rejectsWith(book.save(wallet, photo({ blob: new Blob([], { type: 'image/jpeg' }) })), 'invalid');
  const tooLarge = new Blob([new Uint8Array(PHOTO_MAX_BYTES + 1)], { type: 'image/jpeg' });
  await rejectsWith(book.save(wallet, photo({ blob: tooLarge })), 'invalid');
  await rejectsWith(book.page(wallet, 0), 'invalid');
  await rejectsWith(book.page(wallet, PHOTO_PAGE_SIZE, -1), 'invalid');
});

await verify('unavailable storage and quota failures are reported', async () => {
  const disabled = createPhotoBook({ indexedDB: null });
  await rejectsWith(disabled.save(wallet, photo()), 'unavailable');
  await rejectsWith(disabled.page(wallet), 'unavailable');
  let attempts = 0;
  const retry = createPhotoBook({ indexedDB: { open() {
    attempts += 1;
    if (attempts === 1) throw new DOMException('Full', 'QuotaExceededError');
    throw new DOMException('Disabled', 'SecurityError');
  } } });
  await rejectsWith(retry.save(wallet, photo()), 'quota');
  await rejectsWith(retry.save(wallet, photo()), 'unavailable');
  check(attempts === 2, 'A failed open must be retried');
});

await verify('concurrent creates preserve the first photo and explicit replacement commits', () => withBook(async (book, connect) => {
  const original = photo();
  const replacement = photo({ blob: new Blob(['replacement'], { type: 'image/jpeg' }), takenAt: 200 });
  const results = await Promise.all([book.save(wallet, original), connect().save(wallet, replacement)]);
  const saved = results.find((result) => result.status === 'saved');
  const duplicate = results.find((result) => result.status === 'duplicate');
  check(saved && duplicate, 'Exactly one concurrent save must create the slot');
  const originalBytes = await saved.photo.blob.text();
  check(await duplicate.photo.blob.text() === originalBytes, 'Duplicate must return the committed photo');
  const reloaded = connect();
  const [persisted] = await reloaded.forSubject(wallet, original.key);
  check(await persisted.blob.text() === originalBytes, 'Independent connection must see the stored image');
  check(persisted.blob.type === 'image/jpeg', 'Stored MIME type must be preserved');
  check(persisted.owner === wallet && persisted.assetId === original.assetId, 'Photo identity must be persisted');
  const replaced = await reloaded.save(wallet, replacement, { replace: true });
  check(replaced.status === 'saved', 'Explicit replacement must commit');
  const [updated] = await book.forSubject(wallet, original.key);
  check(updated.takenAt === 200 && await updated.blob.text() === 'replacement', 'Replacement must update image and capture time');
}), { requiresIndexedDB: true });

await verify('exact owner and subject scopes and bounded recency paging', () => withBook(async (book) => {
  for (const owner of [wallet, wallet.toLowerCase(), `${wallet}1`, preview]) {
    await book.save(owner, photo({ name: owner }));
  }
  await book.save(wallet, photo({ moment: 'play', takenAt: 101 }));
  await book.save(wallet, photo({ moment: 'rest', takenAt: 102 }));
  await book.save(wallet, photo({ key: 'subject-A1', takenAt: 103 }));
  const subject = await book.forSubject(wallet, 'subject-A');
  check(subject.map(({ moment }) => moment).join() === 'rest,play,habitat', 'Subject scope and recency must be exact');
  for (const owner of [wallet.toLowerCase(), `${wallet}1`, preview]) {
    const isolated = await book.page(owner);
    check(isolated.photos.length === 1 && isolated.photos[0].name === owner, 'Owner scopes must not overlap');
  }
  for (let index = 0; index < PHOTO_PAGE_SIZE; index += 1) {
    await book.save(wallet, photo({ key: `extra-${String(index).padStart(2, '0')}`, takenAt: 1000 }));
  }
  const first = await book.page(wallet, PHOTO_PAGE_SIZE + 10);
  const next = await book.page(wallet, PHOTO_PAGE_SIZE, first.photos.length);
  const empty = await book.page(wallet, PHOTO_PAGE_SIZE, first.photos.length + next.photos.length);
  check(first.hasMore && first.photos.length === PHOTO_PAGE_SIZE, 'Page size must be capped');
  check(first.photos[0].key === `extra-${PHOTO_PAGE_SIZE - 1}` && first.photos.at(-1).key === 'extra-00', 'Ties must sort deterministically');
  check(!next.hasMore && next.photos.map(({ takenAt }) => takenAt).join() === '103,102,101,100', 'Next page must continue in reverse recency');
  check(!empty.hasMore && empty.photos.length === 0, 'Offset at the end must yield an empty page');
}), { requiresIndexedDB: true });

await verify('write failure keeps the committed photo and permits retry', () => withBook(async (book) => {
  await book.save(wallet, photo());
  const nativePut = IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put = function () {
    throw new DOMException('Full', 'QuotaExceededError');
  };
  try {
    await rejectsWith(book.save(wallet, photo({ takenAt: 200 }), { replace: true }), 'quota');
  } finally {
    IDBObjectStore.prototype.put = nativePut;
  }
  const [persisted] = await book.forSubject(wallet, 'subject-A');
  check(persisted.takenAt === 100, 'Failed replacement must preserve the older photo');
  const saved = await book.save(wallet, photo({ takenAt: 200 }), { replace: true });
  check(saved.photo.takenAt === 200, 'A second attempt must be able to commit');
}), { requiresIndexedDB: true });
