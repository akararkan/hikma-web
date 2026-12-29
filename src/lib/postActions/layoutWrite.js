/* =========================================================
   PATCH /posts/{id}/layout (and /settings) go through the same service as the main PATCH (docs/post-actions): optional
   `If-Match: "<version>"`, and the answers are 403 (moderator lock / not yours), 409 VERSION_CONFLICT, 429. This one
   function applies the same rules the edit dialog uses, for the background arrangement save after a publish:
     · a known version is sent as If-Match;
     · 429: wait (the server's cooldown, at most 10 s) and try ONCE more;
     · 409: read the post for its current version and try ONCE more (the layout is the only thing this call changes);
     · 403 / anything else: stop. The post keeps the server's default arrangement and nothing is shown (it was a best-effort save).
   Pure: every dependency is passed in, so node --test drives it.
   ========================================================= */
import { isVersionConflict, isRateLimited, cooldownSecondsFrom } from '../../api/errors.js'

/**
 * @param deps { patch(postId, body, opts?), get?(postId) -> {version}, wait?(ms) }
 * @returns the answer of the PATCH (a raw post) or throws the last error
 */
export async function writeLayout({ patch, get, wait = (ms) => new Promise(r => setTimeout(r, ms)) }, postId, body, version = null) {
  const send = (v) => patch(postId, body, v != null ? { headers: { 'If-Match': `"${v}"` } } : undefined)
  try {
    return await send(version)
  } catch (e) {
    if (isRateLimited(e)) {
      await wait(Math.min(10, cooldownSecondsFrom(e)) * 1000)
      return send(version)
    }
    if (isVersionConflict(e) && get) {
      const fresh = await get(postId)
      return send(fresh?.version ?? null)
    }
    throw e
  }
}
