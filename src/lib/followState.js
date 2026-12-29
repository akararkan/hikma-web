/* =========================================================
   Follow state — one viewer → one person (backend docs/privacy/PRIVATE_ACCOUNTS.md §1.1).

     NONE | FOLLOWING | REQUESTED | FOLLOWS_YOU | MUTUAL | SELF

   Pure: maps the server's SocialStatus / SocialAction answers to a state, and a state to what the follow button
   shows and does. An older server sends only `isFollowing`; the mapping falls back to that, so every surface keeps
   working before private accounts are deployed.
   ========================================================= */

export const FOLLOW_STATES = Object.freeze(['NONE', 'FOLLOWING', 'REQUESTED', 'FOLLOWS_YOU', 'MUTUAL', 'SELF'])
const VALID = new Set(FOLLOW_STATES)

/** State from a SocialStatusResponse (GET /users/{id}/social-status or an action's `updatedStatus`). */
export function stateFromStatus(s) {
  if (!s || typeof s !== 'object') return null
  if (VALID.has(s.followState)) return s.followState
  if (s.isRequested) return 'REQUESTED'
  const following = !!s.isFollowing
  const followedBy = !!(s.isFollowedBy ?? s.followsYou ?? s.isFollower)
  if (following && followedBy) return 'MUTUAL'
  if (following) return 'FOLLOWING'
  if (followedBy) return 'FOLLOWS_YOU'
  return 'NONE'
}

/** State after a follow / unfollow / cancel answer (SocialActionResponse). `prev` covers a body-less 204. */
export function stateAfterAction(res, prev, intent) {
  const us = res?.updatedStatus
  const fromStatus = stateFromStatus(us)
  const action = String(res?.action || '').toUpperCase()
  if (action === 'REQUESTED') return 'REQUESTED'
  if (fromStatus && (us?.followState || action)) return fromStatus
  if (action === 'FOLLOWED') return prev === 'FOLLOWS_YOU' ? 'MUTUAL' : 'FOLLOWING'
  if (action === 'UNFOLLOWED' || action === 'REQUEST_CANCELLED') return prev === 'MUTUAL' ? 'FOLLOWS_YOU' : 'NONE'
  // No body: trust the intent.
  if (intent === 'follow') return prev === 'FOLLOWS_YOU' ? 'MUTUAL' : 'FOLLOWING'
  if (intent === 'unfollow' || intent === 'cancel') return prev === 'MUTUAL' ? 'FOLLOWS_YOU' : 'NONE'
  return prev
}

/** The optimistic state while a follow request is in flight (we cannot know yet whether the account is private). */
export function optimisticFollow(prev, { knownPrivate = false } = {}) {
  if (knownPrivate) return 'REQUESTED'
  return prev === 'FOLLOWS_YOU' ? 'MUTUAL' : 'FOLLOWING'
}

export const isFollowingState = (st) => st === 'FOLLOWING' || st === 'MUTUAL'

/**
 * What the button shows and what a click does:
 *   { label: 'follow'|'followBack'|'requested'|'following'|'friends'|null, action: 'follow'|'cancel'|'unfollow'|null, tone }
 */
export function followButton(state) {
  switch (state) {
    case 'SELF': return { label: null, action: null, tone: null }
    case 'REQUESTED': return { label: 'requested', action: 'cancel', tone: 'secondary' }
    case 'FOLLOWING': return { label: 'following', action: 'unfollow', tone: 'secondary' }
    case 'MUTUAL': return { label: 'friends', action: 'unfollow', tone: 'secondary' }
    case 'FOLLOWS_YOU': return { label: 'followBack', action: 'follow', tone: 'primary' }
    default: return { label: 'follow', action: 'follow', tone: 'primary' }
  }
}

export const FOLLOW_LABELS = { follow: 'Follow', followBack: 'Follow back', requested: 'Requested', following: 'Following', friends: 'Friends' }

/** Should the profile show the locked "This account is private" view? */
export function profileLocked({ accountPrivate, canViewContent, isSelf } = {}) {
  if (isSelf) return false
  if (canViewContent === false) return true
  return !!accountPrivate && canViewContent !== true
}

/** Split ids into ≤100-id batches for GET /users/follow-states. */
export function batches(ids, size = 100) {
  const uniq = [...new Set((ids || []).filter(Boolean).map(String))]
  const out = []
  for (let i = 0; i < uniq.length; i += size) out.push(uniq.slice(i, i + size))
  return out
}
