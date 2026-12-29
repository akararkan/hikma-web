/* =========================================================
   Mock handlers — Notifications v2 · Share · Links (docs/notifications/NOTIFICATIONS_SHARE_CHAT_CONTRACT.md).
   Wire shapes only (the Java DTOs); everything reads and writes the same in-memory fixture as the legacy handlers, so the
   badge, the inbox and the legacy page agree. Distinct paths from platform.js — nothing here shadows a legacy route.
   ========================================================= */
import { mockError, NO_CONTENT } from '../util.js'
import { notifDto, filterNotifs, syncUnread, userById, displayNameOf, avatarOf } from './platform.js'
import { typesForFilter, aggKindOf, aggregateText } from '../../lib/notify/text.js'
import { webRoute } from '../../lib/notify/routes.js'
import { uiLang } from '../../lib/uiLang.js'

const arr = (v) => (Array.isArray(v) ? v : [])
const state = (db) => (db.__nsc ||= {
  seen: new Set(),
  deleted: new Set(),
  settings: null,
  muted: [],
  links: {},            // token → { contentType, contentId }
  byContent: {},        // "TYPE:id" → token
  sends: {},            // idempotencyKey → stored result
})

/* ---------- share cards in the demo thread ---------- */
/** Two SHARE messages in the Karwan thread (one live card, one that is no longer available), added once — the mock's way of showing
 *  brief §21 without a backend. Idempotent. */
export function seedShareCards(db, convId, list) {
  if (convId !== 'c-dm-karwan' || db.__shareCards) return list
  db.__shareCards = true
  const post = arr(db.posts)[0]
  list.push(
    { messageId: '355460000000000108', senderId: 'u-karwan', type: 'SHARE', _ago: 90, body: 'Worth a look', share: {
      contentType: 'POST', contentId: post?.id || 'p-1', available: true, label: 'POST', caption: 'A reading list for the first week of Rajab — short, sourced, and free to share.',
      author: { id: 'u-karwan', username: 'karwan', fullName: 'Karwan Hassan' }, thumbnailUrl: null, width: 1600, height: 900, aspectRatio: 1.7778, route: `/posts/${post?.id || 'p-1'}` } },
    { messageId: '355460000000000109', senderId: 'u-karwan', type: 'SHARE', _ago: 80, body: '', share: { contentType: 'REEL', contentId: 'gone-1', available: false, unavailableReason: 'NOT_VISIBLE' } },
  )
  return list
}

/* ---------- inbox ---------- */
const TYPE_KEY = {
  NEW_MESSAGE: 'chat.message', MESSAGE_MENTION: 'chat.mention', MESSAGE_REQUEST: 'chat.request',
  POST_COMMENTED: 'social.comment', POST_COMMENT_REPLIED: 'social.reply', USER_MENTIONED: 'social.mention', POST_MENTIONED: 'social.mention',
  POST_REACTED: 'social.like', POST_COMMENT_REACTED: 'social.like', ANSWER_REACTED: 'social.like',
  NEW_FOLLOWER: 'social.follow', FOLLOW_REQUEST: 'social.follow_request', FOLLOW_REQUEST_APPROVED: 'social.follow_accepted',
  STORY_REACTED: 'story.reaction', STORY_REPLIED: 'story.reaction', POST_SHARED: 'share.received', SHARE_RECEIVED: 'share.received',
  SYSTEM_MESSAGE: 'content.review', ACCOUNT_WARNING: 'security.login', SYSTEM_ANNOUNCEMENT: 'system.announcement',
}
const FILTER_OF_KEY = (f) => String(f || 'ALL').toLowerCase()

function itemOf(db, n, st) {
  const lang = uiLang()                      // the server renders `text` in the caller's language (X-App-Language); the mock follows the UI language
  const dto = notifDto(db, n)
  const actor = userById(db, n.actorId)
  const last = userById(db, n.lastActorId)
  const list = [actor, last].filter(Boolean).filter((u, i, a) => a.findIndex(x => x.id === u.id) === i).slice(0, 3)
  const names = list.map(u => displayNameOf(u) || u.username)
  const kind = aggKindOf(n.type)
  const count = n.aggregateCount || 1
  const route = dto.deepLink ? dto.deepLink.replace(/^\/questions\//, '/questions/') : null
  const rid = dto.resourceId
  return {
    ...dto,
    typeKey: TYPE_KEY[n.type] || 'other',
    priority: /^NEW_MESSAGE|MESSAGE_MENTION|ACCOUNT_WARNING/.test(n.type) ? 'P0' : (/REACTED/.test(n.type) ? 'P2' : 'P1'),
    text: kind && names.length ? aggregateText(kind, names, count, lang).replace(/[⁦-⁩]/g, '') : (dto.body || dto.title || null),
    actors: list.map(u => ({ id: u.id, username: u.username, fullName: displayNameOf(u) || u.username, profileImage: avatarOf(u) })),
    actorCount: count,
    seen: st.seen.has(n.id) || !!n.isRead,
    seenAt: null,
    route: route && webRoute(route) ? route : null,
    targetType: dto.resourceType === 'Post' ? 'POST' : (dto.resourceType === 'User' ? 'USER' : (dto.resourceType || null)),
    targetId: rid || null,
    thumbnailUrl: null,
    actionable: n.type === 'NEW_FOLLOWER' ? { kind: 'FOLLOW_BACK', targetUserId: n.actorId }
      : (n.type === 'FOLLOW_REQUEST' ? { kind: 'ACCEPT_DECLINE', targetUserId: n.actorId } : null),
  }
}

const counts = (db) => {
  const st = state(db)
  const rows = arr(db.notifications).filter(n => !st.deleted.has(n.id))
  return { unseen: rows.filter(n => !n.isRead && !st.seen.has(n.id)).length, unread: rows.filter(n => !n.isRead).length }
}

/* ---------- settings ---------- */
const CATS = [
  ['MESSAGES', ['chat.message', 'chat.group_message', 'chat.mention', 'chat.request'], true, true, false],
  ['COMMENTS', ['social.comment', 'social.reply'], true, true, false],
  ['MENTIONS', ['social.mention', 'social.tag', 'story.mention'], true, true, false],
  ['LIKES', ['social.like'], false, true, false],
  ['FOLLOWERS', ['social.follow', 'social.follow_request', 'social.follow_accepted'], true, true, false],
  ['STORIES', ['story.reaction'], true, true, false],
  ['SHARES', ['share.received'], true, true, false],
  ['UPLOADS', ['content.published', 'content.review'], true, true, false],
  ['SUGGESTIONS', ['friend.activity', 'system.announcement'], false, false, false],
  ['SECURITY', ['security.login'], true, true, true],
]
function settingsDoc(db) {
  const st = state(db)
  return (st.settings ||= {
    categories: CATS.map(([category, types, push, inbox, locked]) => ({ category, types, push, inbox, locked })),
    prefs: { previewMode: 'WHEN_UNLOCKED', appIconBadge: 'MESSAGES', quietHours: { enabled: false, start: '22:00', end: '07:00', timeZone: 'Asia/Baghdad' }, pausedUntil: null, emailEnabled: false },
  })
}

/* ---------- share ---------- */
const token = () => Array.from({ length: 10 }, () => 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 57)]).join('')
const kindOfPrefix = (t) => (t === 'REEL' ? 'r' : 'p')

export const routes = [
  { m: 'GET', p: /^\/api\/v1\/notifications\/inbox$/, fn: (db, { query }) => {
      const st = state(db)
      const key = FILTER_OF_KEY(query.filter)
      const types = key === 'all' ? null : typesForFilter(key)
      let rows = filterNotifs(db, types ? { type: types } : {}).filter(n => !st.deleted.has(n.id))
      const limit = Math.min(50, Math.max(1, Number(query.limit) || 20))
      const start = Number(query.cursor) || 0
      const slice = rows.slice(start, start + limit)
      return { items: slice.map(n => itemOf(db, n, st)), nextCursor: start + limit < rows.length ? String(start + limit) : null, ...counts(db) }
  } },
  { m: 'GET', p: /^\/api\/v1\/notifications\/unread-count$/, fn: (db) => counts(db) },
  { m: 'POST', p: /^\/api\/v1\/notifications\/seen$/, fn: (db, { body }) => {
      const st = state(db); let updated = 0
      for (const id of arr(body?.ids).slice(0, 200)) if (!st.seen.has(id)) { st.seen.add(id); updated++ }
      return { updated, ...counts(db) }
  } },
  { m: 'POST', p: /^\/api\/v1\/notifications\/read$/, fn: (db, { body }) => {
      const st = state(db); let updated = 0
      for (const id of arr(body?.ids).slice(0, 200)) { const n = arr(db.notifications).find(x => x.id === id); if (n && !n.isRead) { n.isRead = true; updated++ } st.seen.add(id) }
      syncUnread(db)
      return { updated, ...counts(db) }
  } },
  { m: 'POST', p: /^\/api\/v1\/notifications\/read-all$/, fn: (db) => {
      let updated = 0
      for (const n of arr(db.notifications)) if (!n.isRead) { n.isRead = true; updated++ }
      syncUnread(db)
      return { updated, unseen: 0, unread: 0 }
  } },
  { m: 'POST', p: /^\/api\/v1\/notifications\/([^/]+)\/opened$/, fn: (db, { params }) => {
      const n = arr(db.notifications).find(x => x.id === params[0]); if (n) n.isRead = true
      state(db).seen.add(params[0]); syncUnread(db); return NO_CONTENT
  } },

  { m: 'GET', p: /^\/api\/v1\/notification-settings$/, fn: (db) => settingsDoc(db) },
  { m: 'PUT', p: /^\/api\/v1\/notification-settings$/, fn: (db, { body }) => {
      const doc = settingsDoc(db)
      for (const c of arr(body?.categories)) {
        const row = doc.categories.find(x => x.category === c.category)
        if (!row) throw mockError(400, 'NOTIFICATION_SETTINGS_INVALID', 'Unknown category')
        if (row.locked) throw mockError(422, 'NOTIFICATION_CATEGORY_LOCKED', 'This category cannot be turned off')
        if (typeof c.push === 'boolean') row.push = c.push
        if (typeof c.inbox === 'boolean') row.inbox = c.inbox
      }
      if (body?.prefs) {
        const p = body.prefs
        if (p.previewMode && !['ALWAYS', 'WHEN_UNLOCKED', 'NEVER'].includes(p.previewMode)) throw mockError(400, 'NOTIFICATION_SETTINGS_INVALID', 'Bad preview mode')
        if (p.previewMode) doc.prefs.previewMode = p.previewMode
        if (p.appIconBadge) doc.prefs.appIconBadge = p.appIconBadge
        if (p.quietHours) doc.prefs.quietHours = { ...doc.prefs.quietHours, ...p.quietHours }
      }
      return doc
  } },
  { m: 'POST', p: /^\/api\/v1\/notification-settings\/pause$/, fn: (db, { body }) => {
      const hours = { '1H': 1, '8H': 8 }[body?.duration]
      const doc = settingsDoc(db)
      if (hours) doc.prefs.pausedUntil = new Date(Date.now() + hours * 3600e3).toISOString()
      else if (body?.duration === 'TOMORROW') { const d = new Date(); d.setHours(24, 0, 0, 0); doc.prefs.pausedUntil = d.toISOString() }
      else if (body?.duration === 'INDEFINITE') doc.prefs.pausedUntil = '9999-12-31T00:00:00Z'
      else doc.prefs.pausedUntil = null
      return { pausedUntil: doc.prefs.pausedUntil }
  } },
  { m: 'GET', p: /^\/api\/v1\/notification-settings\/muted-actors$/, fn: (db) => state(db).muted },
  { m: 'POST', p: /^\/api\/v1\/notification-settings\/muted-actors$/, fn: (db, { body }) => {
      const st = state(db); const u = userById(db, body?.userId)
      if (!st.muted.some(m => m.userId === body?.userId)) st.muted.push({ userId: body?.userId, username: u?.username || '', fullName: displayNameOf(u) || '', profileImage: avatarOf(u), mutedAt: new Date().toISOString() })
      return NO_CONTENT
  } },
  { m: 'DELETE', p: /^\/api\/v1\/notification-settings\/muted-actors\/([^/]+)$/, fn: (db, { params }) => { const st = state(db); st.muted = st.muted.filter(m => m.userId !== params[0]); return NO_CONTENT } },

  { m: 'GET', p: /^\/api\/v1\/share\/options$/, fn: (db, { query }) => {
      const t = query.type
      const ok = t !== 'STORY'
      return {
        shareable: true, unavailableReason: null,
        allowed: { sendInApp: true, addToStory: t === 'POST' || t === 'REEL', copyLink: ok, systemShare: ok, qr: t === 'POST' || t === 'REEL' || t === 'PROFILE', save: false },
        reasons: t === 'STORY' ? { copyLink: 'OWN_STORY' } : {}, maxRecipients: 10,
      }
  } },
  { m: 'GET', p: /^\/api\/v1\/share\/suggestions$/, fn: (db, { query }) => {
      const q = String(query.q || '').toLowerCase()
      const people = arr(db.users).filter(u => u.id !== db.me?.id).map(u => ({ id: u.id, username: u.username, fullName: displayNameOf(u) || u.username, profileImage: avatarOf(u), kind: 'RECENT', canReceive: true }))
        .filter(p => !q || p.fullName.toLowerCase().includes(q) || p.username.toLowerCase().includes(q))
      const groups = arr(db.conversations).filter(c => c.isGroup || c.type === 'GROUP').map(c => ({ conversationId: c.id, title: c.title || c.name || 'Group', avatar: null, memberCount: arr(c.members).length || 3, kind: 'RECENT' }))
        .filter(g => !q || g.title.toLowerCase().includes(q))
      return { people: people.slice(0, 24), groups: groups.slice(0, 6) }
  } },
  { m: 'POST', p: /^\/api\/v1\/share\/send$/, fn: (db, { body }) => {
      const st = state(db)
      if (!body?.idempotencyKey) throw mockError(400, 'SHARE_IDEMPOTENCY_KEY_REQUIRED', 'idempotencyKey required')
      if (st.sends[body.idempotencyKey]) return { ...st.sends[body.idempotencyKey], replayed: true }
      const rec = arr(body.recipients)
      if (!rec.length) throw mockError(400, 'SHARE_NO_RECIPIENTS', 'No recipients')
      if (rec.length > 10) throw mockError(400, 'SHARE_TOO_MANY_RECIPIENTS', 'Too many recipients')
      const results = rec.map((r, i) => ({ type: r.type, id: r.id, status: /blocked/i.test(String(r.id)) ? 'BLOCKED' : (i === 1 && rec.length > 2 ? 'REQUEST' : 'SENT') }))
      const out = { shareId: `s-${Date.now()}`, replayed: false, sent: results.filter(r => r.status === 'SENT' || r.status === 'REQUEST').length, total: results.length, results }
      st.sends[body.idempotencyKey] = out
      return out
  } },
  { m: 'POST', p: /^\/api\/v1\/share\/link$/, fn: (db, { body }) => {
      const st = state(db); const k = `${body?.contentType}:${body?.contentId}`
      let t = st.byContent[k]; const created = !t
      if (!t) { t = token(); st.byContent[k] = t; st.links[t] = { contentType: body.contentType, contentId: body.contentId } }
      return { token: t, url: `${globalThis.location?.origin || 'https://nibras.example'}/${kindOfPrefix(body?.contentType)}/${t}`, created }
  } },
  { m: 'GET', p: /^\/api\/v1\/links\/([^/]+)$/, fn: (db, { params }) => {
      const l = state(db).links[params[0]]
      if (!l) throw mockError(404, 'LINK_NOT_FOUND', 'Not found')
      return { available: true, contentType: l.contentType, contentId: l.contentId, appRoute: l.contentType === 'REEL' ? `/reels/${l.contentId}` : `/posts/${l.contentId}`, summary: null }
  } },
  { m: 'POST', p: /^\/api\/v1\/share\/events$/, fn: () => NO_CONTENT },
]
