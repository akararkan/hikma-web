/* =========================================================
   Replay: after sign-up or log-in, finish what the visitor tried (docs/guest/BRIEF.md 4.6, AC14).

     runReplay({ navigate, api, say, undoable })

   1. read the stored intent through parseIntent (hostile input: missing, expired, tampered, foreign host → ignored, normal flow);
   2. planReplay(intent): only like, comment_like, follow and save are PERFORMED, through the normal signed-in endpoints, each safe to
      repeat; the toast carries an Undo. Every other action only navigates back to the screen with ?focus=<control> and does
      nothing by itself (a comment is never posted, a report never filed, a message never sent);
   3. the person lands on the screen they were on, not on a generic home.
   The intent is consumed (read once). The functions that touch the network are injected so the tests can run them.
   ========================================================= */
import { planReplay } from './guest.js'
import { guestStore } from './guestStore.js'
import { guestText } from '../guestStrings.js'

/** The post id inside a canonical return path (/p/:id or /reels/:id), or null. Used by comment_like, whose target is only the comment. */
export function postIdOfReturn(returnTo) {
  const m = /^\/(?:p|reels)\/([A-Za-z0-9_-]{1,64})(?:\?|$)/.exec(String(returnTo || ''))
  return m ? m[1] : null
}
/** The tag key inside /tags/:tag (the intent's target id for a tag is only a placeholder, because tag names can be any script). */
export function tagOfReturn(returnTo) {
  const m = /^\/tags\/([^/?]+)(?:\?|$)/.exec(String(returnTo || ''))
  if (!m) return null
  try { return decodeURIComponent(m[1]) } catch { return null }
}

/** The calls replay may make. `deps` is injected; `defaultDeps(api)` wires the real ones. */
export function defaultDeps(api, setPostLike) {
  return {
    like: async (kind, id) => { if (kind === 'reel') await api.reelsViewer.setLike(id, true); else await setPostLike(id, true) },
    unlike: async (kind, id) => { if (kind === 'reel') await api.reelsViewer.setLike(id, false); else await setPostLike(id, false) },
    save: (kind, id) => api.reelsViewer.setSave(id, true),
    unsave: (kind, id) => api.reelsViewer.setSave(id, false),
    follow: (id) => api.users.follow(id),
    unfollow: (id) => api.users.unfollow(id),
    followTag: (key) => api.tagsV2.follow(key),
    unfollowTag: (key) => api.tagsV2.unfollow(key),
    /** the comment's current state, or null when it is not in the first page */
    commentLiked: async (postId, commentId) => {
      const page = await api.posts.commentPage(postId, { sort: 'newest', limit: 20 })
      const c = (page?.items || []).find(x => String(x.id) === String(commentId))
      return c ? !!c.liked : null
    },
    toggleCommentLike: (postId, commentId) => api.posts.toggleCommentReaction(postId, commentId),
  }
}

const ALREADY = new Set(['ALREADY_FOLLOWING'])

/** Perform one planned action. → { done: true, undo: async fn|null, say: key } | { done: false }. Never throws. */
export async function performPlanned(perform, returnTo, deps) {
  const { action, target } = perform
  try {
    if (action === 'like') { await deps.like(target.kind, target.id); return { done: true, say: 'replay.liked', undo: () => deps.unlike(target.kind, target.id) } }
    if (action === 'save') { await deps.save(target.kind, target.id); return { done: true, say: 'replay.saved', undo: () => deps.unsave(target.kind, target.id) } }
    if (action === 'follow') {
      if (target.kind === 'tag') {
        const key = tagOfReturn(returnTo)
        if (!key) return { done: false }
        await deps.followTag(key)
        return { done: true, say: 'replay.followed', undo: () => deps.unfollowTag(key) }
      }
      if (target.kind !== 'profile') return { done: false }
      try { await deps.follow(target.id) } catch (e) { if (!ALREADY.has(e?.code)) throw e }
      return { done: true, say: 'replay.followed', undo: () => deps.unfollow(target.id) }
    }
    if (action === 'comment_like') {
      /* A comment like is a TOGGLE on the server: read the state first, so a repeated replay can never switch the like off. */
      const postId = postIdOfReturn(returnTo)
      if (!postId) return { done: false }
      const liked = await deps.commentLiked(postId, target.id)
      if (liked === null) return { done: false }
      if (liked === false) await deps.toggleCommentLike(postId, target.id)
      return { done: true, say: 'replay.commentLiked', undo: liked === false ? () => deps.toggleCommentLike(postId, target.id) : null }
    }
  } catch { return { done: false } }
  return { done: false }
}

/**
 * Run the replay for the stored intent. Returns where to go (always a path the rules accepted) or null when there was nothing to replay.
 * `navigate(path, opts)`; `say(message, tone)`; `undoable(message, onUndo)` shows the Undo toast.
 */
export async function runReplay({ navigate, deps, say, undoable, store = guestStore, lang = 'en' }) {
  const intent = store.takeIntent()
  if (!intent) {
    const back = store.takeReturn()
    if (back) { navigate(back, { replace: true }); return back }
    return null
  }
  const plan = planReplay(intent)
  if (plan.perform) {
    /* Go back first so the person sees the screen; the like lands a moment later with its Undo. */
    navigate(plan.navigate, { replace: true })
    const r = await performPlanned(plan.perform, intent.returnTo, deps)
    if (r.done) { if (r.undo) undoable(guestText(r.say, undefined, lang), r.undo); else say(guestText(r.say, undefined, lang), 'ok') }
    else say(guestText('replay.failed', undefined, lang), 'err')
    return plan.navigate
  }
  navigate(plan.navigate, { replace: true })
  return plan.navigate
}
