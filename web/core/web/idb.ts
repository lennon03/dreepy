// A tiny IndexedDB wrapper for the web version: one database, a few stores, whole records in and out.
const NAME = "dreepy";
export type Store = "folders" | "tracks" | "playlists" | "curves" | "art";

let opening: Promise<IDBDatabase> | null = null;
function open(): Promise<IDBDatabase> {
  opening ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const s of ["folders", "tracks", "playlists"]) db.createObjectStore(s, { keyPath: "id", autoIncrement: true });
      db.createObjectStore("curves", { keyPath: "id" });
      db.createObjectStore("art"); // key: album key, value: Blob
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return opening;
}

function done<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
}
async function store(name: Store, mode: IDBTransactionMode): Promise<IDBObjectStore> {
  return (await open()).transaction(name, mode).objectStore(name);
}

export const idb = {
  all: async <T>(name: Store): Promise<T[]> => done((await store(name, "readonly")).getAll() as IDBRequest<T[]>),
  keys: async (name: Store): Promise<IDBValidKey[]> => done((await store(name, "readonly")).getAllKeys()),
  get: async <T>(name: Store, key: IDBValidKey): Promise<T | undefined> => done((await store(name, "readonly")).get(key) as IDBRequest<T | undefined>),
  /** Returns the key (a new number for a record without an id in an autoIncrement store). */
  put: async (name: Store, value: unknown, key?: IDBValidKey): Promise<IDBValidKey> => done((await store(name, "readwrite")).put(value, key)),
  del: async (name: Store, key: IDBValidKey): Promise<void> => { await done((await store(name, "readwrite")).delete(key)); },
};
