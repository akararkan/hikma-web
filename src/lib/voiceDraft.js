/* =========================================================
   Voice drafts — a recording that was stopped but not sent survives a reload.
   ---------------------------------------------------------
   One draft per conversation, stored as a Blob in IndexedDB (a recording is far too big for localStorage). Falls back
   to memory when IndexedDB is unavailable (private mode, a locked-down iframe): the draft then lives for the tab only,
   which is still better than losing it on a conversation switch. Every call is best-effort and never throws.
   ========================================================= */

const DB = 'nibras-chat'
const STORE = 'voiceDrafts'
const mem = new Map()

function open() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('no idb'))
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => { req.result.createObjectStore(STORE) }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

const run = async (mode, fn) => {
  const db = await open()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode)
    const out = fn(tx.objectStore(STORE))
    tx.oncomplete = () => { db.close(); resolve(out?.result) }
    tx.onerror = () => { db.close(); reject(tx.error) }
  })
}

/** @param {{blob:Blob, durationMs:number, waveform?:string|null, mime?:string}} draft */
export async function saveVoiceDraft(conversationId, draft) {
  if (!conversationId || !draft?.blob) return
  mem.set(conversationId, draft)
  try { await run('readwrite', s => s.put(draft, conversationId)) } catch { /* memory copy stands */ }
}

export async function loadVoiceDraft(conversationId) {
  if (!conversationId) return null
  try {
    const d = await run('readonly', s => s.get(conversationId))
    if (d?.blob) return d
  } catch { /* fall through */ }
  return mem.get(conversationId) || null
}

export async function clearVoiceDraft(conversationId) {
  if (!conversationId) return
  mem.delete(conversationId)
  try { await run('readwrite', s => s.delete(conversationId)) } catch { /* nothing to clear */ }
}
