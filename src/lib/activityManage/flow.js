/* =========================================================
   Your activity: the ONE flow for deleting and unliking, one row or many (docs/activity-manage BRIEF 4.3, decisions D7, D8).
   Everything it touches is injected, so node --test drives it with fakes. The server rules are the single-item rules (the bulk
   endpoints loop the same services); this file only decides WHEN a request goes out and what the screen says.

     confirm (AlertDialog, focus on Cancel) -> the rows leave the list at once ->
       Posts, reels   POST posts/delete   -> toast "3 deleted" + Undo 10 s -> Undo = POST posts/restore (the post returns in its place)
       Stories        the same call, but no Undo (deleted for good)
       Likes          POST likes/remove   -> toast "3 unliked" + Undo 10 s -> Undo = POST likes/restore with each like's ORIGINAL time
       Comments       NOTHING is sent yet: the request goes out after the 10 s window (or when the page is left); Undo cancels it

   Failure puts the rows back (no half state) and says why in one calm sentence; offline says so and nothing is queued; a skipped id
   ("not yours", "already gone") is counted and said ("2 done, 1 skipped"); a second activation for a row already in flight does
   nothing. Only the rows handed in are sent. Nothing here ever logs a text or an id.
   ========================================================= */
import { MAX_BULK } from '../../api/activityManage.js'
import { rowKey } from '../../api/activityManage.js'
import { activityPlural } from '../activityManageStrings.js'
import { confirmCopy, bulkOutcome, outcomeMessage, likeItems, dedupeRows } from './bulk.js'
import { createUndoQueue, WINDOW_MS } from './undoQueue.js'

export { WINDOW_MS }

/**
 * @param deps {
 *   api: { deletePosts(ids), restorePosts(ids), deleteComments(ids, opts), removeLikes(items), restoreLikes(items) }   -> the bulk result
 *   confirm({title, message, confirmLabel, cancelLabel, danger}) -> Promise<boolean>
 *   toast: { undo({id, message, undoLabel, duration, onUndo}), ok(text), err(text), dismiss?(id) }
 *   ui: { removeRows(keys), restoreRows(rows), refresh(), counts() }      what the screen on show does
 *   text(key, vars) -> string
 *   isOffline(e), isRateLimited(e), online() -> boolean
 *   busy?(): release fn               marks the update prompt busy while a request is pending
 *   windowMs?, setTimer?, clearTimer?
 * }
 */
export function createManageFlow(deps) {
  const { api, confirm, toast, ui, text, isOffline = () => false, isRateLimited = () => false, online = () => true, busy, windowMs = WINDOW_MS, setTimer, clearTimer } = deps
  const running = new Set()                 // row keys with a request (or a confirm) open
  const undoing = new Set()                 // toast ids with an Undo running
  const toastOf = new Map()                 // queue batch id -> toast id
  let toastSeq = 0

  const failText = (e, tab) => (isOffline(e) ? text('activity.offline') : isRateLimited(e) ? text('activity.slow') : text(tab === 'posts' ? 'activity.deleteFailed' : tab === 'likes' ? 'activity.unlikeFailed' : 'activity.deleteFailed'))
  const undoFailText = (e, tab) => (isOffline(e) ? text('activity.offline') : isRateLimited(e) ? text('activity.slow') : text(tab === 'likes' ? 'activity.restoreLikeFailed' : 'activity.restoreFailed'))

  /* ---- comments: deferred commit ---- */
  const queue = createUndoQueue({
    windowMs, setTimer, clearTimer,
    commit: (batch, opts) => api.deleteComments(batch.rows.map(r => r.id), opts),
    onCommitted: (batch, res) => {
      const out = bulkOutcome(res, batch.rows.length)
      toast.dismiss?.(toastOf.get(batch.id)); toastOf.delete(batch.id)
      for (const r of batch.rows) running.delete(r.key)
      batch.release?.()
      if (out.status === 'none') { toast.err(text('activity.noneDone')); ui.refresh() }
      else if (out.skipped > 0) { toast.ok(outcomeMessage('comments', out, text)); ui.refresh() }
      ui.counts()
    },
    onFailed: (batch, e) => {
      toast.dismiss?.(toastOf.get(batch.id)); toastOf.delete(batch.id)
      for (const r of batch.rows) running.delete(r.key)
      batch.release?.()
      ui.restoreRows(batch.rows)
      toast.err(failText(e, 'comments'))
      ui.counts()
    },
  })

  function deferComments(rows) {
    const release = busy?.()
    const id = queue.enqueue({ rows, release })
    const toastId = `activity-comments-${id}-${++toastSeq}`
    toastOf.set(id, toastId)
    const n = rows.length
    toast.undo({
      id: toastId, duration: windowMs, undoLabel: text('activity.undo'),
      message: text(activityPlural('activity.deletedN', n), { count: n }),
      onUndo: () => {
        if (queue.undo(id)) {                                                    // still inside the window: nothing was ever sent
          toastOf.delete(id); for (const r of rows) running.delete(r.key); release?.()
          ui.restoreRows(rows); ui.counts()
          toast.ok(text(activityPlural('activity.restoredN', n), { count: n }))
        } else toast.err(text('activity.cantUndo'))
      },
    })
    return { status: 'deleted', deferred: true, done: n, skipped: 0 }
  }

  /* ---- posts and likes: server first, Undo = restore ---- */
  async function undoServer(tab, rows, payload, toastId) {
    if (undoing.has(toastId)) return { status: 'busy' }
    undoing.add(toastId)
    const release = busy?.()
    try {
      if (!online()) { toast.err(text('activity.offline')); return { status: 'offline' } }
      let res
      try { res = tab === 'posts' ? await api.restorePosts(payload) : await api.restoreLikes(payload) }
      catch (e) {
        toast.err(e?.status === 404 ? text('activity.cantUndo') : undoFailText(e, tab))
        return { status: 'failed' }
      }
      const back = tab === 'posts' ? new Set((res.doneIds.length ? res.doneIds : payload).map(String)) : new Set(payload.map(i => rowKey('likes', i.kind, i.id)))
      const out = bulkOutcome(res, payload.length)
      if (out.status === 'none') { toast.err(text('activity.cantUndo')); return { status: 'failed' } }
      ui.restoreRows(rows.filter(r => (tab === 'posts' ? back.has(String(r.id)) : back.has(r.key))))
      if (out.skipped > 0) { ui.refresh(); toast.ok(text('activity.restoredSome', { done: out.done, skipped: out.skipped })) }
      else toast.ok(text(activityPlural('activity.restoredN', out.done), { count: out.done }))
      ui.counts()
      return { status: 'restored' }
    } finally { release?.(); undoing.delete(toastId) }
  }

  async function serverFirst(tab, rows) {
    const release = busy?.()
    let res
    try {
      res = tab === 'posts' ? await api.deletePosts(rows.map(r => r.id)) : await api.removeLikes(likeItems(rows))
    } catch (e) {
      ui.restoreRows(rows)
      toast.err(failText(e, tab))
      return { status: isOffline(e) ? 'offline' : 'failed' }
    } finally { release?.() }

    const out = bulkOutcome(res, rows.length)
    if (out.status === 'none') { toast.err(text('activity.noneDone')); ui.refresh(); ui.counts(); return { status: 'none', done: 0, skipped: out.skipped } }
    if (out.skipped > 0) ui.refresh()
    ui.counts()

    /* What Undo can bring back: posts and reels the server names (a story is gone for good); likes with the time the server removed. */
    const undoable = tab === 'posts' ? res.restorableIds : res.doneItems
    const message = outcomeMessage(tab, out, text)
    if (undoable.length) {
      const id = `activity-${tab}-${++toastSeq}`
      toast.undo({ id, message, undoLabel: text('activity.undo'), duration: windowMs, onUndo: () => undoServer(tab, rows, undoable, id) })
    } else toast.ok(message)
    return { status: out.status === 'all' ? 'deleted' : 'partial', done: out.done, skipped: out.skipped }
  }

  /**
   * @param tab 'posts' | 'comments' | 'likes'
   * @param items the rows to act on (the list's own rows; only these are sent)
   * @param opts { confirm = true, undo = true, plain = false }   plain: "Remove" of an unavailable row, no Undo and no confirm
   * @returns {Promise<{status: 'deleted'|'partial'|'none'|'cancelled'|'busy'|'failed'|'offline'|'empty'|'toomany', done?, skipped?}>}
   */
  async function run(tab, items, opts = {}) {
    const rows = dedupeRows(items || [])
    if (!rows.length) return { status: 'empty' }
    if (rows.length > MAX_BULK) return { status: 'toomany' }
    if (rows.some(r => running.has(r.key))) return { status: 'busy' }
    rows.forEach(r => running.add(r.key))
    let handedOver = false
    try {
      if (opts.confirm !== false) {
        const ok = await confirm(confirmCopy(tab, rows, text))
        if (!ok) return { status: 'cancelled' }
      }
      if (!online()) { toast.err(text('activity.offline')); return { status: 'offline' } }      // nothing is queued; the rows stay
      ui.removeRows(rows.map(r => r.key))
      if (opts.plain) return await removeUnavailable(tab, rows)
      if (tab === 'comments') { handedOver = true; return deferComments(rows) }              // the queue frees the keys when it settles
      return await serverFirst(tab, rows)
    } finally { if (!handedOver) rows.forEach(r => running.delete(r.key)) }
  }

  /** "Remove" on a row that is no longer available: one request, no Undo (a restore would refuse an unavailable target). */
  async function removeUnavailable(tab, rows) {
    const release = busy?.()
    let res
    try {
      res = tab === 'likes' ? await api.removeLikes(likeItems(rows)) : await api.deleteComments(rows.map(r => r.id))
    } catch (e) {
      ui.restoreRows(rows)
      toast.err(isOffline(e) ? text('activity.offline') : isRateLimited(e) ? text('activity.slow') : text('activity.removeFailed'))
      return { status: isOffline(e) ? 'offline' : 'failed' }
    } finally { release?.() }
    const out = bulkOutcome(res, rows.length)
    if (out.status === 'none') ui.refresh()
    ui.counts()
    toast.ok(text('activity.removedN'))
    return { status: out.status === 'none' ? 'none' : 'deleted', done: out.done, skipped: out.skipped }
  }

  return {
    run,
    /** Send what is waiting (comments inside their Undo window) now: the page is being left. */
    flushPending: (opts) => queue.flush(opts),
    pendingCount: () => queue.pending(),
    pendingKeys: () => queue.pendingKeys(),
    isRunning: (key) => running.has(key),
  }
}
