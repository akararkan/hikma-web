/* =========================================================
   Group chat v2 — client for the group endpoints
   (backend docs/chat/CHAT_GROUPS.md §4). Every route is under /api/v1 and authenticated.
   The server enforces every permission; the UI greys controls from `myPermissions`.
   ========================================================= */
import { http } from './http.js'
import { msgFrom, participantFrom } from './chat.js'
import { permsOf, catalogLang } from '../lib/chatGroups.js'

const C = (id) => `/api/v1/conversations/${id}`

/* Catalogs are per-language and rarely change: fetch once per language per page load. */
const catalogs = new Map()

export const chatGroups = {
  /* ---------- settings + what I may do ---------- */
  /** → { settings, perms (normalised), raw } */
  async settings(id) {
    const raw = await http.get(`${C(id)}/group/settings`)
    return { settings: raw?.settings || {}, perms: permsOf(raw), raw }
  },
  /** PATCH-merge: send only what changes. → the same document as `settings()`. */
  async updateSettings(id, patch) {
    const raw = await http.patch(`${C(id)}/group/settings`, patch)
    return { settings: raw?.settings || {}, perms: permsOf(raw), raw }
  },

  /* ---------- people ---------- */
  /** → { added:[id], invited:[id], confirmationSent:[id], alreadyMembers, notAdded (a COUNT, never a name), groupFull } */
  addMembers(id, userIds) { return http.post(`${C(id)}/members`, { userIds }) },
  /** Remove, optionally ban. 204. */
  removeMember(id, userId, { ban = false, reason } = {}) {
    return http.del(`${C(id)}/members/${userId}`, { query: { ban: ban ? 'true' : undefined, reason: reason || undefined } })
  },
  /** Quiet leave: only admins are told. The owner may name a successor, else it is automatic. */
  leave(id, { quiet = false, successorId } = {}) {
    return http.post(`${C(id)}/leave`, {}, { query: { quiet: quiet ? 'true' : undefined, successorId: successorId || undefined } })
  },
  /** Owner → admins → members; the query is matched on the folded form (Sorani/Arabic keyboard variants alike). */
  async searchMembers(id, q, { lang = 'en', limit = 30, offset = 0 } = {}) {
    return (await http.get(`${C(id)}/members/search`, { q, lang: catalogLang(lang), limit, offset })) || []
  },
  async bans(id)             { return (await http.get(`${C(id)}/group/bans`)) || [] },
  unban(id, userId)          { return http.del(`${C(id)}/group/bans/${userId}`) },

  /* ---------- joining ---------- */
  /** Public preview of an invite: { conversationId, title, description, avatarKey, memberCount, requiresApproval, full }. */
  invitePreview(token)       { return http.get('/api/v1/group-invites/preview', { token }) },
  /** → { status: 'JOINED', conversation } | { status: 'REQUESTED', conversation: null } */
  join(token)                { return http.post('/api/v1/conversations/join', { token }) },
  /** Rotate (revokes the others) — admins. */
  rotateInvite(id, { expiresInHours, maxUses, requiresApproval } = {}) {
    return http.post(`${C(id)}/invite-link`, {
      expiresInHours: expiresInHours || undefined, maxUses: maxUses || undefined, requiresApproval: !!requiresApproval,
    })
  },
  /** An additional link — admins, or members when whoCanShareInvite = ALL_MEMBERS. */
  createInvite(id, { expiresInHours, maxUses, requiresApproval } = {}) {
    return http.post(`${C(id)}/invite-links`, {
      expiresInHours: expiresInHours || undefined, maxUses: maxUses || undefined, requiresApproval: !!requiresApproval,
    })
  },
  revokeInvite(id)           { return http.del(`${C(id)}/invite-link`) },
  async joinRequests(id)     { return (await http.get(`${C(id)}/join-requests`)) || [] },
  approveRequest(id, userId) { return http.post(`${C(id)}/join-requests/${userId}/approve`, {}) },
  declineRequest(id, userId) { return http.post(`${C(id)}/join-requests/${userId}/decline`, {}) },
  withdrawRequest(id)        { return http.del(`${C(id)}/join-requests/me`) },
  /** My pending invitations: [{ conversationId, groupTitle, inviterId, inviterUsername, kind: 'INVITE'|'REJOIN', expiresAt }] */
  async invitations()        { return (await http.get('/api/v1/group-invitations')) || [] },
  acceptInvitation(cid)      { return http.post(`/api/v1/group-invitations/${cid}/accept`, {}) },
  declineInvitation(cid)     { return http.post(`/api/v1/group-invitations/${cid}/decline`, {}) },

  /* ---------- messages ---------- */
  /** expiryHours: 0/absent = until unpinned; 24, 168 or 720. 400 PIN_LIMIT at three. */
  pin(id, messageId, expiryHours) {
    return http.post(`${C(id)}/messages/${messageId}/pin`, {}, { query: { expiryHours: expiryHours || undefined } })
  },
  /** → [{ conversationId, ok, message, errorCode, error }] — one refusal never stops the others. */
  async forwardMany(messageId, targetConversationIds, clientNonce) {
    const rows = await http.post(`/api/v1/messages/${messageId}/forward-many`, { targetConversationIds, clientNonce })
    return (rows || []).map(r => ({ ...r, message: r?.message ? msgFrom(r.message) : null }))
  },
  /** Sender only: { audience, seenCount, deliveredCount, listAvailable, seenBy:[…], forwardCount, forwardedMany }. */
  async messageInfo(messageId) {
    const r = await http.get(`/api/v1/messages/${messageId}/info`)
    return { ...r, seenBy: (r?.seenBy || []).map(participantFrom).filter(Boolean) }
  },
  /** Named polls only → { '0': [{ userId, username, fullName }], … }; 403 ANONYMOUS_POLL otherwise. */
  pollVoters(messageId)      { return http.get(`/api/v1/messages/${messageId}/poll/voters`) },

  /* ---------- reading ---------- */
  /** tab: media | voice | files | links | locations. → { items, nextCursor, hasMore } (keep paging while hasMore). */
  async gallery(id, tab, { cursor, limit = 30 } = {}) {
    const r = await http.get(`${C(id)}/gallery`, { tab, cursor: cursor || undefined, limit })
    return { items: (r?.items || []).map(msgFrom).filter(Boolean), nextCursor: r?.nextCursor ?? null, hasMore: !!r?.hasMore }
  },
  /** → { unread, mentions, firstMentionMessageId, lastReadMessageId } */
  counters(id)               { return http.get(`${C(id)}/counters`) },
  /** mute: '8h' | '1w' | 'always' | 'off'; mentions still ring through a mute. */
  setNotificationPrefs(id, { mute, mentionsOnly }) {
    return http.put(`${C(id)}/notification-preferences`, { mute, mentionsOnly: !!mentionsOnly })
  },
  /** Admins; last 90 days; never message content. */
  async audit(id, { beforeId, limit = 50 } = {}) {
    return (await http.get(`${C(id)}/group/audit`, { beforeId: beforeId || undefined, limit })) || []
  },

  /* ---------- reporting ---------- */
  /** includeContext: ask the reporter's consent first and show what is shared (3 messages each side). */
  reportMessage(messageId, { reason, details, includeContext = false }) {
    return http.post(`/api/v1/chat/messages/${messageId}/report`, { reason, details: details || undefined, includeContext: !!includeContext })
  },
  reportGroup(id, { reason, details }) {
    return http.post(`/api/v1/chat/conversations/${id}/report`, { reason, details: details || undefined })
  },
  reportMember(id, userId, { reason, details }) {
    return http.post(`/api/v1/chat/conversations/${id}/members/${userId}/report`, { reason, details: details || undefined })
  },

  /* ---------- system-message catalog ---------- */
  /** { strings: { key: template } } for a language; cached. Plural templates are `key.one` / `key.other` / … */
  async catalog(lang = 'en') {
    const l = catalogLang(lang)
    if (!catalogs.has(l)) {
      catalogs.set(l, http.get('/api/v1/chat/i18n/groups', { lang: l })
        .then(r => r?.strings || r || {})
        .catch(() => { catalogs.delete(l); return {} }))
    }
    return catalogs.get(l)
  },
}

export default chatGroups
