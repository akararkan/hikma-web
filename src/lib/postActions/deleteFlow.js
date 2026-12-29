/* =========================================================
   The ONE delete flow for a post (docs/post-actions BRIEF 4.3), replacing the three diverging copies that lived in
   FeedPage, ProfilePage and PostPage. Everything it touches is injected, so node --test drives it with fakes.

     confirm (AlertDialog, focus on Cancel) -> the post leaves every list at once -> DELETE ->
     ONE toast "Post deleted" with Undo for 10 s -> Undo = POST restore, the row returns to the same place.

   Rules: a second activation for the same post while one is running does nothing (no second request); a failure puts the
   post back (no half state) and says why in one calm sentence; offline says so and nothing is queued; a post the server
   no longer knows (404) counts as already deleted. Nothing here ever logs a caption or any text.
   ========================================================= */
export const UNDO_MS = 10000

/**
 * @param deps {
 *   remove(id), restore(id) -> post|void           the API calls
 *   confirm({title, message, confirmLabel, cancelLabel, danger}) -> Promise<boolean>
 *   emit: { deleted({id, post, own}), restored({id, post}) }   the post-change bus
 *   toast: { undo({id, message, undoLabel, duration, onUndo}), ok(text), err(text) }
 *   text(key) -> string
 *   isNotFound(e), isOffline(e), online() -> boolean
 *   busy?(): release fn        marks the update prompt busy while a request is pending
 * }
 */
export function createDeleteFlow(deps) {
  const { remove, restore, confirm, emit, toast, text, isNotFound = () => false, isOffline = () => false, online = () => true, busy } = deps
  const running = new Set()      // post ids with a delete in flight (or a confirm open)
  const undoing = new Set()

  async function undo(id, post) {
    if (undoing.has(id)) return { status: 'busy' }
    undoing.add(id)
    const release = busy?.()
    try {
      const back = await restore(id)
      emit.restored({ id, post: back && back.id ? back : post })
      toast.ok(text('post.restored'))
      return { status: 'restored' }
    } catch (e) {
      toast.err(isNotFound(e) ? text('post.unavailable') : isOffline(e) ? text('post.offline') : text('post.restoreFailed'))   // 404: purged (Delete forever) meanwhile
      return { status: 'failed' }
    } finally { release?.(); undoing.delete(id) }
  }

  /** @returns {Promise<{status: 'deleted'|'cancelled'|'busy'|'failed'|'offline'}>} */
  async function run(post, { own = true } = {}) {
    const id = post?.id
    if (id == null) return { status: 'failed' }
    if (running.has(id)) return { status: 'busy' }
    running.add(id)
    let release
    try {
      const ok = await confirm({ title: text('post.deleteTitle'), message: text('post.deleteBody'), confirmLabel: text('post.delete'), cancelLabel: text('post.cancel'), danger: true })
      if (!ok) return { status: 'cancelled' }
      if (!online()) { toast.err(text('post.offline')); return { status: 'offline' } }      // nothing is queued; the post stays
      /* Optimistic: gone from every list now. A failure below puts it back in the same place. */
      emit.deleted({ id, post, own })
      release = busy?.()
      try {
        await remove(id)
      } catch (e) {
        if (!isNotFound(e)) {
          emit.restored({ id, post })
          toast.err(isOffline(e) ? text('post.offline') : text('post.deleteFailed'))
          return { status: isOffline(e) ? 'offline' : 'failed' }
        }
      }
      toast.undo({ id: `post-deleted-${id}`, message: text('post.deleted'), undoLabel: text('post.undo'), duration: UNDO_MS, onUndo: () => undo(id, post) })
      return { status: 'deleted' }
    } finally { release?.(); running.delete(id) }
  }

  return { run, undo, isRunning: (id) => running.has(id) }
}
