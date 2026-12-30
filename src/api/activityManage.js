/* =========================================================
   Your activity, manage side — /api/v1/users/me/activity/manage (docs/activity-manage, PHASE0_REPORT 6.1).
   Three lists (posts, comments, likes) with a cursor, one summary, and the bulk actions. The caller is the token's user: there is
   no user id anywhere in these calls, and none is ever sent.

     GET  /summary                       { counts: { posts, comments, likes }, countCap, serverTime }
     GET  /posts | /comments | /likes    ?type &sort(desc|asc) &from &to (ISO instants, from inclusive, to exclusive) &cursor &limit(<=30)
                                         { items, nextCursor|null, serverTime }
     POST /posts/delete    { ids }                      -> { done, skipped, doneIds, restorableIds }
     POST /posts/restore   { ids }                      -> { done, skipped, doneIds }
     POST /comments/delete { ids }                      -> { done, skipped, doneIds }
     POST /likes/remove    { items: [{ id, kind, likedAt? }] } -> { done, skipped, doneItems: [{ id, kind, likedAt }] }
     POST /likes/restore   { items: [{ id, kind, likedAt }] }  -> { done, skipped }

   Bulk calls take 1 to 100 ids; the answer carries counts and the ids the caller sent, never any text. A per-id failure is
   `skipped`, not an error. Nothing in this file logs a caption, a comment or an id list.
   ========================================================= */
import { http } from './http.js'

const BASE = '/api/v1/users/me/activity/manage'

export const MANAGE_TABS = ['posts', 'comments', 'likes']
/** Most ids the server takes in one bulk request (BRIEF D3). */
export const MAX_BULK = 100
/** Page size: the server's maximum and its default. */
export const PAGE_SIZE = 30

/** 400 INVALID_CURSOR: the cursor belongs to another filter or sort, or was altered. The list starts again. */
export const isInvalidCursor = (e) => String(e?.code || '').toUpperCase() === 'INVALID_CURSOR'

const str = (v) => (typeof v === 'string' ? v : '')
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const idOf = (v) => (v == null || v === '' ? '' : String(v))

/* ---------- adapters (wire -> view). Pure, and defensive: a missing field is a blank, never a crash. ---------- */

export function summaryFrom(w) {
  const c = w?.counts || {}
  const n = (v) => Math.max(0, Math.floor(num(v) ?? 0))
  return { posts: n(c.posts), comments: n(c.comments), likes: n(c.likes), cap: Math.max(1, Math.floor(num(w?.countCap) ?? 10000)) }
}

function personFrom(a) {
  if (!a || typeof a !== 'object') return null
  const name = str(a.name) || str(a.fullName) || str(a.username)
  return { id: idOf(a.id), name, username: str(a.username), verified: !!a.verified, avatarUrl: str(a.avatarUrl) || null }
}

function contentFrom(c) {
  if (!c || typeof c !== 'object') return null
  return {
    id: idOf(c.id), kind: str(c.kind) || 'post', caption: str(c.caption), thumbUrl: str(c.thumbUrl) || null,
    aspect: num(c.aspect), durationMs: num(c.durationMs), mediaCount: Math.max(0, Math.floor(num(c.mediaCount) ?? 0)),
    expiresAt: str(c.expiresAt) || null, author: personFrom(c.author),
  }
}

/** The row the lists key on. Post and comment ids live in different id spaces, so a likes row is `post:<id>` or `comment:<id>`. */
export function rowKey(tab, kind, id) {
  if (tab === 'likes') return `${kind === 'comment' ? 'comment' : 'post'}:${id}`
  return String(id)
}

/** One wire row -> the view row every component reads. */
export function manageItemFrom(w) {
  if (!w || typeof w !== 'object' || w.id == null) return null
  const tab = MANAGE_TABS.includes(w.tab) ? w.tab : null
  if (!tab) return null
  const id = idOf(w.id)
  const kind = str(w.kind) || (tab === 'comments' ? 'comment' : 'post')
  const at = str(w.at)
  const atMs = Date.parse(at)
  const content = contentFrom(w.content)
  const cm = w.comment && typeof w.comment === 'object' ? { id: idOf(w.comment.id), text: str(w.comment.text), postId: idOf(w.comment.postId), parentId: idOf(w.comment.parentId) || null } : null
  const available = w.available !== false
  return {
    key: rowKey(tab, kind, id), id, tab, kind, at, atMs: Number.isFinite(atMs) ? atMs : 0, available,
    audience: str(w.audience) || null,                       // public | followers | only_me (posts tab)
    reviewState: str(w.reviewState) || null,                 // null | under_review | removed
    editedAt: str(w.editedAt) || null,
    canEdit: w.canEdit === true, canChangeAudience: w.canChangeAudience === true,
    canDelete: w.canDelete !== false,                         // false for a post held or removed by moderators (the server skips it)
    content, comment: cm,
    text: cm?.text || '',
    postId: cm?.postId || (tab === 'posts' ? id : content?.id || ''),
  }
}

export function pageFrom(w) {
  const rows = Array.isArray(w?.items) ? w.items : []
  return { items: rows.map(manageItemFrom).filter(Boolean), nextCursor: w?.nextCursor ? String(w.nextCursor) : null }
}

const idList = (a) => (Array.isArray(a) ? a.map(String) : [])
export function bulkFrom(w) {
  return {
    done: Math.max(0, Math.floor(num(w?.done) ?? 0)),
    skipped: Math.max(0, Math.floor(num(w?.skipped) ?? 0)),
    doneIds: idList(w?.doneIds),
    restorableIds: idList(w?.restorableIds),
    doneItems: (Array.isArray(w?.doneItems) ? w.doneItems : []).filter(x => x && x.id != null).map(x => ({ id: String(x.id), kind: str(x.kind) || 'post', likedAt: str(x.likedAt) })),
  }
}

/** Request bodies (pure, so a test can read them). Only ids the caller picked go out. */
export const idsBody = (ids) => ({ ids: idList(ids) })
export const likesBody = (items, { withTime = true } = {}) => ({
  items: (items || []).map(i => ({ id: String(i.id), kind: i.kind, ...(withTime && i.likedAt ? { likedAt: i.likedAt } : {}) })),
})

/* ---------- the calls ---------- */

export const activityManage = {
  async summary() { return summaryFrom(await http.get(`${BASE}/summary`)) },

  /** One page of one tab. `q` = { type, sort, from, to } as built by lib/activityManage/filters.js (blank values are left off the wire). */
  async list(tab, { type, sort, from, to, cursor, limit = PAGE_SIZE } = {}) {
    if (!MANAGE_TABS.includes(tab)) throw new Error('unknown tab')
    return pageFrom(await http.get(`${BASE}/${tab}`, { type, sort, from, to, cursor, limit: Math.min(PAGE_SIZE, limit) }))
  },

  async deletePosts(ids)     { return bulkFrom(await http.post(`${BASE}/posts/delete`, idsBody(ids))) },
  async restorePosts(ids)    { return bulkFrom(await http.post(`${BASE}/posts/restore`, idsBody(ids))) },
  async deleteComments(ids, opts) { return bulkFrom(await http.post(`${BASE}/comments/delete`, idsBody(ids), opts)) },
  async removeLikes(items)   { return bulkFrom(await http.post(`${BASE}/likes/remove`, likesBody(items))) },
  /** Undo of an unlike: the original times come back (the `doneItems` the remove answered with). */
  async restoreLikes(items)  { return bulkFrom(await http.post(`${BASE}/likes/restore`, likesBody(items))) },
}
