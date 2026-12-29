/* =========================================================
   The post-change bus: window events every open list and page listens to, so a delete / restore / edit anywhere shows
   everywhere at once (feed, profile, Saved, tag pages, the post page, the reels viewer).

     ika:post-deleted   { id, post?, own }   the post leaves every list (own = the signed-in person deleted it)
     ika:post-restored  { id, post? }        the post comes back, in the place it left
     ika:post-updated   <post>               (existing event) the row is replaced in place

   `applyDeleted` / `applyRestored` are pure list maths (unit-tested): a list remembers WHERE the post was, so Undo puts
   it back in the same place (same date, same index) and not at the top.
   ========================================================= */
export const POST_DELETED = 'ika:post-deleted'
export const POST_RESTORED = 'ika:post-restored'
export const POST_UPDATED = 'ika:post-updated'

const fire = (name, detail) => { try { window.dispatchEvent(new CustomEvent(name, { detail })) } catch { /* no window (tests) */ } }

export const emitPostDeleted = (detail) => fire(POST_DELETED, { own: true, ...detail })
export const emitPostRestored = (detail) => fire(POST_RESTORED, detail)
export const emitPostUpdated = (post) => fire(POST_UPDATED, post)

/** Subscribe to the three events; returns the unsubscribe. */
export function onPostEvents({ deleted, restored, updated } = {}, target = typeof window === 'undefined' ? null : window) {
  if (!target) return () => {}
  const d = (e) => e.detail && deleted?.(e.detail)
  const r = (e) => e.detail && restored?.(e.detail)
  const u = (e) => e.detail && updated?.(e.detail)
  target.addEventListener(POST_DELETED, d); target.addEventListener(POST_RESTORED, r); target.addEventListener(POST_UPDATED, u)
  return () => { target.removeEventListener(POST_DELETED, d); target.removeEventListener(POST_RESTORED, r); target.removeEventListener(POST_UPDATED, u) }
}

const same = (a, b) => a != null && b != null && String(a) === String(b)

/**
 * Take `id` out of `list`. `stash` (a Map) keeps what left and where it stood, for Undo.
 * `idOf` reads an item's post id (a list of { kind, post } rows passes `x => x.post?.id`).
 */
export function applyDeleted(list, id, stash, idOf = (x) => x?.id) {
  const at = list.findIndex(x => same(idOf(x), id))
  if (at < 0) return list
  if (stash) stash.set(String(id), { item: list[at], index: at, before: list[at - 1] ? idOf(list[at - 1]) : null })
  return list.filter((_, i) => i !== at)
}

/**
 * Put `id` back. The remembered index wins; a post this list never held (restored from Recently deleted) is not invented
 * into the list: it appears when the list is next loaded. Already present = unchanged (Undo twice is harmless).
 */
export function applyRestored(list, id, stash, idOf = (x) => x?.id, fresh = null) {
  if (list.some(x => same(idOf(x), id))) return list
  const mem = stash?.get(String(id))
  if (!mem) return list
  stash.delete(String(id))
  const item = fresh ? fresh(mem.item) : mem.item
  /* Anchor on the neighbour that was above it when it can still be found; otherwise the old index, clamped. */
  let at = mem.index
  if (mem.before != null) { const b = list.findIndex(x => same(idOf(x), mem.before)); if (b >= 0) at = b + 1 }
  at = Math.max(0, Math.min(list.length, at))
  return [...list.slice(0, at), item, ...list.slice(at)]
}
