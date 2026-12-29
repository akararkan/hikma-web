/* =========================================================
   Reels viewer — pure view logic shared by the info block and the rail (no React here, so it can be unit-tested).
   ========================================================= */
import { spokenAge, reelText, publishedAtOf } from './reelFormat.js'
import { displayNameOf, cleanHandle, isolateHandle, isolateAuto } from './reelNames.js'

/** followState (server) → the pill to show, or null for none (§5.4). */
export function followPill(followState, { isSelf, justFollowed } = {}) {
  if (isSelf || followState === 'SELF') return null
  if (justFollowed) return 'done'                       // brief check, then the pill fades out
  switch (followState) {
    case 'FOLLOWING': case 'MUTUAL': return null
    case 'REQUESTED': return 'requested'
    case 'FOLLOWS_YOU': return 'followBack'
    default: return 'follow'
  }
}

/** The name parts the overlay renders: { handle, name } — handle '' when the row carries none. */
export function creatorLabel(reel) {
  const a = reel?._author || {}
  const raw = a.handle && a.handle !== 'member' ? cleanHandle(a.handle) : ''
  return { handle: raw, name: displayNameOf(a.full || '', 30) }
}

/** One combined label for the creator line: "Reel by sara.k, verified account, published 3 days ago". */
export function creatorA11y(reel, { lang, now }) {
  const { handle, name } = creatorLabel(reel)
  const who = handle ? isolateHandle(handle) : isolateAuto(name || reelText('deletedAccount', lang))
  const parts = [reelText('reelBy', lang, { handle: who })]
  if (reel?._author?.verified) parts.push(reelText('verifiedAccount', lang))
  const at = publishedAtOf(reel)
  if (at && !reel?.ownerStatus?.state?.match?.(/PROCESSING|UNDER_REVIEW|SCHEDULED/)) parts.push(reelText('publishedAgo', lang, { ago: spokenAge(at, { now, lang }) }))
  return parts.join(', ')
}

/** Split a translated template around a placeholder token: "Reposted by %%H%%" → ['Reposted by ', null, '']. */
export function splitTemplate(text, token) {
  const at = String(text).indexOf(token)
  if (at < 0) return [String(text)]
  return [text.slice(0, at), null, text.slice(at + token.length)].filter(x => x !== '')
}

/** The follow state to use for a row: the server's (contract) or the legacy social-status answer. */
export function followStateOf(reel, { isSelf, legacyFollowing } = {}) {
  if (isSelf) return 'SELF'
  if (reel?.followState) return reel.followState
  if (legacyFollowing === true || reel?.viewerFollows) return 'FOLLOWING'
  return 'NONE'
}

/** What the rail may offer for this reel (contract `permissions`; everything allowed on an older backend). */
export function reelPermissions(reel) {
  const p = reel?.permissions || {}
  return {
    comments: p.comments !== false,
    share: p.share !== false,
    repost: p.repost !== false,
    download: p.download === true,
    remix: p.remix === true,
  }
}

/** Whether the like NUMBER may be shown (the creator always sees theirs). */
export const likesVisible = (reel, isSelf) => isSelf || reel?.countsVisible?.likes !== false

/** The public link of a reel: {origin}/reels/{id} (spec §7.2). */
export function reelLink(id) {
  const origin = typeof window !== 'undefined' && window.location ? window.location.origin : ''
  return `${origin}/reels/${id}`
}

/* A reel link inside free text (a chat message): {origin}/reels/{uuid} or the share page's /r/reel/{uuid}. */
const REEL_LINK_RE = /\/(?:reels|r\/reel)\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?![0-9a-f-])/i

/** The reel id of the first reel link in `text`, or null. */
export function reelIdFromText(text) {
  const m = REEL_LINK_RE.exec(String(text || ''))
  return m ? m[1].toLowerCase() : null
}
