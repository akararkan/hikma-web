/* =========================================================
   Research detail page — /research/:id
   Live full research + realtime counter stream.

   MODERATION (src/lib/moderation.js). Two very different shapes meet on this
   page:

     · The PAPER. Publish (§6.3) is scored: it can be refused (400
       CONTENT_REJECTED — the paper stays a draft, nothing else changes), it can
       be "not yet" (400 CONTENT_UNDER_REVIEW, when a verdict on this exact text
       is already in flight — the one retryable refusal on the platform), or it
       can be HELD, which arrives as a perfectly ordinary 200 whose `status` is
       still "DRAFT". That last one is the only inferable hold on the wire
       (heldPublish), and it is why this page owns a re-check loop: nothing
       pushes a verdict, so a held paper polls itself until it flips.
     · COMMENTS. A held comment comes back byte-identical to a clean one — the
       DTO has no moderation field at all. So there is no badge to render here
       and we must not invent one; only the 400s are handled, and the author
       keeps seeing their own comment either way because the server's read
       filters carve the author out.
   ========================================================= */
import React from 'react'
import { canEditContent } from '../lib/roles.js'
import { useParams, useNavigate, useLocation, Link } from 'react-router-dom'
import { Icon, Verify, Avatar, MediaImage, fmt, linkify, bidiIsolate, showToast, pressKey } from '../components/ui.jsx'
import { MentionBox } from '../components/MentionBox.jsx'
import { openShare } from '../components/ShareSheet.jsx'
import { openReport } from '../components/ReportDialog.jsx'
import { uiPrompt, uiConfirm } from '../components/Dialog.jsx'
import { SourceRow } from '../components/Source.jsx'
import { openDocument } from '../components/DocumentReader.jsx'
import { isReadableInPage } from '../lib/documentKind.js'
import { ResearchComposeModal } from '../components/ResearchComposeModal.jsx'
import { RichText } from '../components/RichText.jsx'
import { VoicePlayer } from '../components/VoicePlayer.jsx'
import { PlayableVideo } from '../components/PlayableVideo.jsx'
import { EmptyState, ErrorState } from '../components/states.jsx'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { CommentSort } from '../components/nibras/CommentSort.jsx'
import { readCommentOrder, rememberCommentOrder, sortRequest, keepOwnComments, appendCommentPage } from '../lib/commentSort.js'
import { isNotFound, errorText, traceRef } from '../api/errors.js'
import { ModerationAlert, ModerationNotice, useHeldWatch } from '../components/Moderation.jsx'
import { isModerationError, isUnderReview, heldPublish, moderationText } from '../lib/moderation.js'
import { moderatedSubmit } from '../lib/textmod/check.js'
import { ModeratedText } from '../components/textmod/ModeratedText.jsx'
import { authorOf } from '../lib/userView.js'
import { makeZip, makeTarGz, saveBlob, safeEntryName, uniqueNames } from '../lib/archive.js'
import { useRealtime } from '../hooks/useRealtime.js'
import { useAuth } from '../context/AuthContext.jsx'
import { api, adapters, applyResearchDelta } from '../api/index.js'

/* tiny formatters used by the media gallery (file size + audio/video duration) */
const fmtBytes = (n) => {
  if (n == null || n < 0) return ''
  if (n < 1024) return `${n} B`
  const u = ['KB','MB','GB','TB']; let i = -1; let v = n
  do { v /= 1024; i++ } while (v >= 1024 && i < u.length - 1)
  return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${u[i]}`
}
const fmtDuration = (s) => {
  if (s == null || s < 0) return ''
  const m = Math.floor(s / 60), r = Math.round(s % 60)
  return `${m}:${String(r).padStart(2, '0')}`
}
/* File-type badge: the short uppercase extension, so each file reads like a document chip (PDF, DOCX, XLSX…). */
const fileExt = (m) => {
  const name = m.name || m.caption || ''
  const dot = name.lastIndexOf('.')
  if (dot > 0 && dot < name.length - 1) return name.slice(dot + 1).toUpperCase().slice(0, 4)
  if (m.mimeType?.includes('/')) return m.mimeType.split('/')[1].replace(/[^a-z0-9]/gi, '').toUpperCase().slice(0, 4)
  return m.type === 'DOCUMENT' ? 'DOC' : 'FILE'
}

/* Promo-video player. The FE just points <video> at r.videoPromoUrl (a direct
   URL per RESEARCH_API §5). It explicitly calls play() (the open was a user
   gesture, though autoplay-with-sound can still be refused — we swallow that and
   leave native controls). When the source itself can't be played, we surface the
   EXACT MediaError reason + the attempted URL, so a backend/CDN problem (private/
   unsigned URL, wrong content-type, expired link, or a relative path the SPA host
   answers with HTML) is diagnosable instead of a silent black box. */
const MEDIA_ERR_REASON = {
  1: 'Playback was aborted.',
  2: 'The video couldn’t be reached — a network error, 404, CORS block, or the server refused it.',
  3: 'The video is corrupt or uses a codec this browser can’t decode.',
  4: 'The link isn’t a playable video — wrong file type/content-type, an expired/unsigned URL, or the server returned a web page (index.html).',
}
function PromoVideo({ src, poster, onClose }) {
  const ref = React.useRef(null)
  const [err, setErr] = React.useState(null)
  const [blobSrc, setBlobSrc] = React.useState('')
  const [mutedHint, setMutedHint] = React.useState(false)
  const triedBlob = React.useRef(false)
  const playSrc = blobSrc || src

  React.useEffect(() => { setErr(null); setBlobSrc(''); triedBlob.current = false }, [src])
  React.useEffect(() => {
    const v = ref.current
    if (!v) return
    // Default to SOUND ON — the open was a user gesture, so most browsers allow
    // autoplay-with-sound. If a browser refuses (Firefox), fall back to MUTED
    // playback (always allowed) so it still plays, with a one-tap "Tap for sound".
    setMutedHint(false)
    v.muted = false
    const p = v.play()
    if (p && p.catch) p.catch(() => {
      v.muted = true
      setMutedHint(true)
      const m = v.play()
      if (m && m.catch) m.catch(() => { /* fully blocked — native controls remain */ })
    })
  }, [playSrc])
  React.useEffect(() => () => { if (blobSrc) URL.revokeObjectURL(blobSrc) }, [blobSrc])

  const onVideoError = async (e) => {
    const me = e.currentTarget?.error
    const code = me?.code || 0
    // One-shot recovery: refetch and replay as a correctly-typed blob. Fixes a
    // server that sends the mp4 with a wrong Content-Type (octet-stream / HTML)
    // when it allows cross-origin fetches. Harmless if it can't (→ diagnostic).
    if (!triedBlob.current && src && /^https?:/i.test(src)) {
      triedBlob.current = true
      try {
        const res = await fetch(src)
        if (res.ok) {
          const raw = await res.blob()
          const typed = raw.type.startsWith('video') ? raw : new Blob([raw], { type: 'video/mp4' })
          setBlobSrc(URL.createObjectURL(typed))
          return
        }
      } catch { /* CORS / network — fall through to the diagnostic */ }
    }
    console.warn('[research] promo video failed', { code, message: me?.message, src })
    setErr({ code })
  }

  if (err) {
    return (
      <div className="flex size-full flex-col items-center justify-center gap-2 p-6 text-center [&_.ico]:size-8">
        <span className="text-muted-foreground"><Icon name="video"/></span>
        <p className="text-base font-semibold text-foreground">This promo video couldn’t be played.</p>
        <p className="max-w-md text-sm text-muted-foreground">{MEDIA_ERR_REASON[err.code] || 'The video couldn’t be loaded.'}</p>
        {src && <Button asChild className="mt-2"><a href={src} target="_blank" rel="noreferrer"><Icon name="share"/>Open the video in a new tab</a></Button>}
        {src && <code className="mt-1 max-w-full truncate font-mono text-xs text-muted-foreground" title={src}>{src}</code>}
      </div>
    )
  }
  return (
    <>
      <PlayableVideo
        src={playSrc}
        poster={poster || undefined}
        className="size-full object-contain"
        controls
        playsInline
        preload="metadata"
        onError={onVideoError}
        onEnded={onClose}
        fallbackHref={src}
        modal
      />
      {mutedHint && (
        <Button variant="secondary" className="absolute bottom-16 start-4 h-11" onClick={() => { const v = ref.current; if (v) { v.muted = false; v.play?.() } setMutedHint(false) }}>
          <Icon name="volume"/>Tap for sound
        </Button>
      )}
    </>
  )
}

/* ---- presentation pieces (no data logic) ---- */
const FOCUS = 'outline-none focus-visible:ring-2 focus-visible:ring-ring'
const C_PAGE = 20                                                            // comments per request
/* The paper is plain reading text on the page (owner, 2026-12-29: no borders and no lines): no card around it and no
   rule between sections, only space. The rail panels are soft filled blocks, the one grouped surface on the page. */
const SHEET_TOP = 'overflow-hidden sm:rounded-card'
const SEC = 'scroll-mt-20 px-4 pt-8 sm:px-0 sm:pt-10'                        // one reading section
const PANEL = 'rounded-card bg-muted/60 p-4'                                   // one rail panel
const PANEL_H = 'mb-3 text-sm font-semibold text-foreground'
const ACT = 'h-11 sm:h-10'                                                   // labelled round action button
const CMT_BTN = cn('inline-flex h-9 items-center gap-1 rounded-pill px-2 font-semibold hover:text-foreground sm:h-7 [&_.ico]:size-3.5', FOCUS)
const FIELD = cn('h-11 w-full rounded-pill border border-transparent bg-muted px-4 text-callout text-foreground placeholder:text-placeholder', FOCUS)
const STATUS_ICON = { DRAFT:'doc', ARCHIVED:'lock', RETRACTED:'flag', PUBLISHED:'check' }
const STATUS_TONE = {
  PUBLISHED: 'bg-success-soft text-success',
  DRAFT:     'bg-muted text-muted-foreground',
  ARCHIVED:  'bg-muted text-muted-foreground',
  RETRACTED: 'bg-danger-soft text-danger',
}

function StatusPill({ status }) {
  const s = String(status || '')
  return (
    <span className={cn('inline-flex h-7 flex-none items-center gap-1 rounded-pill px-3 text-footnote font-semibold capitalize [&_.ico]:size-3.5', STATUS_TONE[s] || STATUS_TONE.DRAFT)}>
      <Icon name={STATUS_ICON[s] || 'doc'}/>{s.toLowerCase()}
    </span>
  )
}

function Banner({ icon, title, tone, children }) {
  const danger = tone === 'danger'
  return (
    <div className={cn('flex items-start gap-3 rounded-card p-3.5', danger ? 'bg-danger-soft' : 'bg-muted')}>
      <span className={cn('grid size-9 flex-none place-items-center rounded-full bg-background [&_.ico]:size-4', danger ? 'text-danger' : 'text-foreground')}><Icon name={icon}/></span>
      <div className="min-w-0">
        <b className={cn('block text-sm font-semibold', danger ? 'text-danger' : 'text-foreground')}>{title}</b>
        <p className="text-footnote leading-relaxed text-text-secondary">{children}</p>
      </div>
    </div>
  )
}

/* Shaped like the page it stands in for: cover, title lines, author, a block of text. */
function DetailSkeleton() {
  return (
    <div className="nb mx-auto w-full min-w-0 max-w-[45rem] pb-24 sm:px-6 lg:max-w-[70rem]" aria-busy="true" aria-label="Loading research…">
      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-x-6">
        <div className="min-w-0 pt-16">
          <Skeleton className="aspect-video w-full rounded-none sm:aspect-[2/1] sm:rounded-card"/>
          <div className="flex flex-col gap-3 px-4 pt-5 sm:px-0">
            <Skeleton className="h-4 w-48"/>
            <Skeleton className="h-8 w-11/12"/><Skeleton className="h-8 w-3/5"/>
            <div className="flex items-center gap-3 pt-2">
              <Skeleton className="size-11 flex-none rounded-full"/>
              <div className="flex flex-1 flex-col gap-2"><Skeleton className="h-3.5 w-2/5"/><Skeleton className="h-3 w-1/4"/></div>
            </div>
            <Skeleton className="mt-3 h-10 w-full rounded-pill"/>
            <Skeleton className="mt-6 h-3.5 w-full"/><Skeleton className="h-3.5 w-full"/><Skeleton className="h-3.5 w-4/5"/>
          </div>
        </div>
        <div className="hidden flex-col gap-4 pt-16 lg:flex"><Skeleton className="h-40 rounded-card"/><Skeleton className="h-32 rounded-card"/></div>
      </div>
    </div>
  )
}

export function ResearchDetailPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const { user } = useAuth()
  const meId = user?.id
  const [r, setR] = React.useState(null)
  const [loading, setLoading] = React.useState(true)
  const [loadErr, setLoadErr] = React.useState(null)        // 404 → tombstone; anything else → retry + traceId (error guide §2.5)
  const [retryTick, setRetryTick] = React.useState(0)
  const [me, setMe] = React.useState({ liked:false, saved:false })
  const [comments, setComments] = React.useState([])
  const [cText, setCText] = React.useState('')
  const [cFile, setCFile] = React.useState(null); const cFileRef = React.useRef(null)
  const [replyTo, setReplyTo] = React.useState(null)
  const [replyText, setReplyText] = React.useState('')
  /* Who the open reply answers — drives the "@handle " prefill, the composer
     placeholder, and the send-time re-prepend. Distinct from `replyTo`
     because replying to a nested reply still posts under the PARENT comment
     (depth-1 thread) while naming the reply's author. */
  const [replyHandle, setReplyHandle] = React.useState(null)
  const [editing, setEditing] = React.useState(false)
  const [showVideo, setShowVideo] = React.useState(false)
  const [lightbox, setLightbox] = React.useState(-1)         // index into image-only media (-1 = closed)
  const [sources, setSources] = React.useState([])           // authoritative, ordered list (§ /sources endpoint)
  // Reading chrome: TOC scrollspy, top progress bar, back-to-top FAB
  const pageRef = React.useRef(null)
  const [activeSec, setActiveSec] = React.useState('')
  const [progress, setProgress] = React.useState(0)
  const [showFab, setShowFab] = React.useState(false)
  const [followed, setFollowed] = React.useState(null)       // author follow state: null = unknown, true/false once socialStatus resolves
  const [archFmt, setArchFmt] = React.useState('zip')        // bundle format for "Download all"
  const [packing, setPacking] = React.useState('')           // '' = idle, else progress label
  /* ---- moderation ---- */
  // The composer navigates here with this flag after a publish IT saw come back
  // held. Without it the author presses "Publish now" in the modal and lands on
  // a page that simply says "Draft", with nothing to explain the contradiction.
  const [held, setHeld] = React.useState(() => !!location.state?.moderationHeld)
  const [modErr, setModErr] = React.useState(null)           // a refused publish — shown verbatim, never as a toast
  const [cErr, setCErr] = React.useState(null)               // comment composer refusal
  const [replyErr, setReplyErr] = React.useState(null)       // reply composer refusal (one reply box is open at a time)
  const [cBusy, setCBusy] = React.useState(false)            // in-flight guards: the box-clear used to be the only one
  const [replyBusy, setReplyBusy] = React.useState(false)
  const [cmtErr, setCmtErr] = React.useState(null)           // { id, error } — a refused comment EDIT, pinned to its row

  /* ---- comment order ----
     GET /researches/{id}/comments?sort= orders the whole list on the server (relevant | newest | oldest) and pages it,
     so one page is asked for at a time and "Show more comments" reads the next one in the same order. A comment the
     viewer has just written stays first whatever the order; a slow answer for the previous order is dropped (`cReq`). */
  const [cSort, setCSort] = React.useState(() => readCommentOrder('research'))
  const cSortRef = React.useRef(cSort)
  const [cMore, setCMore] = React.useState(false)            // the server has further pages
  const [cLoading, setCLoading] = React.useState(false)
  const cReq = React.useRef(0)
  const cPage = React.useRef(0)                              // the next page number to ask for
  const ownC = React.useRef(new Set())                       // ids of comments the viewer wrote since this page loaded
  const commentsRef = React.useRef(comments)
  React.useEffect(() => { commentsRef.current = comments }, [comments])
  const loadComments = React.useCallback(async ({ more = false } = {}) => {
    const sort = sortRequest('research', cSortRef.current).param
    const ask = ++cReq.current
    setCLoading(true)
    try {
      const page = more ? cPage.current : 0
      const res = await api.research.comments(id, { page, size: C_PAGE, sort })
      if (ask !== cReq.current) return
      const rows = (res?.content || res || []).map(adapters.researchCommentFrom)
      cPage.current = page + 1
      const prev = commentsRef.current
      setComments(more ? appendCommentPage(prev, rows) : keepOwnComments(rows, prev, ownC.current, 'start'))
      setCMore(res?.last === false)
    } catch { /* the list stays as it was */ }
    finally { if (ask === cReq.current) setCLoading(false) }
  }, [id])
  const changeCommentSort = (order) => {
    const next = rememberCommentOrder('research', order)
    cSortRef.current = next
    setCSort(next)
    loadComments()
  }
  const loadResearch = React.useCallback((recordView = false) => {
    return api.research.get(id).then(full => {
      const mapped = adapters.researchDetailFrom(full)
      setR(mapped); setMe({ liked: mapped.liked, saved: mapped.saved })
      if (recordView) api.research.recordView(id).catch(() => {})
      return mapped
    })
  }, [id])

  React.useEffect(() => {
    let alive = true
    setLoading(true)
    setLoadErr(null)
    ownC.current = new Set()
    loadResearch(true).then(() => { if (alive) loadComments() }).catch((e) => { if (alive) { setLoadErr(e); setR(false) } }).finally(() => { if (alive) setLoading(false) })
    // Authoritative, displayOrder-sorted source list (public, block-aware).
    api.research.sources(id).then(s => { if (alive && s?.length) setSources(s) }).catch(() => {})
    return () => { alive = false }
  }, [id, loadResearch, loadComments, retryTick])

  // Follow state for the research author — hydrate once from socialStatus (skip
  // our own work and anonymous viewers). Mirrors the reels follow model.
  React.useEffect(() => {
    const aid = r?.author
    if (!aid || !meId || String(aid) === String(meId)) return
    let alive = true
    api.users.socialStatus(aid).then(s => { if (alive) setFollowed(!!s.isFollowing) }).catch(() => { if (alive) setFollowed(false) })
    return () => { alive = false }
  }, [r?.author, meId])

  // SSE delta model (REALTIME_FRONTEND_GUIDE §4): events carry NO counter values —
  // apply +1/-1 locally by type. Own actions are skipped (actorId === me) because the
  // optimistic handlers (react/save/cite/download/comment) already applied them; the
  // comment list also dedups by id, so an echoed own comment can never double.
  useRealtime('researches', r ? id : null, {
    onEvent: (evt) => {
      const t = evt.eventType

      // lifecycle — no optimistic counterpart, handle regardless of actor.
      if (t === 'RESEARCH_UPDATED' || t === 'RESEARCH_PUBLISHED') { loadResearch().catch(() => {}); return }
      if (t === 'RESEARCH_DELETED') { showToast('Research removed'); navigate('/research'); return }

      // own action echo → fully applied optimistically already, ignore it.
      if (evt.actorId && meId && evt.actorId === meId) return

      // counter deltas
      setR(prev => prev ? { ...prev, metrics: applyResearchDelta(prev.metrics, evt) } : prev)

      // comment stream (others only)
      const parent = evt.parentCommentId || null
      const c = evt.comment ? adapters.researchCommentFrom(evt.comment) : null
      const mergeC = (fresh, prevC) => prevC ? { ...fresh, liked: prevC.liked } : fresh   // keep this viewer's like state
      if (c && (t === 'COMMENT_CREATED' || t === 'REPLY_CREATED')) {
        if (parent) setComments(cs => cs.map(x => x.id === parent ? { ...x, replyCount: (x.replyCount || 0) + 1, replies: [...(x.replies || []).filter(rr => rr.id !== c.id), c] } : x))
        else setComments(cs => cs.some(x => x.id === c.id) ? cs : [c, ...cs])
      } else if (c && t === 'COMMENT_EDITED') {
        setComments(cs => cs.map(x => x.id === c.id ? mergeC(c, x) : { ...x, replies: (x.replies || []).map(rr => rr.id === c.id ? mergeC(c, rr) : rr) }))
      } else if (t === 'COMMENT_DELETED') {
        const cid = evt.commentId
        setComments(cs => parent ? cs.map(x => x.id === parent ? { ...x, replies: (x.replies || []).filter(rr => rr.id !== cid), replyCount: Math.max(0, (x.replyCount || 0) - 1) } : x) : cs.filter(x => x.id !== cid))
      } else if (t === 'COMMENT_REACTION_ADDED' || t === 'COMMENT_REACTION_REMOVED') {
        const cid = evt.commentId
        if (cid) {
          const d = t === 'COMMENT_REACTION_ADDED' ? 1 : -1
          setComments(cs => cs.map(x => x.id === cid
            ? { ...x, likes: Math.max(0, (x.likes || 0) + d) }
            : { ...x, replies: (x.replies || []).map(rr => rr.id === cid ? { ...rr, likes: Math.max(0, (rr.likes || 0) + d) } : rr) }))
        }
      }
    },
  })

  // Esc closes the inline video promo OR the image lightbox; arrows page the lightbox
  React.useEffect(() => {
    if (!showVideo && lightbox < 0) return
    const onKey = (e) => {
      if (e.key === 'Escape') { setShowVideo(false); setLightbox(-1) }
      if (lightbox >= 0 && e.key === 'ArrowRight') setLightbox(i => (i + 1) % (r?.mediaFiles?.filter(m => m.type === 'IMAGE').length || 1))
      if (lightbox >= 0 && e.key === 'ArrowLeft')  setLightbox(i => {
        const n = r?.mediaFiles?.filter(m => m.type === 'IMAGE').length || 1
        return (i - 1 + n) % n
      })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [showVideo, lightbox, r])

  // Reading chrome — top progress bar + back-to-top button on window scroll, and a
  // scrollspy that lights the active "On this page" entry. Re-runs when the set of
  // sections changes (content loaded).
  const hasDesc = !!(r && (r.descriptionHtml || r.description))
  React.useEffect(() => {
    const root = pageRef.current
    if (loading || !r || !root) return
    const onScroll = () => {
      const d = document.documentElement
      const top = d.scrollTop || document.body.scrollTop
      const max = d.scrollHeight - d.clientHeight
      setProgress(max > 0 ? Math.min(1, Math.max(0, top / max)) : 0)
      setShowFab(top > 600)
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    onScroll()
    const spy = new IntersectionObserver(
      (es) => es.forEach(e => { if (e.isIntersecting) setActiveSec(e.target.getAttribute('data-sec')) }),
      { rootMargin: '-22% 0px -68% 0px', threshold: 0 })
    root.querySelectorAll('[data-sec]').forEach(el => spy.observe(el))
    return () => { window.removeEventListener('scroll', onScroll); spy.disconnect() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, r?.id, hasDesc, r?.mediaFiles?.length, r?.contributors?.length, comments.length, sources.length])

  const scrollToSec = (secId) => {
    const el = pageRef.current?.querySelector(`#${secId}`)
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const isAuthor = !!r && canEditContent(user, r)

  /* A held paper clears on its own and NOTHING pushes: there is no moderation
     event on any stream, and the RESEARCH_PUBLISHED event that eventually fires
     only helps if the SSE connection survived the wait. So the paper re-fetches
     itself on the shared back-off (front-loaded, ending at the RESEARCH ceiling
     of 60s) until its status stops being DRAFT. Author-only: nobody else can
     even read a held paper — the server 404s them. */
  const recheckHold = React.useCallback(async () => {
    const mapped = await loadResearch()
    if (mapped && String(mapped.status || '').toUpperCase() !== 'DRAFT') {
      setHeld(false)
      // The author sat on this page watching the hold — say so when it lands.
      showToast('Your research is published — everyone can see it now.')
    }
  }, [loadResearch])
  useHeldWatch(held && isAuthor, 'RESEARCH', recheckHold)

  // Follow / unfollow the author — optimistic toggle, rolls back on failure (reels model).
  const toggleFollow = () => {
    const aid = r?.author
    if (!aid) return
    const now = !followed
    setFollowed(now)
    ;(now ? api.users.follow(aid) : api.users.unfollow(aid)).catch(() => setFollowed(!now))
  }
  const goAuthor = () => { if (r?.author) navigate(`/u/${r.author}`) }
  // lifecycle endpoints (§6.3-6.7) return the updated ResearchResponse → patch
  // the header (status pill, minted ircId) in place; keep live SSE counters.
  const lifecycle = (fn, label) => fn(id).then(updated => {
    /* Publish is the only scored transition here, and a HOLD arrives looking
       exactly like a success: 200, but the paper is still a DRAFT. Every other
       endpoint on this list returns the status it promises, so heldPublish can
       only ever be true on the publish path — and DRAFT-after-publish has no
       other cause. */
    const wasHeld = fn === api.research.publish && heldPublish(updated)
    setModErr(null); setHeld(wasHeld)
    showToast(wasHeld ? 'Sent for checking' : label)
    if (updated && updated.id) {
      const mapped = adapters.researchDetailFrom(updated)
      setR(prev => prev ? { ...mapped, metrics: prev.metrics } : mapped)
    } else loadResearch()
  }).catch(e => {
    /* A refusal gets the server's own sentence and the appeal link, on the page,
       for as long as the author wants to read it — a 2.2s toast is the wrong
       vessel for the only explanation they will ever be given. */
    if (isModerationError(e)) { setModErr(e); return }
    showToast(e?.message || 'Action failed')
  })
  const publish   = () => lifecycle(api.research.publish, 'Published')
  const unpublish = () => lifecycle(api.research.unpublish, 'Moved back to draft')
  const archive   = () => lifecycle(api.research.archive, 'Archived')
  const retract = async () => {
    const ok = await uiConfirm({ title:'Retract this research?', message:'It stays publicly readable with a retraction banner — citations to it remain valid.', confirmLabel:'Retract', danger:true, icon:'flag' })
    if (ok) lifecycle(api.research.retract, 'Retracted')
  }
  const unretract = async () => {
    const ok = await uiConfirm({ title:'Lift the retraction?', message:'The retraction banner will be removed and the paper returns to its published state. Use this only if the retraction was made in error.', confirmLabel:'Unretract', icon:'flag' })
    if (ok) lifecycle(api.research.unretract, 'Retraction lifted')
  }
  const removeResearch = async () => {
    const ok = await uiConfirm({ title:'Delete this research permanently?', message:'This cannot be undone. Sources, contributors, media, comments and all engagement are removed too.', confirmLabel:'Delete forever', danger:true, icon:'close' })
    if (!ok) return
    api.research.remove(id).then(() => { showToast('Research deleted'); navigate('/research') }).catch(e => showToast(e?.message || 'Could not delete'))
  }

  // own actions aren't echoed back on the stream (§20.1 actor-suppression) → bump the count optimistically
  const react = () => { const liked = me.liked; setMe(s => ({ ...s, liked:!liked })); setR(p => p && ({ ...p, metrics:{ ...p.metrics, reactions: Math.max(0, p.metrics.reactions + (liked?-1:1)) } })); (liked ? api.research.unreact(id) : api.research.react(id)).catch(() => {}) }
  const save = () => { const saved = me.saved; setMe(s => ({ ...s, saved:!saved })); setR(p => p && ({ ...p, metrics:{ ...p.metrics, saves: Math.max(0, p.metrics.saves + (saved?-1:1)) } })); showToast(saved ? 'Removed from saved' : 'Saved'); (saved ? api.research.unsave(id) : api.research.save(id)).catch(() => {}) }
  const downloadMedia = async (mediaId) => {
    try {
      const res = await api.research.download(id, mediaId)   // §18.2 → { url } (url null when no mediaId)
      setR(p => p && ({ ...p, metrics:{ ...p.metrics, downloads:(p.metrics.downloads||0)+1 } }))   // own action isn't echoed (§20.1) → reflect it now
      const url = typeof res === 'string' ? res : res?.url
      const m = (r?.mediaFiles || []).find(f => f.id === mediaId)
      /* A PDF is read here, in the page (owner, 2026-12-27); other files download. */
      if (url && url.startsWith('http') && openDocument({ url, name: m?.name, mime: m?.mimeType, size: m?.fileSize })) return
      if (url && url.startsWith('http')) { showToast('Download ready'); window.open(url, '_blank') }
      else showToast('Download recorded')
    } catch { showToast('Download unavailable') }
  }
  // Bundle every attached file into one archive. Each file already has its own
  // per-row download, so the rail button packs them all instead of duplicating
  // the single-PDF action. Resolves each signed URL (§18.2), fetches the bytes,
  // and writes a ZIP or TAR.GZ client-side. If the bytes can't be read
  // cross-origin, fall back to opening each file individually.
  // Read one file's bytes. The media DTO's own `url` is same-origin
  // (/api/v1/media/…) so fetch() can read it; the URL returned by the
  // POST /download endpoint may be an external signed URL that CORS blocks —
  // so that one is only a fallback. The POST still fires either way because
  // it is what records the download metric.
  const fetchFileBytes = async (m) => {
    const candidates = []
    if (m.url) candidates.push(m.url)
    try {
      const res = await api.research.download(id, m.id)
      const signed = typeof res === 'string' ? res : res?.url
      if (signed) candidates.push(signed)
    } catch { /* metric/record failed — the direct URL may still work */ }
    for (const url of candidates) {
      try {
        const resp = await fetch(url)
        if (resp.ok) return new Uint8Array(await resp.arrayBuffer())
      } catch { /* CORS or network — try the next candidate */ }
    }
    return null
  }

  const downloadAll = async () => {
    const list = (r?.mediaFiles || []).filter(m => m.type === 'DOCUMENT' || m.type === 'OTHER')
    if (!list.length) return
    setPacking('Preparing…')
    try {
      const picked = []
      const failed = []
      for (let i = 0; i < list.length; i++) {
        setPacking(`Fetching ${i + 1}/${list.length}…`)
        const bytes = await fetchFileBytes(list[i])
        if (bytes) picked.push({ raw: bytes, name: safeEntryName(list[i].name || list[i].caption, `file-${i + 1}`) })
        else failed.push(list[i].name || `file ${i + 1}`)
      }
      if (!picked.length) { showToast('Could not read these files to bundle them'); return }

      setPacking('Packing…')
      const names = uniqueNames(picked.map(p => p.name))
      const entries = picked.map((p, i) => ({ name: names[i], bytes: p.raw }))
      const base = safeEntryName(r?.title, 'research').slice(0, 60) || 'research'
      let blob, ext
      if (archFmt === 'zip') { blob = await makeZip(entries); ext = 'zip' }
      else { const t = await makeTarGz(entries); blob = t.blob; ext = t.ext }
      saveBlob(blob, `${base}.${ext}`)
      setR(p => p && ({ ...p, metrics:{ ...p.metrics, downloads:(p.metrics.downloads || 0) + entries.length } }))
      showToast(failed.length
        ? `Downloaded ${entries.length} of ${list.length} as .${ext} — ${failed.length} unreadable`
        : `Downloaded ${entries.length} file${entries.length > 1 ? 's' : ''} as .${ext}`)
    } catch {
      showToast('Could not build the archive')
    } finally { setPacking('') }
  }
  // render a comment's attached media / voice (§5 CommentResponse)
  const commentMedia = (c) => (<>
    {c.mediaUrl && (c.mediaType === 'VIDEO'
      ? <video className="mt-2 w-full max-w-sm rounded-card bg-muted" src={c.mediaUrl} poster={c.mediaThumbnailUrl || undefined} controls playsInline/>
      : <MediaImage className="mt-2 w-full max-w-sm rounded-card" src={c.mediaUrl}/>)}
    {c.voiceUrl && <VoicePlayer src={c.voiceUrl} duration={c.voiceDurationSeconds} className="vnp-flush"/>}
  </>)
  const copyCite = () => { navigator.clipboard?.writeText(r.citation); showToast('Citation copied') }
  const cite = () => { setR(p => p && ({ ...p, metrics:{ ...p.metrics, citations:p.metrics.citations + 1 } })); api.research.cite(id).then(() => showToast('Recorded — thank you for citing')).catch(() => {}) }

  /* ---- comments (§17) ----
     A held comment is INDISTINGUISHABLE from a clean one on the wire:
     CommentResponse carries no moderation field (its `isHidden` is the admin
     hide flag, not this). So these handlers do the 400 half of the contract
     only — no badge, no "checking" chip, because any we drew would be a guess,
     and a wrong guess marks clean content as held. The author sees their own
     held comment regardless; the server's read filter carves them out. */
  const bumpC = (d) => setR(p => p && ({ ...p, metrics:{ ...p.metrics, comments: Math.max(0, p.metrics.comments + d) } }))
  const addComment = async () => {
    const v = cText.trim(); const file = cFile
    /* The box-clear used to double as the in-flight guard; now that it only
       happens on success, a second Enter (or a second click) while the first
       request is still open would post the comment twice. */
    if ((!v && !file) || cBusy) return
    setCErr(null); setCBusy(true)
    try {
      /* Text moderation v2: the advisory nudge first (a media-only comment has no text to check), then the write. */
      const out = await moderatedSubmit({
        surface: 'comment', text: v, nudge: !!v,
        write: async () => {
          if (file) {   // §17.3 multipart: data JSON + media (image/video) or voice (audio)
            const fd = new FormData()
            fd.append('data', new Blob([JSON.stringify({ content: v, parentId: null })], { type: 'application/json' }))
            fd.append(file.type.startsWith('audio') ? 'voice' : 'media', file)
            return api.research.addCommentUpload(id, fd)
          }
          return api.research.addComment(id, v)
        },
      })
      if (out.status === 'edit') return                       // "Edit": the draft stays in the box
      const mine = adapters.researchCommentFrom(out.value)
      ownC.current.add(mine.id)                               // stays first whatever order is picked next
      setComments(cs => [mine, ...cs]); if (!out.held) bumpC(1)   // a HELD comment is the author's alone ("Under review") and is not counted
      /* Cleared HERE, not before the await. The old order threw the author's
         comment away the instant anything failed — which is survivable for a
         network blip and inexcusable for a moderation refusal, where the whole
         point is that they can edit what they wrote and send it again. */
      setCText(''); setCFile(null)
    } catch (e) {
      if (isModerationError(e)) { setCErr(e); return }
      showToast(e?.code === 'COMMENTS_DISABLED' ? 'Comments are turned off' : 'Could not comment')
    } finally {
      setCBusy(false)          // finally, not a tail call — the moderation arm returns early
    }
  }
  const submitReply = async (c) => {
    const raw = replyText.trim(); if (!raw || replyBusy) return
    /* The box prefills "@handle " but the author can edit it away mid-thought —
       re-prepend at send time so the reply always names who it answers (same
       belt-and-braces as PostPage). */
    const v = replyHandle && !new RegExp(`^@${replyHandle}(\\s|$)`, 'i').test(raw)
      ? `@${replyHandle} ${raw}` : raw
    setReplyErr(null); setReplyBusy(true)
    try {
      const out = await moderatedSubmit({ surface: 'reply', text: v, parentId: String(c.id), write: () => api.research.addComment(id, v, c.id) })
      if (out.status === 'edit') return                            // "Edit": the reply box stays open with the text
      const rep = adapters.researchCommentFrom(out.value)
      setComments(cs => cs.map(x => x.id===c.id ? { ...x, replyCount:(x.replyCount||0)+(out.held ? 0 : 1), replies:[...(x.replies||[]), rep] } : x)); if (!out.held) bumpC(1)
      setReplyText(''); setReplyTo(null); setReplyHandle(null)   // same rule as above: only a saved reply clears the box
    } catch (e) {
      if (isModerationError(e)) { setReplyErr(e); return }   // box stays open with the text in it
      showToast('Could not reply')
    } finally {
      setReplyBusy(false)
    }
  }
  const reactComment = (c, parentId = null) => {
    const flip = (x) => ({ ...x, liked:!x.liked, likes:x.likes + (x.liked?-1:1) })
    setComments(cs => cs.map(x => parentId ? (x.id===parentId ? { ...x, replies:x.replies.map(rr => rr.id===c.id ? flip(rr) : rr) } : x) : (x.id===c.id ? flip(x) : x)))
    ;(c.liked ? api.research.unreactComment(id, c.id) : api.research.reactComment(id, c.id)).catch(() => {})
  }
  const editComment = async (c, parentId = null) => {
    /* uiPrompt destroys the draft — anything typed is gone by the time a
       refusal lands. So the prompt LOOPS, pre-filled with the refused text and
       the server's sentence above the field, until it saves or the author
       cancels (the same shape as ProfilePage.addHighlight). */
    let draft = c.body
    let notice = null
    for (;;) {
      const v = await uiPrompt({ title:'Edit comment', label:'Comment text', initial:draft, multiline:true, icon:'compose', confirmLabel:'Save', message: notice || undefined })
      if (v === null) return
      const nv = v.trim(); if (!nv) return
      setCmtErr(null)
      try {
        const out = await moderatedSubmit({ surface: parentId ? 'reply' : 'comment', text: nv, parentId: parentId ? String(parentId) : undefined, write: () => api.research.editComment(id, c.id, nv) })
        if (out.status === 'edit') { draft = nv; continue }     // "Edit": the prompt opens again with what was typed
        /* Patched only after the server accepts it. The old code patched first and
           never reverted, so a refused edit sat on screen looking saved — the one
           failure mode that actively lies to the author, since the backend rolled
           the row back to its previous body. */
        setComments(cs => cs.map(x => parentId ? (x.id===parentId ? { ...x, replies:x.replies.map(rr => rr.id===c.id ? { ...rr, body:nv, edited:true } : rr) } : x) : (x.id===c.id ? { ...x, body:nv, edited:true } : x)))
        return
      } catch (e) {
        if (isModerationError(e)) { draft = nv; notice = moderationText(e); continue }
        showToast('Could not edit')
        return
      }
    }
  }
  const deleteComment = async (c, parentId = null) => {
    const ok = await uiConfirm({ title:'Delete this comment?', confirmLabel:'Delete', danger:true, icon:'close' })
    if (!ok) return
    setComments(cs => parentId ? cs.map(x => x.id===parentId ? { ...x, replies:x.replies.filter(rr => rr.id!==c.id), replyCount:Math.max(0,(x.replyCount||0)-1) } : x) : cs.filter(x => x.id!==c.id))
    bumpC(-1); api.research.deleteComment(id, c.id).catch(() => {})
  }

  if (loading) return <DetailSkeleton/>
  if (!r) return (
    <div className="main center"><div className="col-main">
      {loadErr && !isNotFound(loadErr)
        ? <ErrorState message={errorText(loadErr, 'Could not load this research.')} traceId={traceRef(loadErr)} onRetry={() => setRetryTick(t => t + 1)}/>
        : <EmptyState icon="research" title="This research is no longer available" sub="It may have been unpublished or removed, or the link is stale."/>}
    </div></div>
  )

  const u = authorOf(r)

  // Media grouped once — drives both the table of contents and the sections.
  const media  = (r.mediaFiles || []).slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
  const images = media.filter(m => m.type === 'IMAGE')
  const videos = media.filter(m => m.type === 'VIDEO')
  const audios = media.filter(m => m.type === 'AUDIO')
  const files  = media.filter(m => m.type === 'DOCUMENT' || m.type === 'OTHER')
  const srcList = sources.length ? sources : (r.sources || [])

  // Table of contents — only the sections that actually render, in reading order.
  const toc = [
    { id:'rd-abstract', label:'Abstract' },
    hasDesc                && { id:'rd-description',  label:'Description' },
    images.length          && { id:'rd-figures',      label:'Figures',      n:images.length },
    videos.length          && { id:'rd-videomat',     label:'Video',        n:videos.length },
    audios.length          && { id:'rd-audiomat',     label:'Audio',        n:audios.length },
    files.length           && { id:'rd-files',        label:'Files',        n:files.length },
    r.contributors?.length && { id:'rd-contributors', label:'Contributors', n:r.contributors.length },
    srcList.length         && { id:'rd-sources',      label:'Sources',      n:srcList.length },
    r.citation             && { id:'rd-cite',         label:'Cite' },
    { id:'rd-comments', label:'Comments', n:r.metrics.comments },
  ].filter(Boolean)

  const share = () => openShare({ kind:'research', id, title:r.title })
  const copyCode = () => { navigator.clipboard?.writeText(r.irc); showToast('Code copied') }
  const myInitial = (user?.full || 'Y').slice(0, 1).toUpperCase()
  const mediaMeta = (m) => [m.mimeType, fmtBytes(m.fileSize), fmtDuration(m.duration)].filter(Boolean).join(' · ')

  const head = (title, n, extra) => (
    <div className="mb-4 flex flex-wrap items-center gap-x-2 gap-y-2">
      <h2 className="text-xl font-semibold text-foreground">{title}</h2>
      {n != null && <span className="text-sm tabular-nums text-muted-foreground">{n}</span>}
      {extra && <div className="ms-auto flex flex-wrap items-center gap-2">{extra}</div>}
    </div>
  )

  /* One comment or reply. `parent` is the top-level comment a reply hangs under: replying to a reply still posts
     under that parent (depth-1 thread) while naming the reply's author — the PostPage pattern. */
  const commentRow = (c, parent = null) => {
    const cu = c._author
    const own = canEditContent(user, c)
    const goCu = () => c.author && navigate(`/u/${c.author}`)
    const openReply = () => {
      /* Moving or closing the reply box drops any standing refusal with it: `replyText` is shared across
         comments, so a refusal left behind would render under a DIFFERENT comment's empty box. */
      const thread = parent || c
      const closing = !parent && replyTo === c.id
      setReplyErr(null)
      setReplyTo(closing ? null : thread.id)
      setReplyHandle(closing ? null : cu.handle)
      setReplyText(closing ? '' : `@${cu.handle} `)   // name who this answers; editable
    }
    return (
      <div key={c.id} className={cn('flex gap-2.5', parent ? 'mt-3' : 'mt-5')}>
        <span aria-hidden="true" className="flex-none cursor-pointer" onClick={goCu}><Avatar initials={cu.initials} color={cu.avc} size={parent ? 28 : 36} src={cu.profileImage}/></span>
        <div className="min-w-0 flex-1">
          <div className="inline-block max-w-full rounded-2xl bg-muted px-3.5 py-2.5">
            <div role="button" tabIndex={0} onKeyDown={pressKey} onClick={goCu}
              className={cn('flex w-fit cursor-pointer items-center gap-1 rounded-sm text-sm font-semibold text-foreground hover:underline', FOCUS)}>{cu.full}{cu.verified && <Verify/>}</div>
            <ModeratedText item={c} own={own}><p dir="auto" className="whitespace-pre-wrap break-words text-callout leading-relaxed text-foreground">{linkify(c.body)}</p></ModeratedText>
            {commentMedia(c)}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-1 ps-1 text-footnote text-muted-foreground">
            <button type="button" className={cn(CMT_BTN, c.liked && 'text-like [&_.ico]:fill-current')} aria-pressed={!!c.liked} aria-label="Like" onClick={() => reactComment(c, parent?.id || null)}><Icon name="heart"/>{c.likes || 0}</button>
            <button type="button" className={CMT_BTN} onClick={openReply}>Reply</button>
            {own && <button type="button" className={CMT_BTN} onClick={() => editComment(c, parent?.id || null)}>Edit</button>}
            {own && <button type="button" className={cn(CMT_BTN, 'text-danger')} onClick={() => deleteComment(c, parent?.id || null)}>Delete</button>}
            {/* `subject` shows the comment's own text on the dialog's plate — see PostPage */}
            {!own && c.id && <button type="button" className={CMT_BTN} onClick={() => openReport({ targetType:'COMMENT', targetId:c.id, targetLabel: parent ? 'this reply' : 'this comment', subject:c.body })}>Report</button>}
            <span className="px-1.5">{c.time}{c.edited ? ' · edited' : ''}</span>
          </div>
          {cmtErr?.id === c.id && <ModerationAlert error={cmtErr.error} onDismiss={() => setCmtErr(null)}/>}

          {!parent && replyTo === c.id && (
            <div className="mt-2 flex items-center gap-2">
              <Avatar initials={myInitial} color="var(--primary)" size={28} src={user?.profileImage}/>
              <div className="min-w-0 flex-1">
                <MentionBox className={FIELD} autoFocus placeholder={`Replying to @${replyHandle || cu.handle}…`} value={replyText} onChange={e => setReplyText(e.target.value)} onKeyDown={e => { if (e.key==='Enter') submitReply(c); if (e.key==='Escape') { setReplyTo(null); setReplyText(''); setReplyHandle(null); setReplyErr(null) } }}/>
              </div>
              <Button size="icon" className="size-11 flex-none sm:size-10" aria-label="Send" disabled={replyBusy || !replyText.trim()} onClick={() => submitReply(c)}><Icon name="send"/></Button>
            </div>
          )}
          {!parent && replyTo === c.id && replyErr && <ModerationAlert error={replyErr} onDismiss={() => setReplyErr(null)}/>}

          {!parent && (c.replies || []).map(rr => commentRow(rr, c))}
        </div>
      </div>
    )
  }

  return (
    <>
    <div ref={pageRef} className="nb mx-auto w-full min-w-0 max-w-[45rem] pb-24 sm:px-6 lg:max-w-[70rem]">
      <div className="fixed start-0 top-0 z-50 h-0.5 bg-primary" style={{ width: `${progress * 100}%` }} aria-hidden="true"/>

      <div className="items-start lg:grid lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-x-6">

        {/* ── head: toolbar, status, cover, title, author, code, actions ── */}
        <div className="min-w-0 lg:col-start-1 lg:row-start-1">
          <div className="flex min-h-16 items-center gap-2 px-2 py-2 sm:px-0">
            <Button variant="ghost" className="h-11 px-3 sm:h-9" onClick={() => navigate('/research')}><Icon name="chevleft" className="rtl:-scale-x-100"/>Research</Button>
            <span className="flex-1"/>
            {isAuthor && (
              <>
                <Button variant="secondary" className="h-11 sm:h-9" onClick={() => setEditing(true)}><Icon name="compose"/>Edit</Button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="secondary" size="icon" className="size-11 sm:size-9" aria-label="Manage this paper" title="Manage this paper"><Icon name="more"/></Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="min-w-48">
                    {r.status === 'DRAFT'     && <DropdownMenuItem onSelect={publish}><Icon name="upload"/>Publish</DropdownMenuItem>}
                    {r.status === 'PUBLISHED' && <DropdownMenuItem onSelect={unpublish}><Icon name="download"/>Unpublish</DropdownMenuItem>}
                    {r.status !== 'ARCHIVED'  && <DropdownMenuItem onSelect={archive}><Icon name="bookmark"/>Archive</DropdownMenuItem>}
                    {r.status !== 'RETRACTED' && <DropdownMenuItem onSelect={retract}><Icon name="flag"/>Retract</DropdownMenuItem>}
                    {r.status === 'RETRACTED' && <DropdownMenuItem onSelect={unretract}><Icon name="check"/>Unretract</DropdownMenuItem>}
                    <DropdownMenuSeparator/>
                    <DropdownMenuItem variant="destructive" onSelect={removeResearch}><Icon name="trash"/>Delete</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </>
            )}
          </div>

          <div className="flex flex-col gap-3 px-4 empty:hidden sm:px-0 [&:not(:empty)]:pb-4">
            {/* A refused (or still-in-flight) publish, in the server's own words.
                CONTENT_UNDER_REVIEW is the single moderation answer worth retrying —
                it means "a verdict on this exact text hasn't landed yet", not "no" —
                so it is the only one that gets a button. */}
            {isAuthor && modErr && (
              <ModerationAlert error={modErr} onRetry={isUnderReview(modErr) ? publish : undefined} onDismiss={() => setModErr(null)}/>
            )}
            {r.status === 'RETRACTED' && (
              <Banner icon="flag" tone="danger" title="Retracted">This work has been retracted by its author and is kept publicly readable for citation integrity.</Banner>
            )}
            {r.status === 'ARCHIVED' && (
              <Banner icon="lock" title="Archived">Hidden from public feeds but still readable by direct link — for superseded papers that should remain citable.</Banner>
            )}
            {/* While a verdict is pending the paper IS a draft, but "publish when
                ready" is the wrong advice — it already published itself into the
                queue and will go live without another press. So the hold notice
                replaces the draft banner rather than stacking with it. */}
            {r.status === 'DRAFT' && isAuthor && held && <ModerationNotice state="checking" kind="research paper"/>}
            {r.status === 'DRAFT' && isAuthor && !held && (
              <Banner icon="doc" title="Draft">Only you can see this. Publish when ready to get a Nibras code — the paper's official code that stays the same through later unpublish/republish.</Banner>
            )}
          </div>

          {/* Cover. A paper with no cover image gets no plate (the reading column starts at the title), unless it
              has a promo video, which needs somewhere to be played from. */}
          <div className={SHEET_TOP}>
          {(r.coverImageUrl || r.hasVideo) && (
            <div className="relative aspect-video overflow-hidden bg-muted sm:aspect-[2/1]" style={{ background: r.cover }}>
              {r.hasVideo && (
                <button type="button" onClick={() => setShowVideo(true)} aria-label="Play promo video"
                  className={cn('absolute inset-0 m-auto grid size-16 place-items-center rounded-full bg-background/90 text-foreground shadow-lg transition-transform hover:scale-105 [&_.ico]:size-7', FOCUS)}>
                  <Icon name="play"/>
                </button>
              )}
            </div>
          )}

          <header className="px-4 pt-5 sm:px-0">
            <div className="flex flex-wrap items-center gap-2">
              {(r.status !== 'PUBLISHED' || isAuthor) && <StatusPill status={r.status}/>}
              {r.irc && (
                <button type="button" onClick={copyCode} title="Copy the Nibras code"
                  className={cn('inline-flex h-7 items-center gap-1.5 rounded-pill bg-muted px-3 font-mono text-footnote text-foreground hover:bg-accent [&_.ico]:size-3.5', FOCUS)}>
                  <bdi dir="ltr">{r.irc}</bdi><Icon name="copy"/>
                </button>
              )}
            </div>
            <h1 dir="auto" className="mt-3 font-serif text-3xl font-semibold leading-tight text-foreground sm:text-4xl">{r.title}</h1>

            <div className="mt-4 flex items-center gap-3">
              <span role="button" tabIndex={-1} aria-hidden="true" className="flex-none cursor-pointer" onClick={goAuthor}>
                <Avatar initials={u.initials} color={u.avc} size={44} src={u.profileImage}/>
              </span>
              <div role="button" tabIndex={0} title={`View @${u.handle}`} onClick={goAuthor} onKeyDown={pressKey}
                className={cn('min-w-0 flex-1 cursor-pointer rounded-sm', FOCUS)}>
                <div className="flex items-center gap-1 text-base font-semibold text-foreground"><span className="truncate">{u.full}</span>{u.verified && <Verify/>}</div>
                <div className="truncate text-footnote text-muted-foreground"><bdi dir="ltr">@{u.handle}</bdi> · {r.time}</div>
              </div>
              {!isAuthor && followed !== null && (
                <Button variant={followed ? 'secondary' : 'default'} className="h-11 flex-none sm:h-9" aria-pressed={followed} onClick={toggleFollow}>
                  {followed ? 'Following' : 'Follow'}
                </Button>
              )}
            </div>

            <p className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm tabular-nums text-muted-foreground [&_.ico]:size-4">
              <span className="inline-flex items-center gap-1.5"><Icon name="eye"/><b className="font-semibold text-foreground">{fmt(r.metrics.views)}</b> reads</span>
              <span className="inline-flex items-center gap-1.5"><Icon name="download"/><b className="font-semibold text-foreground">{fmt(r.metrics.downloads)}</b> downloads</span>
              <span className="inline-flex items-center gap-1.5"><Icon name="cite"/><b className="font-semibold text-foreground">{fmt(r.metrics.citations)}</b> cited</span>
            </p>

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <Button variant="secondary" className={cn(ACT, me.liked && 'text-like [&_.ico]:fill-current')} aria-pressed={me.liked} onClick={react}>
                <Icon name="heart"/>{me.liked ? 'Liked' : 'Like'}<span className="tabular-nums text-muted-foreground">{fmt(r.metrics.reactions)}</span>
              </Button>
              <Button variant="secondary" className={cn(ACT, me.saved && 'bg-accent text-accent-foreground [&_.ico]:fill-current')} aria-pressed={me.saved} onClick={save}>
                <Icon name="bookmark"/>{me.saved ? 'Saved' : 'Save'}
              </Button>
              <Button variant="secondary" className={ACT} onClick={share}><Icon name="share"/>Share</Button>
              {r.citation && <Button variant="secondary" className={ACT} onClick={() => scrollToSec('rd-cite')}><Icon name="cite"/>Cite</Button>}
              <Button variant="secondary" className={ACT} onClick={() => scrollToSec('rd-comments')}>
                <Icon name="comment"/>Comment<span className="tabular-nums text-muted-foreground">{fmt(r.metrics.comments)}</span>
              </Button>
              {!isAuthor && (
                <Button variant="ghost" className={cn(ACT, 'text-muted-foreground')} onClick={() => openReport({ targetType:'RESEARCH', targetId:id, targetLabel:'this research' })}><Icon name="flag"/>Report</Button>
              )}
            </div>
          </header>
          </div>
        </div>

        {/* ── body: the paper itself ── */}
        <div className="min-w-0 lg:col-start-1 lg:row-start-2">
          <section id="rd-abstract" data-sec="rd-abstract" className={SEC}>
            {head('Abstract')}
            <RichText html={r.abstractHtml} source={r.abstractSource} format={r.bodyFormat} className="max-w-[65ch] text-lg leading-relaxed text-foreground"/>
          </section>

          {hasDesc && (
            <section id="rd-description" data-sec="rd-description" className={SEC}>
              {head('Description')}
              <RichText html={r.descriptionHtml} source={r.description} format={r.bodyFormat} className="max-w-[65ch] text-foreground"/>
            </section>
          )}

          {!!images.length && (
            <section id="rd-figures" data-sec="rd-figures" className={SEC}>
              {head('Figures', images.length)}
              <div className="grid gap-4 sm:grid-cols-2">
                {images.map((m, i) => (
                  <figure key={m.id || i}>
                    <button type="button" onClick={() => setLightbox(i)} aria-label={`Open figure ${i + 1}`}
                      className={cn('relative block aspect-[4/3] w-full overflow-hidden rounded-card bg-muted [&_img]:size-full [&_img]:object-cover', FOCUS)}>
                      {/* A figure that fails to load keeps the tile's own plain look rather than the generic chip. */}
                      {m.url && <MediaImage src={m.url} alt={m.altText || m.caption || ''} loading="lazy" deadClassName="size-full bg-muted"/>}
                      <span className="absolute start-2 top-2 rounded-pill bg-background/85 px-2 py-0.5 text-xs font-semibold text-foreground">Fig. {i + 1}</span>
                    </button>
                    {(m.caption || m.altText) && <figcaption dir="auto" className="mt-2 text-footnote text-muted-foreground"><span dir="ltr"><b className="text-foreground">Fig. {i + 1}.</b></span> {m.caption || m.altText}</figcaption>}
                  </figure>
                ))}
              </div>
            </section>
          )}

          {!!videos.length && (
            <section id="rd-videomat" data-sec="rd-videomat" className={SEC}>
              {head('Video materials', videos.length)}
              <div className="flex flex-col gap-5">
                {videos.map((m) => (
                  <div key={m.id}>
                    <video className="w-full rounded-card bg-muted" src={m.url} poster={m.thumbnailUrl || undefined} controls playsInline preload="metadata"/>
                    {(m.caption || m.name) && (
                      <div className="mt-2"><b dir="auto" className="block text-sm font-semibold text-foreground">{m.caption || m.name}</b><small className="text-footnote text-muted-foreground">{mediaMeta(m)}</small></div>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          {!!audios.length && (
            <section id="rd-audiomat" data-sec="rd-audiomat" className={SEC}>
              {head('Audio materials', audios.length)}
              <div className="flex flex-col gap-5">
                {audios.map((m) => (
                  <div key={m.id}>
                    <audio className="w-full" src={m.url} controls preload="metadata"/>
                    {(m.caption || m.name) && (
                      <div className="mt-2"><b dir="auto" className="block text-sm font-semibold text-foreground">{m.caption || m.name}</b><small className="text-footnote text-muted-foreground">{mediaMeta(m)}</small></div>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          {!!files.length && (
            <section id="rd-files" data-sec="rd-files" className={SEC}>
              {head('Files', files.length, (
                <>
                  <div role="group" aria-label="Archive format" className="flex items-center gap-0.5 rounded-pill bg-muted p-0.5">
                    {[['zip', 'ZIP'], ['targz', 'TAR.GZ']].map(([v, label]) => (
                      <button key={v} type="button" aria-pressed={archFmt === v} disabled={!!packing} onClick={() => setArchFmt(v)}
                        className={cn('h-10 rounded-pill px-3 font-mono text-xs font-semibold transition-colors disabled:opacity-50 sm:h-8', FOCUS,
                          archFmt === v ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground')}>{label}</button>
                    ))}
                  </div>
                  <Button variant="secondary" className="h-11 sm:h-9" onClick={downloadAll} disabled={!!packing}
                    title={`Bundle all ${files.length} file${files.length > 1 ? 's' : ''} into one .${archFmt === 'zip' ? 'zip' : 'tar.gz'}`}>
                    <Icon name="download"/>{packing || `Download all · ${files.length}`}
                  </Button>
                </>
              ))}
              {/* The strip runs the full width of the column and scrolls sideways when the files do not fit
                  (owner's request). Every file opens in the in-app reader when it can be read in the page. */}
              <div className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-3 sm:mx-0 sm:px-0" role="group" aria-label="Files">
                {files.map((m) => {
                  const ext = fileExt(m)
                  const readable = isReadableInPage({ name: m.name, mime: m.mimeType })
                  return (
                    <button key={m.id} type="button" onClick={() => downloadMedia(m.id)}
                      title={`${readable ? 'Read' : 'Download'} ${m.name || 'file'}`}
                      className={cn('flex w-64 flex-none snap-start flex-col gap-3 rounded-card bg-muted p-3.5 text-start transition-colors hover:bg-accent sm:w-72', FOCUS)}>
                      <span className="flex items-start gap-3">
                        <span className="grid size-11 flex-none place-items-center rounded-md bg-background font-mono text-xs font-bold text-foreground">{ext}</span>
                        <span className="min-w-0 flex-1">
                          <b dir="auto" className="line-clamp-2 break-words text-sm font-semibold text-foreground">{m.name || m.caption || 'file'}</b>
                          {/* friendly type (DOCX · 319 KB), not the raw MIME string */}
                          <small className="block text-footnote text-muted-foreground" title={m.mimeType || ''}>{[ext, fmtBytes(m.fileSize)].filter(Boolean).join(' · ')}</small>
                        </span>
                      </span>
                      {m.caption && m.caption !== m.name && <span dir="auto" className="line-clamp-2 text-footnote text-muted-foreground">{m.caption}</span>}
                      <span className="mt-auto inline-flex h-8 w-fit items-center gap-1.5 rounded-pill bg-primary px-3 text-footnote font-semibold text-primary-foreground [&_.ico]:size-3.5">
                        <Icon name={readable ? 'book' : 'download'}/>{readable ? 'Read' : 'Download'}
                      </span>
                    </button>
                  )
                })}
              </div>
            </section>
          )}

          {!!r.contributors?.length && (
            <section id="rd-contributors" data-sec="rd-contributors" className={SEC}>
              {head('Contributors', r.contributors.length)}
              <div className="grid gap-4 sm:grid-cols-2">
                {r.contributors.map((c, i) => {
                  const cu = c._user || authorOf(c)
                  const cid = cu.id || c.userId
                  const goCu = () => cid && navigate(`/u/${cid}`)
                  return (
                    <div key={i} className="flex items-start gap-3">
                      <span aria-hidden="true" className={cn('flex-none', cid && 'cursor-pointer')} onClick={goCu}><Avatar initials={cu.initials} color={cu.avc} size={40} src={cu.profileImage}/></span>
                      <div className="min-w-0 flex-1">
                        <div role={cid ? 'button' : undefined} tabIndex={cid ? 0 : undefined} onKeyDown={cid ? pressKey : undefined} onClick={goCu}
                          className={cn('flex w-fit max-w-full items-center gap-1 rounded-sm text-sm font-semibold text-foreground', cid && 'cursor-pointer hover:underline', FOCUS)}><span className="truncate">{cu.full}</span>{cu.verified && <Verify/>}</div>
                        <small className="block text-footnote capitalize text-muted-foreground">{(c.role||'').replace('_',' ').toLowerCase()}</small>
                        {c.note && <div className="mt-0.5 text-footnote text-text-secondary" dir="auto">{c.note}</div>}
                      </div>
                    </div>
                  )
                })}
              </div>
            </section>
          )}

          {!!srcList.length && (
            <section id="rd-sources" data-sec="rd-sources" className={SEC}>
              {head('Sources & references', srcList.length)}
              <ol className="flex list-none flex-col gap-2.5">
                {srcList.map((s, i) => (
                  <li key={s.id || i} className="flex items-start gap-3">
                    <span className="w-6 flex-none pt-3 text-end font-mono text-footnote text-muted-foreground" aria-hidden="true">{i + 1}</span>
                    <div className="min-w-0 flex-1"><SourceRow s={s}/></div>
                  </li>
                ))}
              </ol>
            </section>
          )}
        </div>

        {/* ── rail (beside the paper from 1200 px, between the paper and its comments below that) ── */}
        <aside className="mt-4 flex min-w-0 flex-col gap-4 px-4 sm:px-0 lg:sticky lg:top-4 lg:col-start-2 lg:row-span-3 lg:row-start-1 lg:mt-16 lg:max-h-[calc(100dvh-2rem)] lg:overflow-y-auto">
          <nav aria-label="On this page" className={cn(PANEL, 'hidden lg:block')}>
            <h3 className={PANEL_H}>On this page</h3>
            <div className="flex flex-col">
              {toc.map(t => (
                <button key={t.id} type="button" onClick={() => scrollToSec(t.id)} aria-current={activeSec === t.id ? 'true' : undefined}
                  className={cn('flex h-8 items-center justify-between gap-2 rounded-pill px-3 text-start text-sm transition-colors', FOCUS,
                    activeSec === t.id ? 'bg-accent font-semibold text-accent-foreground' : 'text-muted-foreground hover:text-foreground')}>
                  <span>{t.label}</span>
                  {t.n != null && <span className="text-xs tabular-nums">{fmt(t.n)}</span>}
                </button>
              ))}
            </div>
          </nav>

          <div className={PANEL}>
            <h3 className={PANEL_H}>Engagement</h3>
            <dl className="grid grid-cols-3 gap-x-2 gap-y-4">
              {[['Reads', r.metrics.views], ['Reactions', r.metrics.reactions], ['Comments', r.metrics.comments],
                ['Saves', r.metrics.saves], ['Downloads', r.metrics.downloads], ['Citations', r.metrics.citations]].map(([label, n]) => (
                <div key={label} className="flex flex-col-reverse">
                  <dt className="text-xs text-muted-foreground">{label}</dt>
                  <dd className="text-xl font-semibold tabular-nums text-foreground">{fmt(n)}</dd>
                </div>
              ))}
            </dl>
          </div>

          {r.citation && (
            <div id="rd-cite" className={cn(PANEL, 'scroll-mt-20')}>
              <h3 className={PANEL_H}>Cite this work</h3>
              <div className="rounded-card bg-background p-3 font-serif text-sm leading-relaxed text-foreground [overflow-wrap:anywhere]" dir="auto">{bidiIsolate(r.citation)}</div>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button variant="secondary" className="h-11 sm:h-9" onClick={copyCite}><Icon name="copy"/>Copy citation</Button>
                <Button variant="secondary" className="h-11 sm:h-9" onClick={cite}><Icon name="check"/>I cited this</Button>
              </div>
            </div>
          )}

          {!!r.tags?.length && (
            <div className={PANEL}>
              <h3 className={PANEL_H}>Topics</h3>
              <div className="flex flex-wrap gap-1.5">
                {r.tags.map(t => (
                  <Link key={t} to={`/tags/${encodeURIComponent(t)}`}
                    className={cn('inline-flex h-7 items-center rounded-pill bg-scholar-soft px-3 text-footnote font-medium text-foreground hover:bg-accent', FOCUS)}>#{t}</Link>
                ))}
              </div>
            </div>
          )}
        </aside>

        {/* ── comments — last in the reading column; the order menu sits at the end of the heading row ── */}
        <section id="rd-comments" data-sec="rd-comments" className={cn(SEC, 'min-w-0 lg:col-start-1 lg:row-start-3')}>
          {head('Comments', fmt(r.metrics.comments), (comments.length > 1 || cMore) && <CommentSort value={cSort} onChange={changeCommentSort} disabled={cLoading}/>)}
          {r.commentsEnabled ? (
            <div className="flex items-center gap-2">
              <span className="hidden flex-none sm:block"><Avatar initials={myInitial} color="var(--primary)" size={36} src={user?.profileImage}/></span>
              <div className="min-w-0 flex-1">
                <MentionBox className={FIELD} placeholder={cFile ? `${cFile.name} attached…` : 'Add a comment…'} value={cText} onChange={e => setCText(e.target.value)} onKeyDown={e => { if (e.key==='Enter') addComment() }}/>
              </div>
              <input ref={cFileRef} type="file" hidden accept="image/*,video/*,audio/*" onChange={e => { const f = e.target.files?.[0]; if (f) setCFile(f); e.target.value='' }}/>
              <Button variant="secondary" size="icon" className={cn('size-11 flex-none sm:size-10', cFile && 'bg-accent text-accent-foreground')}
                title={cFile ? cFile.name : 'Attach image / video / voice'} aria-label={cFile ? `Attached: ${cFile.name}` : 'Attach image, video or voice'} onClick={() => cFileRef.current?.click()}><Icon name="paperclip"/></Button>
              <Button size="icon" className="size-11 flex-none sm:size-10" aria-label="Send" disabled={cBusy || (!cText.trim() && !cFile)} onClick={addComment}><Icon name="send"/></Button>
            </div>
          ) : <p className="text-sm text-muted-foreground">Comments are turned off for this research.</p>}
          {/* Sits under the box the text is still sitting in — a refusal is
              only actionable next to the words that caused it. */}
          {cErr && <div className="mt-2"><ModerationAlert error={cErr} onDismiss={() => setCErr(null)}/></div>}

          {comments.map(c => commentRow(c))}
          {cMore && (
            <div className="flex justify-center pt-4">
              <Button variant="secondary" className={ACT} disabled={cLoading} onClick={() => loadComments({ more: true })}>{cLoading ? 'Loading…' : 'Show more comments'}</Button>
            </div>
          )}
          {!comments.length && r.commentsEnabled && <p className="pt-4 text-sm text-muted-foreground">Be the first to comment.</p>}
        </section>
      </div>

      {/* back-to-top */}
      <Button size="icon" aria-label="Back to top" tabIndex={showFab ? 0 : -1} onClick={() => window.scrollTo({ top:0, behavior:'smooth' })}
        className={cn('fixed bottom-24 end-4 z-30 size-11 shadow-lg transition-opacity sm:bottom-6 sm:end-6', showFab ? 'opacity-100' : 'pointer-events-none opacity-0')}><Icon name="chevup"/></Button>

      {/* Promo video — a full-screen stage over a scrim; Esc, the close button and a click outside all close it. */}
      {showVideo && r.videoPromoUrl && (
        <div role="dialog" aria-modal="true" aria-label="Promo video" className="fixed inset-0 z-50 grid place-items-center bg-scrim p-4 backdrop-blur-sm sm:p-10"
          onClick={(e) => { if (e.target === e.currentTarget) setShowVideo(false) }}>
          <div className="relative aspect-video w-full max-w-5xl overflow-hidden rounded-card bg-card shadow-lg">
            <PromoVideo src={r.videoPromoUrl} poster={r.videoPromoThumb} onClose={() => setShowVideo(false)}/>
          </div>
          <Button variant="secondary" size="icon" className="absolute end-4 top-4 size-11" onClick={() => setShowVideo(false)} aria-label="Close (Esc)"><Icon name="close"/></Button>
        </div>
      )}
    </div>

    {/* Outside the .nb frame: the figure lightbox and the composer still wear their old sheets. */}
    {/* Figure lightbox — a centred image with prev/next + close affordances */}
    {lightbox >= 0 && (() => {
      const imgs = (r.mediaFiles || []).filter(m => m.type === 'IMAGE')
      const m = imgs[lightbox]; if (!m) return null
      const next = () => setLightbox((lightbox + 1) % imgs.length)
      const prev = () => setLightbox((lightbox - 1 + imgs.length) % imgs.length)
      return (
        <div className="lightbox" onClick={(e) => { if (e.target === e.currentTarget) setLightbox(-1) }}>
          <button className="lb-close" onClick={() => setLightbox(-1)} aria-label="Close (Esc)"><Icon name="close"/></button>
          {imgs.length > 1 && <button className="lb-nav lb-prev" onClick={prev} aria-label="Previous"><Icon name="chevleft"/></button>}
          {imgs.length > 1 && <button className="lb-nav lb-next" onClick={next} aria-label="Next"><Icon name="chevright"/></button>}
          <MediaImage className="lb-img" deadClassName="" src={m.url} alt={m.altText || m.caption || ''}/>
          {(m.caption || m.altText) && (
            <div className="lb-count" dir="auto"><span dir="ltr"><b>Fig. {lightbox + 1}.</b></span> {m.caption || m.altText}</div>
          )}
        </div>
      )
    })()}

    {editing && <ResearchComposeModal editResearch={r} onClose={() => setEditing(false)} onEdited={async (updated) => {
      setEditing(false)
      /* A HELD edit of a live paper comes back 200 with the status knocked to
         DRAFT (publishedAt kept) — the paper has just left every reader's view.
         The composer says so before it closes; this arms the re-check loop and
         the notice so the page the author returns to says the same thing. */
      if (r.status === 'PUBLISHED' && heldPublish(updated)) setHeld(true)
      await loadResearch()
      // Notify list pages (ResearchPage, search) so they pick up the new title/abstract/tags.
      try {
        const fresh = await api.research.get(id)
        window.dispatchEvent(new CustomEvent('ika:research-updated', { detail: fresh }))
      } catch { /* detail page already refreshed; lists will re-load on next visit */ }
    }}/>}
    </>
  )
}
