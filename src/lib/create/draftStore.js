/* =========================================================
   Drafts (brief §3.4 rule 2–3, §8.30) — per account, survive reload and app kill.

   Metadata (caption, layout, per-item facts) goes to kv (and, best effort, to PUT /api/v1/drafts/{id}); the FILES go to
   the blob store, so a draft reopens with its media. A file that is gone (deleted from storage) is marked `missing`
   instead of blocking the draft. File objects never enter JSON.

   Also the "one create flow at a time" lock (rule 4): the active flow's kind + draft id.
   ========================================================= */
import { draftsKey, readList, writeList } from '../publish/store.js'

export const MAX_LOCAL_DRAFTS = 50      // the server cap (TOO_MANY_DRAFTS); local follows it

const ACTIVE = (userId) => `ika:create:active:v1:${userId || 'anon'}`

/** flow → JSON-safe record. `file` is dropped; `blobKey` (when the bytes are stored) stays. */
export function serializeDraft(flow, now = Date.now()) {
  const { items, ...rest } = flow
  return {
    ...rest,
    items: (items || []).map(({ file, ...it }) => ({ ...it, hasFile: !!file })),
    updatedAt: now,
  }
}

/** record → flow without files (the store hydrates them). */
export function deserializeDraft(rec) {
  const { updatedAt, items, ...rest } = rec
  return { ...rest, updatedAt, items: (items || []).map((it) => { const copy = { ...it }; delete copy.hasFile; return copy }) }
}

export function createDraftStore({ kv, blobs, userId, now = () => Date.now(), uuid = () => globalThis.crypto?.randomUUID?.() || `d-${now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, remote = null }) {
  const key = draftsKey(userId)
  const read = () => readList(kv, key)
  const write = (list) => writeList(kv, key, list)

  async function saveBlobs(id, items) {
    const out = []
    for (const it of items) {
      if (it.blobKey || !it.file) { out.push(it); continue }
      const bk = `draft:${id}:${it.id}`
      try { await blobs?.put(bk, it.file); out.push({ ...it, blobKey: bk }) } catch { out.push(it) }
    }
    return out
  }

  return {
    /** Create or update. Returns the flow with `draftId` and per-item `blobKey` filled (callers keep them). */
    async save(flow) {
      const id = flow.draftId || uuid()
      const items = await saveBlobs(id, flow.items || [])
      const saved = { ...flow, draftId: id, items, dirty: false }
      const rec = serializeDraft(saved, now())
      rec.draftId = id
      const list = read().filter(d => d.draftId !== id)
      list.unshift(rec)
      write(list.slice(0, MAX_LOCAL_DRAFTS))
      Promise.resolve(remote?.put?.(id, flow.kind, rec)).catch(() => {})
      return saved
    },

    list() { return read().sort((a, b) => b.updatedAt - a.updatedAt) },
    count() { return read().length },
    has(id) { return read().some(d => d.draftId === id) },

    /** Reopen: files come back from the blob store; the ones that are gone are marked `missing` (the draft still opens). */
    async load(id) {
      const rec = read().find(d => d.draftId === id)
      if (!rec) return null
      const flow = deserializeDraft(rec)
      let missing = 0
      flow.items = await Promise.all(flow.items.map(async (it) => {
        if (!it.blobKey) { missing += 1; return { ...it, file: null, missing: true } }
        const f = await blobs?.get(it.blobKey)
        if (!f) { missing += 1; return { ...it, file: null, missing: true } }
        return { ...it, file: f, missing: false }
      }))
      return { ...flow, draftId: id, missingCount: missing }
    },

    async remove(id) {
      const rec = read().find(d => d.draftId === id)
      write(read().filter(d => d.draftId !== id))
      for (const it of rec?.items || []) if (it.blobKey) { try { await blobs?.delete(it.blobKey) } catch { /* ignore */ } }
      Promise.resolve(remote?.del?.(id)).catch(() => {})
    },

    async clearAll() { for (const d of read()) await this.remove(d.draftId) },

    /* ---- one flow at a time ---- */
    activeFlow() { try { return JSON.parse(kv.getItem(ACTIVE(userId)) || 'null') } catch { return null } },
    setActiveFlow(kind, draftId = null) { try { kv.setItem(ACTIVE(userId), JSON.stringify({ kind, draftId, at: now() })) } catch { /* best effort */ } },
    clearActiveFlow() { try { kv.removeItem(ACTIVE(userId)) } catch { /* best effort */ } },
  }
}
