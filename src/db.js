/* MistraelSL Pin Gallery · Copyright (c) 2026 MistraelSL. Проприетарная лицензия: см. LICENSE. */
// Profile-specific namespace. The old shared database is never opened or imported.
let dbName;
export function useCacheScope(id) {
    if (!dbPromise && /^[a-f0-9]{32}$/.test(id)) dbName = 'msl-pin-gallery-' + id;
}
const DB_VERSION = 1;
export const STORES = Object.freeze({ thumbs: 'thumbs', meta: 'meta' });

let dbPromise = null;
const memory = new Map(); // запасной вариант

function open() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve) => {
        try {
            if (!dbName || typeof indexedDB === 'undefined') return resolve(null);
            const req = indexedDB.open(dbName, DB_VERSION);
            req.onupgradeneeded = () => {
                const db = req.result;
                for (const name of Object.values(STORES)) {
                    if (!db.objectStoreNames.contains(name)) db.createObjectStore(name);
                }
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => resolve(null);
            req.onblocked = () => resolve(null);
        } catch {
            resolve(null);
        }
    });
    return dbPromise;
}

const memStore = (store) => {
    if (!memory.has(store)) memory.set(store, new Map());
    return memory.get(store);
};

function run(store, mode, fn) {
    return open().then((db) => {
        if (!db) return null;
        return new Promise((resolve) => {
            try {
                const tx = db.transaction(store, mode);
                const os = tx.objectStore(store);
                let result = null;
                fn(os, (v) => { result = v; });
                tx.oncomplete = () => resolve(result);
                tx.onerror = () => resolve(null);
                tx.onabort = () => resolve(null);
            } catch {
                resolve(null);
            }
        });
    });
}

export async function dbGet(store, key) {
    const db = await open();
    if (!db) return memStore(store).get(key) ?? null;
    return run(store, 'readonly', (os, out) => {
        const r = os.get(key);
        r.onsuccess = () => out(r.result ?? null);
    });
}

export async function dbPut(store, key, value) {
    const db = await open();
    if (!db) {
        const cache = memStore(store);
        if (cache.size >= 300) cache.delete(cache.keys().next().value);
        cache.set(key, value);
        return;
    }
    await run(store, 'readwrite', (os) => { os.put(value, key); });
}

export async function dbPutMany(store, pairs) {
    if (!pairs.length) return;
    const db = await open();
    if (!db) { for (const [k, v] of pairs) memStore(store).set(k, v); return; }
    await run(store, 'readwrite', (os) => { for (const [k, v] of pairs) os.put(v, k); });
}

export async function dbDelete(store, key) {
    const db = await open();
    if (!db) { memStore(store).delete(key); return; }
    await run(store, 'readwrite', (os) => { os.delete(key); });
}

export async function dbKeys(store) {
    const db = await open();
    if (!db) return [...memStore(store).keys()];
    return (await run(store, 'readonly', (os, out) => {
        const r = os.getAllKeys();
        r.onsuccess = () => out(r.result || []);
    })) || [];
}

export async function dbAll(store) {
    const db = await open();
    if (!db) return [...memStore(store).entries()];
    return (await run(store, 'readonly', (os, out) => {
        const keys = os.getAllKeys();
        const vals = os.getAll();
        vals.onsuccess = () => out((keys.result || []).map((k, i) => [k, vals.result[i]]));
    })) || [];
}

export async function dbClear(store) {
    const db = await open();
    if (!db) { memStore(store).clear(); return; }
    await run(store, 'readwrite', (os) => { os.clear(); });
}
