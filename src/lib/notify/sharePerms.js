/* =========================================================
   Share permission matrix (spec §10.1) — what the share sheet may OFFER for an item.
   The SERVER decides (`GET /share/options`); this is the offline / older-server fallback and the test oracle, so the two can
   never disagree silently. Rules: only approved content can be shared · friends-only → in-app to people who can see it, no
   link · pending/rejected → nothing · the owner can switch sharing off per post · someone else's story only if its owner allows.
   ========================================================= */

/** @typedef {'POST'|'REEL'|'STORY'|'PROFILE'|'TAG'|'MESSAGE'} ShareType */
export const NONE = Object.freeze({ send: false, story: false, copy: false, system: false, qr: false, save: false, reason: null })

/**
 * @param {{type:ShareType, visibility?:'PUBLIC'|'FRIENDS'|'PRIVATE', approved?:boolean, allowShare?:boolean, allowReshare?:boolean,
 *          allowSave?:boolean, mine?:boolean, storyAllowsShare?:boolean}} item
 */
export function shareOptions(item) {
  const { type, visibility = 'PUBLIC', approved = true, allowShare = true, allowReshare = true, allowSave = false, mine = false, storyAllowsShare = false } = item || {}
  if (!approved) return { ...NONE, reason: 'pending' }                          // pending or rejected: nothing, ever
  if (type === 'MESSAGE') return { ...NONE, reason: 'forward' }                  // messages are FORWARDED (select mode), not shared
  if (type === 'STORY') {
    if (mine || storyAllowsShare) return { ...NONE, send: true }                // chats only: no link, no story reshare, no QR
    return { ...NONE, reason: 'not_allowed' }
  }
  if (type === 'PROFILE' || type === 'TAG') {
    return { ...NONE, send: true, copy: true, system: true, qr: type === 'PROFILE', save: false }
  }
  // POST / REEL
  if (!allowShare) return { ...NONE, reason: 'not_allowed' }
  if (visibility === 'PRIVATE') return { ...NONE, reason: 'not_allowed' }
  if (visibility === 'FRIENDS') return { ...NONE, send: true, reason: 'friends_only' }
  return { send: true, story: !!allowReshare, copy: true, system: true, qr: true, save: !!allowSave, reason: null }
}

/** Recipient cap per share (owner decision 16) and the "Sent to 2 of 3" summary. */
export const MAX_RECIPIENTS = 10
export function sentSummary(results) {
  const list = results || []
  const sent = list.filter(r => r && (r.status === 'SENT' || r.status === 'REQUEST' || r.status === 'REQUESTED' || r.ok === true)).length
  return { sent, total: list.length, failed: list.filter(r => !(r && (r.status === 'SENT' || r.status === 'REQUEST' || r.status === 'REQUESTED' || r.ok === true))) }
}
