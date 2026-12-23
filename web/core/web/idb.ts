// A tiny IndexedDB wrapper for the web version: one database, a few stores, whole records in and out.
const NAME = "dreepy";
export type Store = "folders" | "tracks" | "playlists" | "curves" | "art" | "brir" | "thumbs";

let opening: Promise<IDBDatabase> | null = null;
function open(): Promise<IDBDatabase> {
  opening ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(NAME, 3);
    req.onupgradeneeded = () => {
      const db = req.result;
      const has = (n: string) => db.objectStoreNames.contains(n);
      for (const s of ["folders", "tracks", "playlists"]) if (!has(s)) db.createObjectStore(s, { keyPath: "id", autoIncrement: true });
      if (!has("curves")) db.createObjectStore("curves", { keyPath: "id" });
      if (!has("art")) db.createObjectStore("art"); // key: album key, value: Blob
      if (!has("brir")) db.createObjectStore("brir"); // keys "file" ({ name, bytes }) and "opts" ({ enabled, gainDb }): the convolution file of the web version
      if (!has("thumbs")) db.createObjectStore("thumbs"); // key: `<album key>@<size>`, value: Blob (a small copy of the cover, thumbs.ts)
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
/** Written once the transaction is complete: a full disk can still undo it after the request itself went well. */
async function write<T>(name: Store, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const s = await store(name, "readwrite"), req = run(s);
  return new Promise((resolve, reject) => { s.transaction.oncomplete = () => resolve(req.result); s.transaction.onabort = () => reject(s.transaction.error ?? new Error("The browser could not save this.")); });
}

export const idb = {
  all: async <T>(name: Store): Promise<T[]> => done((await store(name, "readonly")).getAll() as IDBRequest<T[]>),
  keys: async (name: Store): Promise<IDBValidKey[]> => done((await store(name, "readonly")).getAllKeys()),
  get: async <T>(name: Store, key: IDBValidKey): Promise<T | undefined> => done((await store(name, "readonly")).get(key) as IDBRequest<T | undefined>),
  /** Returns the key (a new number for a record without an id in an autoIncrement store). */
  put: (name: Store, value: unknown, key?: IDBValidKey): Promise<IDBValidKey> => write(name, (s) => s.put(value, key)),
  /** Several records of one store: all of them or none. */
  putAll: async (name: Store, records: [key: IDBValidKey, value: unknown][]): Promise<void> => { await write(name, (s) => records.map(([k, v]) => s.put(v, k)).at(-1)!); },
  /** Records that carry their own key, in one transaction. */
  putRecords: async (name: Store, values: unknown[]): Promise<void> => { await write(name, (s) => values.map((v) => s.put(v)).at(-1)!); },
  /** New records of an autoIncrement store, in one transaction. Their keys, in order. */
  addAll: async (name: Store, values: unknown[]): Promise<IDBValidKey[]> => {
    const reqs: IDBRequest<IDBValidKey>[] = [];
    await write(name, (s) => { for (const v of values) reqs.push(s.add(v)); return reqs[0]!; });
    return reqs.map((r) => r.result);
  },
  del: (name: Store, key: IDBValidKey): Promise<void> => write(name, (s) => s.delete(key)),
};
