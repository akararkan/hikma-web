/* =========================================================
   Question detail page — /qna/:id
   Full QnA coverage: answers + reanswers (text / media / voice),
   inline sources & attachments, likes on ANSWERS (none on comments — replies are plain text),
   NO accepted answers (removed 2026-12-21), an optional cover image, Top/Newest sorting,
   answer & question edit-delete, lock / answer-limit, share-link,
   and a live SSE stream that patches every counter and list in place.

   MODERATION (src/lib/moderation.js). Every text write on this page is scored
   server-side, and Q&A is the module that tells the client the LEAST about it:

     · Refused → 400 CONTENT_REJECTED, nothing persisted (the whole transaction
       rolls back, including an answer's inline sources). The draft must survive
       — that is the only way forward, since there is nothing to retry.
     · Held → an entirely ordinary 201/200. QuestionResponse and
       QuestionAnswerResponse carry NO moderation field; the entities have the
       column, the wire does not. A held question or answer is byte-identical to
       a clean one, so there is no badge to draw and we do not draw one. The
       author keeps seeing their own row because the repository predicates carve
       the author out; everyone else simply doesn't get it yet.
     · Sources and attachment captions (§15/§16) go through the accept-or-refuse
       path: a merely borderline value — or the classifier being unreachable —
       returns the same 400 as a hard block, and there is no held state at all.

   CONTENT_UNDER_REVIEW is never thrown anywhere in Q&A, so nothing on this page
   offers a moderation retry.
   ========================================================= */
import React from 'react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Skeleton } from '@/components/ui/skeleton'
import { CommentSort } from '../components/nibras/CommentSort.jsx'
import { readCommentOrder, rememberCommentOrder, sortRequest, keepOwnComments } from '../lib/commentSort.js'
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu'
import { Page, EmptyState, ListSkeleton } from '../components/nibras/kit.jsx'
import { canEditContent } from '../lib/roles.js'
import { QuestionStatePill, QuestionTags } from '../components/qna/QuestionCard.jsx'
import { CoverPicker } from '../components/qna/CoverPicker.jsx'
import { ExpandableText } from '../components/qna/ExpandableText.jsx'
import OptimizedImage from '../components/OptimizedImage.jsx'
import { coverFrame, coverPayload, coverErrorText, coverStateText } from '../lib/qnaView.js'
import { uploadCoverPayload } from '../api/qna.js'
import { useParams, useNavigate, Link } from 'react-router-dom'
import { Icon, Verify, Avatar, MediaImage, fmt, linkify, showToast } from '../components/ui.jsx'
import { MentionBox } from '../components/MentionBox.jsx'
import { openShare } from '../components/ShareSheet.jsx'
import { openReport } from '../components/ReportDialog.jsx'
import { uiPrompt, uiConfirm } from '../components/Dialog.jsx'
import { SourceRow } from '../components/Source.jsx'
import { readInPage } from '../components/DocumentReader.jsx'
import { AddSourceForm } from '../components/SourceForm.jsx'
import { VoicePlayer } from '../components/VoicePlayer.jsx'
import { ErrorState } from '../components/states.jsx'
import { isNotFound, errorText, traceRef } from '../api/errors.js'
import { ModerationAlert } from '../components/Moderation.jsx'
import { isModerationError, isHeldResult } from '../lib/moderation.js'
import { textmodText } from '../lib/textmodStrings.js'
import { moderatedSubmit, preflight } from '../lib/textmod/check.js'
import { ModeratedText } from '../components/textmod/ModeratedText.jsx'
import { authorOf } from '../lib/userView.js'
import { answerFrom } from '../api/adapters.js'   // patch SSE-embedded answer DTOs in place (§9.1)
import { useRealtime } from '../hooks/useRealtime.js'
import { useAuth } from '../context/AuthContext.jsx'
import { api } from '../api/index.js'
import { tq, useQnaText } from '../lib/qnaStrings.js'
import { validateFiles } from '../lib/fileMeta.js'

/* ---------- presentation (Tailwind + the Nibras theme; docs/web/PORT_GUIDE.md) ----------
   Owner, 2026-12-29: "column containers … fill the width". The page is as wide as the Research page and has two panes
   from 1024 px (64rem — the side bar is still collapsed there, so the reading pane keeps ~550 px): the question and
   its answers at the start, a rail at the end (figures, the Answer button, more questions). Nothing in the reading pane is boxed and nothing is ruled: the question is plain text on the page, an
   answer starts at its author and is set apart by space, and only the rail uses soft filled panels (no outline).
   Avatars are circles; buttons, chips and inputs keep their radius. 44 px targets on phones (h-11), 36 px from 600. */
const FOCUS = 'outline-none focus-visible:ring-2 focus-visible:ring-ring'
const GUTTER = 'px-4 sm:px-0'                                                     // phones: the page has no side padding
const LAYOUT = 'items-start min-[64rem]:grid min-[64rem]:grid-cols-[minmax(0,1fr)_20rem] min-[64rem]:gap-x-8'
const PANEL = 'rounded-card bg-muted/60 p-4'                                        // one rail panel
const PANEL_H = 'mb-3 text-sm font-semibold text-foreground'
const TAP = 'h-11 sm:h-9'
const ICON_BTN = cn('inline-grid size-11 flex-none place-items-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-40 sm:size-9', FOCUS)
const TEXT_BTN = cn('inline-flex min-h-11 items-center gap-1 rounded-sm text-xs font-semibold text-muted-foreground hover:text-foreground sm:min-h-8', FOCUS)
const FIELD = 'h-11 rounded-md bg-background text-base sm:h-10 md:text-base'
const SUBHEAD = 'text-footnote font-semibold text-muted-foreground'
/* English only for now (owner, 2026-12-26). tests/i18nComplete pins EN ↔ draft parity in qnaStrings, so these move there
   together with their translations when translation resumes. */
const TEXT = { more: 'More options', like: 'Like', about: 'About this question', answers: 'Answers', views: 'Views', saves: 'Saves', asked: 'Asked', moreQ: 'More questions' }
const MORE_QUESTIONS = 6

/** Avatar + name + a line under it; the name and the avatar open the profile. */
function Byline({ u, userId, size = 40, sub, end }) {
  const Who = userId ? Link : 'span'
  const to = userId ? { to: `/u/${userId}` } : {}
  return (
    <div className="flex min-w-0 items-center gap-3">
      <Who {...to} aria-hidden="true" tabIndex={-1} className="flex-none rounded-full"><Avatar initials={u.initials} color={u.avc} size={size} src={u.profileImage}/></Who>
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-1 text-base leading-tight text-foreground">
          <Who {...to} className={cn('truncate rounded-sm font-semibold text-inherit', userId && 'hover:underline', FOCUS)}><bdi dir="auto">{u.full}</bdi></Who>
          {u.verified && <Verify/>}
        </div>
        <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-1 text-footnote leading-tight text-muted-foreground">{sub}</div>
      </div>
      {end}
    </div>
  )
}

/** The "…" menu: every secondary action of a question or an answer lives here (edit, lock, delete, report …). */
function MoreMenu({ items, className }) {
  const list = items.filter(Boolean)
  const picked = React.useRef(false)   // an item that opens a dialog must not have focus pulled back to the trigger
  if (!list.length) return null
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" aria-label={TEXT.more} title={TEXT.more} className={cn(ICON_BTN, className)}><Icon name="more" className="size-5"/></button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-48" onCloseAutoFocus={e => { if (picked.current) { picked.current = false; e.preventDefault() } }}>
        {list.map((it, i) => it === '-' ? <DropdownMenuSeparator key={i}/> : (
          <DropdownMenuItem key={i} variant={it.danger ? 'destructive' : 'default'} onSelect={() => { picked.current = true; setTimeout(it.onSelect, 0) }} className="min-h-11 gap-2.5 sm:min-h-9">
            <Icon name={it.icon} className="size-4"/>{it.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** A file row (answer attachment, or the composer's pending media / voice). */
function FileRow({ icon, name, sub, tag, href, onClick, className }) {
  const As = href ? 'a' : 'div'
  return (
    <As {...(href ? { href, target: '_blank', rel: 'noreferrer', onClick } : {})}
      className={cn('flex min-h-13 min-w-0 flex-1 items-center gap-3 rounded-card bg-muted px-3 py-2 text-inherit', href && 'hover:bg-accent', href && FOCUS, className)}>
      <span className="grid size-9 flex-none place-items-center rounded-md bg-primary text-primary-foreground"><Icon name={icon} className="size-4"/></span>
      <span className="min-w-0 flex-1">
        <b dir="auto" className="block truncate text-sm font-semibold text-foreground">{name}</b>
        {sub && <small dir="auto" className="block truncate text-footnote text-muted-foreground">{sub}</small>}
      </span>
      {tag && <span className="flex-none rounded-pill bg-background px-2 py-0.5 text-xs font-medium text-muted-foreground">{tag}</span>}
    </As>
  )
}

const mediaClass = 'mt-3 block max-h-[28rem] w-auto max-w-full rounded-card bg-muted object-contain'

const attIcon = (t) => t === 'IMAGE' ? 'image' : t === 'VIDEO' ? 'video' : t === 'AUDIO' ? 'mic' : 'doc'

function renderBody(body = '') {
  return body.split(/\*([^*]+)\*/g).map((piece, j) =>
    j % 2 === 1 ? <em key={j} className="font-semibold not-italic text-link">{piece}</em> : <span key={j} dir="auto">{linkify(piece)}</span>)
}

/* Build the multipart body for the answer / reanswer upload endpoints
   (§11.3 / §11.6): a JSON `data` part + optional `media` + `voice`. */
function buildAnswerForm(req, media, voice) {
  const fd = new FormData()
  fd.append('data', new Blob([JSON.stringify(req)], { type: 'application/json' }))
  if (media) fd.append('media', media)
  if (voice) fd.append('voice', voice)
  return fd
}
const fileForm = (file) => { const fd = new FormData(); fd.append('file', file); return fd }

/* Map the QnA error envelope (§3) to a clear, accurate toast message.
   NOT for moderation refusals: those must be shown in the server's own words,
   next to the draft that produced them, with the appeal link — none of which a
   2.2-second toast can do, and paraphrasing them would leak exactly the detail
   the backend withholds on purpose. Every catch below therefore asks
   isModerationError() FIRST and only falls through to here for real failures. */
function qnaError(e, fallback = tq('err.generic')) {
  const c = e?.code
  if (c === 'ANSWERS_LOCKED')     return tq('err.locked')
  if (c === 'MAX_ANSWERS_REACHED' || c === 'ANSWER_LIMIT_REACHED') return tq('err.limit')
  if (c === 'INVALID_PARENT')     return tq('err.parent')
  if (c === 'VALIDATION_ERROR')   return e?.message || tq('err.validation')
  if (e?.status === 401 || c === 'UNAUTHORIZED') return tq('err.signin')
  if (e?.status === 403 || c === 'FORBIDDEN')    return tq('err.forbidden')
  if (e?.status === 404)          return tq('err.notfound')
  return e?.message || fallback
}

export function QuestionPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { user } = useAuth()
  const { t: tr, lang: qLang } = useQnaText()            // render-time text; handlers and toasts use tq() (same language, read at call time)

  const [q, setQ] = React.useState(null)
  const [loadErr, setLoadErr] = React.useState(null)        // 404 → tombstone; anything else → retry + traceId (error guide §2.5)
  const [retryTick, setRetryTick] = React.useState(0)
  const [answers, setAnswers] = React.useState([])
  const seenAns = React.useRef(new Set())   // answer ids ever shown → dedup the optimistic post vs the server's own-action SSE echo
  const seenRe = React.useRef(new Set())    // reanswer ids whose replyCount bump already ran (echo/replay exactly-once)
  const seenDel = React.useRef(new Set())   // answer/reply ids whose count DECREMENT already ran (own echo / replay exactly-once)
  const pendingRe = React.useRef(new Map()) // root answer id → optimistic reply bumps still in flight (the echo lands on these)
  const [loading, setLoading] = React.useState(true)

  // answer composer
  const [text, setText] = React.useState('')
  const [ansMedia, setAnsMedia] = React.useState(null)     // image / video File
  const [ansVoice, setAnsVoice] = React.useState(null)     // audio File
  const [recording, setRecording] = React.useState(false)
  const [ansSources, setAnsSources] = React.useState([])   // [{ req, file }] — file set only for MEDIA_FILE
  const [srcOpen, setSrcOpen] = React.useState(false)
  const [posting, setPosting] = React.useState(false)
  const mediaRef = React.useRef(null), voiceFileRef = React.useRef(null)
  const recRef = React.useRef(null), chunksRef = React.useRef([])

  // question inline edit
  const [editingQ, setEditingQ] = React.useState(false)
  const [qTitle, setQTitle] = React.useState(''); const [qBody, setQBody] = React.useState(''); const [qTags, setQTags] = React.useState('')
  const [qCover, setQCover] = React.useState({ file: null, removed: false })   // cover edit: a cropped File and/or "remove the current one"
  const [savingQ, setSavingQ] = React.useState(false)
  const [sortMode, setSortMode] = React.useState(() => readCommentOrder('qna'))   // answers: relevant (the server's `top`) | newest | oldest — remembered for Q&A
  const [ansBar, setAnsBar] = React.useState(false)                              // sticky "Answer" bar — only while the composer is off-screen
  const composerRef = React.useRef(null)
  // answer edit + replies
  const [editAid, setEditAid] = React.useState(null); const [editText, setEditText] = React.useState('')
  const [replyTo, setReplyTo] = React.useState(null); const [replyText, setReplyText] = React.useState(''); const [replyFile, setReplyFile] = React.useState(null)
  const [replyTarget, setReplyTarget] = React.useState(null)   // {id, handle, userId} when replying to a REPLY (else null → root)
  const replyFileRef = React.useRef(null); const tmpSeq = React.useRef(0)
  const [editRid, setEditRid] = React.useState(null); const [editRText, setEditRText] = React.useState('')   // reanswer edit (§11.7)
  const [repliesMap, setRepliesMap] = React.useState({}); const [openReplies, setOpenReplies] = React.useState({})
  // per-answer source/attachment management (own answers) — §15.3-4 / §16.1-4
  const [openManage, setOpenManage] = React.useState({})
  const [editSrcId, setEditSrcId] = React.useState(null); const [editSrcDraft, setEditSrcDraft] = React.useState({ title:'', citationText:'', ref:'' })
  const [editAttId, setEditAttId] = React.useState(null); const [editAttCaption, setEditAttCaption] = React.useState('')
  const attachRef = React.useRef(null); const attachForRef = React.useRef(null)
  /* ---- moderation refusals, one per composer that can be open at once ----
     Each is the raw ApiError: <ModerationAlert/> renders the server's sentence
     verbatim, so nothing here stores or derives copy of its own. */
  const [qErr, setQErr] = React.useState(null)            // question edit
  const [ansErr, setAnsErr] = React.useState(null)        // answer composer (incl. a refused inline source)
  const [editAErr, setEditAErr] = React.useState(null)    // answer edit — only one edit box opens at a time
  const [replyErr, setReplyErr] = React.useState(null)    // reanswer composer
  const [editRErr, setEditRErr] = React.useState(null)    // reanswer edit
  const [manageErr, setManageErr] = React.useState(null)  // { aid, error } — sources / attachments panel of that answer

  /* The server orders answers (QNA_V2 §2: sort=top|newest|oldest; Most relevant is its `top`); a ref keeps loadAnswers'
     identity stable so changing the sort refetches ONLY the answers, never the whole question. Cards do not jump
     around when you like one. An answer the viewer has just written stays on screen whatever order comes back, and a
     slow reply for the previous order is dropped (`ansReq`). */
  const sortRef = React.useRef(sortMode)
  const ansReq = React.useRef(0)
  const ownAns = React.useRef(new Set())
  const answersRef = React.useRef(answers)
  React.useEffect(() => { answersRef.current = answers }, [answers])
  const loadAnswers = React.useCallback(() => {
    const ask = ++ansReq.current
    api.qna.answers(id, { sort: sortRequest('qna', sortRef.current).param }).then(list => {
      if (ask !== ansReq.current) return
      const rows = keepOwnComments(list || [], answersRef.current, ownAns.current, 'end')
      seenAns.current = new Set(rows.map(a => a.id))
      setAnswers(rows)
    }).catch(() => {})
  }, [id])
  const firstSort = React.useRef(true)
  React.useEffect(() => {
    sortRef.current = sortMode
    if (firstSort.current) { firstSort.current = false; return }
    loadAnswers()
  }, [sortMode, loadAnswers])

  /* Unified search deep-links an ANSWER hit as /qna/<questionId>#answer-<id>:
     an answer is not a page, so the hit opens its question and has to land on
     the right card. The scroll waits for the answers to be IN the DOM — on a
     cold load the hash is present long before the list is. */
  const answerCount = answers.length
  React.useEffect(() => {
    const hash = window.location.hash
    if (!hash.startsWith('#answer-') || !answerCount) return
    const el = document.getElementById(hash.slice(1))
    if (!el) return
    el.scrollIntoView({ behavior: 'smooth', block: 'center' })
    el.classList.add('flash')
    const t = setTimeout(() => el.classList.remove('flash'), 1600)
    return () => clearTimeout(t)
  }, [answerCount])
  // Add an answer exactly once. Returns true when genuinely new (so the caller
  // bumps the count once), false when it's an echo/duplicate (patched in place).
  const upsertAnswer = (a) => {
    if (!a?.id) return false
    const isNew = !seenAns.current.has(a.id)
    seenAns.current.add(a.id)
    setAnswers(arr => isNew ? [...arr, a] : arr.map(x => x.id === a.id ? a : x))
    return isNew
  }

  React.useEffect(() => {
    let alive = true
    setLoading(true)
    // Fresh question → fresh exactly-once ledgers (ids are per-question; the
    // component stays mounted across /qna/:id navigations).
    seenRe.current = new Set()
    seenDel.current = new Set()
    ownAns.current = new Set()
    pendingRe.current = new Map()
    setLoadErr(null)
    api.qna.get(id).then(x => { if (alive) setQ(x) }).catch((e) => { if (alive) { setLoadErr(e); setQ(false) } }).finally(() => { if (alive) setLoading(false) })
    loadAnswers()
    return () => { alive = false }
  }, [id, loadAnswers, retryTick])

  /* The rail's "More questions": the first page of the Q&A feed without this question. One read, no paging; a
     failure just leaves the panel out. */
  const [moreQ, setMoreQ] = React.useState([])
  React.useEffect(() => {
    let alive = true
    api.qna.feed({ limit: MORE_QUESTIONS + 2 })
      .then(r => { if (alive) setMoreQ((r.items || []).filter(x => x.id !== id).slice(0, MORE_QUESTIONS)) })
      .catch(() => { if (alive) setMoreQ([]) })
    return () => { alive = false }
  }, [id])

  // local object URL for an attached image preview
  const ansMediaUrl = React.useMemo(() => ansMedia && ansMedia.type.startsWith('image') ? URL.createObjectURL(ansMedia) : null, [ansMedia])
  React.useEffect(() => () => { if (ansMediaUrl) URL.revokeObjectURL(ansMediaUrl) }, [ansMediaUrl])

  // SSE events are FLAT (no `data` wrapper, §9.1): every answer-scoped event
  // embeds the fresh `answer` DTO + root `parentAnswerId`, and the server never
  // echoes our own actions back — so we patch the one row in place, no refetch.
  const numFrom = (evt, key) => { const v = evt[key] ?? evt.count; return typeof v === 'number' ? v : null }
  // take counts/content from the broadcast, but keep THIS viewer's own state
  // (myReaction is neutral on the wire — §9.1)
  const mergeViewer = (fresh, prev) => prev ? { ...fresh, _liked: prev._liked, myReaction: prev.myReaction } : fresh
  useRealtime('questions', q ? id : null, {
    onEvent: (evt) => {
      const t = evt.eventType
      const root = evt.parentAnswerId || null              // root answer id when the target is a reply
      const aid = evt.answerId
      const fresh = evt.answer ? answerFrom(evt.answer) : null

      if (t === 'ANSWER_CREATED' && fresh && !root) {
        if (upsertAnswer(fresh)) setQ(p => p && ({ ...p, answers: (p.answers || 0) + 1 }))   // count only on a real add
      } else if (t === 'REANSWER_CREATED' && fresh) {
        const rid = root || fresh.parentAnswerId
        /* Q&A ECHOES the actor's own events (unlike posts/research), and the
           echo can land BEFORE the POST resolves. `seenRe` makes every bump
           exactly-once across replays; `pendingRe` absorbs the echo of a
           reply THIS TAB posted optimistically (identity is the wrong dedup
           key — my own reply from ANOTHER tab must still count here). An
           absorbed echo also REPLACES my tmp row instead of appending a
           twin, so the thread never momentarily shows the reply twice. */
        if (rid && !seenRe.current.has(fresh.id)) {
          seenRe.current.add(fresh.id)
          const pending = pendingRe.current.get(rid) || 0
          if (pending > 0) {
            pendingRe.current.set(rid, pending - 1)
            setRepliesMap(m => {
              const list = m[rid]
              if (!list || list.some(r => r.id === fresh.id)) return m
              const ti = list.findIndex(r => String(r.id).startsWith('tmp-'))
              return { ...m, [rid]: ti === -1 ? [...list, fresh]
                : list.map((r, i) => i === ti ? { ...fresh, _replyToHandle: r._replyToHandle || null } : r) }
            })
          } else {
            patchA(rid, x => ({ ...x, replyCount: (x.replyCount || 0) + 1 }))
            setRepliesMap(m => m[rid] ? ({ ...m, [rid]: m[rid].some(r => r.id === fresh.id) ? m[rid] : [...m[rid], fresh] }) : m)
          }
        }
      } else if (t === 'ANSWER_DELETED') {
        /* Deletes echo too: my optimistic decrement already ran (seenDel was
           stamped in deleteA/deleteReply), and a replay must not decrement
           twice. Row filters stay unconditional — they are idempotent. */
        const countOnce = !seenDel.current.has(aid)
        seenDel.current.add(aid)
        seenAns.current.delete(aid)
        seenRe.current.delete(aid)
        setAnswers(arr => arr.filter(x => x.id !== aid))
        if (root) {
          if (countOnce) patchA(root, x => ({ ...x, replyCount: Math.max(0, (x.replyCount || 0) - 1) }))
          setRepliesMap(m => m[root] ? ({ ...m, [root]: m[root].filter(r => r.id !== aid) }) : m)
        } else if (countOnce) setQ(p => p && ({ ...p, answers: Math.max(0, (p.answers || 0) - 1) }))
      } else if (fresh && ['ANSWER_EDITED','ANSWER_REACTION_ADDED','ANSWER_REACTION_REMOVED','ANSWER_REACTION_CHANGED'].includes(t)) {
        if (root) setRepliesMap(m => m[root] ? ({ ...m, [root]: m[root].map(r => r.id === fresh.id ? mergeViewer(fresh, r) : r) }) : m)
        else patchA(fresh.id, prev => mergeViewer(fresh, prev))
      }

      if (t === 'QUESTION_UPDATED') api.qna.get(id).then(setQ).catch(() => {})
      if (t === 'QUESTION_LOCKED' || t === 'QUESTION_UNLOCKED') api.qna.get(id).then(setQ).catch(() => {})   // refetch → accurate acceptsNewAnswers
      if (t === 'QUESTION_DELETED') { showToast(tq('toast.question_removed')); navigate('/qna') }
      if (t === 'VIEW_COUNT_UPDATED') setQ(p => p && ({ ...p, views: numFrom(evt, 'viewCount') ?? (p.views || 0) + 1 }))
      if (t === 'SAVE_COUNT_UPDATED') setQ(p => { if (!p) return p; const n = numFrom(evt, 'saveCount'); return n != null ? { ...p, saves: n } : p })
    },
  })

  const isAuthor = !!q && canEditContent(user, q)
  const canAnswerNow = !!q && !(q.acceptsNewAnswers === false || q.answersLocked || (q.maxAnswers && Math.max(q.answers || 0, answers.length) >= q.maxAnswers))
  const focusComposer = () => {
    const el = composerRef.current
    if (!el) return
    el.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' })
    setTimeout(() => el.querySelector('textarea')?.focus({ preventScroll: true }), 350)
  }
  // The bar shows only while the composer is NOT on screen; arriving via #answer jumps straight to it.
  React.useEffect(() => {
    const el = composerRef.current
    if (!el || typeof IntersectionObserver === 'undefined') { setAnsBar(false); return undefined }
    const io = new IntersectionObserver(([e]) => setAnsBar(!e.isIntersecting), { threshold: 0.05 })
    io.observe(el)
    return () => io.disconnect()
  }, [canAnswerNow, loading])
  React.useEffect(() => {
    if (!loading && q && window.location.hash === '#answer') focusComposer()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, !!q])
  const patchA = (aid, fn) => setAnswers(arr => arr.map(x => x.id === aid ? fn(x) : x))

  /* ---- question-level ---- */
  const save = () => { setQ(p => ({ ...p, saved:!p.saved, saves:Math.max(0,(p.saves||0)+(p.saved?-1:1)) })); showToast(q.saved ? tq('toast.unsaved') : tq('act.saved')); (q.saved ? api.qna.unsave(id) : api.qna.save(id)).catch(e => showToast(qnaError(e, tq('toast.save_failed')))) }
  const saveToCollection = async () => {                              // §17.1 (?collection) + §17.5 (existing names)
    let existing = []
    try { existing = await api.qna.savedCollections() || [] } catch { /* no collections yet */ }
    const name = await uiPrompt({
      title:tq('dlg.collection_title'),
      label:tq('dlg.collection_label'),
      message: existing.length ? tq('dlg.collection_have', { list: existing.join(', ') }) : null,
      initial: existing[0] || tq('toast.default_collection'),
      icon:'bookmark',
      confirmLabel:tq('act.save'),
    })
    if (name === null) return
    const coll = name.trim()
    setQ(p => ({ ...p, saved:true, saves: p.saved ? p.saves : (p.saves||0)+1 }))
    api.qna.save(id, coll || undefined).then(() => showToast(tq('toast.saved_to', { name: coll || tq('toast.default_collection') }))).catch(e => showToast(qnaError(e, tq('toast.save_failed'))))
  }
  const share = () => openShare({ kind: 'question', id, title: q?.title || 'this question' })
  const startEditQ = () => { setQErr(null); setQTitle(q.title); setQBody(q.body); setQTags((q.tags || []).join(', ')); setQCover({ file: null, removed: false }); setEditingQ(true) }
  const saveEditQ = async () => {
    const t = qTitle.trim(); if (!t) return
    const tags = qTags.split(',').map(s => s.trim().replace(/^#/, '').toLowerCase()).filter(Boolean)
    setQErr(null)
    try {
      // §6.3 tags = full replace. Re-fetch canonical so the UI shows the
      // server-normalized form (lowercased / deduped tags, re-extracted
      // hashtags in body, edited flag, updatedAt, etc.).
      /* A new cover is uploaded FIRST (so a refused or failed upload leaves the question untouched), then its media id
         rides the edit. Removing the cover writes an explicit null; leaving it alone sends nothing. */
      if ((await preflight({ surface: 'comment', text: `${t}\n${qBody || ''}` })).status === 'edit') return   // text moderation v2: "Edit" keeps the form open
      let coverReq = {}
      if (qCover.file) {
        setSavingQ(true)
        try { coverReq = await uploadCoverPayload(qCover.file) }
        finally { setSavingQ(false) }
      } else if (qCover.removed) coverReq = coverPayload({ remove: true })
      const editRes = await api.qna.edit(id, { title: t, body: qBody, tags, ...coverReq })
      if (isHeldResult(editRes)) showToast(textmodText('ui.heldSaved'), 'warn')       // a HELD edit is a 2xx: saved, but not live yet
      /* Applied and closed only once the server has taken it. This used to be
         optimistic — patched and closed BEFORE the await — which meant a refused
         edit left the rejected wording on screen looking saved while the server
         had rolled the row back to the old text, and the author's draft was gone
         with the form. A question carries no version history, so there would
         have been nothing to restore it from either. */
      setQ(p => ({ ...p, title:t, body:qBody, tags })); setEditingQ(false)
      try {
        const fresh = await api.qna.get(id)
        setQ(fresh)
        // Notify list pages (QnaPage, search, etc.) so they reflect the edit too.
        window.dispatchEvent(new CustomEvent('ika:question-updated', { detail: fresh }))
      } catch { /* keep optimistic */ }
    } catch (e) {
      /* A held edit is invisible here — it answers 200 with an ordinary
         QuestionResponse — so there is nothing to show for it and nothing to
         re-check. Only the refusal has a shape. */
      if (isModerationError(e)) { setQErr(e); return }   // form stays open, title/body/tags untouched
      showToast(coverErrorText(e, qLang) || qnaError(e, tq('toast.save_failed')))
    }
  }
  const deleteQ = async () => {
    const ok = await uiConfirm({ title:tq('dlg.delete_question'), message:tq('dlg.delete_question_msg'), confirmLabel:tq('act.delete'), danger:true, icon:'close' })
    if (!ok) return
    api.qna.remove(id).then(() => { showToast(tq('toast.question_deleted')); navigate('/qna') }).catch(e => showToast(qnaError(e, tq('toast.delete_failed'))))
  }
  const toggleLock = () => { const lock = !q.answersLocked; setQ(p => ({ ...p, answersLocked: lock, acceptsNewAnswers: lock ? false : (p.maxAnswers ? (p.answers || 0) < p.maxAnswers : true) })); (lock ? api.qna.lockAnswers(id) : api.qna.unlockAnswers(id)).catch(() => {}) }
  const setLimit = async () => {
    const v = await uiPrompt({ title:tq('dlg.limit_title'), label:tq('dlg.limit_label'), initial:String(q.maxAnswers || ''), placeholder:tq('dlg.limit_placeholder'), icon:'list', confirmLabel:tq('act.apply') })
    if (v === null) return
    const n = v.trim() ? parseInt(v, 10) : null
    setQ(p => ({ ...p, maxAnswers:n, acceptsNewAnswers: p.answersLocked ? false : (n ? (p.answers || 0) < n : true) }))
    api.qna.answerLimit(id, n).catch(() => {})
  }

  /* ---- answers ---- */
  const react = (a) => { patchA(a.id, x => ({ ...x, _liked:!x._liked, likes:x.likes + (x._liked?-1:1) })); (a._liked ? api.qna.unreact(id, a.id) : api.qna.react(id, a.id)).catch(() => loadAnswers()) }

  /* ---- answer media / voice / sources ---- */
  const onPickMedia = (e) => { const f = e.target.files?.[0]; if (f) { setAnsMedia(f); setAnsVoice(null) } e.target.value = '' }
  const onPickVoice = (e) => { const f = e.target.files?.[0]; if (f) { setAnsVoice(f); setAnsMedia(null) } e.target.value = '' }
  const startRec = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const mr = new MediaRecorder(stream); chunksRef.current = []
      mr.ondataavailable = (e) => chunksRef.current.push(e.data)
      mr.onstop = () => { const blob = new Blob(chunksRef.current, { type:'audio/webm' }); setAnsVoice(new File([blob], 'voice-note.webm', { type:'audio/webm' })); setAnsMedia(null); stream.getTracks().forEach(t => t.stop()) }
      mr.start(); recRef.current = mr; setRecording(true)
    } catch { showToast(tq('toast.mic')); voiceFileRef.current?.click() }
  }
  const voiceTap = () => { if (recording) { try { recRef.current?.stop() } catch { /* ignore */ } setRecording(false) } else if (ansVoice) setAnsVoice(null); else startRec() }
  const resetComposer = () => { setText(''); setAnsMedia(null); setAnsVoice(null); setAnsSources([]); setSrcOpen(false) }
  // create each MEDIA_FILE source, then upload its file (§16.1 + sources/{id}/file).
  // Best-effort per file, as before — but a refusal is now reported instead of
  // swallowed: §16.1 scores the source title/citation, and a silently vanished
  // source is indistinguishable from one that never saved.
  const flushMediaFileSources = async (answerId, items) => {
    let refusal = null
    for (const it of items) {
      try { const src = await api.qna.addSource(id, answerId, it.req); await api.qna.uploadSourceFile(id, answerId, src.id, fileForm(it.file)) }
      catch (e) { if (isModerationError(e)) refusal = refusal || e; else showToast(qnaError(e, tq('toast.source_file_failed'))) }
    }
    return refusal
  }

  const postAnswer = async () => {
    const body = text.trim()
    if (!body && !ansMedia && !ansVoice) return
    setPosting(true); setAnsErr(null)
    try {
      const citations = ansSources.filter(s => !s.file).map(s => s.req)   // URL / ISBN / MANUAL go inline
      const fileSources = ansSources.filter(s => s.file)                 // MEDIA_FILE → upload after create
      const req = { body, ...(citations.length ? { sources: citations } : {}) }
      /* Text moderation v2: the advisory nudge first (only when there is text to check), then the write. A HELD answer is a 2xx and is
         marked "Under review" for its author. */
      const out = await moderatedSubmit({
        surface: 'comment', text: body, nudge: !!body,
        write: () => ((ansMedia || ansVoice)
          ? api.qna.postAnswerUpload(id, buildAnswerForm(req, ansMedia, ansVoice))   // §11.3
          : api.qna.postAnswer(id, req)),                                            // §11.2
      })
      if (out.status === 'edit') { setPosting(false); return }                        // "Edit": the draft stays in the composer
      const saved = out.value
      let srcRefusal = null
      if (fileSources.length) { srcRefusal = await flushMediaFileSources(saved.id, fileSources); try { saved.sources = await api.qna.listSources(id, saved.id) } catch { /* keep inline */ } }
      ownAns.current.add(saved.id)
      const isNew = upsertAnswer(saved)   // dedup: the server may have already echoed this answer over SSE
      setQ(p => { if (!p) return p; const n = (p.answers || 0) + (isNew && !out.held ? 1 : 0); return { ...p, answers: n, acceptsNewAnswers: p.maxAnswers ? n < p.maxAnswers : p.acceptsNewAnswers } })
      resetComposer()
      // The answer posted; one of its sources did not. The alert alone would be
      // ambiguous under a now-empty composer, so the toast says which of the two
      // landed — without touching the refusal's own wording.
      if (srcRefusal) { setAnsErr(srcRefusal); showToast(tq('toast.posted_partial'), 'warn') }
    } catch (e) {
      /* The composer already kept its draft on failure (resetComposer only runs
         on success) — the best-behaved path in this file. All that is added is
         the refusal itself. A held answer, meanwhile, comes back as an ordinary
         201 and is rendered like any other; the wire cannot tell us otherwise. */
      if (isModerationError(e)) { setAnsErr(e); return }
      showToast(qnaError(e, tq('toast.post_failed')))
    }
    finally { setPosting(false) }
  }
  const startEditA = (a) => { setEditAErr(null); setEditAid(a.id); setEditText(a.body) }
  const saveEditA = async (a) => {
    const v = editText.trim(); if (!v) return
    setEditAErr(null)
    try {
      const out = await moderatedSubmit({ surface: 'comment', text: v, write: () => api.qna.editAnswer(id, a.id, v) })
      if (out.status === 'edit') return                                   // "Edit": the box stays open with the text
      /* Patch + close only now. The optimistic version showed the rejected
         wording as though it had saved and never reverted it, while the server
         had rolled the answer back to its previous body. */
      patchA(a.id, x => ({ ...x, body:v, edited:true, ...(out.held ? { held: true } : null) })); setEditAid(null)
    } catch (e) {
      if (isModerationError(e)) { setEditAErr(e); return }   // box stays open with the text in it
      showToast(qnaError(e, tq('toast.edit_failed')))
    }
  }
  const deleteA = async (a) => {
    const ok = await uiConfirm({ title:tq('dlg.delete_answer'), confirmLabel:tq('act.delete'), danger:true, icon:'close' })
    if (!ok) return
    seenDel.current.add(a.id)   // this decrement is THE one — the SSE echo/replay must not repeat it
    seenAns.current.delete(a.id)
    setAnswers(arr => arr.filter(x => x.id !== a.id))
    setQ(p => p && ({ ...p, answers:Math.max(0,(p.answers||0)-1) }))
    api.qna.deleteAnswer(id, a.id).catch(() => loadAnswers())
  }

  /* ---- reanswers (depth-1) ---- */
  const toggleReplies = async (a) => {
    const open = openReplies[a.id]
    setOpenReplies(o => ({ ...o, [a.id]: !open }))
    if (!open && !repliesMap[a.id]) {
      try {
        const list = await api.qna.reanswers(id, a.id)
        // Loaded rows are counted in the server's replyCount already — a late
        // SSE replay for any of them must not bump again…
        ;(list || []).forEach(r => seenRe.current.add(r.id))
        setRepliesMap(m => ({ ...m, [a.id]: list || [] }))
        // …but our DISPLAYED replyCount can predate rows this fetch just
        // returned (their event lost the race to this round trip and will be
        // seenRe-skipped) — reconcile up to the authoritative list so the
        // pre-seed can never strand the label below the rows it loaded.
        patchA(a.id, x => ({ ...x, replyCount: Math.max(x.replyCount || 0, (list || []).length) }))
      } catch { setRepliesMap(m => ({ ...m, [a.id]: [] })) }
    }
  }
  /* One reply at a time. submitReplyNow awaits the advisory check (up to 700 ms) BEFORE it clears the box, so a second Enter or tap inside
     that window used to post the same reply twice (review M2). The ref (not state) closes the window in the same tick. */
  const replyBusyRef = React.useRef(false)
  const submitReply = async (a) => {
    if (replyBusyRef.current) return
    replyBusyRef.current = true
    try { await submitReplyNow(a) } finally { replyBusyRef.current = false }
  }
  const submitReplyNow = async (a) => {
    const v = replyText.trim(); const file = replyFile; const target = replyTarget
    if (!v && !file) return
    const targetId = target?.id || a.id                    // post to the ACTUAL answer/reply being replied to
    /* The composer prefills "@handle " when replying to a reply, but the
       author can edit it away mid-thought — re-prepend at send time so the
       reply always names who it answers (same belt-and-braces as PostPage). */
    const handle = target?.handle || null
    const body = handle && !new RegExp(`^@${handle}(\\s|$)`, 'i').test(v) ? `@${handle} ${v}` : v
    setReplyErr(null)
    /* Text moderation v2: the advisory nudge BEFORE the optimistic row goes in. "Edit" leaves the box and its text exactly as they are. */
    if (v && (await preflight({ surface: 'reply', text: body, parentId: String(targetId) })).status === 'edit') return
    setReplyText(''); setReplyFile(null); setReplyTo(null); setReplyTarget(null); setOpenReplies(o => ({ ...o, [a.id]: true }))
    const tmp = { id:'tmp-'+(tmpSeq.current++), _author: authorOf({ id:user?.id, fullName:user?.full, username:user?.handle }), author:user?.id, body, time:'now', likes:0,
      replyToAnswerId: target?.id || null, replyToUserId: target?.userId || null, _replyToHandle: target?.handle || null }
    setRepliesMap(m => ({ ...m, [a.id]: [...(m[a.id]||[]), tmp] }))
    patchA(a.id, x => ({ ...x, replyCount:(x.replyCount||0)+1 }))
    // The bump above is optimistic and the Q&A stream WILL echo this reply —
    // possibly before the POST resolves. pendingRe lets the echo recognise it
    // and absorb into this bump instead of adding a second one.
    pendingRe.current.set(a.id, (pendingRe.current.get(a.id) || 0) + 1)
    try {
      const req = { body }
      const saved = file
        ? await api.qna.postReanswerUpload(id, targetId, buildAnswerForm(req, file.type.startsWith('audio') ? null : file, file.type.startsWith('audio') ? file : null))  // §11.6
        : await api.qna.postReanswer(id, targetId, req)
      if (!seenRe.current.has(saved.id)) {
        // The echo hasn't landed yet: retire the pending slot ourselves and
        // stamp the id so the late echo (or a replay) is skipped entirely.
        pendingRe.current.set(a.id, Math.max(0, (pendingRe.current.get(a.id) || 0) - 1))
        seenRe.current.add(saved.id)
      }
      if (isHeldResult(saved)) patchA(a.id, x => ({ ...x, replyCount: Math.max(0, (x.replyCount || 0) - 1) }))   // a HELD reply is its author's alone and is not counted
      // Swap the temp for the saved reply AND drop any duplicate the server's own SSE echo may have added.
      setRepliesMap(m => { const list = (m[a.id]||[]).map(r => r.id===tmp.id ? saved : r); return { ...m, [a.id]: list.filter((r,i,arr) => arr.findIndex(x => x.id === r.id) === i) } })
    } catch (e) {
      pendingRe.current.set(a.id, Math.max(0, (pendingRe.current.get(a.id) || 0) - 1))
      setRepliesMap(m => ({ ...m, [a.id]: (m[a.id]||[]).filter(r => r.id !== tmp.id) }))   // roll back the optimistic reply
      patchA(a.id, x => ({ ...x, replyCount:Math.max(0,(x.replyCount||0)-1) }))
      /* The row rolled back cleanly, but the TEXT went with it: the optimistic
         path clears the box before the POST resolves. Put the draft back and
         re-open the composer where it was — on a refusal that draft is the only
         thing the author has left to work with. */
      setReplyText(v); setReplyFile(file); setReplyTo(a.id); setReplyTarget(target)
      if (isModerationError(e)) { setReplyErr(e); return }
      showToast(qnaError(e, tq('toast.reply_failed')))
    }
  }
  // reply to a REPLY → post to that reply's id; server hoists to a depth-1 sibling of the root but
  // records replyToAnswerId/replyToUserId so we can show "replying to @X" (§11.5 / E2)
  /* Retarget clears the refusal too — one `replyErr` serves whichever box is
     open, so leaving it set would carry A's refusal to B's empty composer. */
  const replyToReply = (a, r) => {
    const h = authorOf(r).handle
    setReplyErr(null); setReplyTo(a.id)
    setReplyTarget({ id:r.id, handle:h, userId:r.author })
    setReplyText(`@${h} `)                                 // name who this answers; editable, re-prepended on send
    setOpenReplies(o => ({ ...o, [a.id]: true }))
  }
  const startEditReply = (r) => { setEditRErr(null); setEditRid(r.id); setEditRText(r.body) }
  const saveEditReply = async (aid, r) => {                              // §11.7 — a reply IS an answer, same endpoint, same scoring
    const v = editRText.trim(); if (!v) return
    setEditRErr(null)
    try {
      const out = await moderatedSubmit({ surface: 'reply', text: v, parentId: String(aid), write: () => api.qna.editAnswer(id, r.id, v) })
      if (out.status === 'edit') return                                   // "Edit": the inline editor stays open with the text
      // Patched only after the server keeps it — the optimistic version never
      // reverted, so a refused reply edit stayed on screen looking saved.
      setRepliesMap(m => ({ ...m, [aid]: (m[aid]||[]).map(x => x.id===r.id ? { ...x, body:v, edited:true } : x) })); setEditRid(null)
    } catch (e) {
      if (isModerationError(e)) { setEditRErr(e); return }   // inline editor stays open with the text in it
      showToast(qnaError(e, tq('toast.reply_edit_failed')))
    }
  }
  const deleteReply = async (aid, r) => {
    const ok = await uiConfirm({ title:tq('dlg.delete_reply'), confirmLabel:tq('act.delete'), danger:true, icon:'close' })
    if (!ok) return
    seenDel.current.add(r.id)   // this decrement is THE one — the SSE echo/replay must not repeat it
    setRepliesMap(m => ({ ...m, [aid]: (m[aid]||[]).filter(x => x.id!==r.id) }))
    patchA(aid, x => ({ ...x, replyCount:Math.max(0,(x.replyCount||0)-1) }))
    api.qna.deleteAnswer(id, r.id).catch(() => {})
  }

  /* ---- own-answer sources & attachments management (§15 / §16) ---- */
  const toggleManage = async (a) => {
    const open = openManage[a.id]; setOpenManage(o => ({ ...o, [a.id]: !open })); setEditSrcId(null); setEditAttId(null); setManageErr(null)
    if (!open) {                                  // load fresh lists (§16.2 / §15.2)
      try { const [srcs, atts] = await Promise.all([api.qna.listSources(id, a.id), api.qna.listAttachments(id, a.id)]); patchA(a.id, x => ({ ...x, sources: srcs || [], attachments: atts || [] })) } catch { /* keep what we have */ }
    }
  }
  /* §15/§16 are accept-or-refuse: the source title/citation and the attachment
     caption are scored, a borderline verdict OR the classifier being unreachable
     refuses with the same code as a hard block, and none of these rows has a
     hidden state, so a hold can never be represented. Handling is therefore
     identical everywhere — show the server's words, change nothing else. */
  const addManagedSource = async (a, req, file) => {                             // §16.1 (+ file upload for MEDIA_FILE)
    setManageErr(null)
    try {
      let saved = await api.qna.addSource(id, a.id, req)
      if (file) { try { saved = await api.qna.uploadSourceFile(id, a.id, saved.id, fileForm(file)) } catch { showToast(tq('toast.source_added_file_failed')) } }
      patchA(a.id, x => ({ ...x, sources:[...(x.sources||[]), saved] }))
    } catch (e) {
      if (isModerationError(e)) { setManageErr({ aid: a.id, error: e }); return }
      showToast(qnaError(e, tq('toast.source_add_failed')))
    }
  }
  const startEditSrc = (s) => { setManageErr(null); setEditSrcId(s.id); setEditSrcDraft({ title:s.title||'', citationText:s.citationText||'', ref:s.url||s.isbn||'' }) }
  const saveEditSrc = async (a, s) => {
    const req = { title: editSrcDraft.title.trim() || s.title, citationText: editSrcDraft.citationText.trim() }
    const r = editSrcDraft.ref.trim()
    if (r) { if (s.type === 'ISBN') req.isbn = r; else if (s.type === 'URL') req.url = r }
    setManageErr(null)
    try {
      const saved = await api.qna.editSource(id, a.id, s.id, req)   // §16.3
      patchA(a.id, x => ({ ...x, sources:(x.sources||[]).map(o => o.id===s.id ? saved : o) })); setEditSrcId(null)
    } catch (e) {
      if (isModerationError(e)) { setManageErr({ aid: a.id, error: e }); return }   // the edit row stays open, draft intact
      showToast(qnaError(e, tq('toast.source_save_failed')))
    }
  }
  const deleteSrc = (a, s) => {
    patchA(a.id, x => ({ ...x, sources:(x.sources||[]).filter(o => o.id!==s.id) }))
    api.qna.deleteSource(id, a.id, s.id).catch(e => { showToast(qnaError(e, tq('toast.source_delete_failed'))); loadAnswers() })   // §16.4
  }
  const pickAttach = (a) => { attachForRef.current = a.id; attachRef.current?.click() }
  const onAttachPicked = (e) => {
    const f = e.target.files?.[0]; const aid = attachForRef.current; e.target.value = ''
    if (!f || !aid) return
    // Fail fast (size caps / blocked types) before the upload; server re-checks.
    const { ok, errors } = validateFiles([f], 'qna')
    if (!ok.length) { errors.forEach(({ reason }) => showToast(`${f.name}: ${reason}`)); return }
    const fd = new FormData(); fd.append('file', f)
    setManageErr(null)
    api.qna.addAttachment(id, aid, fd).then(saved => {   // §15.1
      patchA(aid, x => ({ ...x, attachments:[...(x.attachments||[]), saved] })); showToast(tq('toast.attachment_added'))
    }).catch(e => {
      if (isModerationError(e)) { setManageErr({ aid, error: e }); return }
      showToast(qnaError(e, tq('toast.attachment_upload_failed')))
    })
  }
  const startEditAtt = (at) => { setManageErr(null); setEditAttId(at.id); setEditAttCaption(at.caption || '') }
  const saveEditAtt = async (a, at) => {
    setManageErr(null)
    try {
      const saved = await api.qna.editAttachment(id, a.id, at.id, { caption: editAttCaption })   // §15.3
      patchA(a.id, x => ({ ...x, attachments:(x.attachments||[]).map(o => o.id===at.id ? saved : o) })); setEditAttId(null)
    } catch (e) {
      if (isModerationError(e)) { setManageErr({ aid: a.id, error: e }); return }   // caption row stays open
      showToast(qnaError(e, tq('toast.attachment_save_failed')))
    }
  }
  const deleteAtt = (a, at) => {
    patchA(a.id, x => ({ ...x, attachments:(x.attachments||[]).filter(o => o.id!==at.id) }))
    api.qna.deleteAttachment(id, a.id, at.id).catch(e => { showToast(qnaError(e, tq('toast.attachment_delete_failed'))); loadAnswers() })   // §15.4
  }

  if (loading) return (
    <Page width="wide" aria-busy="true" aria-label="Loading question…">
      <div className={cn('flex h-14 items-center', GUTTER)}><Skeleton className="h-4 w-36"/></div>
      <div className={LAYOUT}>
        <div className="min-w-0">
          <div className={cn('flex flex-col gap-3', GUTTER)}>
            <Skeleton className="h-9 w-11/12"/><Skeleton className="h-9 w-3/5"/>
            <div className="mt-2 flex items-center gap-3"><Skeleton className="size-10 flex-none rounded-full"/><div className="flex flex-1 flex-col gap-2"><Skeleton className="h-3.5 w-1/4"/><Skeleton className="h-3 w-1/6"/></div></div>
            <Skeleton className="mt-2 h-4 w-full"/><Skeleton className="h-4 w-full"/><Skeleton className="h-4 w-2/3"/>
          </div>
          <ListSkeleton rows={3} className="mt-8"/>
        </div>
        <div className="flex flex-col gap-4 max-[64rem]:hidden"><Skeleton className="h-44 rounded-card"/><Skeleton className="h-72 rounded-card"/></div>
      </div>
    </Page>
  )
  if (!q) return loadErr && !isNotFound(loadErr)
    ? <div className="main center"><div className="col-main"><ErrorState message={errorText(loadErr, tr('detail.load_failed'))} traceId={traceRef(loadErr)} onRetry={() => setRetryTick(t => t + 1)}/></div></div>
    : (
      <Page width="wide">
        <EmptyState icon="qna" title={tr('detail.unavailable_title')} text={tr('detail.unavailable_sub')}
          action={<Button type="button" variant="secondary" className={TAP} onClick={() => navigate('/qna')}>{tr('detail.back')}</Button>}/>
      </Page>
    )

  const u = authorOf(q)
  const nAnswers = answers.length || q.answers || 0
  const closeReply = () => { setReplyTo(null); setReplyText(''); setReplyFile(null); setReplyTarget(null); setReplyErr(null) }
  const byline = (
    <Byline u={u} userId={q.author} size={44}
      sub={<><bdi dir="ltr">@{u.handle}</bdi><span>· {q.time}</span>{q.answersLocked && <span className="inline-flex items-center gap-1">· <Icon name="lock" className="size-3.5"/>{tr('detail.locked_chip')}</span>}{q.maxAnswers ? <span>· {tr('detail.max', { n: q.maxAnswers })}</span> : null}</>}
      end={<QuestionStatePill q={{ ...q, answers: answers.length || q.answers }}/>}/>
  )
  return (
    <Page width="wide">
      <input ref={attachRef} type="file" hidden onChange={onAttachPicked}/>

      <div className="sticky top-14 z-20 flex h-14 items-center bg-background/90 px-2 backdrop-blur sm:top-0 sm:px-0">
        <Button type="button" variant="ghost" className={cn(TAP, 'gap-1 px-2 text-muted-foreground sm:-ms-2')} onClick={() => navigate('/qna')}>
          <Icon name="chevleft" className="size-5 rtl:-scale-x-100"/>{tr('detail.back')}
        </Button>
      </div>

      <div className={LAYOUT}>
      <div className="min-w-0">
      {/* ---------- the question: the lead, plain on the page ---------- */}
      <article>
        {q.cover && !q.cover.url ? (
          <div className="mb-5 flex min-h-30 items-center justify-center gap-2 bg-muted p-4 text-center text-sm font-semibold text-text-secondary sm:rounded-card" role="status">
            <Icon name={q.cover.status === 'REJECTED' ? 'close' : 'clock'} className="size-5 flex-none"/><span>{coverStateText(q.cover.status, qLang)}</span>
          </div>
        ) : q.cover ? (
          <div data-qd="hero" className="mb-5 max-h-[min(42dvh,24rem)] w-full overflow-hidden bg-muted sm:rounded-card [&_.oi-pic]:block [&_.oi-pic]:size-full [&_picture]:block [&_picture]:size-full" style={{ aspectRatio: String(coverFrame(q.cover, { mode: 'hero' })) }}>
            <OptimizedImage media={{ ...q.cover, width: undefined, height: undefined }} use="large" alt={q.cover.alt || ''} loading="eager" fetchPriority="high"
              sizes="(max-width: 1200px) 100vw, 800px" className="block size-full object-cover" deadLabel={tr('cover.unavailable')}/>
          </div>
        ) : null}

        <div className={GUTTER}>
          {editingQ ? (
            <>
              {byline}
              <div className="mt-4 flex flex-col gap-3">
                <Input dir="auto" value={qTitle} onChange={e => setQTitle(e.target.value)} className={cn(FIELD, 'font-semibold')}/>
                <Textarea dir="auto" value={qBody} onChange={e => setQBody(e.target.value)} className="min-h-32 rounded-md bg-background text-base md:text-base"/>
                <Input placeholder={tr('detail.tags_placeholder')} value={qTags} onChange={e => setQTags(e.target.value)} className={FIELD}/>
                <CoverPicker existing={q.cover} onChange={setQCover} disabled={savingQ}/>
                {/* Verbatim, beside the draft it refused — and no retry, because
                    the same words can only be refused the same way. */}
                {qErr && <ModerationAlert error={qErr} onDismiss={() => setQErr(null)}/>}
                <div className="flex gap-2">
                  <Button type="button" className={TAP} disabled={savingQ} onClick={saveEditQ}>{savingQ ? tr('detail.uploading_cover') : tr('act.save')}</Button>
                  <Button type="button" variant="secondary" className={TAP} disabled={savingQ} onClick={() => { setEditingQ(false); setQErr(null) }}>{tr('act.cancel')}</Button>
                </div>
              </div>
            </>
          ) : (
            <>
              <h1 dir="auto" className="text-2xl font-bold leading-tight text-foreground break-words sm:text-3xl lg:text-4xl lg:leading-tight">{q.title}</h1>
              <div className="mt-4">{byline}</div>
              {q.body && <p dir="auto" className="mt-5 whitespace-pre-wrap break-words text-base leading-relaxed text-foreground sm:text-lg sm:leading-relaxed">{linkify(q.body)}</p>}
              <QuestionTags tags={q.tags || []} wrap className="mt-5"/>
            </>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-footnote text-muted-foreground min-[64rem]:hidden">
            <span className="inline-flex items-center gap-1.5"><Icon name="eye" className="size-4"/>{tr('detail.meta.views', { count: q.views || 0, countText: fmt(q.views) })}</span>
            <span className="inline-flex items-center gap-1.5"><Icon name="comment" className="size-4"/>{tr('detail.meta.answers', { count: nAnswers })}</span>
            <span className="inline-flex items-center gap-1.5"><Icon name="bookmark" className="size-4"/>{tr('detail.meta.saves', { count: q.saves || 0, countText: fmt(q.saves || 0) })}</span>
          </div>

          <div className="mt-5 flex items-center gap-2">
            <Button type="button" className={cn(TAP, 'px-4')} disabled={!canAnswerNow} onClick={focusComposer}><Icon name="compose" className="size-4"/>{tr('card.answer')}</Button>
            <Button type="button" variant="secondary" aria-pressed={!!q.saved} onClick={save}
              className={cn(TAP, 'px-4', q.saved && 'bg-accent text-accent-foreground hover:bg-accent/80 [&_.ico]:fill-current')}>
              <Icon name="bookmark" className="size-4"/>{q.saved ? tr('act.saved') : tr('act.save')}
            </Button>
            <Button type="button" variant="secondary" className={cn(TAP, 'px-4')} onClick={share}><Icon name="share" className="size-4"/><span className="max-sm:sr-only">{tr('act.share')}</span></Button>
            <MoreMenu className="ms-auto" items={[
              { icon: 'pin', label: tr('detail.collection_hint'), onSelect: saveToCollection },
              isAuthor && !editingQ && '-',
              isAuthor && !editingQ && { icon: 'compose', label: tr('act.edit'), onSelect: startEditQ },
              isAuthor && !editingQ && { icon: 'lock', label: q.answersLocked ? tr('act.unlock') : tr('act.lock'), onSelect: toggleLock },
              isAuthor && !editingQ && { icon: 'filter', label: q.maxAnswers ? tr('act.limit_n', { n: q.maxAnswers }) : tr('act.limit'), onSelect: setLimit },
              isAuthor && !editingQ && { icon: 'trash', label: tr('act.delete'), danger: true, onSelect: deleteQ },
              !isAuthor && { icon: 'flag', label: tr('act.report'), onSelect: () => openReport({ targetType:'QUESTION', targetId:id, targetLabel:tr('detail.report_target_question') }) },
            ]}/>
          </div>
        </div>
      </article>

      {/* ---------- answers: no box and no rule; each one starts at its author and is set apart by space ---------- */}
      <section className="mt-8 sm:mt-10" aria-label={tr('answers.heading')}>
      <div className={cn('flex min-h-12 items-center justify-between gap-3', GUTTER)}>
        <h2 className="flex items-center gap-2 text-xl font-bold text-foreground">{tr('answers.heading')}<span className="rounded-pill bg-muted px-2.5 py-0.5 text-sm font-semibold tabular-nums text-muted-foreground">{answers.length}</span></h2>
        {answers.length > 1 && (
          <CommentSort data-qd="sort" label={tr('answers.sort_label')} value={sortMode} onChange={v => setSortMode(rememberCommentOrder('qna', v))}/>
        )}
      </div>
      {!answers.length && <p className="mt-2 rounded-card bg-muted/60 px-4 py-8 text-center text-sm text-muted-foreground max-sm:mx-4">{tr('answers.none')}</p>}

      {answers.map((a) => {
        const au = authorOf(a)
        const own = canEditContent(user, a)
        const editing = editAid === a.id
        const links = a.links ? a.links.split(',').map(x => x.trim()).filter(Boolean) : []
        /* The `id` below is the anchor a search hit deep-links to: an ANSWER
           has no page of its own, so unified search sends the reader to this
           question with #answer-<id>, and the effect above scrolls to it. */
        return (
          <React.Fragment key={a.id}>
            <article id={`answer-${a.id}`} className="nbq-answer scroll-mt-28 rounded-card px-4 py-4 sm:-mx-4 sm:py-5">
              <Byline u={au} userId={a.author} size={36}
                sub={<><bdi dir="ltr">@{au.handle}</bdi><span>· {a.time}</span>{a.edited && <span>· {tr('answer.edited')}</span>}</>}
                end={<MoreMenu className="-me-2" items={[
                  own && !editing && { icon: 'compose', label: tr('act.edit'), onSelect: () => startEditA(a) },
                  own && { icon: 'book', label: tr('answer.manage'), onSelect: () => toggleManage(a) },
                  own && '-',
                  own && { icon: 'trash', label: tr('act.delete'), danger: true, onSelect: () => deleteA(a) },
                  !own && { icon: 'flag', label: tr('act.report'), onSelect: () => openReport({ targetType:'ANSWER', targetId:a.id, targetLabel:tr('detail.report_target_answer') }) },
                ]}/>}/>

              <div className="sm:ps-12">
              {editing ? (
                <div className="mt-3 flex flex-col gap-3">
                  <Textarea dir="auto" value={editText} onChange={e => setEditText(e.target.value)} className="min-h-32 rounded-md bg-background text-base md:text-base"/>
                  {editAErr && <ModerationAlert error={editAErr} onDismiss={() => setEditAErr(null)}/>}
                  <div className="flex gap-2">
                    <Button type="button" className={TAP} onClick={() => saveEditA(a)}>{tr('act.save')}</Button>
                    <Button type="button" variant="secondary" className={TAP} onClick={() => { setEditAid(null); setEditAErr(null) }}>{tr('act.cancel')}</Button>
                  </div>
                </div>
              ) : (
                <>
                  <ModeratedText item={a} own={own}><ExpandableText className="mt-3 whitespace-pre-wrap break-words text-base leading-relaxed text-foreground" lines={8} dir="auto">{renderBody(a.body)}</ExpandableText></ModeratedText>
                  {a.mediaUrl && (a.mediaType === 'VIDEO'
                    ? <video src={a.mediaUrl} poster={a.mediaThumbnailUrl || undefined} controls playsInline className={mediaClass}/>
                    : <MediaImage src={a.mediaUrl} className={mediaClass}/>)}
                  {a.voiceUrl && <VoicePlayer src={a.voiceUrl} duration={a.voiceDurationSeconds} className="vnp-flush"/>}
                  {links.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {links.map((url, j) => (
                        <a key={j} href={url} target="_blank" rel="noreferrer" className={cn('inline-flex h-9 max-w-full items-center gap-1.5 rounded-pill bg-muted px-3 text-sm font-medium text-link hover:bg-accent', FOCUS)}>
                          <Icon name="link" className="size-4 flex-none"/><bdi dir="ltr" className="truncate">{url.replace(/^https?:\/\//, '').slice(0, 40)}</bdi>
                        </a>
                      ))}
                    </div>
                  )}
                  {!!a.sources?.length && (
                    <section className="nbq-sources mt-4">
                      <h3 className={SUBHEAD}>{tr('answer.sources')}</h3>
                      <div className="mt-2 flex flex-col gap-2">{a.sources.map((src, j) => <SourceRow key={j} s={src}/>)}</div>
                    </section>
                  )}
                  {!!a.attachments?.length && (
                    <section className="mt-4">
                      <h3 className={SUBHEAD}>{tr('answer.attachments')}</h3>
                      <div className="mt-2 flex flex-col gap-2">
                        {a.attachments.map(at => (
                          <FileRow key={at.id} href={at.url} icon={attIcon(at.mediaType)} name={at.name} sub={at.caption || at.mediaType.toLowerCase()} tag={at.mediaType}
                            onClick={e => readInPage(e, { url: at.url, name: at.name, mime: at.mime, size: at.size })}/>
                        ))}
                      </div>
                    </section>
                  )}
                </>
              )}

              {/* like (the vote) · reply — 44 px targets, a clear pressed state */}
              <div className="-ms-2 mt-2 flex items-center gap-1">
                <button type="button" aria-pressed={!!a._liked} aria-label={TEXT.like} title={TEXT.like} onClick={() => react(a)}
                  className={cn('inline-flex h-11 min-w-11 items-center justify-center gap-1.5 rounded-pill px-3 text-sm font-semibold tabular-nums transition-colors sm:h-9', FOCUS,
                    a._liked ? 'bg-danger-soft text-like [&_.ico]:fill-current' : 'text-muted-foreground hover:bg-muted hover:text-foreground')}>
                  <Icon name="heart" className="size-5"/>{a.likes}
                </button>
                <button type="button" aria-expanded={replyTo === a.id} onClick={() => {
                  const open = replyTo === a.id
                  setReplyTo(open ? null : a.id); setReplyTarget(null); setReplyErr(null)
                  // Fresh composer every open: prefill @author (editable), and
                  // never leak a draft typed under a different answer.
                  setReplyText(open ? '' : `@${au.handle} `)
                }} className={cn('inline-flex h-11 min-w-11 items-center justify-center gap-1.5 rounded-pill px-3 text-sm font-semibold tabular-nums transition-colors sm:h-9', FOCUS,
                  replyTo === a.id ? 'bg-accent text-accent-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground')}>
                  <Icon name="reply" className="size-5"/>{tr('act.reply')}{a.replyCount ? <span>· {a.replyCount}</span> : null}
                </button>
              </div>

              {/* own-answer sources & attachments management (§15 / §16) */}
              {own && openManage[a.id] && (
                <div className="nbq-sources nbq-manage mt-3 flex flex-col gap-2 rounded-card bg-muted/60 p-3">
                  <div className="flex items-center justify-between">
                    <h3 className={SUBHEAD}>{tr('answer.sources')}</h3>
                    <button type="button" aria-label={tr('act.close')} title={tr('act.close')} className={cn(ICON_BTN, '-me-1.5 -mt-1.5')} onClick={() => toggleManage(a)}><Icon name="close" className="size-4"/></button>
                  </div>
                  {(a.sources||[]).map(src => (
                    editSrcId === src.id ? (
                      <div key={src.id} className="flex flex-col gap-2">
                        <Input className={FIELD} placeholder={tr('answer.ph.title')} value={editSrcDraft.title} onChange={e => setEditSrcDraft(d => ({ ...d, title:e.target.value }))}/>
                        <Input className={FIELD} placeholder={tr('answer.ph.citation')} value={editSrcDraft.citationText} onChange={e => setEditSrcDraft(d => ({ ...d, citationText:e.target.value }))}/>
                        <Input className={FIELD} placeholder={tr('answer.ph.ref')} value={editSrcDraft.ref} onChange={e => setEditSrcDraft(d => ({ ...d, ref:e.target.value }))}/>
                        <div className="flex gap-2"><Button type="button" className={TAP} onClick={() => saveEditSrc(a, src)}>{tr('act.save')}</Button><Button type="button" variant="ghost" className={TAP} onClick={() => setEditSrcId(null)}>{tr('act.cancel')}</Button></div>
                      </div>
                    ) : (
                      <div key={src.id} className="flex items-center gap-1">
                        <div className="min-w-0 flex-1"><SourceRow s={src}/></div>
                        <button type="button" className={ICON_BTN} aria-label={tr('answer.edit_source')} title={tr('answer.edit_source')} onClick={() => startEditSrc(src)}><Icon name="compose" className="size-4"/></button>
                        <button type="button" className={cn(ICON_BTN, 'text-danger hover:text-danger')} aria-label={tr('answer.delete_source')} title={tr('answer.delete_source')} onClick={() => deleteSrc(a, src)}><Icon name="close" className="size-4"/></button>
                      </div>
                    )
                  ))}
                  <AddSourceForm onAdd={(req, file) => addManagedSource(a, req, file)}/>

                  <h3 className={SUBHEAD + ' mt-3'}>{tr('answer.attachments')}</h3>
                  {(a.attachments||[]).map(at => (
                    editAttId === at.id ? (
                      <div key={at.id} className="flex flex-wrap gap-2">
                        <Input className={cn(FIELD, 'min-w-40 flex-1')} placeholder={tr('answer.ph.caption')} value={editAttCaption} onChange={e => setEditAttCaption(e.target.value)}/>
                        <Button type="button" className={TAP} onClick={() => saveEditAtt(a, at)}>{tr('act.save')}</Button>
                        <Button type="button" variant="ghost" className={TAP} onClick={() => setEditAttId(null)}>{tr('act.cancel')}</Button>
                      </div>
                    ) : (
                      <div key={at.id} className="flex items-center gap-1">
                        <FileRow className="bg-background" href={at.url} icon={attIcon(at.mediaType)} name={at.name} sub={at.caption || at.mediaType.toLowerCase()} tag={at.mediaType}
                          onClick={e => readInPage(e, { url: at.url, name: at.name, mime: at.mime, size: at.size })}/>
                        <button type="button" className={ICON_BTN} aria-label={tr('answer.edit_caption')} title={tr('answer.edit_caption')} onClick={() => startEditAtt(at)}><Icon name="compose" className="size-4"/></button>
                        <button type="button" className={cn(ICON_BTN, 'text-danger hover:text-danger')} aria-label={tr('answer.delete_attachment')} title={tr('answer.delete_attachment')} onClick={() => deleteAtt(a, at)}><Icon name="close" className="size-4"/></button>
                      </div>
                    )
                  ))}
                  <Button type="button" variant="secondary" className={cn(TAP, 'self-start')} onClick={() => pickAttach(a)}><Icon name="upload" className="size-4"/>{tr('answer.upload_attachment')}</Button>
                  {/* One slot for the whole panel: only one source/attachment
                      form is ever open at a time, and every refusal here carries
                      the same sentence anyway. */}
                  {manageErr?.aid === a.id && <ModerationAlert error={manageErr.error} onDismiss={() => setManageErr(null)}/>}
                </div>
              )}

              {/* reply composer + thread */}
              {replyTo === a.id && (
                <div className="mt-2 flex items-center gap-2">
                  <span className="flex-none max-sm:hidden"><Avatar initials={(user?.full||'Y').slice(0,1)} size={32} src={user?.profileImage}/></span>
                  <div className="min-w-0 flex-1">
                    <MentionBox autoFocus dir="auto" placeholder={replyTarget ? `Replying to @${replyTarget.handle}…` : `Reply to ${au.full}…`} value={replyText}
                      className={cn('nbq-input h-11 w-full rounded-pill bg-muted px-4 text-base text-foreground placeholder:text-placeholder', FOCUS)}
                      onChange={e => setReplyText(e.target.value)} onKeyDown={e => { if (e.key==='Enter') submitReply(a); if (e.key==='Escape') closeReply() }}/>
                  </div>
                  <input ref={replyFileRef} type="file" hidden accept="image/*,video/*,audio/*" onChange={e => { const f = e.target.files?.[0]; if (f) setReplyFile(f); e.target.value='' }}/>
                  <button type="button" className={cn(ICON_BTN, replyFile && 'bg-success-soft text-success hover:text-success')} aria-label={tr('answer.attach_media')} title={replyFile ? replyFile.name : tr('answer.attach_media')} onClick={() => replyFileRef.current?.click()}><Icon name="paperclip" className="size-5"/></button>
                  <button type="button" aria-label={tr('act.send')} title={tr('act.send')} className={cn(ICON_BTN, 'bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground')} disabled={!replyText.trim() && !replyFile} onClick={() => submitReply(a)}><Icon name="send" className="size-5 rtl:-scale-x-100"/></button>
                </div>
              )}
              {replyTo === a.id && replyErr && <ModerationAlert error={replyErr} onDismiss={() => setReplyErr(null)}/>}
              {(a.replyCount > 0 || repliesMap[a.id]?.length > 0) && (
                <button type="button" aria-expanded={!!openReplies[a.id]} onClick={() => toggleReplies(a)} className={cn('inline-flex min-h-11 items-center gap-1 rounded-sm text-sm font-semibold text-link sm:min-h-9', FOCUS)}>
                  <Icon name={openReplies[a.id] ? 'chevup' : 'chevdown'} className="size-4"/>
                  {openReplies[a.id] ? tr('answer.replies.hide') : tr('answer.replies.view', { count: a.replyCount || repliesMap[a.id]?.length || 0 })}
                </button>
              )}
              {openReplies[a.id] && !!(repliesMap[a.id] || []).length && (
                <div className="ms-2 flex flex-col border-s-2 border-border ps-3">
                  {(repliesMap[a.id] || []).map((r) => {
                    const ru = authorOf(r); const isTmp = String(r.id).startsWith('tmp-'); const rOwn = canEditContent(user, r) && !isTmp
                    const rEditing = editRid === r.id
                    // "replying to @X" — only when this reply targeted ANOTHER reply (not the root answer)
                    let replyingTo = r._replyToHandle || null
                    if (!replyingTo && r.replyToAnswerId && r.replyToAnswerId !== a.id) {
                      const tgt = (repliesMap[a.id] || []).find(x => x.id === r.replyToAnswerId)
                      if (tgt) replyingTo = authorOf(tgt).handle
                    }
                    const RWho = r.author && !isTmp ? Link : 'span'
                    return (
                      <div key={r.id} className={cn('flex items-start gap-2.5 pt-3', isTmp && 'opacity-70')}>
                        <span className="flex-none"><Avatar initials={ru.initials} color={ru.avc} size={28} src={ru.profileImage}/></span>
                        <div className="min-w-0 flex-1">
                          <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-sm leading-tight">
                            <RWho {...(RWho === Link ? { to: `/u/${r.author}` } : {})} className={cn('rounded-sm font-semibold text-foreground', RWho === Link && 'hover:underline', FOCUS)}><bdi dir="auto">{ru.full}</bdi></RWho>
                            {ru.verified && <Verify/>}
                            {replyingTo && <span className="inline-flex items-center gap-0.5 text-xs font-medium text-link"><Icon name="reply" className="size-3.5"/><bdi dir="ltr">@{replyingTo}</bdi></span>}
                            <span className="text-xs text-muted-foreground">· {r.time}{r.edited && <> · {tr('answer.edited')}</>}</span>
                          </div>
                          {rEditing ? (
                            <>
                              <div className="mt-2 flex items-center gap-2">
                                <Input autoFocus dir="auto" className={cn(FIELD, 'min-w-0 flex-1')} value={editRText} onChange={e => setEditRText(e.target.value)} onKeyDown={e => { if (e.key==='Enter') saveEditReply(a.id, r); if (e.key==='Escape') { setEditRid(null); setEditRErr(null) } }}/>
                                <button type="button" aria-label={tr('act.save')} title={tr('act.save')} className={cn(ICON_BTN, 'bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground')} onClick={() => saveEditReply(a.id, r)}><Icon name="check" className="size-5"/></button>
                              </div>
                              {editRErr && <ModerationAlert error={editRErr} onDismiss={() => setEditRErr(null)}/>}
                            </>
                          ) : <ModeratedText item={r} own={!!rOwn}><p dir="auto" className="mt-1 whitespace-pre-wrap break-words text-callout leading-normal text-foreground">{linkify(r.body)}</p></ModeratedText>}
                          {!rEditing && r.mediaUrl && (r.mediaType === 'VIDEO'
                            ? <video src={r.mediaUrl} controls playsInline className={mediaClass}/>
                            : <MediaImage src={r.mediaUrl} className={mediaClass}/>)}
                          {!rEditing && r.voiceUrl && <VoicePlayer src={r.voiceUrl} duration={r.voiceDurationSeconds} className="vnp-flush"/>}
                          <div className="flex flex-wrap items-center gap-x-4">
                            {!isTmp && <button type="button" className={TEXT_BTN} onClick={() => replyToReply(a, r)}><Icon name="reply" className="size-3.5"/>{tr('act.reply')}</button>}
                            {rOwn && !rEditing && <button type="button" className={TEXT_BTN} onClick={() => startEditReply(r)}>{tr('act.edit')}</button>}
                            {rOwn && <button type="button" className={cn(TEXT_BTN, 'text-danger hover:text-danger')} onClick={() => deleteReply(a.id, r)}>{tr('act.delete')}</button>}
                            {/* A reply to an answer IS an answer (replyToAnswerId), so it
                                reports as ANSWER — there is no reply target type. */}
                            {!rOwn && !isTmp && <button type="button" className={TEXT_BTN} onClick={() => openReport({ targetType:'ANSWER', targetId:r.id, targetLabel:tr('detail.report_target_reply'), subject:r.body })}>{tr('act.report')}</button>}
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
              </div>
            </article>
          </React.Fragment>
        )
      })}
      </section>

      {/* §5/§11.2 — gate on the server's acceptsNewAnswers flag, OR'd with local signals so a stale flag can't wrongly show the composer */}
      {(q.acceptsNewAnswers === false || q.answersLocked || (q.maxAnswers && Math.max(q.answers || 0, answers.length) >= q.maxAnswers)) ? (
        <p className="mt-8 flex items-center justify-center gap-2 rounded-card bg-muted/60 px-4 py-6 text-center text-sm text-muted-foreground max-sm:mx-4">
          {q.answersLocked
            ? <><Icon name="lock" className="size-4 flex-none"/>{tr('answers.locked_notice')}</>
            : <><Icon name="check" className="size-4 flex-none"/>This question has reached its {q.maxAnswers ? `${q.maxAnswers}-answer ` : ''}limit.</>}
        </p>
      ) : (
        <section id="answer" ref={composerRef} className={cn('mt-8 scroll-mt-20 sm:mt-10', GUTTER)}>
          <h2 className="mb-3 flex items-center gap-2 text-xl font-bold text-foreground"><Icon name="compose" className="size-5"/>{tr('composer.title')}</h2>
          {/* No overflow-hidden on the box: MentionBox's suggestion list must escape it. */}
          <div className="rounded-xl border border-input bg-background transition-shadow focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50">
            <MentionBox as="textarea" dir="auto" placeholder={tr('composer.placeholder')} value={text} onChange={e => setText(e.target.value)}
              className="nbq-input block min-h-36 w-full resize-y rounded-xl bg-transparent px-4 py-3 text-base leading-relaxed text-foreground outline-none placeholder:text-placeholder"/>

            {/* attached media / voice preview */}
            {(ansMedia || ansVoice) && (
              <div className="flex flex-col items-start gap-2 px-4 pb-3">
                {ansMediaUrl && <img src={ansMediaUrl} alt="" className="max-h-80 max-w-full rounded-card"/>}
                {ansMedia && !ansMediaUrl && <FileRow className="w-full flex-none" icon="video" name={ansMedia.name} sub={tr('composer.video')}/>}
                {ansVoice && <FileRow className="w-full flex-none" icon="mic" name={ansVoice.name} sub={tr('composer.voice_note')}/>}
                <Button type="button" variant="ghost" className={cn(TAP, '-ms-2 px-2 text-danger hover:text-danger')} onClick={() => { setAnsMedia(null); setAnsVoice(null) }}><Icon name="close" className="size-4"/>{tr('composer.remove_attachment')}</Button>
              </div>
            )}

            {/* added sources */}
            {!!ansSources.length && (
              <div className="nbq-sources px-4 pb-3">
                <h3 className={SUBHEAD}>{tr('answer.sources')}</h3>
                <div className="mt-2 flex flex-col gap-2">
                  {ansSources.map((src, j) => (
                    <div key={j} className="flex items-center gap-1">
                      <div className="min-w-0 flex-1"><SourceRow s={{ type:src.req.sourceType, title:src.req.title, sub: src.file ? src.file.name : (src.req.citationText || src.req.url || src.req.isbn || '') }}/></div>
                      <button type="button" aria-label={tr('act.close')} title={tr('act.close')} className={ICON_BTN} onClick={() => setAnsSources(arr => arr.filter((_, i) => i !== j))}><Icon name="close" className="size-4"/></button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* source mini-form */}
            {srcOpen && (
              <div className="nbq-sources flex flex-col items-start gap-2 px-4 pb-3">
                <div className="w-full"><AddSourceForm onAdd={(req, file) => setAnsSources(arr => [...arr, { req, file }])}/></div>
                <Button type="button" variant="ghost" className={cn(TAP, '-ms-2 px-2')} onClick={() => setSrcOpen(false)}>{tr('composer.done_sources')}</Button>
              </div>
            )}

            {/* Under the draft, above the button that sent it. Nothing is
                cleared when this appears — the text, the attachment and the
                sources are all still here to be edited. */}
            {ansErr && <div className="px-4 pb-3"><ModerationAlert error={ansErr} onDismiss={() => setAnsErr(null)}/></div>}

            <input ref={mediaRef} type="file" hidden accept="image/*,video/*" onChange={onPickMedia}/>
            <input ref={voiceFileRef} type="file" hidden accept="audio/*" onChange={onPickVoice}/>
            <div className="flex items-center gap-1 border-t border-separator px-2 py-2">
              <button type="button" className={ICON_BTN} aria-label={tr('composer.attach')} title={tr('composer.attach')} onClick={() => mediaRef.current?.click()}><Icon name="image" className="size-5"/></button>
              <button type="button" aria-pressed={recording} className={cn(ICON_BTN, recording && 'bg-danger-soft text-danger hover:text-danger')} aria-label={recording ? tr('composer.stop') : ansVoice ? tr('composer.remove_voice') : tr('composer.record')} title={recording ? tr('composer.stop') : ansVoice ? tr('composer.remove_voice') : tr('composer.record')} onClick={voiceTap}><Icon name={recording ? 'pause' : 'mic'} className="size-5"/></button>
              <button type="button" aria-pressed={srcOpen} className={cn(ICON_BTN, srcOpen && 'bg-accent text-accent-foreground')} aria-label={tr('composer.add_source')} title={tr('composer.add_source')} onClick={() => setSrcOpen(v => !v)}><Icon name="book" className="size-5"/></button>
              {recording && <span className="min-w-0 truncate text-xs text-muted-foreground" role="status">{tr('composer.recording')}</span>}
              <Button type="button" className={cn(TAP, 'ms-auto px-5')} disabled={posting || (!text.trim() && !ansMedia && !ansVoice)} onClick={postAnswer}>{posting ? tr('composer.posting') : tr('composer.post')}</Button>
            </div>
          </div>
        </section>
      )}

      {/* Sticky "Answer" bar: only while the composer is off-screen, never on top of it. Phones: above the bottom tabs. */}
      {canAnswerNow && ansBar && (
        <div role="region" data-qd="ansbar" aria-label={tr('ansbar.label')}
          className="sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] z-10 mx-3 mt-4 flex items-center justify-between gap-3 rounded-pill border border-border bg-background/90 py-1.5 pe-1.5 ps-5 shadow-lg backdrop-blur sm:bottom-4 sm:mx-0 min-[64rem]:hidden">
          <p className="min-w-0 truncate text-sm text-text-secondary">{answers.length ? tr('ansbar.known') : tr('ansbar.first')}</p>
          <Button type="button" className="h-11 flex-none px-5" onClick={focusComposer}><Icon name="compose" className="size-4"/>{tr('card.answer')}</Button>
        </div>
      )}
      </div>

      {/* ---------- the rail: figures and the Answer button (two-pane widths only), then more questions ---------- */}
      <aside className="mt-10 flex min-w-0 flex-col gap-4 px-4 sm:px-0 min-[64rem]:sticky min-[64rem]:top-16 min-[64rem]:mt-0 min-[64rem]:max-h-[calc(100dvh-5rem)] min-[64rem]:overflow-y-auto">
        <section className={cn(PANEL, 'max-[64rem]:hidden')} aria-labelledby="qd-about">
          <h2 id="qd-about" className={PANEL_H}>{TEXT.about}</h2>
          <dl className="grid grid-cols-3 gap-x-2">
            {[[TEXT.answers, nAnswers], [TEXT.views, q.views || 0], [TEXT.saves, q.saves || 0]].map(([label, n]) => (
              <div key={label} className="flex flex-col-reverse">
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="text-xl font-semibold tabular-nums text-foreground">{fmt(n)}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-4 text-footnote text-muted-foreground">{TEXT.asked} {q.formattedDate || q.time}</p>
          {canAnswerNow && <Button type="button" className="mt-4 h-10 w-full" onClick={focusComposer}><Icon name="compose" className="size-4"/>{tr('card.answer')}</Button>}
        </section>
        {!!moreQ.length && (
          <section className={PANEL} aria-labelledby="qd-more">
            <h2 id="qd-more" className={PANEL_H}>{TEXT.moreQ}</h2>
            <ul className="-mx-2 flex flex-col">
              {moreQ.map(x => (
                <li key={x.id}>
                  <Link to={`/qna/${x.id}`} className={cn('block rounded-lg px-2 py-2 hover:bg-background', FOCUS)}>
                    <span dir="auto" className="line-clamp-2 text-sm font-semibold leading-snug text-foreground">{x.title}</span>
                    <span className="mt-1 flex items-center gap-3 text-footnote tabular-nums text-muted-foreground">
                      <span className="inline-flex items-center gap-1"><Icon name="comment" className="size-3.5"/>{fmt(x.answers || 0)}</span>
                      <span className="inline-flex items-center gap-1"><Icon name="eye" className="size-3.5"/>{fmt(x.views || 0)}</span>
                      <span>{x.time}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </aside>
      </div>
    </Page>
  )
}
