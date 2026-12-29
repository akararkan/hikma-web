/* =========================================================
   Post detail page — /posts/:id
   Subscribes to the post's SSE stream and patches counters +
   comments live (POSTS carry no counts → local +/-1 deltas).
   ========================================================= */
import React from 'react'
import { canEditContent } from '../lib/roles.js'
import { useParams, useNavigate } from 'react-router-dom'
import { Icon, Avatar, Verify, linkify, showToast, pressKey } from '../components/ui.jsx'
import { MentionBox } from '../components/MentionBox.jsx'
import { askAlert } from '../lib/postActions/alerts.js'
import { CommentMenu } from '../components/postActions/CommentMenu.jsx'
import { EditedLabel } from '../components/postActions/EditedLabel.jsx'
import { usePostActionText } from '../lib/postActionStrings.js'
import { onPostEvents, emitPostDeleted, emitPostRestored } from '../lib/postActions/bus.js'
import { openReport } from '../components/ReportDialog.jsx'
import { openShare } from '../components/ShareSheet.jsx'
import { FocusOnce } from '../components/guest/FocusOnce.jsx'
import { PostCard } from '../components/PostCard.jsx'
import { ModerationAlert, ModerationNotice } from '../components/Moderation.jsx'
import { ErrorState } from '../components/states.jsx'
import { EmptyState } from '../components/nibras/kit.jsx'
import { Skeleton } from '@/components/ui/skeleton'
import { Button } from '@/components/ui/button'
import { CommentSort } from '../components/nibras/CommentSort.jsx'
import { readCommentOrder, rememberCommentOrder, sortRequest, keepOwnComments, appendCommentPage } from '../lib/commentSort.js'
import { cn } from '@/lib/utils'
import { isNotFound, errorText, traceRef } from '../api/errors.js'
import { authorOf } from '../lib/userView.js'
import { isModerationError, moderationState } from '../lib/moderation.js'
import { moderatedSubmit } from '../lib/textmod/check.js'
import { ModeratedText } from '../components/textmod/ModeratedText.jsx'
import { useRealtime } from '../hooks/useRealtime.js'
import { useAuth } from '../context/AuthContext.jsx'
import { CaptionsManager } from '../components/CaptionsManager.jsx'
import { api, applyPostDelta } from '../api/index.js'
import { setPostLike, setPostReaction, withReaction } from '../lib/postLikes.js'
import { searchOrigin, reportSearchSignal, READ_MS } from '../lib/searchAttribution.js'

/* ----- live reply-thread helpers ------------------------------------------
   A comment-scoped SSE event carries only a commentId, and that id can name a
   TOP-LEVEL comment or a REPLY inside any lazily-loaded thread — the wire does
   not say which. These map/drop the id across every loaded thread, and return
   the SAME map reference when nothing matched so the setState bails out (the
   handler calls them for every comment event, matched or not). Pure — safe
   under StrictMode's double-invoked updaters. */
function patchInThreads(m, cid, fn) {
  let changed = false
  const out = {}
  for (const k of Object.keys(m)) {
    const list = m[k] || []
    if (list.some(r => r.id === cid)) {
      changed = true
      out[k] = list.map(r => r.id === cid ? fn(r) : r)
    } else out[k] = list
  }
  return changed ? out : m
}
function dropFromThreads(m, cid) {
  let changed = false
  const out = {}
  for (const k of Object.keys(m)) {
    const list = m[k] || []
    const next = list.filter(r => r.id !== cid)
    if (next.length !== list.length) changed = true
    out[k] = next
  }
  return changed ? out : m
}

/* Comment order: Most relevant (people you follow first, the default) · Newest · Oldest, picked with the round
   CommentSort menu in the heading row (owner, 2026-12-29) and remembered for posts. The SERVER sorts all three
   (GET /posts/{id}/comments/page); a new order starts again from the first page because a cursor belongs to its sort. */
const COMMENT_PAGE = 20
const FOCUS = 'outline-none focus-visible:ring-2 focus-visible:ring-ring'

/* The post row's shape while it loads. */
function PostSkeleton() {
  return (
    <div className="px-4 pt-3 pb-4" aria-busy="true" aria-label="Loading post…">
      <div className="flex items-center gap-3">
        <Skeleton className="size-10 flex-none rounded-full"/>
        <div className="flex flex-1 flex-col gap-2"><Skeleton className="h-3.5 w-2/5"/><Skeleton className="h-3 w-1/4"/></div>
      </div>
      <Skeleton className="mt-4 h-3.5 w-11/12"/>
      <Skeleton className="mt-2 h-3.5 w-8/12"/>
      <Skeleton className="mt-4 aspect-[16/10] w-full rounded-card"/>
    </div>
  )
}

export function PostPage() {
  const { id } = useParams()
  const pa = usePostActionText()
  const [gone, setGone] = React.useState(false)            // the post was deleted while this page is open: a calm card, then Undo brings it back
  const navigate = useNavigate()
  const { user } = useAuth()
  const me = user || { full:'You', initials:'Y', avc:'linear-gradient(135deg,#1f4e7e,#00172f)' }

  const [post, setPost] = React.useState(null)
  const [comments, setComments] = React.useState([])
  const [cSort, setCSort] = React.useState(() => readCommentOrder('posts'))   // relevant | newest | oldest
  const cSortRef = React.useRef(cSort)
  const [cNext, setCNext] = React.useState(null)            // the server's cursor for the next page of THIS order
  const [cLoading, setCLoading] = React.useState(false)
  const cReq = React.useRef(0)
  const ownC = React.useRef(new Set())                      // ids of comments the viewer wrote since this page loaded
  const [loading, setLoading] = React.useState(true)
  const [loadErr, setLoadErr] = React.useState(null)        // the load failure — 404 renders a tombstone, the rest retry+traceId
  const [retryTick, setRetryTick] = React.useState(0)       // bump to re-run the load effect
  const [live, setLive] = React.useState(false)
  const [text, setText] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  /* The card's comment button hands off to the thread this page owns rather
     than expanding its own — scroll it into view and put the caret in the
     composer, so one tap gets you to typing. */
  const commentsBoxRef = React.useRef(null)
  const focusComments = React.useCallback(() => {
    const box = commentsBoxRef.current
    if (!box) return
    box.scrollIntoView({ behavior: 'smooth', block: 'start' })
    box.querySelector('input,textarea,[contenteditable="true"]')?.focus({ preventScroll: true })
  }, [])
  const [editingId, setEditingId] = React.useState(null)
  const [editValue, setEditValue] = React.useState('')
  const [replyTo, setReplyTo] = React.useState(null)       // comment id being replied to
  const [replyText, setReplyText] = React.useState('')
  const [replyBusy, setReplyBusy] = React.useState(false)
  const [replyTarget, setReplyTarget] = React.useState(null)
  /* One moderation refusal per composer on this page — the top comment box, the
     open reply box, and the open edit box. They are separate states because all
     three can be on screen at once and a refusal belongs to exactly one of them.
     Each is cleared the moment its own text changes: rewriting is the only way
     past a block, and a panel left standing would accuse the new words too. */
  const [cErr, setCErr] = React.useState(null)
  const [replyErr, setReplyErr] = React.useState(null)
  const [editErr, setEditErr] = React.useState(null)
  const [editBusy, setEditBusy] = React.useState(false)
  const [repliesMap, setRepliesMap] = React.useState({})   // commentId → [reply views]
  const [openReplies, setOpenReplies] = React.useState({}) // commentId → shown?

  /* Exactly-once ledgers for the comment-scoped SSE events. The posts stream
     never echoes the actor's own events, but a watchdog-forced reconnect CAN
     replay recent ones — and the rows are deduped by id while the counters
     were not, so every replay used to drift post.comments/replyCount with no
     visible row evidence. `seenC` = comment/reply ids whose +1 already ran
     (seeded from every fetch and own successful posts); `delC` = ids whose
     delete already counted. Reset per post. */
  const seenC = React.useRef(new Set())
  const delC = React.useRef(new Set())
  /* Read-only mirrors so the SSE handler can DECIDE (is this id top-level?
     which loaded thread holds it? how many replies cascade away with it?)
     before dispatching pure setState updaters — side-effect-free under
     StrictMode's double invocation. */
  const commentsRef = React.useRef(comments)
  React.useEffect(() => { commentsRef.current = comments }, [comments])
  const repliesRef = React.useRef(repliesMap)
  React.useEffect(() => { repliesRef.current = repliesMap }, [repliesMap])

  const replyHandleOf = React.useCallback((reply, parentComment) => {
    if (reply?._replyToHandle) return reply._replyToHandle
    if (reply?.replyToUserId) {
      const parentAuthor = authorOf(parentComment)
      if (parentAuthor.handle && parentComment?.author === reply.replyToUserId) return parentAuthor.handle
      const targetReply = (repliesMap[parentComment?.id] || []).find((entry) => entry.id === reply.replyToCommentId)
      if (targetReply) return authorOf(targetReply).handle
    }
    return authorOf(parentComment).handle
  }, [repliesMap])

  React.useEffect(() => {
    let alive = true
    setLoading(true)
    setLoadErr(null)
    seenC.current = new Set()
    delC.current = new Set()
    const ask = ++cReq.current
    ownC.current = new Set()
    setCNext(null)
    Promise.all([api.posts.get(id), api.posts.commentPage(id, { sort: sortRequest('posts', cSortRef.current).param, limit: COMMENT_PAGE }).catch(() => null)])
      .then(([p, page]) => {
        if (!alive) return
        const c = page?.items || []
        if (ask === cReq.current) setCNext(page?.nextCursor || null)
        // A reel lives in the full-screen Reels player (TikTok/FB style): open it
        // there at the head of the feed, so the viewer can keep scrolling.
        if (p?.type === 'REEL') { navigate(`/reels/${p.id}`, { replace: true }); return }
        // Fetched rows are inside the fetched counters — a replayed create
        // for any of them must not bump again.
        ;(c || []).forEach(x => seenC.current.add(x.id))
        setPost(p); setComments(c)
      })
      /* Keep the error: a 404/*_NOT_FOUND is "this content is gone" (quiet
         tombstone), anything else is a failure that deserves a retry button
         and its traceId (error guide §2.5 / §2.9). */
      .catch((e) => { if (alive) { setLoadErr(e); setPost(false) } })
      .finally(() => { if (alive) setLoading(false) })
    api.posts.recordView(id).catch(() => {})
    return () => { alive = false }
  }, [id, retryTick])

  // reflect an in-place edit (PATCH §6.4 broadcasts ika:post-updated)
  React.useEffect(() => {
    const onUpdated = (e) => { if (e.detail && e.detail.id === id) setPost(e.detail) }
    window.addEventListener('ika:post-updated', onUpdated)
    return () => window.removeEventListener('ika:post-updated', onUpdated)
  }, [id])

  /* The shared delete flow (menu, reels, another tab of this app) speaks through the bus. */
  React.useEffect(() => onPostEvents({
    deleted: (d) => { if (String(d.id) === String(id)) setGone(true) },
    restored: (d) => { if (String(d.id) === String(id)) { setGone(false); setRetryTick(n => n + 1) } },
  }), [id])

  // realtime
  useRealtime('posts', post ? id : null, {
    onConnected: () => setLive(true),
    onError: () => setLive(false),
    onEvent: (evt) => {
      const t = evt.eventType
      /* Comment-scoped COUNTERS are handled explicitly below behind the
         exactly-once ledgers — applyPostDelta's blind ±1 would re-drift on a
         reconnect replay while the rows stay deduped. Everything else still
         rides the shared delta helper. */
      const commentScoped = t === 'COMMENT_CREATED' || t === 'REPLY_CREATED' || t === 'COMMENT_DELETED'
      if (!commentScoped) setPost(prev => applyPostDelta(prev, evt))
      // SAVE_COUNT_UPDATED carries no direction → debounce-re-read the true count (§7)
      if (t === 'SAVE_COUNT_UPDATED') refreshSaveCountSoon()
      const synthRow = () => ({
        id: evt.commentId,
        _author: { full: evt.actorUsername || 'Someone', handle: evt.actorUsername || 'member',
                   initials: (evt.actorUsername || 'M').slice(0,2).toUpperCase(), avc:'linear-gradient(135deg,#1f4e7e,#00172f)' },
        body: evt.textContent || '', time: 'now', likes: 0,
      })
      if (t === 'COMMENT_CREATED' && evt.commentId && !seenC.current.has(evt.commentId)) {
        seenC.current.add(evt.commentId)
        setPost(p => p ? { ...p, comments: (p.comments || 0) + 1 } : p)
        /* A row already on screen that was HELD (text moderation v2) is the author's own comment clearing: drop its "Under review" mark. */
        setComments(cs => cs.some(c => c.id === evt.commentId) ? cs.map(c => (c.id === evt.commentId && c.held ? { ...c, held: false } : c)) : [...cs, synthRow()])
      }
      if (t === 'REPLY_CREATED' && evt.commentId && !seenC.current.has(evt.commentId)) {
        seenC.current.add(evt.commentId)
        const pid = evt.parentCommentId
        setPost(p => p ? { ...p, comments: (p.comments || 0) + 1 } : p)
        setComments(cs => cs.map(c => c.id === pid ? { ...c, replyCount: (c.replyCount || 0) + 1 } : c))
        setRepliesMap(m => m[pid]
          ? { ...m, [pid]: m[pid].some(r => r.id === evt.commentId) ? m[pid].map(r => (r.id === evt.commentId && r.held ? { ...r, held: false } : r)) : [...m[pid], synthRow()] }
          : m)
      }
      if (t === 'COMMENT_DELETED' && evt.commentId && !delC.current.has(evt.commentId)) {
        delC.current.add(evt.commentId)
        const cid = evt.commentId
        /* Decide from the mirrors, then dispatch pure updaters: was this a
           top-level comment (its counted replies cascade away with it — the
           thin wire sends no per-reply deletes) or a reply (find its parent
           in a loaded thread when the wire doesn't name it, so the "View N
           replies" label can follow)? */
        const topRow = commentsRef.current.find(c => c.id === cid)
        const pid = evt.parentCommentId
          || (topRow ? null : Object.keys(repliesRef.current).find(k => (repliesRef.current[k] || []).some(r => r.id === cid)) || null)
        const cascade = topRow ? 1 + (topRow.replyCount || 0) : 1
        setPost(p => p ? { ...p, comments: Math.max(0, (p.comments || 0) - cascade) } : p)
        setComments(cs => cs
          .filter(c => c.id !== cid)
          .map(c => pid && c.id === pid ? { ...c, replyCount: Math.max(0, (c.replyCount || 0) - 1) } : c))
        setRepliesMap(m => {
          const dropped = dropFromThreads(m, cid)
          if (!topRow || !(cid in dropped)) return dropped
          const rest = { ...dropped }
          delete rest[cid]   // a deleted top-level takes its loaded thread with it
          return rest
        })
      }
      if (evt.eventType === 'COMMENT_REACTION_ADDED' || evt.eventType === 'COMMENT_REACTION_REMOVED') {
        /* The other viewer's heart moves live — on top-level comments AND on
           replies (the old handler only patched top level, so reacting to a
           reply never showed for anyone else). */
        const d = evt.eventType === 'COMMENT_REACTION_ADDED' ? 1 : -1
        const bump = (c) => ({ ...c, likes: Math.max(0, (c.likes || 0) + d) })
        setComments(cs => cs.map(c => c.id === evt.commentId ? bump(c) : c))
        setRepliesMap(m => patchInThreads(m, evt.commentId, bump))
      }
      if (evt.eventType === 'COMMENT_EDITED' && evt.commentId && typeof evt.textContent === 'string') {
        // Thin payload like COMMENT_CREATED (ids + text): patch the body in
        // place wherever the row lives. Without textContent there is nothing
        // to render — skip rather than blank the comment.
        const edit = (c) => ({ ...c, body: evt.textContent, edited: true })
        setComments(cs => cs.map(c => c.id === evt.commentId ? edit(c) : c))
        setRepliesMap(m => patchInThreads(m, evt.commentId, edit))
      }
      if (evt.eventType === 'POST_UPDATED') {
        /* The author edited while we're reading — re-read the canonical post
           for its CONTENT (body/media/tags/visibility) but keep our local
           counters and viewer flags: they are delta-maintained, and a
           snapshot taken while my own like/comment is still in flight would
           clobber it — with own-event suppression, nothing would ever
           correct that. */
        api.posts.get(id).then(p => {
          if (!p) return
          setPost(prev => prev ? {
            ...p,
            likes: prev.likes, liked: prev.liked,
            saves: prev.saves, saved: prev.saved,
            comments: prev.comments, shares: prev.shares,
            views: Math.max(prev.views || 0, p.views || 0),
          } : p)
        }).catch(() => {})
      }
      /* A delete / restore of this post, seen live (the owner on another device, or this one). The page keeps its place and
         says so calmly; the lists hear it through the bus. No text travels on these events. */
      if (evt.eventType === 'POST_DELETED') { setGone(true); emitPostDeleted({ id, own: false }) }
      if (evt.eventType === 'POST_RESTORED') { setGone(false); emitPostRestored({ id }); setRetryTick(n => n + 1) }
    },
  })

  const goUser = (uid) => uid && navigate(`/u/${uid}`)
  const saveTimer = React.useRef(null)
  const refreshSaveCountSoon = () => {
    clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(() => { api.posts.get(id).then(p => setPost(prev => prev ? { ...prev, saves: p.saves } : prev)).catch(() => {}) }, 1500)
  }
  /* Idempotent like / reaction (lib/postLikes.js): set, not flip — the server's answer is the truth, a failure rolls back. */
  const like = () => {
    const was = !!post.liked, prev = post.myReaction
    setPost(p => withReaction(p, !was))
    setPostLike(id, !was)
      .then(t => { if (t !== !was) setPost(p => withReaction(p, t)) })
      .catch(() => setPost(p => withReaction(p, was, prev)))   // roll back
  }
  const react = (_pid, type) => {
    if (post.liked && post.myReaction === type) { like(); return }
    const was = !!post.liked, prev = post.myReaction
    setPost(p => withReaction(p, true, type))
    setPostReaction(id, type).catch(() => setPost(p => withReaction(p, was, prev)))
  }
  /* ---- comment order and paging ----
     `cReq` numbers the requests so a slow answer for the previous order (or the previous page) can never land on the
     list the viewer is looking at now. A comment the viewer has just written stays on screen when the order changes,
     even if the new order would put it on a later page (lib/commentSort.js keepOwnComments). */
  const changeSort = (order) => {
    const next = rememberCommentOrder('posts', order)
    cSortRef.current = next
    setCSort(next); setCNext(null); setCLoading(true)
    const ask = ++cReq.current
    api.posts.commentPage(id, { sort: sortRequest('posts', next).param, limit: COMMENT_PAGE })
      .then(page => {
        if (ask !== cReq.current) return
        page.items.forEach(x => seenC.current.add(x.id))
        setComments(prev => keepOwnComments(page.items, prev, ownC.current, 'end'))
        setCNext(page.nextCursor || null)
      })
      .catch(() => { if (ask === cReq.current) showToast('Could not load comments', 'err') })
      .finally(() => { if (ask === cReq.current) setCLoading(false) })
  }
  const moreComments = () => {
    if (!cNext || cLoading) return
    const ask = ++cReq.current
    setCLoading(true)
    api.posts.commentPage(id, { sort: sortRequest('posts', cSortRef.current).param, cursor: cNext, limit: COMMENT_PAGE })
      .then(page => {
        if (ask !== cReq.current) return
        page.items.forEach(x => seenC.current.add(x.id))
        setComments(prev => appendCommentPage(prev, page.items))
        setCNext(page.nextCursor || null)
      })
      .catch(() => { if (ask === cReq.current) showToast('Could not load more comments', 'err') })
      .finally(() => { if (ask === cReq.current) setCLoading(false) })
  }
  const reactComment = (cid) => {
    const flip = () => setComments(cs => cs.map(c => c.id === cid ? { ...c, liked: !c.liked, likes: (c.likes || 0) + (c.liked ? -1 : 1) } : c))
    flip()                                              // optimistic
    if (String(cid).startsWith('tmp-')) return          // not persisted yet — local only
    api.posts.toggleCommentReaction(id, cid).catch(() => flip())   // revert on failure
  }
  const save = () => {
    const was = post.saved
    setPost(p => ({ ...p, saved:!p.saved, saves:p.saves + (p.saved?-1:1) }))
    showToast(was?'Removed from saved':'Saved')
    if (!was) reportSearchSignal(id, 'SAVE')
    api.posts.toggleSave(id)
      .then(r => { if (r && typeof r.saved === 'boolean') setPost(p => ({ ...p, saved: r.saved })) })   // trust server state
      .catch(() => { setPost(p => ({ ...p, saved:was, saves:p.saves + (was?1:-1) })); showToast('Could not update saved') })   // roll back
  }
  const share = () => { setPost(p => ({ ...p, shares:p.shares + 1 })); showToast('Share link copied'); api.posts.share(id).catch(() => {}); reportSearchSignal(id, 'SHARE') }

  /* Opened from a search result? Then reading it for READ_MS of VISIBLE time is the "meaningful watch" the search
     ranker learns from (lib/searchAttribution.js) — reported once, with the reading time. Nothing otherwise. */
  React.useEffect(() => {
    if (!id || !searchOrigin(id)) return undefined
    let read = 0, last = document.visibilityState === 'visible' ? Date.now() : 0, done = false
    const tick = () => {
      const t = Date.now()
      if (last) read += t - last
      last = document.visibilityState === 'visible' ? t : 0
      if (!done && read >= READ_MS) { done = true; reportSearchSignal(id, 'WATCH_COMPLETE', read) }
    }
    const iv = setInterval(tick, 1000)
    document.addEventListener('visibilitychange', tick)
    return () => { clearInterval(iv); document.removeEventListener('visibilitychange', tick); tick() }
  }, [id])

  const copyText = (body) => { navigator.clipboard?.writeText(String(body || '')).then(() => showToast(pa('post.textCopied'))).catch(() => {}) }
  // comment edit (PATCH §14.5) / delete (DELETE §14.6) — own comments only
  const startEdit = (c) => { setEditErr(null); setEditingId(c.id); setEditValue(c.body || '') }
  const cancelEdit = () => { setEditingId(null); setEditErr(null) }
  // edits a comment OR a reply (a reply is a comment too, §14.5). Pass the
  // parent comment id when editing a reply so the right list updates.
  const saveEdit = async (cid, parentId = null) => {
    const v = editValue.trim(); if (!v || editBusy) return
    setEditBusy(true); setEditErr(null)
    try {
      /* Text moderation v2: the advisory nudge first (surface follows what is edited), then the write. A HELD edit answers 2xx like a clean one. */
      const out = await moderatedSubmit({ surface: parentId ? 'reply' : 'comment', text: v, parentId: parentId || undefined, write: () => api.posts.editComment(cid, v) })
      if (out.status === 'edit') { setEditBusy(false); return }          // "Edit": the box stays open with the text
      /* Patch the row only now that the server has taken it. A REJECTED edit is
         thrown before the write, so the stored comment still holds the OLD text
         — and this used to patch first and never revert, leaving the refused
         words on screen as though they had saved. (A HELD edit did apply
         server-side and is hidden from everyone but us, so writing it in is
         right in both accepted cases. The endpoint answers 204 with an empty
         body either way, so the wire cannot tell those two apart — no badge is
         possible on a comment, see PostCard.) */
      const edited = { body: v, edited: true, editedAt: new Date().toISOString(), ...(out.held ? { held: true } : null) }
      if (parentId) setRepliesMap(m => ({ ...m, [parentId]: (m[parentId] || []).map(r => r.id === cid ? { ...r, ...edited } : r) }))
      else setComments(cs => cs.map(c => c.id === cid ? { ...c, ...edited } : c))
      setEditingId(null)
    } catch (e) {
      // The box stays open with the typed text in it — the only way past a
      // block is rewriting, and closing it would delete the thing to rewrite.
      if (isModerationError(e)) setEditErr(e)
      else showToast('Could not edit', 'err')
    } finally { setEditBusy(false) }
  }
  const delComment = async (cid) => {
    const ok = await askAlert({ title: pa('post.deleteCommentTitle'), message: pa('post.deleteCommentBody'), confirmLabel: pa('post.delete'), cancelLabel: pa('post.cancel'), danger: true })
    if (!ok) return
    delC.current.add(cid)
    // Deleting a top-level comment takes its counted replies with it — the
    // same cascade math the SSE handler applies for other viewers' deletes.
    const row = commentsRef.current.find(c => c.id === cid)
    const cascade = 1 + (row?.replyCount || 0)
    setComments(cs => cs.filter(c => c.id !== cid))
    setRepliesMap(m => { const { [cid]: _orphaned, ...rest } = m; return _orphaned ? rest : m })
    setPost(p => p ? { ...p, comments: Math.max(0, (p.comments || 0) - cascade) } : p)
    try { await api.posts.deleteComment(cid) } catch { showToast('Could not delete comment') }
  }

  // ---- Replies (depth-1, §14.3 add / §14.4 list) ----
  const toggleReplies = async (cid) => {
    const wasOpen = openReplies[cid]
    setOpenReplies(o => ({ ...o, [cid]: !wasOpen }))
    if (!wasOpen && !repliesMap[cid]) {
      try {
        const list = await api.posts.replies(cid)
        // Fetched replies are already inside the fetched counters — a replayed
        // REPLY_CREATED for any of them must not bump again — and the list IS
        // the whole thread (flat fetch), so the parent's label becomes exact.
        ;(list || []).forEach(r => seenC.current.add(r.id))
        setRepliesMap(m => ({ ...m, [cid]: list || [] }))
        setComments(cs => cs.map(c => c.id === cid ? { ...c, replyCount: (list || []).length } : c))
      }
      catch { setRepliesMap(m => ({ ...m, [cid]: [] })) }
    }
  }
  const submitReply = async (cid) => {
    const v = replyText.trim(); if (!v || replyBusy) return
    const handle = replyTarget?.handle || null
    const body = handle && !new RegExp(`^@${handle}(\\s|$)`, 'i').test(v) ? `@${handle} ${v}` : v
    setReplyBusy(true); setReplyErr(null)
    try {
      const out = await moderatedSubmit({ surface: 'reply', text: body, parentId: cid, write: () => api.posts.addReply(cid, { text: body }) })
      if (out.status === 'edit') { setReplyBusy(false); return }         // "Edit": the reply box stays open with the text
      const saved = out.value
      /* Everything below used to run BEFORE this await: the box emptied and
         closed, a tmp- row went into the thread and two counters went up — none
         of it rolled back on failure. A refusal therefore left a phantom reply
         standing in a thread it was never written to, and took the text it was
         made of with it. Insert once, after the server has agreed.
         `_replyToHandle` is kept from the local target because ReplyResponse
         only carries it when the backend resolved the username itself. */
      /* A HELD reply (text moderation v2) is shown to its author as "Under review" and is NOT counted or ledgered: when a person approves it the
         live COMMENT/REPLY event arrives, counts it once and clears the mark. */
      if (!out.held) seenC.current.add(saved.id)
      setRepliesMap(m => ({ ...m, [cid]: [...(m[cid] || []), { ...saved, _replyToHandle: saved._replyToHandle || handle }] }))
      setOpenReplies(o => ({ ...o, [cid]: true }))
      if (!out.held) {
        setComments(cs => cs.map(c => c.id === cid ? { ...c, replyCount: (c.replyCount || 0) + 1 } : c))
        setPost(p => p ? { ...p, comments: (p.comments || 0) + 1 } : p)
      }
      setReplyText(''); setReplyTo(null); setReplyTarget(null)
    } catch (e) {
      if (isModerationError(e)) setReplyErr(e)     // box stays open, text intact
      else showToast('Could not post reply', 'err')
    } finally { setReplyBusy(false) }
  }
  const reactReply = (cid, rid) => {
    const flip = () => setRepliesMap(m => ({ ...m, [cid]: (m[cid] || []).map(r => r.id === rid ? { ...r, liked: !r.liked, likes: (r.likes || 0) + (r.liked ? -1 : 1) } : r) }))
    flip()
    if (String(rid).startsWith('tmp-')) return
    api.posts.toggleCommentReaction(id, rid).catch(() => flip())
  }
  const delReply = async (cid, rid) => {
    const ok = await askAlert({ title: pa('post.deleteReplyTitle'), message: pa('post.deleteCommentBody'), confirmLabel: pa('post.delete'), cancelLabel: pa('post.cancel'), danger: true })
    if (!ok) return
    delC.current.add(rid)
    setRepliesMap(m => ({ ...m, [cid]: (m[cid] || []).filter(r => r.id !== rid) }))
    setComments(cs => cs.map(c => c.id === cid ? { ...c, replyCount: Math.max(0, (c.replyCount || 0) - 1) } : c))
    setPost(p => p ? { ...p, comments: Math.max(0, (p.comments || 0) - 1) } : p)
    try { await api.posts.deleteComment(rid) } catch { showToast('Could not delete reply') }
  }

  const submit = async () => {
    const value = text.trim(); if (!value || busy) return
    setBusy(true); setCErr(null)
    try {
      const out = await moderatedSubmit({ surface: 'comment', text: value, write: () => api.posts.addComment(id, { text: value }) })
      if (out.status === 'edit') { setBusy(false); return }              // "Edit": the draft stays in the box
      const saved = out.value
      /* Row, counter and the emptying of the box all happen HERE, after the
         server has accepted it. They used to happen first and never roll back,
         so a refusal left a phantom comment in the thread, a comment count that
         had counted it, and an empty box where the text had been. A moderation
         400 turns that from a network-failure curiosity into a routine outcome.
         (A HELD comment lands here too and is indistinguishable from a clean
         one — CommentResponse carries no marker — which costs us nothing: the
         server's read filter keeps showing an author their own held comment.)
         Ledgering the id is what stops the counter drifting when the hold later
         clears: the applier re-publishes the comment, and the author's own SSE
         stream then delivers a COMMENT_CREATED for a row already on screen. The
         row dedupes by id; the +1 next to it does not. */
      /* Text moderation v2: a HELD comment (`held: true`) is its author's alone, marked "Under review", and neither counted nor ledgered —
         the approval arrives as a live COMMENT_CREATED, which counts it once and clears the mark. */
      if (!out.held) seenC.current.add(saved.id)
      ownC.current.add(saved.id)                    // stays on screen whatever order is picked next
      setComments(cs => [...cs, saved])
      if (!out.held) setPost(p => p ? { ...p, comments: (p.comments || 0) + 1 } : p)
      setText('')
    } catch (e) {
      if (isModerationError(e)) setCErr(e)         // draft stays in the box
      else showToast('Could not post comment', 'err')
    } finally { setBusy(false) }
  }

  /* Only the author sees anything moderation-related about their own post:
     everyone else either sees a published post or gets a 404 from this route. */
  const iAmAuthor = !!post && canEditContent(me, post)
  const postModState = moderationState(post)

  return (
    /* The feed's own column (40rem, never wider): the same square post row, then the thread under a seam. */
    <div className="nb mx-auto w-full max-w-[40rem] min-w-0 pb-24">
      {/* After sign-up / login a held comment, reply, share or report reopens here (?focus=, lib/guest/replay.js). */}
      <FocusOnce handlers={{
        comment: () => document.querySelector('.nb-thread-box .field')?.focus(),
        reply: () => document.querySelector('.nb-thread-box .field')?.focus(),
        share: () => openShare({ kind: 'post', id, title: post?.body ? post.body.slice(0, 90) : 'this post', count: post?.shares }),
        report: () => openReport({ targetType: 'POST', targetId: id, targetLabel: 'this post' }),
      }}/>
      <div>
        <header className="sticky top-14 z-20 flex h-14 items-center gap-1 bg-background/95 px-2 backdrop-blur sm:top-0">
          <button type="button" aria-label="Back" onClick={() => navigate(-1)}
            className={cn('grid size-11 flex-none cursor-pointer place-items-center rounded-full text-foreground transition-colors hover:bg-muted', FOCUS)}>
            <Icon name="chevleft" className="rtl:-scale-x-100"/>
          </button>
          <h1 className="text-lg font-semibold text-foreground">Post</h1>
        </header>

        {gone ? <EmptyState icon="feed" title={pa('post.deletedLive')} text={iAmAuthor ? pa('post.recentlyDeletedIntro') : undefined}/>
          : loading ? <PostSkeleton/>
          : !post ? (
            loadErr && !isNotFound(loadErr)
              ? <ErrorState message={errorText(loadErr, 'Could not load this post.')} traceId={traceRef(loadErr)} onRetry={() => setRetryTick(t => t + 1)}/>
              : <EmptyState icon="feed" title={pa('post.unavailable')} text="It may have been removed, or the link is stale."/>
          )
          : (
            <>
              {/* The page-level explainer for the post's own author: what state
                  it is in, who can see it, what happens next. GET /posts/{id}
                  is the ONE endpoint that still serves a held post (author or
                  admin, else 404), so this page is where an author who followed
                  the composer's link actually finds their post — every list
                  drops it. The badge itself rides on the card below, and the
                  card also owns the re-check; it hands the cleared post up
                  through onModerationCleared so this banner retires with it
                  rather than polling the same id a second time. */}
              {iAmAuthor && postModState !== 'live' && (
                <div className="px-4 pb-2"><ModerationNotice state={postModState} kind="post"/></div>
              )}

              {/* `inlineComments={false}`: this page already renders the whole
                  thread below, so the card must not expand a second copy of it.
                  Its comment button (and "View all") jumps to the real one. */}
              <PostCard post={post} onLike={like} onReact={react} onSave={save} onShare={share}
                inlineComments={false} onOpenComments={focusComments}
                clampLines={0}                       /* a post's own page shows the whole text — nothing to open */
                observeView={false} owner={iAmAuthor}
                onModerationCleared={p => setPost(prev => (prev ? { ...prev, status: p.status } : prev))}/>

              {/* Owner-only: WebVTT caption tracks for each video in the post. */}
              {iAmAuthor && (post.media || []).filter(m => m.type === 'VIDEO' && m.assetId).map(m => (
                <div key={m.assetId} className="px-4 py-3 sm:px-0"><CaptionsManager videoId={m.assetId}/></div>
              ))}

              {/* The thread is its own card under the post (owner, 2026-12-29): bordered and rounded from 600 px, a
                  full-width row on phones. Its padding matches the post card's so the two line up. */}
              <section className="nb-thread scroll-mt-28 border-b border-border bg-card px-4 pt-4 pb-5 sm:mt-3 sm:scroll-mt-16 sm:rounded-card sm:border" ref={commentsBoxRef} aria-labelledby="post-comments-title">
                <div className="mb-4 flex min-h-9 items-center gap-2">
                  <h2 id="post-comments-title" className="text-xl font-semibold text-foreground">Comments</h2>
                  {post.comments > 0 && <span className="text-sm text-muted-foreground tabular-nums">{post.comments}</span>}
                  <div className="ms-auto flex items-center gap-2">
                    {live && (
                      <span className="inline-flex h-6 items-center gap-1.5 rounded-pill bg-success-soft px-2.5 text-xs font-medium text-success">
                        <span className="size-1.5 rounded-full bg-success" aria-hidden="true"/>Live
                      </span>
                    )}
                    {(comments.length > 0 || !!cNext) && <CommentSort value={cSort} onChange={changeSort} disabled={cLoading}/>}
                  </div>
                </div>

                <div className="cmt-box nb-thread-box">
                  <Avatar initials={me.initials} color={me.avc} size={32} src={me.profileImage}/>
                  <MentionBox className="field" placeholder="Write a thoughtful reply…" value={text}
                    onChange={e => { setCErr(null); setText(e.target.value) }} onKeyDown={e => { if (e.key==='Enter') submit() }}/>
                  <button aria-label="Send" className="icon-btn" disabled={busy || !text.trim()} onClick={submit}><Icon name="send" className="sm"/></button>
                </div>
                {/* Verbatim, undecorated, and attached to the box it belongs to.
                    `onRetry` only ever renders for CONTENT_UNDER_REVIEW, which
                    no post-module path throws today — a block gets no retry
                    button, because resubmitting the same words can only fail the
                    same way. */}
                <ModerationAlert error={cErr} onRetry={submit} onDismiss={() => setCErr(null)}/>

                {comments.map((c, i) => {
                  const cu = authorOf(c)
                  const cOwner = canEditContent(me, c) && !String(c.id).startsWith('tmp-')
                  const editing = editingId === c.id
                  return (
                    <div key={c.id || i} className="cmt">
                      <span aria-hidden="true" className="cursor-pointer" onClick={() => goUser(c.author)}><Avatar initials={cu.initials} color={cu.avc} size={32} src={cu.profileImage}/></span>
                      <div className="cmt-col">
                        {editing ? (
                          <>
                            <div className="cmt-box nb-thread-box">
                              <input className="field" value={editValue} autoFocus
                                onChange={e => { setEditErr(null); setEditValue(e.target.value) }}
                                onKeyDown={e => { if (e.key==='Enter') saveEdit(c.id); if (e.key==='Escape') cancelEdit() }}/>
                              <button aria-label="Save" className="icon-btn" disabled={editBusy || !editValue.trim()} onClick={() => saveEdit(c.id)}><Icon name="check" className="sm"/></button>
                              <button aria-label="Close" className="icon-btn" onClick={cancelEdit}><Icon name="close" className="sm"/></button>
                            </div>
                            <ModerationAlert error={editErr} onRetry={() => saveEdit(c.id)} onDismiss={() => setEditErr(null)}/>
                          </>
                        ) : (
                          <div className="cmt-bubble">
                            <div className="cmt-name" role="button" tabIndex={0} onKeyDown={pressKey} onClick={() => goUser(c.author)}><b>{cu.full}</b>{cu.verified && <Verify/>}</div>
                            <ModeratedText item={c}><p dir="auto">{linkify(c.body)}</p></ModeratedText>
                          </div>
                        )}
                        <div className="cmt-meta">
                          <button className={c.liked ? 'is-liked' : undefined} aria-pressed={!!c.liked} aria-label="Like" onClick={() => reactComment(c.id)}>
                            <Icon name="heart" className="xs"/>{c.likes || 0}
                          </button>
                          <button onClick={() => {
                            const open = replyTo === c.id
                            setReplyTo(open ? null : c.id)
                            setReplyTarget(open ? null : { handle: cu.handle, userId: c.author, commentId: c.id })
                            setReplyText(open ? '' : `@${cu.handle} `)
                            setReplyErr(null)      // the refusal belonged to the box we just left
                          }}>Reply</button>
                          <span>{c.time}</span>
                          {c.edited && <EditedLabel editedAt={c.editedAt || c.createdAt}/>}
                          {/* The three-dots menu: the author edits and deletes, everybody else copies or reports. An optimistic row
                              (tmp- id) has nothing the server knows yet, so it gets no menu. `subject` puts the comment's own text
                              on the report dialog's plate. */}
                          {c.id && !String(c.id).startsWith('tmp-') && !editing && (
                            <CommentMenu owner={cOwner} onEdit={() => startEdit(c)} onDelete={() => delComment(c.id)} onCopy={() => copyText(c.body)}
                              onReport={() => openReport({ targetType:'COMMENT', targetId:c.id, targetLabel:'this comment', subject:c.body })}/>
                          )}
                        </div>

                        {replyTo === c.id && (
                          <>
                            <div className="cmt-box nb-thread-box mt-2">
                              <Avatar initials={me.initials} color={me.avc} size={28} src={me.profileImage}/>
                              <MentionBox className="field" autoFocus placeholder={replyTarget?.handle ? `Replying to @${replyTarget.handle}…` : `Reply to ${cu.full}…`} value={replyText}
                                onChange={e => { setReplyErr(null); setReplyText(e.target.value) }}
                                onKeyDown={e => { if (e.key==='Enter') submitReply(c.id); if (e.key==='Escape') { setReplyTo(null); setReplyText(''); setReplyTarget(null); setReplyErr(null) } }}/>
                              <button aria-label="Send" className="icon-btn" disabled={replyBusy || !replyText.trim()} onClick={() => submitReply(c.id)}><Icon name="send" className="sm"/></button>
                            </div>
                            <ModerationAlert error={replyErr} onRetry={() => submitReply(c.id)} onDismiss={() => setReplyErr(null)}/>
                          </>
                        )}

                        {(c.replyCount > 0 || repliesMap[c.id]?.length > 0) && (
                          <button className="cmt-toggle" onClick={() => toggleReplies(c.id)}>
                            <Icon name={openReplies[c.id] ? 'chevup' : 'chevdown'} className="xs"/>
                            {openReplies[c.id] ? 'Hide replies' : `View ${c.replyCount || repliesMap[c.id]?.length || 0} ${(c.replyCount || repliesMap[c.id]?.length) === 1 ? 'reply' : 'replies'}`}
                          </button>
                        )}

                        {openReplies[c.id] && (repliesMap[c.id] || []).map((r, ri) => {
                          const ru = authorOf(r)
                          const replyHandle = replyHandleOf(r, c)
                          const rOwner = canEditContent(me, r) && !String(r.id).startsWith('tmp-')
                          const rEditing = editingId === r.id
                          return (
                            <div key={r.id || ri} className="cmt cmt-reply">
                              <span aria-hidden="true" className="cursor-pointer" onClick={() => goUser(r.author)}><Avatar initials={ru.initials} color={ru.avc} size={28} src={ru.profileImage}/></span>
                              <div className="cmt-col">
                                {rEditing ? (
                                  <>
                                    <div className="cmt-box nb-thread-box">
                                      <input className="field" value={editValue} autoFocus
                                        onChange={e => { setEditErr(null); setEditValue(e.target.value) }}
                                        onKeyDown={e => { if (e.key==='Enter') saveEdit(r.id, c.id); if (e.key==='Escape') cancelEdit() }}/>
                                      <button aria-label="Save" className="icon-btn" disabled={editBusy || !editValue.trim()} onClick={() => saveEdit(r.id, c.id)}><Icon name="check" className="sm"/></button>
                                      <button aria-label="Close" className="icon-btn" onClick={cancelEdit}><Icon name="close" className="sm"/></button>
                                    </div>
                                    <ModerationAlert error={editErr} onRetry={() => saveEdit(r.id, c.id)} onDismiss={() => setEditErr(null)}/>
                                  </>
                                ) : (
                                  <div className="cmt-bubble">
                                    <div className="cmt-name" role="button" tabIndex={0} onKeyDown={pressKey} onClick={() => goUser(r.author)}><b>{ru.full}</b>{ru.verified && <Verify/>}{replyHandle && <span className="nb-thread-to"> · <Icon name="reply" className="xs"/><bdi dir="ltr">@{replyHandle}</bdi></span>}</div>
                                    <ModeratedText item={r}><p dir="auto">{linkify(r.body)}</p></ModeratedText>
                                  </div>
                                )}
                                <div className="cmt-meta">
                                  <button className={r.liked ? 'is-liked' : undefined} aria-pressed={!!r.liked} aria-label="Like" onClick={() => reactReply(c.id, r.id)}>
                                    <Icon name="heart" className="xs"/>{r.likes || 0}
                                  </button>
                                  <button onClick={() => { setReplyTo(c.id); setReplyTarget({ handle: ru.handle, userId: r.author, commentId: r.id }); setReplyText(`@${ru.handle} `); setReplyErr(null) }}>Reply</button>
                                  <span>{r.time}</span>
                                  {r.edited && <EditedLabel editedAt={r.editedAt || r.createdAt}/>}
                                  {r.id && !String(r.id).startsWith('tmp-') && !rEditing && (
                                    <CommentMenu owner={rOwner} onEdit={() => startEdit(r)} onDelete={() => delReply(c.id, r.id)} onCopy={() => copyText(r.body)}
                                      onReport={() => openReport({ targetType:'COMMENT', targetId:r.id, targetLabel:'this reply', subject:r.body })}/>
                                  )}
                                </div>
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  )
                })}
                {!!cNext && (
                  <div className="flex justify-center pt-3">
                    <Button variant="secondary" className="h-11 rounded-pill px-5 sm:h-9" disabled={cLoading} onClick={moreComments}>{cLoading ? 'Loading…' : 'Show more comments'}</Button>
                  </div>
                )}
                {!comments.length && <p className="py-6 text-center text-sm text-muted-foreground">Be the first to comment.</p>}
              </section>
            </>
          )}
      </div>
    </div>
  )
}
