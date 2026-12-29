/* =========================================================
   Mock: the story playback contract (backend docs/stories/STORY_PLAYBACK.md)
   ---------------------------------------------------------
   Built ON TOP of the existing `GET /stories/by-author/{id}` handler (reels.js owns the story entity), so both wire shapes
   describe the same frames:

     GET  /stories/tray                 → self first, then UNSEEN authors (newest first), then SEEN
     GET  /stories/users/{authorId}     → items + firstUnseenIndex + nextAuthorId / prevAuthorId
     POST /stories/seen                 → idempotent batch; the tray ring reflects it at once
     PUT/DELETE /stories/{id}/reaction  → one reaction per viewer
     POST /stories/{id}/reply           → 201 { conversationId, messageId }

   Seen state is per demo session (db._storySeen), exactly like a server that kept it per viewer.
   ========================================================= */
import { routes as reelRoutes } from './reels.js'

const NO_CONTENT = null
const byAuthor = reelRoutes.find(r => r.m === 'GET' && r.p.test('/api/v1/stories/by-author/x'))

const meOf = (db) => db?.me?.id || db?.currentUser?.id || db?.session?.user?.id || db?.auth?.me?.id || 'u-amina'
const seenSet = (db) => (db._storySeen ||= new Set())
const reactions = (db) => (db._storyReactions ||= new Map())

function framesOf(db, authorId) {
  try { return byAuthor.fn(db, { params: [authorId] }) || [] } catch { return [] }
}

/** The authors that have a live story, from the people index the fixture keeps. */
function authorsWithStories(db) {
  const out = []
  for (const p of db.storyTray || []) {
    const id = p.authorId
    const frames = framesOf(db, id)
    if (frames.length) out.push({ p, id, frames })
  }
  return out
}

const ms = (iso) => new Date(iso).getTime()

function trayItem(db, entry, self = false) {
  const { p, id, frames } = entry
  const seen = seenSet(db)
  const unseen = frames.filter(f => !seen.has(String(f.storyId)))
  const newest = frames.reduce((m, f) => Math.max(m, ms(f.createdAt)), 0)
  return {
    self, authorId: id, handle: p.username, displayName: p.fullName?.en || p.username, avatarUrl: p.profileImage || null, verified: !!p.verified,
    hasStories: frames.length > 0, total: frames.length, unseenCount: unseen.length, hasUnseen: unseen.length > 0,
    latestAt: newest ? new Date(newest).toISOString() : null, firstUnseenStoryId: unseen[0]?.storyId || null,
    closeFriends: frames.some(f => f.visibility === 'CLOSE_FRIENDS'), ringState: self ? 'SELF' : unseen.length ? 'UNSEEN' : 'SEEN', liveProgress: null,
  }
}

function orderedTray(db) {
  const me = meOf(db)
  const all = authorsWithStories(db)
  const mine = all.find(e => String(e.id) === String(me))
  const others = all.filter(e => String(e.id) !== String(me)).map(e => trayItem(db, e))
  others.sort((a, b) => (a.hasUnseen === b.hasUnseen ? ms(b.latestAt) - ms(a.latestAt) : a.hasUnseen ? -1 : 1))
  return { me, mine, others }
}

function contractItem(db, authorId, f) {
  const clip = /\.(mp4|webm|mov)(\?|$)/i.test(f.mediaUrl || '') || f.storyType === 'VIDEO'
  const type = f.mediaUrl ? (clip ? 'VIDEO' : 'IMAGE') : 'TEXT'
  const seen = seenSet(db).has(String(f.storyId))
  return {
    id: f.storyId, authorId, type, storyType: f.storyType,
    media: f.mediaUrl ? { url: f.mediaUrl, hlsUrl: null, posterUrl: f.thumbnailUrl || null, variants: null, width: 1080, height: 1920, aspectRatio: 0.5625, processing: false } : null,
    durationMs: type === 'VIDEO' ? 12000 : 5000,
    createdAt: f.createdAt, expiresAt: f.expiresAt, seen, viewerReaction: reactions(db).get(String(f.storyId)) || null,
    text: f.textContent || null, visibility: f.visibility || 'PUBLIC', closeFriendsOnly: f.visibility === 'CLOSE_FRIENDS',
    replyPolicy: 'EVERYONE', canReply: true, allowSave: true, moderation: f.moderationStatus ? 'UNDER_REVIEW' : 'APPROVED',
    counts: String(authorId) === String(meOf(db)) ? { views: 3, reactions: 1, replies: 0 } : null,
  }
}

export const routes = [
  {
    m: 'GET', p: /^\/api\/v1\/stories\/tray$/,
    fn: (db) => {
      const { me, mine, others } = orderedTray(db)
      const self = mine
        ? trayItem(db, mine, true)
        : { self: true, authorId: me, handle: 'me', displayName: 'You', avatarUrl: null, verified: false, hasStories: false, total: 0, unseenCount: 0, hasUnseen: false, latestAt: null, firstUnseenStoryId: null, closeFriends: false, ringState: 'SELF', liveProgress: null }
      return { generatedAt: new Date().toISOString(), items: [self, ...others] }
    },
  },
  {
    m: 'GET', p: /^\/api\/v1\/stories\/users\/([^/]+)$/,
    fn: (db, { params }) => {
      const id = params[0]
      const entry = (db.storyTray || []).find(x => String(x.authorId) === String(id))
      const frames = framesOf(db, id).sort((a, b) => ms(a.createdAt) - ms(b.createdAt))
      const items = frames.map(f => contractItem(db, id, f))
      const first = items.findIndex(i => !i.seen)
      const { others } = orderedTray(db)
      const order = others.map(o => o.authorId)
      const at = order.findIndex(x => String(x) === String(id))
      return {
        generatedAt: new Date().toISOString(),
        author: { authorId: id, handle: entry?.username || 'member', displayName: entry?.fullName?.en || 'Member', avatarUrl: entry?.profileImage || null, verified: !!entry?.verified, followState: 'FOLLOWING' },
        self: String(id) === String(meOf(db)), items, firstUnseenIndex: first < 0 ? 0 : first,
        nextAuthorId: at >= 0 && at + 1 < order.length ? order[at + 1] : null, prevAuthorId: at > 0 ? order[at - 1] : null,
        hasMoreUnseenAfter: others.slice(at + 1).some(o => o.hasUnseen), preload: { nextItems: [], nextAuthor: [] },
      }
    },
  },
  {
    m: 'POST', p: /^\/api\/v1\/stories\/seen$/,
    fn: (db, { body }) => {
      const ids = Array.isArray(body?.storyIds) ? body.storyIds.map(String) : []
      const seen = seenSet(db)
      let fresh = 0
      for (const id of ids) if (!seen.has(id)) { seen.add(id); fresh++ }
      return { requested: ids.length, newlySeen: fresh, trayChanged: fresh > 0 }
    },
  },
  { m: 'POST', p: /^\/api\/v1\/stories\/users\/([^/]+)\/seen$/, fn: (db, { params }) => { const s = seenSet(db); const f = framesOf(db, params[0]); f.forEach(x => s.add(String(x.storyId))); return { requested: f.length, newlySeen: f.length, trayChanged: true } } },
  { m: 'PUT', p: /^\/api\/v1\/stories\/([^/]+)\/reaction$/, fn: (db, { params, body }) => { reactions(db).set(String(params[0]), body?.reaction || 'HEART'); return { storyId: params[0], reaction: body?.reaction || 'HEART', counts: { [body?.reaction || 'HEART']: 1 } } } },
  { m: 'DELETE', p: /^\/api\/v1\/stories\/([^/]+)\/reaction$/, fn: (db, { params }) => { reactions(db).delete(String(params[0])); return NO_CONTENT } },
  { m: 'POST', p: /^\/api\/v1\/stories\/([^/]+)\/reply$/, fn: () => ({ conversationId: 'mock-conv-1', messageId: Date.now() }) },
  { m: 'PUT', p: /^\/api\/v1\/stories\/mute\/([^/]+)$/, fn: () => NO_CONTENT },
]
