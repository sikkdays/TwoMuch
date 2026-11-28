// Storage module. The rest of the app only uses these exports, so IndexedDB can be
// swapped for something else (for example a Pi inbox) without touching the UI.

const DB_NAME = 'twomuch';
const DB_VERSION = 1;
const STORES = {
  tasks: 'id',
  days: 'date',
  history: 'id',
  emotionMap: 'word',
  recharge: 'id',
  settings: 'key',
};

let db = null;

export function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      for (const [name, keyPath] of Object.entries(STORES)) {
        if (!req.result.objectStoreNames.contains(name)) req.result.createObjectStore(name, { keyPath });
      }
    };
    req.onsuccess = () => {
      db = req.result;
      resolve();
    };
    req.onerror = () => reject(req.error);
  });
}

function run(names, mode, fn) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(names, mode);
    const out = fn(tx);
    tx.oncomplete = () => resolve(out instanceof IDBRequest ? out.result : undefined);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export function getAll(store) {
  return run(store, 'readonly', (tx) => tx.objectStore(store).getAll());
}

/**
 * Apply several writes in one transaction. Each op is { store, put: record }
 * or { store, del: key }. Either all of them happen or none do.
 */
export function commit(ops) {
  if (ops.length === 0) return Promise.resolve();
  const names = [...new Set(ops.map((o) => o.store))];
  return run(names, 'readwrite', (tx) => {
    for (const op of ops) {
      const os = tx.objectStore(op.store);
      if ('put' in op) os.put(op.put);
      else os.delete(op.del);
    }
  });
}

/** Everything in the database, keyed by store name. */
export async function exportAll() {
  const out = {};
  for (const name of Object.keys(STORES)) out[name] = await getAll(name);
  return out;
}

/** Replace the whole database with `data` (store name -> records), atomically. */
export function replaceAll(data) {
  const names = Object.keys(STORES);
  return run(names, 'readwrite', (tx) => {
    for (const name of names) {
      const os = tx.objectStore(name);
      os.clear();
      for (const rec of data[name] ?? []) os.put(rec);
    }
  });
}
