/* =========================================================
   Mock handlers — YOUR ACTIVITY, MANAGE SIDE (/api/v1/users/me/activity/manage, docs/activity-manage PHASE0_REPORT 6.1)
   ---------------------------------------------------------
   Wire shapes exactly as the contract writes them. The fixture is generated once per session (deterministic, so a reload shows
   the same rows): about 45 posts / reels / stories, 70 comments and replies, 90 likes, a few of them unavailable, one held post.
   Writes mutate that store, so a delete, an unlike, an Undo and a restore stick until the page is reloaded. The cursor is an
   offset into the filtered list. Mock mode only: it never runs against a real server.
   ========================================================= */
import { mockError, seeded } from '../util.js'

const BASE = '/api/v1/users/me/activity/manage'
const DAY = 86400000
const pick = (a, n) => a[Math.floor(n * a.length) % a.length]
const NAMES = ['Aso Karim', 'Dilan Omar', 'Rojin Salar', 'Hawre Jalal', 'Shilan Ahmed']
const WORDS = ['A note on the manuscript tradition', 'Reading the margins again', 'What the catalogue left out', 'A short thought about method', 'Field notes from the archive', 'An unfinished argument', 'Photos from the reading room', 'Why this citation matters']

function build() {
  const now = Date.now()
  const at = (i, step) => new Date(now - (i * step + 3600000)).toISOString()
  const author = (i) => { const n = pick(NAMES, seeded(`a${i}`)); return { id: `u-m${NAMES.indexOf(n)}`, name: n, username: n.toLowerCase().replace(' ', '.'), verified: false, avatarUrl: null } }
  const thumb = (i) => (i % 3 === 0 ? null : `https://picsum.photos/seed/m${i}/160/160`)
  const posts = Array.from({ length: 45 }, (_, i) => {
    const kind = i % 9 === 8 ? 'story' : i % 4 === 3 ? 'reel' : 'post'
    return {
      id: `mp-${i}`, tab: 'posts', kind, at: at(i, DAY * 2.2), available: true, audience: i % 5 === 4 ? 'followers' : 'public',
      reviewState: i === 6 ? 'under_review' : null, editedAt: i % 7 === 0 ? at(i, DAY) : null,
      canEdit: kind !== 'story' && i !== 6, canChangeAudience: kind !== 'story' && i !== 6,
      content: { id: `mp-${i}`, kind, caption: i % 6 === 5 ? null : `${pick(WORDS, seeded(`p${i}`))} ${i + 1}`, thumbUrl: thumb(i), aspect: kind === 'reel' ? 0.5625 : 1, durationMs: kind === 'reel' ? 15000 : null, mediaCount: i % 3 === 0 ? 0 : 1 + (i % 3), expiresAt: kind === 'story' ? new Date(now + 6 * 3600000).toISOString() : null },
    }
  })
  const comments = Array.from({ length: 70 }, (_, i) => {
    const reply = i % 4 === 3
    const gone = i === 9
    const base = { id: `mc-${i}`, tab: 'comments', kind: reply ? 'reply' : 'comment', at: at(i, DAY * 1.7), editedAt: null, reviewState: i === 12 ? 'under_review' : null }
    if (gone) return { ...base, available: false, comment: { id: `mc-${i}`, text: `${pick(WORDS, seeded(`c${i}`))}.` } }
    return {
      ...base, available: true,
      comment: { id: `mc-${i}`, text: `${pick(WORDS, seeded(`c${i}`))}. ${i % 5 === 0 ? 'I would add one more source here, and a date for the copy.' : ''}`.trim(), postId: `mpost-${i % 11}`, parentId: reply ? `mc-${i - 1}` : null },
      content: { id: `mpost-${i % 11}`, kind: i % 8 === 7 ? 'reel' : 'post', caption: `${pick(WORDS, seeded(`q${i}`))}`, thumbUrl: thumb(i + 1), aspect: 1, durationMs: null, author: author(i) },
    }
  })
  const likes = Array.from({ length: 90 }, (_, i) => {
    const kind = i % 5 === 4 ? 'comment' : i % 4 === 3 ? 'reel' : 'post'
    const base = { id: kind === 'comment' ? `lc-${i}` : `lp-${i}`, tab: 'likes', kind, at: at(i, DAY * 1.3) }
    if (i % 29 === 20) return { ...base, kind: kind === 'comment' ? 'comment' : 'post', available: false }
    const content = { id: `lpost-${i}`, kind: kind === 'reel' ? 'reel' : 'post', caption: pick(WORDS, seeded(`l${i}`)), thumbUrl: thumb(i + 2), aspect: 1, durationMs: null, author: author(i + 3) }
    return kind === 'comment'
      ? { ...base, available: true, content, comment: { id: base.id, text: `${pick(WORDS, seeded(`lc${i}`))}.`, postId: content.id } }
      : { ...base, available: true, content: { ...content, id: base.id }, comment: null }
  })
  return { posts, comments, likes, deletedPosts: [], deletedComments: [], removedLikes: [] }
}

const store = (db) => (db.__manage ||= build())
const sorted = (rows, sort) => rows.slice().sort((a, b) => (sort === 'asc' ? Date.parse(a.at) - Date.parse(b.at) : Date.parse(b.at) - Date.parse(a.at)) || (a.id < b.id ? -1 : 1))
const inRange = (r, q) => {
  const t = Date.parse(r.at)
  if (q.from && t < Date.parse(q.from)) return false
  if (q.to && t >= Date.parse(q.to)) return false
  return true
}
const typeOf = (tab, r) => (tab === 'likes' && r.kind === 'reel' ? 'reel' : r.kind)
const TYPES = { posts: ['post', 'reel', 'story'], comments: ['comment', 'reply'], likes: ['post', 'reel', 'comment'] }

function list(tab) {
  return (db, ctx) => {
    const q = ctx.query || {}
    if (q.sort && !['asc', 'desc'].includes(q.sort)) throw mockError(400, 'INVALID_RANGE', 'Bad sort')
    if (q.type && !TYPES[tab].includes(q.type)) throw mockError(400, 'INVALID_RANGE', 'Bad type')
    const rows = sorted(store(db)[tab].filter(r => (!q.type || typeOf(tab, r) === q.type) && inRange(r, q)), q.sort || 'desc')
    const limit = Math.min(30, Math.max(1, Number(q.limit) || 30))
    const start = q.cursor ? Number(q.cursor) : 0
    if (q.cursor && !Number.isInteger(start)) throw mockError(400, 'INVALID_CURSOR', 'Bad cursor')
    const items = rows.slice(start, start + limit)
    return { items, nextCursor: start + limit < rows.length ? String(start + limit) : null, serverTime: new Date().toISOString() }
  }
}

const idsOf = (ctx) => {
  const ids = ctx.body?.ids
  if (!Array.isArray(ids) || !ids.length) throw mockError(400, 'INVALID_ID', 'No ids')
  if (ids.length > 100) throw mockError(400, 'TOO_MANY_IDS', 'Too many ids')
  return [...new Set(ids.map(String))]
}

export const routes = [
  { m: 'GET', p: new RegExp(`^${BASE}/summary$`), fn: (db) => {
    const s = store(db)
    return { counts: { posts: s.posts.length, comments: s.comments.filter(r => r.available).length, likes: s.likes.filter(r => r.available).length }, countCap: 10000, serverTime: new Date().toISOString() }
  } },
  { m: 'GET', p: new RegExp(`^${BASE}/posts$`), fn: list('posts') },
  { m: 'GET', p: new RegExp(`^${BASE}/comments$`), fn: list('comments') },
  { m: 'GET', p: new RegExp(`^${BASE}/likes$`), fn: list('likes') },
  { m: 'POST', p: new RegExp(`^${BASE}/posts/delete$`), fn: (db, ctx) => {
    const s = store(db), ids = idsOf(ctx)
    const hit = s.posts.filter(r => ids.includes(r.id) && r.reviewState !== 'removed')
    s.posts = s.posts.filter(r => !hit.includes(r)); s.deletedPosts.push(...hit)
    return { done: hit.length, skipped: ids.length - hit.length, doneIds: hit.map(r => r.id), restorableIds: hit.filter(r => r.kind !== 'story').map(r => r.id) }
  } },
  { m: 'POST', p: new RegExp(`^${BASE}/posts/restore$`), fn: (db, ctx) => {
    const s = store(db), ids = idsOf(ctx)
    const hit = s.deletedPosts.filter(r => ids.includes(r.id))
    s.deletedPosts = s.deletedPosts.filter(r => !hit.includes(r)); s.posts.push(...hit)
    return { done: hit.length, skipped: ids.length - hit.length, doneIds: hit.map(r => r.id) }
  } },
  { m: 'POST', p: new RegExp(`^${BASE}/comments/delete$`), fn: (db, ctx) => {
    const s = store(db), ids = idsOf(ctx)
    const hit = s.comments.filter(r => ids.includes(r.id))
    s.comments = s.comments.filter(r => !hit.includes(r))
    return { done: hit.length, skipped: ids.length - hit.length, doneIds: hit.map(r => r.id) }
  } },
  { m: 'POST', p: new RegExp(`^${BASE}/likes/remove$`), fn: (db, ctx) => {
    const s = store(db), items = ctx.body?.items
    if (!Array.isArray(items) || !items.length) throw mockError(400, 'INVALID_ID', 'No items')
    if (items.length > 100) throw mockError(400, 'TOO_MANY_IDS', 'Too many ids')
    const hit = s.likes.filter(r => items.some(i => String(i.id) === r.id))
    s.likes = s.likes.filter(r => !hit.includes(r)); s.removedLikes.push(...hit)
    return { done: hit.length, skipped: items.length - hit.length, doneItems: hit.map(r => ({ id: r.id, kind: r.kind === 'comment' ? 'comment' : 'post', likedAt: r.at })) }
  } },
  { m: 'POST', p: new RegExp(`^${BASE}/likes/restore$`), fn: (db, ctx) => {
    const s = store(db), items = ctx.body?.items || []
    const hit = s.removedLikes.filter(r => items.some(i => String(i.id) === r.id && r.available))
    s.removedLikes = s.removedLikes.filter(r => !hit.includes(r))
    for (const r of hit) { const i = items.find(x => String(x.id) === r.id); if (i?.likedAt) r.at = i.likedAt }
    s.likes.push(...hit)
    return { done: hit.length, skipped: items.length - hit.length }
  } },
]
