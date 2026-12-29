/* =========================================================
   Persistence for the publish queue (Create-flow brief §5.6) — per account, injectable backends.

     kv     { getItem, setItem, removeItem }     metadata (JSON): job records, the draft index
     blobs  { put(key, blob), get(key), delete(key), keys() }   the files themselves (IndexedDB in the browser)

   Job METADATA lives in kv; the BYTES live in the blob store, so a closed tab or a reload resumes with the same files.
   Everything is per account: a job queued under one user is never uploaded under another (edge cases §8.17–8.18).
   `memoryKv()` / `memoryBlobs()` are the test doubles (and the fallback when storage is blocked).
   ========================================================= */

export const jobsKey = (userId) => `ika:publish-jobs:v1:${userId || 'anon'}`
export const draftsKey = (userId) => `ika:drafts:v1:${userId || 'anon'}`

export function memoryKv(seed = {}) {
  const m = new Map(Object.entries(seed))
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)) },
    removeItem: (k) => { m.delete(k) },
    _dump: () => Object.fromEntries(m),
  }
}

export function memoryBlobs() {
  const m = new Map()
  return {
    async put(key, blob) { m.set(key, blob) },
    async get(key) { return m.get(key) ?? null },
    async delete(key) { m.delete(key) },
    async keys() { return [...m.keys()] },
  }
}

/** localStorage, or an in-memory fallback when it is blocked (private mode / quota). */
export function safeLocalKv() {
  try {
    const ls = globalThis.localStorage
    const k = '__ika_probe__'
    ls.setItem(k, '1'); ls.removeItem(k)
    return {
      getItem: (key) => { try { return ls.getItem(key) } catch { return null } },
      setItem: (key, v) => { try { ls.setItem(key, v) } catch { /* quota: best effort */ } },
      removeItem: (key) => { try { ls.removeItem(key) } catch { /* ignore */ } },
    }
  } catch { return memoryKv() }
}

/** IndexedDB blob store (database `ika-publish`, store `blobs`). Falls back to memory when IndexedDB is unavailable. */
export function idbBlobs(name = 'ika-publish') {
  const idb = globalThis.indexedDB
  if (!idb) return memoryBlobs()
  let dbp = null
  const open = () => dbp || (dbp = new Promise((resolve, reject) => {
    const req = idb.open(name, 1)
    req.onupgradeneeded = () => req.result.createObjectStore('blobs')
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  }))
  const run = async (mode, fn) => {
    const db = await open()
    return new Promise((resolve, reject) => {
      const tx = db.transaction('blobs', mode)
      const out = fn(tx.objectStore('blobs'))
      tx.oncomplete = () => resolve(out?.result)
      tx.onerror = () => reject(tx.error)
      tx.onabort = () => reject(tx.error)
    })
  }
  const fallback = memoryBlobs()
  const safe = (fn, fb) => async (...a) => { try { return await fn(...a) } catch { return fb(...a) } }
  return {
    put: safe((key, blob) => run('readwrite', s => s.put(blob, key)), (k, b) => fallback.put(k, b)),
    get: safe((key) => run('readonly', s => s.get(key)).then(v => v ?? null), (k) => fallback.get(k)),
    delete: safe((key) => run('readwrite', s => s.delete(key)), (k) => fallback.delete(k)),
    keys: safe(() => run('readonly', s => s.getAllKeys()), () => fallback.keys()),
  }
}

/** Read a persisted JSON list, tolerating junk. */
export function readList(kv, key) {
  try {
    const v = JSON.parse(kv.getItem(key) || '[]')
    return Array.isArray(v) ? v : []
  } catch { return [] }
}
export function writeList(kv, key, list) {
  try { kv.setItem(key, JSON.stringify(list)) } catch { /* quota: best effort */ }
}
