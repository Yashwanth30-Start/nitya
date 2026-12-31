// store.js: keeps songs, playlists and settings on this device.
// WHY INDEXEDDB: localStorage only holds about 5 MB of text. IndexedDB holds whole audio files.
// If the browser blocks storage (private mode), it falls back to memory so the app still runs.
const STORES = ['tracks', 'blobs', 'art', 'lists', 'kv'];
const mem = Object.fromEntries(STORES.map(s => [s, new Map()]));
let db = null;

export async function open() {
  try {
    db = await new Promise((ok, no) => {
      const r = indexedDB.open('nitya', 1);
      r.onupgradeneeded = () => STORES.forEach(s => r.result.createObjectStore(s));
      r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
      setTimeout(() => no(new Error('storage timed out')), 4000);
    });
    navigator.storage?.persist?.().catch(() => {}); // ask the browser not to evict the songs
  } catch { db = null; }
  return !!db;
}
const run = (store, mode, fn) => new Promise((ok, no) => {
  const tx = db.transaction(store, mode), rq = fn(tx.objectStore(store));
  tx.oncomplete = () => ok(rq?.result); tx.onerror = tx.onabort = () => no(tx.error || new Error('storage failed'));
});
export const get = (s, k) => db ? run(s, 'readonly', o => o.get(k)) : Promise.resolve(mem[s].get(k));
export const all = s => db ? run(s, 'readonly', o => o.getAll()) : Promise.resolve([...mem[s].values()]);
export const put = (s, k, v) => db ? run(s, 'readwrite', o => o.put(v, k)) : Promise.resolve(void mem[s].set(k, v));
/** Many at once, in one transaction. Two thousand separate writes would take minutes on a phone. */
export const putMany = (s, l) => db ? run(s, 'readwrite', o => { for (const [k, v] of l) o.put(v, k); }) : Promise.resolve(l.forEach(([k, v]) => mem[s].set(k, v)));
export const del = (s, k) => db ? run(s, 'readwrite', o => o.delete(k)) : Promise.resolve(void mem[s].delete(k));
/** Remove many at once, in one transaction. One by one, every new song would wait in line behind thousands of small deletes. */
export const delMany = (s, l) => !l.length ? Promise.resolve() : db ? run(s, 'readwrite', o => { for (const k of l) o.delete(k); }) : Promise.resolve(l.forEach(k => mem[s].delete(k)));
export const usage = async () => { try { return await navigator.storage.estimate(); } catch { return null; } };
export const persistent = () => !!db;
