import {decodeSave} from './save-format.js';

const SLOT = 'latest';
const LEGACY_KEY = 'bombast-demo';
let database;
let pending = Promise.resolve();

function openDatabase() {
  if (!database) {
    database = new Promise((resolve, reject) => {
      const request = indexedDB.open('bombast', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('games');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(Error('The game database is busy'));
    });
  }
  return database;
}

async function transact(mode, operation) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('games', mode);
    const request = operation(transaction.objectStore('games'));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error);
  });
}

export function saveLocal(game) {
  const snapshot = structuredClone(game);
  const write = pending.then(() => transact('readwrite', store => store.put(snapshot, SLOT)));
  // A failed write should never prevent a later retry.
  pending = write.catch(() => {});
  return write;
}

export async function resumeLocal() {
  await pending;
  const snapshot = await transact('readonly', store => store.get(SLOT));
  if (snapshot) return decodeSave(snapshot);
  const legacy = localStorage.getItem(LEGACY_KEY);
  return legacy ? decodeSave(JSON.parse(legacy)) : null;
}
