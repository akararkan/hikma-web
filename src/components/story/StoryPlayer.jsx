/* =========================================================
   StoryPlayer — Instagram / Facebook / TikTok-style story playback
   ---------------------------------------------------------
   Plays a QUEUE of authors (unseen first), each with 1..n frames:

     · starts on the first UNSEEN frame; segmented progress bars (done / live / empty);
     · a frame lasts 5 s (photo / text), its real length for video (≤ 60 s); a held / buffering / sheet-covered / hidden
       frame does not advance and never loses its place;
     · tap the far side = next, the near side = previous (mirrored in RTL); press-and-hold pauses and hides the chrome;
       swipe sideways = next / previous author, down = close, up = reply (or the viewers list on your own story);
       keys: ← → authors (mirrored in RTL), Space pauses, M mutes, Esc closes, PageUp / PageDown step frames;
     · FINISHING: after an author's last frame the next author with unseen frames starts by itself; after the last author the
       player closes (a soft exit) and the tray rings update — the rules are lib/storyPlayback.js and are unit-tested;
     · LOOK: the app's viewer on a big screen. A dark room in both themes (the `dark` class pins the dark map, as mobile
       pins its night palette), the story as a centred 9:16 card (edge to edge under 600px), the neighbours' cards at the
       sides from 1200px, and — for your own story from 900px — viewers and insights in a side panel (sheets below);
     · the next frame and the next author are WARMED while this one plays, so advancing is instant;
     · "seen" is batched (one request per window) and also remembered per frame on this device;
     · a frame that is not approved FAILS CLOSED (storyGate.js): no media element, nothing warmed, no clock, never "seen".
       Its author sees a veiled still and the moderation notice; anyone else sees "no longer available" and moves on.

   The old single-author viewer (components/StoryViewer.jsx) is now a thin wrapper around this.
   ========================================================= */
import React from 'react'
import { useNavigate } from 'react-router-dom'
import { Icon, Avatar, Verify, showToast } from '../ui.jsx'
import { AppSheet } from '../AppSheet.jsx'
import { useHostPaused } from '../../hooks/useHostPaused.js'
import { askAlert } from '../../lib/postActions/alerts.js'
import { postActionText } from '../../lib/postActionStrings.js'
import { openReport } from '../ReportDialog.jsx'
import { ModerationBadge, useHeldWatch } from '../Moderation.jsx'
import { isHeld, MODERATION_COPY } from '../../lib/moderation.js'
import { frameGate, framePlayable } from './storyGate.js'
import { useAuth } from '../../context/AuthContext.jsx'
import { api } from '../../api/index.js'
import { copyText } from '../../lib/clipboard.js'
import * as PB from '../../lib/storyPlayback.js'
import { markItemsSeen, isItemSeen } from '../../lib/storySeen.js'
import { loadPlayback, invalidatePlayback, warmItems, reportSeen } from '../../lib/storyData.js'
import { invalidateTray } from '../../lib/storyTray.js'
import { authorView, gradientFor, reactionEmoji } from '../../lib/storyItems.js'
import { storyText } from '../../lib/storyStrings.js'
import { clsx as cn } from 'clsx'   // plain join (see storyUi.jsx)
import { PollWidget, ViewersSheet, AddToHighlightSheet, InsightsSheet, PrivacySheet, ReplyBar, OwnerPanel, SHEET_ROW } from './StoryParts.jsx'
import { STAGE_ROOT, STAGE_MAIN, STAGE_CARD, HIDE_ON_HOLD, StageIconBtn, RoomBtn, StageBars, StageState, StageAction, StageSpinner, useMedia } from './storyUi.jsx'

const INTERACTIVE = 'button, a, input, textarea, select, [data-sp-interactive], [role="slider"]'
const MUTE_KEY = 'ika:story-muted'
const HIDDEN_KEY = 'ika:story-hidden'
const reduceMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
const nonce = () => (globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`)

const readMuted = () => { try { return localStorage.getItem(MUTE_KEY) !== '0' } catch { return true } }
const writeMuted = (m) => { try { localStorage.setItem(MUTE_KEY, m ? '1' : '0') } catch { /* private mode */ } }
const hiddenSet = () => { try { return new Set(JSON.parse(localStorage.getItem(HIDDEN_KEY) || '[]')) } catch { return new Set() } }
const hideLocally = (id) => { try { const s = hiddenSet(); s.add(String(id)); localStorage.setItem(HIDDEN_KEY, JSON.stringify([...s].slice(-300))) } catch { /* noop */ } }

const isRtlDoc = () => (typeof document !== 'undefined' && (document.documentElement.getAttribute('dir') || getComputedStyle(document.documentElement).direction) === 'rtl') ? 'rtl' : 'ltr'

let hlsNative = null
/** Does this browser play HLS itself (Safari)? Everywhere else an HLS-only clip goes through hls.js. */
const nativeHls = () => (hlsNative ??= typeof document !== 'undefined' && document.createElement('video').canPlayType('application/vnd.apple.mpegurl') !== '')

/** One frame's media: photo, clip or text card. Reports readiness / buffering / failure upward; the clock lives above. */
function Frame({ item, muted, videoRef, running, onReady, onBuffering, onError, onEnded, onDuration, retryKey }) {
  const imgRef = React.useRef(null)
  React.useEffect(() => {
    if (item.type === 'TEXT') onReady()
    else if (item.type === 'IMAGE' && imgRef.current?.complete && imgRef.current.naturalWidth > 0) onReady()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id, retryKey])

  /* HLS-only clips: hls.js on demand (Safari plays the playlist natively). */
  React.useEffect(() => {
    const v = videoRef?.current
    if (item.type !== 'VIDEO' || !v || item.mediaUrl || !item.hlsUrl) return undefined
    if (nativeHls()) return undefined                      // Safari plays the playlist from the element's own src
    let hls = null, dead = false
    import('hls.js').then(({ default: Hls }) => {
      if (dead || !Hls?.isSupported?.()) { if (!dead) onError(); return }
      hls = new Hls({ enableWorker: true }); hls.loadSource(item.hlsUrl); hls.attachMedia(v)
      hls.on(Hls.Events.ERROR, (_e, d) => { if (d?.fatal) onError() })
    }).catch(() => onError())
    return () => { dead = true; try { hls?.destroy() } catch { /* noop */ } }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id, retryKey])

  if (item.type === 'VIDEO') {
    return (
      <video
        key={`${item.id}:${retryKey}`} ref={videoRef} className="sp-media sp-video"
        src={item.mediaUrl || (nativeHls() ? item.hlsUrl : undefined) || undefined} poster={item.posterUrl || undefined}
        playsInline muted={muted} preload="auto" disablePictureInPicture aria-label={item.altText || undefined}
        onLoadedMetadata={(e) => { const d = e.currentTarget.duration; if (Number.isFinite(d) && d > 0) onDuration(Math.min(PB.VIDEO_MAX_MS, Math.max(PB.VIDEO_MIN_MS, d * 1000))) }}
        /* The player PAUSES a clip that is waiting for data, and a paused clip never fires "playing" again by itself: "canplay"
           is what says the data has arrived. "stalled" also fires while there is still plenty buffered, so it only counts
           when the clip really cannot go on. */
        onCanPlay={() => { onReady(); onBuffering(false) }} onPlaying={() => { onReady(); onBuffering(false) }}
        onWaiting={() => onBuffering(true)} onStalled={(e) => { if (e.currentTarget.readyState < 3) onBuffering(true) }}
        onEnded={onEnded} onError={onError}
        data-running={running ? '1' : '0'}
      />
    )
  }
  if (item.type === 'IMAGE' && item.mediaUrl) {
    return (
      <img key={`${item.id}:${retryKey}`} ref={imgRef} className="sp-media sp-img" src={item.mediaUrl} alt={item.altText || ''} draggable={false}
        onLoad={onReady} onError={onError}/>
    )
  }
  return <div className="sp-text absolute inset-0 grid place-items-center px-7 py-14 text-center font-serif text-[clamp(1.375rem,4.4vw,1.875rem)] font-semibold leading-relaxed [overflow-wrap:anywhere]" dir="auto">{item.text}</div>
}

export default function StoryPlayer({ queue, start = 0, onClose, onFinish }) {
  const navigate = useNavigate()
  const { user } = useAuth()
  const hostPaused = useHostPaused()
  const dir = React.useMemo(isRtlDoc, [])
  const rtl = dir === 'rtl'

  /* ---- where we are + what is loaded --------------------------------------------------------------------------- */
  const [pos, setPos] = React.useState({ a: Math.min(Math.max(0, start), Math.max(0, queue.length - 1)), i: PB.PENDING_START })
  const [books, setBooks] = React.useState({})                 // String(authorId) → { status, pb?, error? }
  const [hiddenIds, setHiddenIds] = React.useState(hiddenSet)
  const posRef = React.useRef(pos); posRef.current = pos
  const booksRef = React.useRef(books); booksRef.current = books
  const requested = React.useRef(new Set())

  const keyOf = (a) => (queue[a] ? String(queue[a].authorId) : null)
  const bookOf = (a) => booksRef.current[keyOf(a)]
  const itemsOf = (a) => (bookOf(a)?.pb?.items || []).filter(it => !hiddenIds.has(String(it.id)))

  const ensure = React.useCallback((idx, force = false) => {
    const q = queue[idx]
    if (!q) return
    const id = String(q.authorId)
    if (!force && requested.current.has(id)) return
    requested.current.add(id)
    /* A RE-read of an author who is already on screen (a held frame being re-checked, a story removed while we watch) keeps
       what is showing until the answer arrives: dropping to "loading" blanked the frame and emptied an open menu each time. */
    const keep = (b) => force && b[id]?.status === 'ready'
    setBooks(b => (keep(b) ? b : { ...b, [id]: { status: 'loading' } }))
    loadPlayback(q.authorId, { force }).then(pb => setBooks(b => ({ ...b, [id]: { status: 'ready', pb } })))
      .catch(error => { requested.current.delete(id); setBooks(b => (keep(b) ? b : { ...b, [id]: { status: 'error', error } })) })
  }, [queue])

  React.useEffect(() => { ensure(pos.a); ensure(pos.a + 1) }, [pos.a, ensure])

  const book = bookOf(pos.a)
  const items = itemsOf(pos.a)
  const entry = queue[pos.a]
  const mineAt = (a) => !!queue[a]?.mine || (!!user?.id && String(queue[a]?.authorId) === String(user.id))
  const isMine = mineAt(pos.a)
  const author = entry?.author || authorView(book?.pb?.author, {}) || { id: entry?.authorId, full: 'Member', handle: 'member', initials: '··', avc: gradientFor(entry?.authorId) }

  /* a pending start resolves to the first unseen frame once the author has loaded; an author with nothing to play is skipped */
  React.useEffect(() => {
    if (book?.status !== 'ready') return
    if (!items.length) { moveOn(); return }
    if (pos.i < 0) setPos({ a: pos.a, i: Math.min(book.pb.firstUnseenIndex ?? 0, items.length - 1) })
    else if (pos.i >= items.length) setPos({ a: pos.a, i: items.length - 1 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book?.status, items.length, pos.a, pos.i])

  const item = pos.i >= 0 ? items[pos.i] : null

  /* ---- transient playback state -------------------------------------------------------------------------------- */
  const [holding, setHolding] = React.useState(false)
  const [userPaused, setUserPaused] = React.useState(false)
  /* Per-FRAME flags, keyed by the frame id: a flag raised for the previous frame can never leak into the next one, and a
     child's `ready` (a cached image) can never be wiped by the parent's own per-frame reset. */
  const [flags, setFlags] = React.useState({ id: null, ready: false, buffering: false, errored: false })
  const setFlag = React.useCallback((id, patch) => setFlags(f => (f.id === id ? { ...f, ...patch } : { id, ready: false, buffering: false, errored: false, ...patch })), [])
  const [retryKey, setRetryKey] = React.useState(0)
  const [hidden, setHidden] = React.useState(typeof document !== 'undefined' && document.hidden)
  const [replying, setReplying] = React.useState(false)
  const [muted, setMuted] = React.useState(readMuted)
  const [closing, setClosing] = React.useState(false)
  const [menu, setMenu] = React.useState(false)
  const [sheet, setSheet] = React.useState(null)               // 'viewers' | 'highlight' | 'insights' | 'privacy'
  const [reporting, setReporting] = React.useState(false)
  const [poll, setPoll] = React.useState(null)
  const [burst, setBurst] = React.useState(0)
  const [reaction, setReaction] = React.useState(null)
  const [seenBump, setSeenBump] = React.useState(0)
  const [announce, setAnnounce] = React.useState('')
  const [nav, setNav] = React.useState('fade')                 // how the current frame arrived: next | prev | fade
  const [overrides, setOverrides] = React.useState({})         // storyId → owner patches (visibility / replyPolicy)

  /* From 900px the owner's viewers list / insights open beside the story (a panel inside this dialog) instead of as a
     sheet over it. The story is frozen while the panel is open, exactly as it is under the sheet. */
  const wide = useMedia('(min-width: 56.25rem)')
  const panel = wide && isMine && item && (sheet === 'viewers' || sheet === 'insights') ? sheet : null
  const panelRef = React.useRef(null); panelRef.current = panel
  const panelTitleRef = React.useRef(null)
  const hadPanel = React.useRef(false)
  React.useEffect(() => {
    if (panel && !hadPanel.current) panelTitleRef.current?.focus()
    else if (!panel && hadPanel.current) rootRef.current?.focus()
    hadPanel.current = !!panel
  }, [panel])

  const held = holding || userPaused
  const fl = item && flags.id === item.id ? flags : { ready: false, buffering: false, errored: false }
  const buffering = fl.buffering
  const errored = fl.errored
  const mediaReady = fl.ready || item?.type === 'TEXT'
  const itemWithPatch = item ? { ...item, ...(overrides[item.id] || {}) } : null
  /* Not approved → nothing of it plays (storyGate.js). `blocked` freezes the clock the same way a failed frame does. */
  const gate = item ? frameGate(item, isMine) : null
  const blocked = !!gate && gate.gate !== 'open'
  const closedToMe = gate?.gate === 'closed'
  const running = PB.shouldRun({ held, buffering: !blocked && (buffering || !mediaReady), hostPaused: hostPaused || menu || reporting || !!panel, hidden, replying, errored: errored || blocked, loading: !item || closing })

  const clock = React.useRef(new PB.PlaybackClock()).current
  const videoRef = React.useRef(null)
  const fillRef = React.useRef(null)
  const stageRef = React.useRef(null)
  const rootRef = React.useRef(null)
  const replyRef = React.useRef(null)
  const markedRef = React.useRef(null)                          // the frame id already queued as seen
  const openerRef = React.useRef(typeof document !== 'undefined' ? document.activeElement : null)

  /* ---- seen reporting ------------------------------------------------------------------------------------------ */
  const batcher = React.useRef(null)
  if (!batcher.current) batcher.current = PB.createSeenBatcher({ send: reportSeen })
  const markSeen = React.useCallback((it, advancedPast) => {
    if (!it || isMine || !framePlayable(it, false)) return   // a frame that was never shown is never "seen"
    markedRef.current = it.id
    markItemsSeen(it.authorId ?? entry?.authorId, [{ id: it.id, createdAtMs: it.createdAtMs }])
    batcher.current.add(it.id)
    if (advancedPast) batcher.current.flush()
  }, [isMine, entry?.authorId])

  /* ---- finishing / closing ------------------------------------------------------------------------------------- */
  const startClose = React.useCallback((finished = false) => {
    if (closing) return
    const cur = itemsOf(posRef.current.a)[posRef.current.i]
    if (cur && !markedRef.current && PB.worthMarkingSeen(clock.elapsed(performance.now()), finished)) markSeen(cur, finished)
    batcher.current.flush()
    if (finished) { onFinish?.(); if (!isMine) api.stories.markUserSeen(queue[posRef.current.a]?.authorId).catch(() => {}) }
    setClosing(true)
    window.setTimeout(() => onClose?.(), reduceMotion() ? 0 : 240)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [closing, isMine, markSeen, onClose, onFinish, queue])

  React.useEffect(() => () => {
    batcher.current.flush()
    invalidateTray()
    window.dispatchEvent(new CustomEvent('ika:story-seen'))
    try { openerRef.current?.focus?.() } catch { /* noop */ }
  }, [])

  /* ---- navigation (pure rules in lib/storyPlayback.js) --------------------------------------------------------- */
  const ctxFor = () => ({
    total: queue.length,
    counts: queue.map((_, a) => (bookOf(a)?.status === 'ready' ? itemsOf(a).length : undefined)),
    seen: (a, i) => { const it = itemsOf(a)[i]; return !!it && (it.seen || isItemSeen(it.id)) },
    startAt: (a) => (bookOf(a)?.status === 'ready' ? (bookOf(a).pb.firstUnseenIndex ?? 0) : PB.PENDING_START),
  })
  const apply = (res, how) => {
    if (res.done) { startClose(true); return }
    if (res.stay) return
    if (res.restart) { clock.restart(performance.now()); if (videoRef.current) videoRef.current.currentTime = 0; const cur = itemsOf(posRef.current.a)[posRef.current.i]; if (cur) setFlag(cur.id, { errored: false }); return }
    if (res.state) {
      const cur = itemsOf(posRef.current.a)[posRef.current.i]
      if (cur && markedRef.current !== cur.id) markSeen(cur, true)
      setNav(res.state.a !== posRef.current.a ? how : 'fade')
      if (res.state.a !== posRef.current.a) setSheet(null)   // the side panel belongs to the author it was opened on
      setPos(res.state)
    }
  }
  const next = (auto = false) => apply(PB.advance(posRef.current, ctxFor(), { auto }), 'next')
  const prev = () => apply(PB.retreat(posRef.current, ctxFor(), clock.elapsed(performance.now())), 'prev')
  const jump = (d) => apply(PB.jumpAuthor(posRef.current, d, ctxFor()), d > 0 ? 'next' : 'prev')
  function moveOn() { apply(PB.advance({ a: posRef.current.a, i: 0 }, { ...ctxFor(), counts: ctxFor().counts.map((c, k) => (k === posRef.current.a ? 0 : c)) }, { auto: false }), 'next') }

  /* ---- a new frame: reset the clock + flags, announce, warm what's next ----------------------------------------- */
  React.useEffect(() => {
    if (!item) return
    clock.banked = 0; clock.since = null
    clock.setDuration(PB.itemDurationMs({ ...item, poll: poll && poll.__for === item.id ? poll : null }))
    setRetryKey(0)
    markedRef.current = null
    setReaction(item.viewerReaction ? item.viewerReaction : null)
    if (fillRef.current) fillRef.current.style.transform = 'scaleX(0)'
    setAnnounce(`${storyText('storyOf', { n: pos.i + 1, total: items.length })} · ${author.full}`)
    // warm the rest of this author and the first frames of the next one
    warmItems(items.slice(pos.i + 1).filter(it => framePlayable(it, isMine)), 2)
    const nb = bookOf(pos.a + 1)
    if (nb?.status === 'ready') warmItems(nb.pb.items.slice(nb.pb.firstUnseenIndex ?? 0).filter(it => framePlayable(it, mineAt(pos.a + 1))), 2)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item?.id])
  React.useEffect(() => {
    const nb = books[keyOf(pos.a + 1)]
    if (nb?.status === 'ready') warmItems((nb.pb.items || []).slice(nb.pb.firstUnseenIndex ?? 0).filter(it => framePlayable(it, mineAt(pos.a + 1))), 2)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [books, pos.a])

  /* this frame's poll sticker */
  React.useEffect(() => {
    if (!item) return undefined
    let alive = true
    setPoll(null)
    if (!framePlayable(item, isMine)) return undefined      // a frame that is not shown has no sticker either
    api.stories.getPoll(item.id).then(async p => {
      if (!alive || !p) return
      const [res, mine] = await Promise.allSettled([api.stories.results(p.pollId), api.stories.myVote(p.pollId)])
      const r = res.status === 'fulfilled' ? (res.value || {}) : {}
      const mv = mine.status === 'fulfilled' ? (mine.value || {}) : {}
      if (alive) {
        setPoll({ ...p, __for: item.id, voteA: r.voteA ?? 0, voteB: r.voteB ?? 0, myChoice: mv.choice ?? null })
        clock.setDuration(PB.POLL_MS)
      }
    }).catch(() => {})
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item?.id])

  /* ---- the clock: runs only while the frame is really playing --------------------------------------------------- */
  React.useEffect(() => {
    const now = performance.now()
    clock.setRunning(running, now)
    const v = videoRef.current
    if (v && item?.type === 'VIDEO') {
      v.muted = muted
      if (running) {
        const p = v.play()
        if (p?.catch) p.catch((err) => {
          if (err?.name === 'NotAllowedError' && !v.muted) { v.muted = true; setMuted(true); v.play().catch(() => {}) }   // the browser refused sound: play silently, the unmute button says why
        })
      } else v.pause()
    }
    if (!running) return undefined
    let raf = 0
    const tick = () => {
      const t = performance.now()
      const vv = videoRef.current
      if (vv && item?.type === 'VIDEO' && Number.isFinite(vv.currentTime)) clock.seek(vv.currentTime * 1000, t)
      const f = clock.fraction(t)
      if (fillRef.current) fillRef.current.style.transform = `scaleX(${f})`
      if (item && !markedRef.current && PB.worthMarkingSeen(clock.elapsed(t))) markSeen(item, false)
      if (item?.type !== 'VIDEO' && clock.finished(t)) { next(true); return }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => { cancelAnimationFrame(raf); clock.setRunning(false, performance.now()) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running, item?.id, muted])

  /* a clip's own end advances; a poll never traps the viewer */
  const onVideoEnded = () => { if (running) next(true) }

  /* a frame that cannot load: say so, then move on by itself (an owner keeps it to retry) */
  React.useEffect(() => {
    if (!(errored || closedToMe) || isMine || hidden) return undefined
    const t = setTimeout(() => next(true), 4000)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [errored, closedToMe, hidden, item?.id])

  /* ---- tab visibility ------------------------------------------------------------------------------------------ */
  React.useEffect(() => {
    const on = () => setHidden(document.hidden)
    document.addEventListener('visibilitychange', on)
    return () => document.removeEventListener('visibilitychange', on)
  }, [])

  /* ---- live: a story removed while we watch --------------------------------------------------------------------- */
  React.useEffect(() => api.stories.trayStream({
    onStoryRemoved: (ev) => {
      const a = queue.findIndex(q => String(q.authorId) === String(ev?.authorId))
      if (a < 0) return
      invalidatePlayback(queue[a].authorId); requested.current.delete(String(queue[a].authorId)); ensure(a, true)
    },
  }), [queue, ensure])
  React.useEffect(() => {
    if (!item || !book?.pb) return
    // a frame that vanished from the list under us (deleted / expired): keep the slot or move on
    if (!items.find(x => x.id === item.id) && items.length) setPos(p => ({ a: p.a, i: Math.min(p.i, items.length - 1) }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items.length])

  /* owner: a view landing refreshes an open Seen-by sheet (debounced — a burst is one refetch) */
  React.useEffect(() => {
    if (!item || !isMine) return undefined
    let t = 0
    const off = api.stories.storyStream(item.id, { onViewed: () => { clearTimeout(t); t = setTimeout(() => setSeenBump(v => v + 1), 1200) } })
    return () => { clearTimeout(t); off?.() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item?.id, isMine])

  /* a held frame of MINE clears silently — re-read while it is held (same back-off the rest of the app uses) */
  useHeldWatch(isMine && items.some(isHeld), 'STORY',
    () => { invalidatePlayback(entry?.authorId); requested.current.delete(String(entry?.authorId)); ensure(pos.a, true); return Promise.resolve() },
    items.filter(isHeld).map(s => s.id).join(','))

  /* ---- pointer: tap zones, hold-to-pause, swipes --------------------------------------------------------------- */
  const g = React.useRef(null)
  const holdTimer = React.useRef(0)
  const onPointerDown = (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    if (e.target.closest?.(INTERACTIVE)) { g.current = null; return }
    g.current = { x: e.clientX, y: e.clientY, t: performance.now(), held: false }
    try { e.currentTarget.setPointerCapture?.(e.pointerId) } catch { /* noop */ }
    clearTimeout(holdTimer.current)
    holdTimer.current = setTimeout(() => { if (g.current) { g.current.held = true; setHolding(true) } }, PB.HOLD_MS)
  }
  const onPointerMove = (e) => {
    const s = g.current
    if (!s) return
    const dx = e.clientX - s.x, dy = e.clientY - s.y
    if (!s.held && Math.hypot(dx, dy) > PB.TAP_SLOP_PX) clearTimeout(holdTimer.current)
    const card = stageRef.current
    if (card && !s.held && dy > 8 && Math.abs(dy) > Math.abs(dx) * 1.25 && !reduceMotion()) { card.style.transform = `translateY(${Math.min(dy, 220)}px) scale(${1 - Math.min(dy, 220) / 1800})`; card.style.opacity = String(1 - Math.min(dy, 220) / 520) }
  }
  const endPress = (e, cancelled) => {
    clearTimeout(holdTimer.current)
    const s = g.current; g.current = null
    setHolding(false)
    const card = stageRef.current
    if (card) { card.style.transform = ''; card.style.opacity = '' }
    if (!s || cancelled) return
    const dx = e.clientX - s.x, dy = e.clientY - s.y, dt = performance.now() - s.t
    const kind = PB.classifyPress({ downMs: s.held ? Math.max(dt, PB.HOLD_MS) : dt, dx, dy })
    if (kind === 'hold') return
    if (kind === 'tap') {
      const r = (stageRef.current || e.currentTarget).getBoundingClientRect()
      if (PB.resolveTap(e.clientX, r.left, r.width, dir) === 'prev') prev(); else next(false)
    } else {
      const sw = PB.resolveSwipe({ dx, dy, dt }, dir)
      if (sw === 'nextAuthor') jump(1)
      else if (sw === 'prevAuthor') jump(-1)
      else if (sw === 'close') startClose(false)
      else if (sw === 'up') { if (isMine) setSheet('viewers'); else replyRef.current?.focus() }
    }
  }

  /* ---- keyboard ------------------------------------------------------------------------------------------------ */
  React.useEffect(() => {
    const onKey = (e) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return
      const t = e.target
      const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)
      if (e.key === 'Escape') { if (typing) { t.blur(); return } if (document.querySelector('[data-appsheet], .overlay.open')) return; if (panelRef.current) { setSheet(null); return } startClose(false); return }
      if (typing || document.querySelector('[data-appsheet], .overlay.open')) return
      if (e.key === 'Tab') { trapFocus(e); return }
      if (panelRef.current) return                           // the side panel behaves like the sheet it replaces: the story keys wait
      if (e.key === 'ArrowRight') jump(rtl ? -1 : 1)
      else if (e.key === 'ArrowLeft') jump(rtl ? 1 : -1)
      else if (e.key === 'PageDown') next(false)
      else if (e.key === 'PageUp') prev()
      else if (e.key === ' ' || e.key === 'k') { e.preventDefault(); setUserPaused(p => !p) }
      else if (e.key === 'm' || e.key === 'M') toggleMute()
      else if (e.key === 'ArrowUp') { e.preventDefault(); if (isMine) setSheet('viewers'); else replyRef.current?.focus() }
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pos, books, rtl, isMine, closing])

  function trapFocus(e) {
    const root = rootRef.current
    if (!root) return
    const f = [...root.querySelectorAll('button:not([disabled]), input, [tabindex]:not([tabindex="-1"])')].filter(n => n.offsetParent !== null)
    if (!f.length) return
    const first = f[0], last = f[f.length - 1]
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
  }
  React.useEffect(() => { rootRef.current?.focus() }, [])

  /* ---- actions ------------------------------------------------------------------------------------------------- */
  function toggleMute() { setMuted(m => { writeMuted(!m); return !m }) }

  const react = async (name) => {
    if (!item) return
    const before = reaction
    setReaction(name)
    if (name) setBurst(n => n + 1)
    try { if (name) await api.stories.react(item.id, name); else await api.stories.unreact(item.id) }
    catch (e) { setReaction(before); showToast(e?.status === 404 || e?.status === 405 ? 'Reactions aren’t available on this server yet' : storyText('reactFailed'), 'error') }
  }

  const sendReply = async (text) => {
    if (!item) return
    const n = nonce()
    try { await api.stories.reply(item.id, text, n); showToast(storyText('replySent')) }
    catch (e) {
      if (e?.status === 404 || e?.status === 405) {
        // an older server: the same fact through the existing direct-message path, tagged with the story marker
        try {
          const convo = await api.chat.conversations.createDirect(entry.authorId)
          await api.chat.messages.send(convo.id, { clientNonce: n, body: `${text}\n/stories/${entry.authorId}/${item.id}` })
          showToast(storyText('replySent')); return
        } catch { showToast(storyText('replyFailed'), 'error'); throw e }
      }
      const code = e?.code || e?.data?.code || ''
      showToast(code === 'STORY_REPLY_NOT_ALLOWED' || e?.status === 403 ? storyText('repliesOff') : storyText('replyFailed'), 'error')
      throw e
    }
  }

  const removeCurrent = async () => {
    if (!item) return
    const ok = await askAlert({ title: postActionText('post.deleteStoryTitle'), message: postActionText('post.deleteStoryBody'), confirmLabel: postActionText('post.delete'), cancelLabel: postActionText('post.cancel'), danger: true })
    if (!ok) return
    const sid = item.id
    try { await api.stories.remove(sid); showToast(storyText('storyDeleted')) } catch { showToast('Could not delete story', 'error'); return }
    window.dispatchEvent(new CustomEvent('ika:story-deleted', { detail: { storyId: sid } }))
    invalidatePlayback(entry.authorId); invalidateTray()
    const res = PB.afterRemoval(posRef.current, ctxFor(), posRef.current.i)
    setBooks(b => { const cur = b[String(entry.authorId)]; if (!cur?.pb) return b; return { ...b, [String(entry.authorId)]: { ...cur, pb: { ...cur.pb, items: cur.pb.items.filter(x => x.id !== sid) } } } })
    if (res.done) startClose(false)
    else if (res.state) setPos(res.state)
  }

  const menuItems = []
  if (item && isMine) {
    menuItems.push({ key: 'insights', icon: 'eye', label: storyText('insights'), run: () => setSheet('insights') })
    menuItems.push({ key: 'highlight', icon: 'star', label: storyText('addHighlight'), run: () => setSheet('highlight') })
    menuItems.push({ key: 'privacy', icon: 'lock', label: storyText('storyPrivacy'), run: () => setSheet('privacy') })
  }
  if (item) menuItems.push({ key: 'copy', icon: 'link', label: storyText('copyLink'), run: async () => { const done = await copyText(`${location.origin}/stories/${entry.authorId}`); showToast(done ? storyText('linkCopied') : storyText('linkFailed'), done ? 'ok' : 'error') } })
  if (item && !isMine) {
    menuItems.push({ key: 'profile', icon: 'user', label: storyText('viewProfile', { name: author.full }), run: () => { startClose(false); navigate(`/profile/${entry.authorId}`) } })
    menuItems.push({ key: 'mute', icon: 'mute', label: storyText('muteStories', { name: author.full.split(' ')[0] }), run: async () => {
      try { await api.stories.mute(entry.authorId); showToast(storyText('mutedToast')); invalidateTray(); jump(1) }
      catch (e) { showToast(e?.status === 404 || e?.status === 405 ? 'Muting stories isn’t available on this server yet' : 'Could not mute', 'error') }
    } })
    menuItems.push({ key: 'hide', icon: 'staroff', label: storyText('hideStory'), run: () => {
      const sid = item.id; hideLocally(sid); setHiddenIds(s => new Set([...s, String(sid)])); showToast(storyText('hiddenToast'))
      if (itemsOf(pos.a).length <= 1) jump(1)
    } })
    menuItems.push({ key: 'report', icon: 'flag', danger: true, label: storyText('report'), run: async () => {
      setReporting(true)
      try { await openReport({ targetType: 'STORY', targetId: item.id, targetLabel: 'this story' }) } finally { setReporting(false) }
    } })
  }
  if (item && isMine) menuItems.push({ key: 'delete', icon: 'trash', danger: true, label: storyText('deleteStory'), run: removeCurrent })

  /* ---- render -------------------------------------------------------------------------------------------------- */
  const prevQ = queue[pos.a - 1], nextQ = queue[pos.a + 1]
  const peekOf = (a) => { const b = books[keyOf(a)]; const f = b?.pb?.items?.[b.pb.firstUnseenIndex ?? 0]; return f && framePlayable(f, mineAt(a)) ? f.bg : null }
  const showHeld = gate?.gate === 'held'
  const heldState = gate?.state || null
  /* What a blocked frame may still draw: my own waiting picture (or a clip's poster) as a still; otherwise nothing of it. */
  /* Behind the frame: the picture's own placeholder; the author's plate for text, loading and blocked frames; and for a
     clip with no poster nothing but the card colour, so a clip that is not 9:16 is letterboxed on the dark card. */
  const plate = !item || blocked ? gradientFor(entry?.authorId) : item.type === 'VIDEO' && !item.posterUrl ? undefined : item.bg
  const heldStill = showHeld ? (item.type === 'IMAGE' ? item.mediaUrl : item.type === 'VIDEO' ? item.posterUrl : null) : null
  const fills = PB.segmentFills(items.length, Math.max(0, pos.i), 0)
  const replyOff = !isMine && itemWithPatch && itemWithPatch.canReply === false
    ? (itemWithPatch.replyPolicy === 'OFF' ? storyText('repliesOff') : storyText('repliesFriends')) : null
  const errorState = book?.status === 'error'

  const peek = (q, a, side) => (
    <button type="button" className={cn('sp-peek group/peek absolute top-1/2 z-[3] hidden aspect-[9/16] w-[var(--sp-peek)] -translate-y-1/2 place-content-center justify-items-center gap-2 overflow-hidden rounded-card text-overlay-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring',
      panel ? 'xl:grid' : 'lg:grid', side === 'prev' ? 'sp-peek-prev' : 'sp-peek-next')}
      aria-label={storyText(side === 'prev' ? 'prevAuthor' : 'nextAuthor', { name: q.author?.full || (side === 'prev' ? 'previous' : 'next') })} onClick={() => jump(side === 'prev' ? -1 : 1)}>
      <span className="sp-peek-card absolute inset-0 opacity-50 brightness-75 transition-opacity group-hover/peek:opacity-70 group-focus-visible/peek:opacity-70" style={{ background: peekOf(a) || gradientFor(q.authorId) }}/>
      <Avatar initials={q.author?.initials} color={q.author?.avc} size={44} src={q.author?.profileImage}/>
      <span className="sp-peek-name max-w-[calc(var(--sp-peek)*0.9)] truncate text-center text-sm font-bold" dir="auto">{q.author?.full}</span>
    </button>
  )
  const retryFrame = () => { setFlag(item.id, { errored: false, ready: item.type === 'TEXT', buffering: false }); setRetryKey(k => k + 1) }
  const BOTTOM_PILL = 'sp-seen inline-flex min-h-11 items-center gap-2 rounded-pill border border-overlay-foreground/30 bg-scrim px-4 text-sm font-semibold text-overlay-foreground outline-none transition-colors hover:bg-overlay-foreground/20 focus-visible:ring-2 focus-visible:ring-ring [&_.ico]:size-4'

  return (
    <div ref={rootRef} className={cn(STAGE_ROOT, closing && 'is-closing', holding && 'is-holding', item && !running && 'is-paused')} role="dialog" aria-modal="true" tabIndex={-1}
      aria-label={`${storyText('storiesBy', { name: author.full })}`} dir={dir} data-sp-nav={nav}>
      <div className={STAGE_MAIN}>
        <div className="sp-backdrop absolute inset-0 hidden sm:block" onClick={() => startClose(false)} aria-hidden="true"/>
        <div className="sp-live sr-only" role="status" aria-live="polite">{announce}</div>

        {/* wide screens: the neighbours peek at the sides; a click jumps to them */}
        {prevQ && peek(prevQ, pos.a - 1, 'prev')}
        {nextQ && peek(nextQ, pos.a + 1, 'next')}
        <RoomBtn icon="chevleft" flip label={storyText('prevStory')} className="sp-arrow sp-arrow-prev absolute top-1/2 -translate-y-1/2" onClick={() => prev()}/>
        <RoomBtn icon="chevright" flip label={storyText('nextStory')} className="sp-arrow sp-arrow-next absolute top-1/2 -translate-y-1/2" onClick={() => next(false)}/>
        <RoomBtn icon="close" label={storyText('close')} from={panel ? 'lg' : 'sm'} className="sp-x absolute end-4 top-4" onClick={() => startClose(false)}/>
        <div className="sp-hint pointer-events-none absolute bottom-3.5 start-4 z-[6] hidden text-footnote text-overlay-foreground/70 lg:block" aria-hidden="true">{storyText('keysHint')}</div>

        <div key={`${pos.a}`} className={STAGE_CARD} ref={stageRef} data-nav={nav}
          onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={(e) => endPress(e, false)} onPointerCancel={(e) => endPress(e, true)}
          onContextMenu={(e) => e.preventDefault()}>
          <div className="sp-bg absolute inset-0" style={{ background: plate }} aria-hidden="true"/>

          {item && blocked && (
            <div key={`${item.id}`} className="sp-frame sp-frame-blocked absolute inset-0" data-nav={nav} data-gate={gate.gate}>
              {heldStill && <img className="sp-media sp-img" src={heldStill} alt="" draggable={false} onError={(e) => { e.currentTarget.hidden = true }}/>}
              {showHeld && item.type === 'TEXT' && <div className="sp-text absolute inset-0 grid place-items-center px-7 py-14 text-center font-serif text-[clamp(1.375rem,4.4vw,1.875rem)] font-semibold leading-relaxed [overflow-wrap:anywhere]" dir="auto">{item.text}</div>}
              {showHeld && <div className="mod-veil" aria-hidden="true"/>}
            </div>
          )}
          {item && !blocked && !errored && (
            <div key={`${item.id}`} className="sp-frame absolute inset-0" data-nav={nav}>
              <Frame item={item} muted={muted} videoRef={videoRef} running={running} retryKey={retryKey}
                onReady={() => setFlag(item.id, { ready: true })} onBuffering={(b) => setFlag(item.id, { buffering: b })} onError={() => setFlag(item.id, { errored: true })} onEnded={onVideoEnded}
                onDuration={(ms) => clock.setDuration(ms)}/>
            </div>
          )}
          <div className="sp-shade pointer-events-none absolute inset-0 z-[2]" aria-hidden="true"/>
          {/* the caption sits ABOVE the shade (inside the frame it was painted under it, which greyed the words) */}
          {item && !blocked && item.text && item.type !== 'TEXT' && (
            <div key={`cap:${item.id}`} dir="auto" className={cn('sp-caption absolute inset-x-4 z-[3] max-h-[26%] overflow-auto rounded-card bg-scrim px-3.5 py-2.5 text-base leading-normal backdrop-blur-sm [overflow-wrap:anywhere]',
              poll && poll.__for === item.id ? 'is-top top-[calc(env(safe-area-inset-top,0px)+6rem)]' : 'bottom-[7.5rem]')}>{item.text}</div>
          )}

          {/* loading / error for the AUTHOR (not the frame) */}
          {!item && !errorState && <StageState><StageSpinner/>{storyText('loading')}</StageState>}
          {errorState && (
            <StageState role="alert" actions={<>
              <StageAction onClick={() => ensure(pos.a, true)}>{storyText('retry')}</StageAction>
              <StageAction ghost onClick={() => jump(1)}>{storyText('skip')}</StageAction>
            </>}>
              <div>{storyText('authorFailed')}</div>
            </StageState>
          )}
          {item && errored && (
            <StageState role="alert" frame actions={<>
              <StageAction onClick={retryFrame}>{storyText('retry')}</StageAction>
              <StageAction ghost onClick={() => next(false)}>{storyText('skip')}</StageAction>
            </>}>
              <div>{storyText('frameFailed')}</div>
            </StageState>
          )}
          {/* not approved: the notice instead of the content. Below the header (z-5), so Close and the menu stay reachable */}
          {item && blocked && (
            <div className="sp-gate pointer-events-none absolute inset-0 z-[4] grid place-content-center justify-items-center gap-3.5 p-7 text-center" role={closedToMe ? 'alert' : 'status'} data-gate={gate.gate}>
              <div dir="auto" className="sp-gate-note max-w-[18rem] rounded-card bg-scrim px-4 py-3.5 text-callout leading-snug backdrop-blur-sm">
                {closedToMe ? storyText('storyGone') : (
                  <>
                    <strong className="mb-1 block text-base font-bold">{MODERATION_COPY[gate.state].title}</strong>
                    {MODERATION_COPY[gate.state].note}
                  </>
                )}
              </div>
              {closedToMe && <StageAction ghost className="pointer-events-auto bg-scrim" onClick={() => next(false)}>{storyText('skip')}</StageAction>}
            </div>
          )}
          {item && !blocked && !errored && (buffering || !mediaReady) && <div className="sp-buffer pointer-events-none absolute inset-0 z-[4] grid place-items-center" role="status" aria-label={storyText('buffering')}><span className="grid size-16 place-items-center rounded-full bg-scrim"><StageSpinner/></span></div>}
          {item && !blocked && userPaused && !holding && (
            <div className="sp-paused pointer-events-none absolute inset-0 z-[4] grid place-items-center" aria-hidden="true">
              <span className="grid size-16 place-items-center rounded-full bg-scrim [&_.ico]:size-8"><Icon name="pause"/></span>
            </div>
          )}
          {burst > 0 && <span key={burst} className="sp-burst pointer-events-none absolute inset-x-0 bottom-[30%] z-[6] text-center text-[4.5rem]" aria-hidden="true">{reactionEmoji(reaction) || '❤️'}</span>}

          {/* chrome: progress, header, bottom — hidden while holding */}
          <div className={cn('sp-top absolute inset-x-0 top-0 z-[5] px-3 pt-[calc(env(safe-area-inset-top,0px)+0.625rem)]', HIDE_ON_HOLD)}>
            <StageBars count={items.length} index={pos.i} fills={fills} fillRef={fillRef} keys={items.map(it => it.id)}
              label={items.length ? storyText('storyOf', { n: Math.max(1, pos.i + 1), total: items.length }) : undefined}/>
            <div className="sp-head mt-2.5 flex items-center gap-2">
              <button type="button" className="sp-who flex min-w-0 flex-1 items-center gap-2.5 rounded-pill p-0.5 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => { startClose(false); navigate(`/profile/${entry.authorId}`) }} aria-label={storyText('viewProfile', { name: author.full })}>
                <span className={cn('sp-ring grid flex-none place-items-center rounded-full p-0.5', item?.closeFriendsOnly ? 'is-close bg-success' : 'bg-story-ring')}><Avatar initials={author.initials} color={author.avc} size={36} src={author.profileImage}/></span>
                <span className="flex min-w-0 flex-col">
                  <span className="sp-name flex min-w-0 items-center gap-1 text-sm font-bold"><bdi dir="auto" className="truncate">{isMine ? storyText('yourStory') : author.full}</bdi>{author.verified && <Verify/>}</span>
                  <span className="sp-time flex flex-wrap items-center gap-1 text-footnote tabular-nums text-overlay-foreground/85">{item?.time}{item?.closeFriendsOnly && <span className="sp-cf inline-flex items-center gap-1 text-sky" title={storyText('closeFriends')}> · <Icon name="star" className="xs"/>{storyText('closeFriends')}</span>}</span>
                </span>
              </button>
              <span className="sp-head-actions flex flex-none gap-1.5">
                {item && !blocked && !errored && <StageIconBtn icon={userPaused ? 'play' : 'pause'} label={userPaused ? storyText('play') : storyText('pause')} aria-pressed={userPaused} onClick={() => setUserPaused(p => !p)}/>}
                {item?.type === 'VIDEO' && !blocked && <StageIconBtn icon={muted ? 'mute' : 'volume'} label={muted ? storyText('unmute') : storyText('mute')} aria-pressed={!muted} onClick={toggleMute}/>}
                {item && <StageIconBtn icon="more" label={storyText('more')} aria-haspopup="dialog" onClick={() => setMenu(true)}/>}
                {/* phones (and a narrow window with the side panel open) have no room outside the card: Close sits in the header there */}
                <StageIconBtn icon="close" label={storyText('close')} className={panel ? 'lg:hidden' : 'sm:hidden'} onClick={() => startClose(false)}/>
              </span>
            </div>
            {(showHeld || gate?.gate === 'removed') && <div className="sp-banner mt-2.5 flex items-center gap-2 rounded-card bg-scrim px-3 py-2 text-footnote leading-snug backdrop-blur-sm"><ModerationBadge state={heldState}/>{showHeld && <span>{storyText('onlyYou')}</span>}</div>}
            {isMine && !blocked && item?.processing && <div className="sp-banner mt-2.5 flex items-center gap-2 rounded-card bg-scrim px-3 py-2 text-footnote leading-snug backdrop-blur-sm"><span>{storyText('processing')}</span></div>}
          </div>

          {item && poll && poll.__for === item.id && (
            <div data-sp-interactive
              className={cn('sv-poll-wrap absolute z-[4] flex', HIDE_ON_HOLD, poll.posX != null && poll.posY != null ? 'placed w-[min(86%,20.625rem)] -translate-x-1/2 -translate-y-1/2' : 'inset-x-4 bottom-[8.125rem]')}
              style={poll.posX != null && poll.posY != null ? { left: `${poll.posX}%`, top: `${poll.posY}%` } : undefined}>
              <PollWidget poll={poll} isOwner={isMine} live={null}/>
            </div>
          )}

          <div className={cn('sp-bottom absolute inset-x-0 bottom-0 z-[5] px-3.5 pb-[calc(env(safe-area-inset-bottom,0px)+0.875rem)] pt-3', HIDE_ON_HOLD)}>
            {item && isMine && (
              <div className="flex flex-wrap gap-2" data-sp-interactive>
                <button type="button" className={BOTTOM_PILL} aria-pressed={panel === 'viewers'} onClick={() => setSheet('viewers')}>
                  <Icon name="eye" className="xs"/>{storyText('seenBy', { n: item.counts?.views ?? '' })}
                </button>
                <button type="button" className={BOTTOM_PILL} aria-pressed={panel === 'insights'} onClick={() => setSheet('insights')}>{storyText('insights')}</button>
              </div>
            )}
            {item && !isMine && !blocked && !errored && (
              <ReplyBar name={author.full.split(' ')[0]} reaction={reaction} onReact={react} onSend={sendReply} disabledReason={replyOff}
                inputRef={replyRef} onFocusChange={setReplying}/>
            )}
          </div>
        </div>
      </div>

      {panel && <OwnerPanel tab={panel} onTab={setSheet} storyId={item.id} bump={seenBump} titleRef={panelTitleRef} onClose={() => setSheet(null)}/>}

      {menu && (
        <AppSheet title={storyText('storyOptions')} detents={['fit']} initialDetent="fit" pauseHost onClose={() => setMenu(false)}>
          <div className="sp-menu nb flex flex-col" role="menu">
            {menuItems.map(m => (
              <button type="button" key={m.key} role="menuitem" className={cn('sp-menu-row', SHEET_ROW, m.danger ? 'text-danger' : 'text-foreground')} onClick={() => { setMenu(false); Promise.resolve().then(m.run) }}>
                <span className={cn('grid size-10 flex-none place-items-center rounded-full [&_.ico]:size-5', m.danger ? 'bg-danger-soft' : 'bg-accent text-accent-foreground')}><Icon name={m.icon}/></span>
                <span className="min-w-0 flex-1 truncate text-callout font-semibold">{m.label}</span>
              </button>
            ))}
          </div>
        </AppSheet>
      )}
      {sheet === 'viewers' && item && !panel && <ViewersSheet storyId={item.id} bump={seenBump} onClose={() => setSheet(null)}/>}
      {sheet === 'highlight' && item && <AddToHighlightSheet storyId={item.id} authorId={entry.authorId} onClose={() => setSheet(null)}/>}
      {sheet === 'insights' && item && !panel && <InsightsSheet storyId={item.id} onClose={() => setSheet(null)}/>}
      {sheet === 'privacy' && item && <PrivacySheet item={itemWithPatch} onChanged={(p) => setOverrides(o => ({ ...o, [item.id]: { ...(o[item.id] || {}), ...p } }))} onClose={() => setSheet(null)}/>}
    </div>
  )
}
