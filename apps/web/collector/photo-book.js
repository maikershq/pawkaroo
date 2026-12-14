export const PHOTO_MAX_BYTES = 500 * 1024;
export const PHOTO_PAGE_SIZE = 24;

const MOMENTS = ['habitat', 'play', 'rest'];
const STORE = 'photos';
const BY_RECENCY = 'byOwnerAndTakenAt';
const MESSAGES = {
  invalid: 'This photo or album request is invalid.',
  quota: 'Photo storage is full.',
  unavailable: 'Photo storage is unavailable on this device.',
  storage: 'Could not open or save this photo.',
};

function photoError(code, cause) {
  return Object.assign(new Error(MESSAGES[code], { cause }), { code });
}

function storageError(cause, fallback = 'storage') {
  if (cause?.name === 'QuotaExceededError') return photoError('quota', cause);
  if (cause?.name === 'SecurityError' || cause?.name === 'InvalidStateError') {
    return photoError('unavailable', cause);
  }
  return photoError(fallback, cause);
}

function hasText(value) {
  return typeof value === 'string' && value.length > 0;
}

function prefixRange(...key) {
  // An array sorts after every scalar key, including every moment and timestamp.
  return IDBKeyRange.bound(key, [...key, []], false, true);
}

export function createPhotoBook({ indexedDB, dbName = 'zoofolio-photo-book' } = {}) {
  let connection;

  function open() {
    if (connection) return connection;
    const opening = new Promise((resolve, reject) => {
      const factory = indexedDB === undefined ? globalThis.indexedDB : indexedDB;
      const request = factory.open(dbName, 1);
      let blocked = false;
      request.onblocked = () => {
        blocked = true;
        reject(new Error('Photo database upgrade is blocked by another tab.'));
      };
      request.onerror = () => reject(request.error);
      request.onupgradeneeded = () => {
        const store = request.result.createObjectStore(STORE, { keyPath: ['owner', 'key', 'moment'] });
        store.createIndex(BY_RECENCY, ['owner', 'takenAt', 'key', 'moment']);
      };
      request.onsuccess = () => {
        const db = request.result;
        if (blocked) {
          db.close();
          return;
        }
        db.onversionchange = db.onclose = () => {
          db.close();
          if (connection === opening) connection = undefined;
        };
        resolve(db);
      };
    }).catch((cause) => {
      if (connection === opening) connection = undefined;
      throw storageError(cause, 'unavailable');
    });
    connection = opening;
    return opening;
  }

  async function transact(mode, run) {
    const db = await open();
    let transaction;
    try {
      transaction = db.transaction(STORE, mode);
    } catch (cause) {
      throw storageError(cause);
    }
    return new Promise((resolve, reject) => {
      let result;
      let failure;
      transaction.oncomplete = () => resolve(result);
      transaction.onabort = () => reject(storageError(failure ?? transaction.error));
      transaction.onerror = (event) => { failure ??= event.target.error; };

      function perform(task) {
        try {
          task();
        } catch (cause) {
          failure = cause;
          transaction.abort();
        }
      }

      function onSuccess(request, callback) {
        request.onsuccess = () => perform(() => callback(request.result));
      }

      perform(() => run(transaction.objectStore(STORE), onSuccess, (value) => { result = value; }));
    });
  }

  async function save(owner, record, { replace = false } = {}) {
    const { key, assetId, name, biome, moment, blob, takenAt } = record ?? {};
    if (![owner, key, assetId, name, biome].every(hasText) || !MOMENTS.includes(moment)
      || !(blob instanceof Blob) || blob.type !== 'image/jpeg' || blob.size === 0 || blob.size > PHOTO_MAX_BYTES
      || !Number.isSafeInteger(takenAt) || takenAt < 0) {
      throw photoError('invalid');
    }
    const photo = { owner, key, assetId, name, biome, moment, blob, takenAt };
    return transact('readwrite', (store, onSuccess, finish) => {
      // The slot check and write share a transaction across tabs.
      if (replace === true) {
        store.put(photo);
        finish({ status: 'saved', photo });
        return;
      }
      onSuccess(store.get([owner, key, moment]), (existing) => {
        if (existing) {
          finish({ status: 'duplicate', photo: existing });
          return;
        }
        store.add(photo);
        finish({ status: 'saved', photo });
      });
    });
  }

  async function page(owner, limit = PHOTO_PAGE_SIZE, offset = 0) {
    if (!hasText(owner) || !Number.isSafeInteger(limit) || limit < 1
      || !Number.isInteger(offset) || offset < 0 || offset > 0xffffffff) {
      throw photoError('invalid');
    }
    const size = Math.min(limit, PHOTO_PAGE_SIZE);
    return transact('readonly', (store, onSuccess, finish) => {
      const photos = [];
      let skip = offset;
      onSuccess(store.index(BY_RECENCY).openCursor(prefixRange(owner), 'prev'), (cursor) => {
        if (!cursor || photos.length === size) {
          finish({ photos, hasMore: Boolean(cursor) });
          return;
        }
        if (skip > 0) {
          cursor.advance(skip);
          skip = 0;
          return;
        }
        photos.push(cursor.value);
        cursor.continue();
      });
    });
  }

  async function forSubject(owner, key) {
    if (!hasText(owner) || !hasText(key)) throw photoError('invalid');
    return transact('readonly', (store, onSuccess, finish) => {
      onSuccess(store.getAll(prefixRange(owner, key), MOMENTS.length), (photos) => {
        photos.sort((first, second) => second.takenAt - first.takenAt || second.moment.localeCompare(first.moment));
        finish(photos);
      });
    });
  }

  return { save, page, forSubject };
}
