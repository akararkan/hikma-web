/* =========================================================
   Post likes — the one way every surface sets a like or a reaction.

   The v2 endpoints are IDEMPOTENT (set, not flip): POST /posts/{id}/like and DELETE /posts/{id}/like answer
   `{ reacted }`, which is the truth to bind; POST /posts/{id}/react sets LIKE · LOVE · INSIGHT · SUPPORT.
   A retried request can therefore never undo the first one — the bug the old toggle (`POST /reactions`) had.
   A backend without the v2 routes (404/405) falls back to the old toggle so nothing breaks.
   ========================================================= */
import { api } from '../api/index.js'

const legacy = (e) => [404, 405, 501].includes(e?.status)

/** Set the viewer's like on `postId` to `liked`. Resolves to the server's answer (`true`/`false`), or `liked` when it said nothing. */
export async function setPostLike(postId, liked) {
  try {
    const r = await (liked ? api.feed.like(postId) : api.feed.unlike(postId))
    return typeof r?.reacted === 'boolean' ? r.reacted : liked
  } catch (e) {
    if (!legacy(e)) throw e
    const r = await api.posts.toggleReaction(postId)
    return typeof r?.liked === 'boolean' ? r.liked : liked
  }
}

/** Set a reaction type. Without the v2 route a reaction degrades to a plain like. */
export async function setPostReaction(postId, type) {
  try {
    await api.feed.react(postId, type)
    return true
  } catch (e) {
    if (!legacy(e)) throw e
    return setPostLike(postId, true)
  }
}

/** Row patch for an optimistic like/reaction change (counts never go negative; same-state is a no-op on the count). */
export function withReaction(p, liked, type) {
  return {
    ...p,
    liked,
    myReaction: liked ? (type || p.myReaction || 'LIKE') : null,
    likes: Math.max(0, (p.likes || 0) + (!!p.liked === liked ? 0 : liked ? 1 : -1)),
  }
}
