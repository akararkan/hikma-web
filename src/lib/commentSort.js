/* =========================================================
   Comment order — one model for posts, Q&A, research and reels.

   Three orders: Most relevant (default) · Newest · Oldest (owner, 2026-12-29). The control is
   components/nibras/CommentSort.jsx; this file is the part with no React in it:

   · which order a surface starts in (the last one picked there, kept in localStorage);
   · what each surface asks its server for (`sortRequest`) — the server sorts wherever it can;
   · a comparator for a list a server cannot sort (none today: every surface is sorted by its server);
   · keeping the comments the viewer has just written on screen when the list is re-ordered.

   Replies inside a thread are never re-ordered: they stay oldest first.
   ========================================================= */

export const COMMENT_ORDERS = Object.freeze(['relevant', 'newest', 'oldest'])
export const DEFAULT_COMMENT_ORDER = 'relevant'
export const COMMENT_SURFACES = Object.freeze(['posts', 'qna', 'research', 'reels'])
export const COMMENT_ORDER_LABELS = Object.freeze({ relevant: 'Most relevant', newest: 'Newest', oldest: 'Oldest' })

export const commentOrderKey = (surface) => `nb_comment_order_${surface}`

/** Any stored or typed value → one of the three orders. The servers' own names (`top`) are understood too. */
export function normalizeCommentOrder(v) {
  const s = String(v ?? '').trim().toLowerCase()
  if (s === 'top') return 'relevant'
  return COMMENT_ORDERS.includes(s) ? s : DEFAULT_COMMENT_ORDER
}

const store = (given) => {
  if (given) return given
  try { return globalThis.localStorage || null } catch { return null }
}

/** The order this surface opens in: the viewer's last choice there, else Most relevant. */
export function readCommentOrder(surface, storage) {
  try { return normalizeCommentOrder(store(storage)?.getItem(commentOrderKey(surface))) } catch { return DEFAULT_COMMENT_ORDER }
}

export function rememberCommentOrder(surface, order, storage) {
  const v = normalizeCommentOrder(order)
  try { store(storage)?.setItem(commentOrderKey(surface), v) } catch { /* private mode: the choice lasts for this page only */ }
  return v
}

/* What goes on the wire.
     posts     GET /posts/{id}/comments/page?sort=relevant|newest|oldest       (opaque cursor)
     qna       GET /questions/{id}/answers?sort=top|newest|oldest              (page number)
     reels     GET /reels/{id}/comments?sort=top|newest                        (cursor)
               the reel route has no `oldest` (it answers newest for it), so Oldest reads the same
               comments through the post route: a reel is a post, `via: 'posts'`
     research  GET /researches/{id}/comments?sort=relevant|newest|oldest       (page number)
               sorted by the server since 2026-12-29 (relevant = the post-comment score)               */
const WIRE = {
  posts:    { relevant: { param: 'relevant' }, newest: { param: 'newest' }, oldest: { param: 'oldest' } },
  qna:      { relevant: { param: 'top' },      newest: { param: 'newest' }, oldest: { param: 'oldest' } },
  reels:    { relevant: { param: 'top' },      newest: { param: 'newest' }, oldest: { param: 'oldest', via: 'posts' } },
  research: { relevant: { param: 'relevant' }, newest: { param: 'newest' }, oldest: { param: 'oldest' } },
}

/** → `{ server, param, via }`: `server` false means "the server cannot give this order; sort the loaded rows". */
export function sortRequest(surface, order) {
  const row = (WIRE[surface] || WIRE.posts)[normalizeCommentOrder(order)]
  return { server: row.server !== false, param: row.param, via: row.via || null }
}

const time = (c) => { const t = Date.parse(c?.createdAt || ''); return Number.isFinite(t) ? t : 0 }
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0)
const byId = (a, b) => { const x = String(a?.id ?? ''), y = String(b?.id ?? ''); return x < y ? -1 : x > y ? 1 : 0 }

/** A client-side comparator, for a list no server sorts (unused by the four surfaces today). Most relevant = likes, then replies, then newest. Ties end on the id, so the order is total. */
export function commentComparator(order) {
  const o = normalizeCommentOrder(order)
  if (o === 'newest') return (a, b) => time(b) - time(a) || byId(a, b)
  if (o === 'oldest') return (a, b) => time(a) - time(b) || byId(a, b)
  return (a, b) => num(b?.likes) - num(a?.likes) || num(b?.replyCount) - num(a?.replyCount) || time(b) - time(a) || byId(a, b)
}

const isMine = (c, own) => String(c?.id ?? '').startsWith('tmp-') || !!own?.has?.(c?.id)

/**
 * A sorted copy. `own` (a Set of ids) are the comments the viewer wrote since the page loaded: they lead the list in
 * the order they already had, whatever the sort, and so does a row still being sent (`tmp-…`).
 */
export function sortComments(list, order, { own } = {}) {
  const rows = Array.isArray(list) ? list : []
  const mine = rows.filter(c => isMine(c, own))
  const rest = rows.filter(c => !isMine(c, own)).sort(commentComparator(order))
  return [...mine, ...rest]
}

/**
 * A freshly fetched first page replaces the list, but a comment the viewer has just written must not vanish because
 * the new order puts it on a later page. Rows of `prev` that are the viewer's own (or still sending) and are missing
 * from `fetched` are kept, at the `start` or the `end` — wherever that surface puts a new comment.
 */
export function keepOwnComments(fetched, prev, own, at = 'end') {
  const rows = Array.isArray(fetched) ? fetched : []
  const have = new Set(rows.map(c => String(c.id)))
  const kept = (Array.isArray(prev) ? prev : []).filter(c => isMine(c, own) && !have.has(String(c.id)))
  if (!kept.length) return rows
  return at === 'start' ? [...kept, ...rows] : [...rows, ...kept]
}

/** Append a later page without repeating a row that is already on screen (a kept own comment, a live arrival). */
export function appendCommentPage(prev, page) {
  const have = new Set((prev || []).map(c => String(c.id)))
  return [...(prev || []), ...(page || []).filter(c => !have.has(String(c.id)))]
}
