/* =========================================================
   Reels — full-screen vertical viewer (live).
   • Latest    → every public reel, newest first   (FEED_API §6, reels_by_day walked back day by day)
   • Following → reels from followed accounts, newest first (a signed-in reader)
   Only these two tabs exist: For you and Following (lib/reelTabs.js). The Friends code below is kept but unreachable.
   Plays the actual reel <video> with a bottom playback progress bar,
   records reel-watch views, toggles reactions/saves through the API.

   MODERATION. A reel is an ordinary post (postType REEL) on the ordinary post
   endpoints, so it inherits the post contract exactly: a hold shows up as
   `status: "PENDING_REVIEW"` and a refusal as 400 CONTENT_REJECTED. Two
   consequences shape what is below:

     · A held reel reaches this screen ONLY by deep link (/reels/:id → GET
       /posts/{id}, the one read that lets an author see their own held post).
       Every list here — for-you, following, by-day, the home-feed fallback —
       runs through the server's isServable filter, which has no author
       exception and drops the row for its own author too. So the badge is for
       exactly one case: you opened the link to a reel you just posted.
     · Comments are the opposite: the response of a held comment is
       byte-identical to a clean one (CommentResponse carries no moderation
       field at all), so the composer handles the refusal and nothing else —
       there is no honest badge to draw, and inventing one would mark clean
       comments as pending.
   ========================================================= */
import React from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { cn } from '@/lib/utils'
import { Icon, showToast } from './ui.jsx'
import { openShare } from './ShareSheet.jsx'
import { openReport } from './ReportDialog.jsx'
import { uiConfirm } from './Dialog.jsx'
import { ModerationBadge, useHeldWatch } from './Moderation.jsx'
import { moderationState, isHeld, isModerationError, moderationText, isHeldResult } from '../lib/moderation.js'
import { preflight } from '../lib/textmod/check.js'
import { deletePost } from '../lib/postActions/runtime.js'
import { openComposeEdit } from '../lib/openCompose.js'
import { onPostEvents, applyDeleted, applyRestored, emitPostDeleted, emitPostRestored } from '../lib/postActions/bus.js'
import { postActionText } from '../lib/postActionStrings.js'
import { authorOf } from '../lib/userView.js'
import { useAuth } from '../context/AuthContext.jsx'
import { api, applyPostDelta } from '../api/index.js'
import { isNotAvailable } from '../api/publicApi.js'
import { FocusOnce } from './guest/FocusOnce.jsx'
import { requireAccount, openNudge } from '../lib/guest/requireAccount.js'
import { guestStore } from '../lib/guest/guestStore.js'
import { returnToFor } from '../lib/guest/paths.js'
import { guestText } from '../lib/guestStrings.js'
import { useRealtime } from '../hooks/useRealtime.js'
import { PlayableVideo } from './PlayableVideo.jsx'
import { useReelAudio } from '../hooks/useReelAudio.js'
import { StillClock } from '../lib/stillClock.js'
import { readMix as readAuthoredMix } from '../lib/soundMix.js'
import { ReelOverlay } from './ReelOverlay.jsx'
import { overlaySpoken, parseOverlay } from '../lib/reelOverlay.js'
import { reelTelemetry, configureReelEvents, flushReelEvents, endReelSession, viewerEvent, silenceReelEvents } from '../lib/reelEvents.js'
import { useHeadline } from '../lib/feedText.js'
import WithheldMedia from './WithheldMedia.jsx'
import MediaDead from './MediaDead.jsx'
import { ReelInfo } from './reels/ReelInfo.jsx'
import { ReelMoreMenu, ReelQuickMenu, ReelDetails, ReelInsights } from './reels/ReelSheets.jsx'
import { ReelShareSheet } from './reels/ReelShareSheet.jsx'
import { ReelQrSheet } from './reels/ReelQrSheet.jsx'
import { ReelCollectionSheet } from './reels/ReelCollectionSheet.jsx'
import { ReelDownloadSheet } from './reels/ReelDownloadSheet.jsx'
import { ReelRemixSheet } from './reels/ReelRemixSheet.jsx'
import { pipSupport, isPipActive, togglePip, playbackUrl } from '../lib/reelExtras.js'
import { openCompose } from '../lib/openCompose.js'
import { stateAfterAction } from '../lib/followState.js'
import { pt } from '../lib/privacyStrings.js'
import { askForAnotherLook } from './mediaReviewHooks.js'
import { openWhySeeing, showFeedUndo } from './feed/feedDialogBus.js'
import { reelShortcut, isTypingTarget } from '../lib/reelShortcuts.js'
import { reelText, fullDateLabel, reelErrorText } from '../lib/reelFormat.js'
import { followStateOf, reelPermissions, reelLink } from '../lib/reelView.js'
import { getReelsMuted, setReelsMuted, getAutoScroll, setAutoScroll as saveAutoScroll, getQuality, setQuality as saveQuality, getCaptionsPref, setCaptionsPref } from '../lib/reelPrefs.js'
import { createToggleQueue } from '../lib/reelActions.js'
import { useMinuteTick } from '../hooks/useMinuteTick.js'
import { uiLang, onUiLangChange } from '../lib/uiLang.js'
import { getDigitsPref, DIGITS_EVENT } from '../lib/digits.js'
import { isReelUnavailable } from '../api/reelsViewer.js'
import { reelCardFrom } from '../api/feed.js'
import { ReelRail } from './reels/ReelRail.jsx'
import { ReelComments } from './reels/ReelComments.jsx'
import { readCommentOrder, rememberCommentOrder, sortRequest, keepOwnComments } from '../lib/commentSort.js'
import { GlassButton, StagePill } from './reels/ReelGlass.jsx'
import { FIRE_REACTION, isFired } from './feed/reactions.js'
import { mockEnabled } from '../mock/flag.js'
import { setPostReaction, withReaction } from '../lib/postLikes.js'
import { initialReelTab, normalizeReelTab, rememberReelTab, newestFirst, utcDay, nextDay } from '../lib/reelTabs.js'
import { copyText } from '../lib/clipboard.js'

/* How long a PHOTO reel plays before it loops. A still has no duration of its
   own, so the viewer supplies one — and it has to match what the composer
   promised the author when they attached the photo. */
const STILL_SECS = 30

/* ---- Viewer-wide state that outlives one mount -------------------------------------------------------------------
   · ONE toggle queue for like / save (lib/reelActions.js): debounced, idempotent, offline-tolerant. It is module-level
     so a like tapped just before leaving the viewer is still sent, and results reach whichever viewer is mounted.
   · The resume cache: what was on screen when the viewer unmounted, keyed by the history entry (location.key), so
     opening a profile / tag / sound and pressing Back returns to the same reel at the same second (spec §6).
   · `userActed`: the web starts muted until the reader acts (spec §6); once they have, this session knows it. */
const toggleListeners = new Set()
let toggleQueue = null
function reelToggles() {
  if (!toggleQueue) {
    toggleQueue = createToggleQueue({
      storageKey: 'ika_reels_pending',
      send: (kind, id, want, key) => (kind === 'like' ? api.reelsViewer.setLike(id, want, key) : api.reelsViewer.setSave(id, want, key)),
      onResult: (r) => { for (const fn of toggleListeners) fn(r) },
    })
    toggleQueue.restore()
  }
  return toggleQueue
}
const resumeCache = new Map()
/* WHICH heart the viewer gave. The reel contract (backend ReelViewerDtos.Viewer) sends `viewer.reaction`: "LIKE" (the
   heart) or "LOVE" (the fired heart), null when not liked. The shared row adapter (lib/reelItem.js) keeps `viewer.liked`
   but drops the type, so it is read here, from the same answer. */
const viewerReaction = (dto) => (dto?.viewer?.liked && typeof dto.viewer.reaction === 'string' ? dto.viewer.reaction : null)
const reelRowFrom = (dto) => { const row = reelCardFrom(dto); return row ? { ...row, myReaction: viewerReaction(dto) || (row.liked ? 'LIKE' : null) } : row }

const RESUME_TTL_MS = 30 * 60 * 1000
let userActed = false
/* A visitor's sound choice lasts for this tab's session only (docs/guest/BRIEF.md 4.7, E26): reels start MUTED; once the visitor taps
   sound on (or the play button), every later reel plays with sound. It is never written to storage. */
let guestSound = false
const MAX_FAILS = 3

/* Native text tracks (progressive MP4 <track>, Safari's own HLS): the reader's UI language shows, or nothing. */
function applyTextTracks(video, captions, lang) {
  const list = video?.textTracks
  if (!list) return
  for (let i = 0; i < list.length; i++) {
    const t = list[i]
    if (t.kind !== 'subtitles' && t.kind !== 'captions') continue
    t.mode = captions === 'off' ? 'disabled' : (String(t.language || '').toLowerCase() === lang ? 'showing' : 'disabled')
  }
}
const msSince = (t0) => Math.round(performance.now() - t0)
/* The scrub flag is read by the clip's own timeupdate handler (also wired from an effect for photo reels); writing it
   through this helper keeps that shared ref out of the render-purity analysis. */
const setRefValue = (ref, v) => { ref.current = v }
/* Every order: the creator's pinned comment first. Top also lifts the featured one; the rest is the server's order. */
function orderComments(list, pinnedId, sort) {
  const top = sort === 'top'
  const rank = (c) => (pinnedId && String(c.id) === String(pinnedId)) || c.pinned ? 0 : top && c.featured ? 1 : 2
  return [...list].sort((a, b) => rank(a) - rank(b))
}
const COMMENT_MAX = 500
const tmpId = () => 'tmp-' + performance.now()

/* LATEST: GET /posts/reels is one UTC day at a time ("day-bucketed"), so a page of Latest is "walk back from `fromDay`
   until there are enough reels or the days run out". Newest first inside the page (the server's order within a day is
   not promised). `next` is the day to ask for the following page, or null at the end. When EVERY day request failed
   (network, server error) it throws, so the viewer can show "Couldn't load reels" + Retry instead of "No reels yet". */
const LATEST_WANT = 12
async function loadLatestPage(fromDay, want = LATEST_WANT) {
  const today = new Date()
  let day = fromDay || utcDay(today, 0)
  let items = [], asked = 0, failed = 0
  for (;;) {
    asked++
    try { const rows = await api.reels.feed({ day, pageSize: 50 }); if (rows?.length) items = items.concat(rows) } catch { failed++ }
    const next = nextDay(day, today, 60)
    if (items.length >= want || !next) { return finish(next) }
    day = next
  }
  function finish(next) {
    if (!items.length && asked > 0 && failed === asked) throw new Error('LATEST_FAILED')
    return { items: newestFirst(items), next: next || null }
  }
}

export function Reels({ onClose, initialId, authorId, initialTab }) {
  const navigate = useNavigate()
  const location = useLocation()
  const { user, signedIn } = useAuth()
  /* GUEST MODE (docs/guest): no session. Reels play from the public list; every account action opens the gate; nothing is sent about
     what is watched (no view, no watch time, no events). */
  const guest = !signedIn
  React.useEffect(() => { silenceReelEvents(guest); return () => silenceReelEvents(false) }, [guest])
  /* Language, digit style and the server-corrected minute clock drive every label on the overlay (spec §3–§5). */
  const [lang, setLang] = React.useState(() => uiLang())
  const [digits, setDigits] = React.useState(() => getDigitsPref())
  React.useEffect(() => {
    const off = onUiLangChange(() => setLang(uiLang()))
    const onDigits = () => setDigits(getDigitsPref())
    window.addEventListener(DIGITS_EVENT, onDigits)
    return () => { off(); window.removeEventListener(DIGITS_EVENT, onDigits) }
  }, [])
  const now = useMinuteTick()
  const timeZone = React.useMemo(() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone } catch { return undefined } }, [])
  const [followed, setFollowed] = React.useState({})   // authorId → following?
  const [tab, setTab] = React.useState(() => (guest ? 'FOR_YOU' : initialReelTab(initialTab)))   // FOR_YOU | FOLLOWING (LATEST is the For-you fallback, FRIENDS survives in code, unreachable)
  const [loadError, setLoadError] = React.useState(false)   // the list request failed (not: it was empty)
  const [feedNonce, setFeedNonce] = React.useState(0)       // bumped by "Retry"
  /* Where the current list came from, so "more" asks the right endpoint:
       engine  GET /reels/feed     — opaque cursor + the server-held session
       friends GET /reels/friends  — opaque cursor
       legacy  everything else     — no paging (the list is the whole answer) */
  const source = React.useRef({ kind: 'legacy', cursor: null, sessionId: null, done: true, busy: false })
  const [wellbeing, setWellbeing] = React.useState(null)    // { takeBreak, lateNight, suppressAutoplay, … } from the engine
  const [nudgeGone, setNudgeGone] = React.useState(false)
  const [caughtUp, setCaughtUp] = React.useState(false)     // the engine has no more GOOD reels — the end, not an error
  const headline = useHeadline()
  const [reels, setReels] = React.useState([])
  const [idx, setIdx] = React.useState(0)
  const [loading, setLoading] = React.useState(true)
  /* Web autoplay starts MUTED until the reader acts (spec §6); an explicit choice is remembered (lib/reelPrefs). */
  const [muted, setMuted] = React.useState(() => (guest ? !guestSound : getReelsMuted()))
  const [acted, setActed] = React.useState(userActed)
  /* Sheets: 'more' | 'quick' | 'share' | 'details' | 'insights' | null. `clear` hides every control (long-press menu). */
  const [sheet, setSheet] = React.useState(null)
  const [clear, setClear] = React.useState(false)
  const [speed, setSpeed] = React.useState(1)
  const [quality, setQualityState] = React.useState(() => getQuality())
  const [autoScroll, setAutoScrollState] = React.useState(() => getAutoScroll())
  const [captions, setCaptionsState] = React.useState(() => getCaptionsPref())
  const [hlsSubs, setHlsSubs] = React.useState(0)              // subtitle renditions the active HLS master carries
  const hlsRef = React.useRef(null)
  const [translated, setTranslated] = React.useState({})       // reelId → translated caption
  const [justFollowed, setJustFollowed] = React.useState(null) // authorId whose pill shows the brief check
  const [unavailable, setUnavailable] = React.useState(false)  // deep link to a reel that cannot be shown
  const [retryNonce, setRetryNonce] = React.useState(0)
  const failsRef = React.useRef(new Map())                     // reelId → load failures (skip after MAX_FAILS)
  const [insights, setInsights] = React.useState(undefined)    // creator insights for the open sheet
  const [owned, setOwned] = React.useState({})                 // reelId → { pinned, archived, commentsMode } (creator)
  const [needsSound, setNeedsSound] = React.useState(false) // unmuted autoplay blocked → nudge
  const [playBlocked, setPlayBlocked] = React.useState(false) // a visitor's browser refused even muted autoplay → poster + a real play button
  const [playing, setPlaying] = React.useState(true)
  React.useEffect(() => { if (playing) setPlayBlocked(false) }, [playing])
  const [buffering, setBuffering] = React.useState(false)
  const [videoErr, setVideoErr] = React.useState(false)
  const [progress, setProgress] = React.useState(0) // 0..1 of the active clip
  const [burst, setBurst] = React.useState(null)    // {x,y,key} double-tap heart
  /* Following-tab badge: ids of unwatched reels from followed accounts (last
     7 days). Read once per mount; a reel leaves the set the moment it is
     watched here, so the number falls as you go without a refetch. */
  const [freshIds, setFreshIds] = React.useState(() => new Set())
  React.useEffect(() => {
    if (!user?.id) { setFreshIds(new Set()); return undefined }
    let alive = true
    api.reels.followingNew().then(r => { if (alive) setFreshIds(new Set(r?.postIds || [])) }).catch(() => {})
    return () => { alive = false }
  }, [user?.id])
  const videoRef = React.useRef(null)
  const stallAt = React.useRef(0)    // when the current buffering stall began (telemetry only)

  // Load the list for the active tab. Prefer the dedicated ranked / following
  // endpoints, but ALWAYS fall back so existing reels never read "No reels yet":
  //   For you   → ranked /reels/for-you, else walk the day-bucket discover feed
  //   Following → /reels/following, else home-feed filtered to reels
  const restoredRef = React.useRef(false)
  const pendingSeek = React.useRef(null)       // { id, t } — the second to land on after a restore
  React.useEffect(() => {
    let alive = true
    /* Back from a profile / tag / sound: the same list, the same reel, the same second (spec §6). Only the FIRST load
       of this mount may restore — a later tab switch is a fresh list. */
    const snap = !restoredRef.current ? resumeCache.get(location.key) : null
    restoredRef.current = true
    if (snap && Date.now() - snap.at < RESUME_TTL_MS && snap.tab === tab && snap.initialId === initialId && snap.authorId === authorId && snap.reels?.length) {
      source.current = { ...snap.source, busy: false }
      configureReelEvents(snap.events)
      pendingSeek.current = { id: snap.reels[snap.idx]?.id, t: snap.time }
      setReels(snap.reels); setIdx(snap.idx); setWellbeing(snap.wellbeing || null); setLoading(false)
      return () => { alive = false }
    }
    setLoading(true); setIdx(0); setUnavailable(false)
    /* One reel by id: the viewer contract first (GET /reels/{id}, REEL_UNAVAILABLE is an answer), then the post read. */
    const fetchOne = async (id) => {
      if (guest) {
        try { return await api.guest.reel(id) } catch (e) { return isNotAvailable(e) ? 'UNAVAILABLE' : null }
      }
      try {
        const viaContract = await api.reelsViewer.get(id, reelRowFrom)
        if (viaContract) return viaContract
      } catch (e) { if (isReelUnavailable(e)) return 'UNAVAILABLE' }
      try { return await api.posts.get(id) } catch (e) { return e?.status === 404 || e?.status === 403 ? 'UNAVAILABLE' : null }
    }
    ;(async () => {
      /* Opened from a profile (/reels/:id?by=author): the list IS that
         author's reels in grid order and we land ON the tapped one, so a
         swipe walks their reels exactly as the grid reads — not the global
         feed with one reel pinned in front of it. */
      if (authorId && guest) {
        let list = []
        try { list = ((await api.guest.userPosts(authorId, { limit: 20 })).items || []).filter(r => r.type === 'REEL') } catch { /* the single reel below */ }
        let at = initialId ? list.findIndex(r => String(r.id) === String(initialId)) : 0
        if (at < 0) { const one = initialId ? await fetchOne(initialId) : null; if (one && one !== 'UNAVAILABLE') { list = [one, ...list]; at = 0 } else { at = 0; if (one === 'UNAVAILABLE' && alive) setUnavailable(true) } }
        if (alive) { setReels(list); setIdx(Math.max(0, at)); setLoading(false) }
        return
      }
      if (authorId) {
        let list = []
        try { list = (await api.reels.byAuthor(authorId, { pageSize: 50 })) || [] } catch { /* the single reel below */ }
        let at = initialId ? list.findIndex(r => String(r.id) === String(initialId)) : 0
        if (at < 0) {
          try { const r = await api.posts.get(initialId); if (r) { list = [r, ...list]; at = 0 } } catch { at = 0 }
        }
        configureReelEvents({ enabled: true, sessionId: null, batchId: null })
        if (alive) { setReels(list); setIdx(Math.max(0, at)); setLoading(false) }
        return
      }
      // deep-linked reel (/reels/:id) → fetch it and show it first
      let head = []
      if (initialId) {
        const r = await fetchOne(initialId)
        if (r === 'UNAVAILABLE') { if (alive) setUnavailable(true) }
        else if (r) head = [r]
      }

      let list = []
      source.current = { kind: 'legacy', cursor: null, sessionId: null, done: true, busy: false }
      setWellbeing(null); setNudgeGone(false); setCaughtUp(false); setLoadError(false)
      if (guest) {
        /* A visitor: the public list, newest first, paged by an opaque cursor. */
        try {
          const page = await api.guest.reels({ limit: 10 })
          list = page.items
          source.current = { kind: 'guest', cursor: page.next, sessionId: null, done: !page.next, busy: false }
        } catch (e) { if (alive) setLoadError(isNotAvailable(e) ? false : true) }
      } else if (tab === 'FRIENDS') {
        /* Reels made or shared by people you follow — the friends feed of the engine. */
        try {
          const r = await api.reels.friends({ limit: 20 })
          list = r.items || []
          source.current = { kind: 'friends', cursor: r.nextCursor, sessionId: null, done: !r.nextCursor, busy: false }
        } catch { /* empty state below */ }
        configureReelEvents({ enabled: true, sessionId: null, batchId: null })
      } else if (tab === 'FOLLOWING') {
        /* Following: reels from the accounts the reader follows, newest first. Signed-out → the sign-in prompt below. */
        if (user?.id) {
          let worked = false
          try {
            list = (await api.reels.following({ pageSize: 20 })) || []
            worked = true
            const lastAt = list[list.length - 1]?.createdAt || null
            source.current = { kind: 'following', cursor: list.length >= 20 ? lastAt : null, sessionId: null, done: !(list.length >= 20 && lastAt), busy: false }
          } catch { /* the home-feed fallback below */ }
          if (!list?.length) {
            try { const feed = await api.posts.feed({ limit: 50 }); list = (feed || []).filter(r => r.type === 'REEL'); worked = true } catch { /* ignore */ }
            source.current = { kind: 'legacy', cursor: null, sessionId: null, done: true, busy: false }
          }
          if (!worked && !list?.length && alive) setLoadError(true)
          list = newestFirst(list)
        }
        configureReelEvents({ enabled: true, sessionId: null, batchId: null })
      } else {
        /* For you: the Reels ENGINE first (retrieval from many sources, ranking,
           sequencing, friend + exploration slots, wellbeing). A backend without
           it — or an anonymous viewer (401) — falls back to the legacy ranked list. */
        let engine = null
        let readFailed = false
        try { engine = await api.reels.feedV2({ batch: 10 }) } catch { readFailed = true /* the fallbacks below */ }
        if (engine?.items?.length) {
          list = engine.items
          source.current = { kind: 'engine', cursor: engine.nextCursor, sessionId: engine.sessionId, done: !engine.nextCursor, busy: false }
          configureReelEvents({ enabled: true, sessionId: engine.sessionId, batchId: engine.batchId })
          if (alive) { setWellbeing(engine.wellbeing || null); setCaughtUp(!!engine.allCaughtUp && !engine.nextCursor) }
        } else {
          configureReelEvents({ enabled: true, sessionId: null, batchId: null })
          /* The engine answered nothing (or is not there): never an empty For you while reels exist. First the newest public
             reels (the same read the guest list uses), then the older ranked list and the day walk below. */
          try {
            const page = await loadLatestPage(null)
            if (page.items.length) { list = page.items; source.current = { kind: 'latest', cursor: page.next, sessionId: null, done: !page.next, busy: false } }
          } catch { /* the legacy reads below */ }
          if (!list?.length) { try { list = await api.reels.forYou() } catch { /* fall through */ } }
          if (!list?.length) {
            // FEED_API §6 — no cross-day cursor, so walk UTC day buckets back.
            const day = new Date()
            for (let back = 0; back <= 14 && alive && !list?.length; back++) {
              const iso = day.toISOString().slice(0, 10)
              try { const r = await api.reels.feed({ day: iso }); if (r?.length) list = r } catch { /* try previous day */ }
              day.setUTCDate(day.getUTCDate() - 1)
            }
          }
          /* The engine failed AND nothing else produced a reel: say "couldn't load" with Retry, not "No reels yet". */
          if (!list?.length && readFailed && alive) setLoadError(true)
        }
      }
      const seen = new Set(head.map(x => x.id))
      if (alive) { setReels([...head, ...(list || []).filter(x => !seen.has(x.id))]); setLoading(false) }
    })()
    return () => { alive = false }
    // `location.key` is read once, for the restore; a new history entry remounts the page anyway.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, initialId, authorId, feedNonce, tab === 'FOLLOWING' ? (user?.id || 'anon') : ''])

  const reel = reels[idx]
  // Latest list/index for timers that outlive a render (skip-after-failures, "no longer available").
  const idxRef = React.useRef(idx)
  const reelsRef = React.useRef(reels)
  React.useEffect(() => { idxRef.current = idx; reelsRef.current = reels })
  const m0 = reel?.media?.[0]
  // Data saver plays the server's ≤480p playlist when it sends one (the only lever Safari has); else the normal url.
  const videoUrl = playbackUrl(reel, quality)
  /* A STILL reel — a photo posted as a reel. It has no video and therefore no
     audio of its own: it plays for STILL_SECS on a StillClock, and whatever
     sound is attached is the only thing there is to hear. */
  const stillUrl = m0 && m0.type === 'IMAGE' ? m0.url : null
  const u = reel ? authorOf(reel) : null
  const isSelf = !!(reel && user?.id && String(reel.author) === String(user.id))
  const perms = guest ? { ...reelPermissions(reel), repost: false, download: false, remix: false } : reelPermissions(reel)

  /* Remember where we were when the viewer goes away (a profile, a tag, a sound…), keyed by this history entry. */
  const snapRef = React.useRef(null)
  const locKeyRef = React.useRef(location.key)
  React.useEffect(() => {
    locKeyRef.current = location.key
    snapRef.current = {
      reels, idx, tab, initialId, authorId, wellbeing,
      source: { ...source.current, sessionId: null },          // the engine session ends with the viewer; page on afresh
      events: { enabled: true, sessionId: null, batchId: null },
    }
  })
  React.useEffect(() => () => {
    const sn = snapRef.current
    if (!sn?.reels?.length) return
    const v = videoRef.current
    resumeCache.set(locKeyRef.current, { ...sn, time: v && Number.isFinite(v.currentTime) ? v.currentTime : 0, at: Date.now() })
    while (resumeCache.size > 3) resumeCache.delete(resumeCache.keys().next().value)
  }, [])

  // Advancing used to buffer from scratch because only the active cell mounts a
  // player. Warm the NEXT clip in a hidden, muted, never-played element so its
  // data is already buffered by the time it becomes active. One clip ahead only
  // — preloading more would fight the active stream for bandwidth.
  const nextReel = reels[idx + 1]
  const nextM = nextReel?.media?.[0]
  // Data saver: no video warm-up at all — only the next posters (below) are fetched ahead.
  const nextVideoUrl = quality !== 'saver' && nextM && nextM.type === 'VIDEO' ? nextM.url : null
  const nextStillUrl = nextM && nextM.type === 'IMAGE' ? nextM.url : null

  /* Bumped when a still reel's clock is installed — see the StillClock effect.
     Async work below patches rows BY ID, not by index: a fetch that resolves
     after a swipe would otherwise write the answer onto whichever reel happens
     to be on screen. */
  const [stillReady, setStillReady] = React.useState(0)
  /* A photo reel whose image URL died (a moderator-deleted asset) keeps its
     stage, clock and sound — only the picture swaps to the quiet placeholder.
     Nulling stillUrl instead would tear down the StillClock mid-play. */
  const [stillDead, setStillDead] = React.useState(false)
  React.useEffect(() => { setStillDead(false) }, [stillUrl])
  const patchById = (id, fn) => setReels(rs => rs.map(r => (r.id === id ? fn(r) : r)))

  /* ---- What the feed row does not carry --------------------------------
     A reel row is thin: no added sound (FeedItemResponse has no audio field at
     all) and no overlay. Both live on the reel's own GET /posts/{id}, so that
     read happens ONCE per reel and both answers come out of it — two effects
     each calling it would double every request, and piggybacking one on the
     other would skip whichever rows the first effect short-circuits.

     The active reel is read after 200ms (a fast flick through ten reels should
     not fire ten reads), and the NEXT one is warmed while this one plays, so
     its text and stickers are already there when it arrives instead of popping
     in half a second late. */
  const [full, setFull] = React.useState({})     // reelId → {track, overlay} | null
  const inflight = React.useRef(new Set())
  const hydrate = React.useCallback((row) => {
    const id = row?.id
    if (!id || inflight.current.has(id)) return
    inflight.current.add(id)
    const own = row.soundUrl ? { url: row.soundUrl, name: row.soundName || '' } : null
    if (guest) { setFull(f => ({ ...f, [id]: { track: own, overlay: null, voice: null } })); return }     // the public row is the whole answer
    api.posts.get(id)
      .then(async (post) => {
        const track = own || (post?.soundUrl ? { url: post.soundUrl, name: post.soundName || '' } : null)
        let overlay = null
        // Fail open, always: an overlay that 404s or will not parse costs one
        // request and the reel plays exactly as it would have.
        if (post?.overlayUrl) {
          try { overlay = parseOverlay(await fetch(post.overlayUrl).then(r => (r.ok ? r.json() : null))) } catch { overlay = null }
        }
        setFull(f => ({ ...f, [id]: { track, overlay, voice: post?.voiceoverUrl || null } }))
        /* The full read also settles what the reel IS. A row the feed could not
           classify (no `videoUrl`, no extension on the cover) is optimistically
           played as video; if the canonical post holds only a photo, say so now
           rather than waiting for the <video> to fail. */
        const media = post?.media || []
        if (!media.some(m => m.type === 'VIDEO' && m.url)) {
          const img = media.find(m => m.type === 'IMAGE' && m.url)
          if (img) patchById(id, r => (r.media?.[0]?.type === 'IMAGE' ? r : { ...r, media: [img] }))
        }
      })
      .catch(() => setFull(f => ({ ...f, [id]: { track: own, overlay: null, voice: null } })))
  }, [guest])

  React.useEffect(() => {
    if (!reel?.id || full[reel.id] !== undefined) return
    const t = setTimeout(() => hydrate(reel), 200)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reel?.id, full[reel?.id] !== undefined])

  React.useEffect(() => {
    if (!nextReel?.id || full[nextReel.id] !== undefined) return
    const t = setTimeout(() => hydrate(nextReel), 600)   // after the active read
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nextReel?.id, full[nextReel?.id] !== undefined])

  /* A FIRED HEART STAYS FIRED AFTER A RELOAD. The lists behind Latest and Following are FeedItemResponse rows: they
     say `likedByMe` and nothing about which reaction. So for a reel that arrives LIKED with no type, the reel's own
     GET /reels/{id} is read once (it carries `viewer.reaction`) and the type is put on the row. Never asked for a reel
     that is not liked, never twice for one reel, and never after the viewer changed the like in this session (the
     screen already knows better than a read that started earlier). A backend without the endpoint answers null and
     the heart simply stays a heart. */
  const reactionAsked = React.useRef(new Set())
  React.useEffect(() => {
    const id = reel?.id
    if (!id || !user?.id || !reel.liked || reel.myReaction || reactionAsked.current.has(id)) return undefined
    if (mockEnabled()) return undefined           // the fixtures have no /reels/{id}: the call would leave the page
    const t = setTimeout(() => {
      if (reactionAsked.current.has(id)) return
      reactionAsked.current.add(id)
      api.reelsViewer.get(id, viewerReaction)
        .then(type => { if (type) patchById(id, r => (r.liked && !r.myReaction ? { ...r, myReaction: type } : r)) })
        .catch(() => { /* unknown stays a plain heart */ })
    }, 250)
    return () => clearTimeout(t)
  }, [reel?.id, reel?.liked, reel?.myReaction, user?.id])

  const ownTrack = reel?.soundUrl ? { url: reel.soundUrl, name: reel.soundName || '' } : null
  const track = ownTrack || full[reel?.id]?.track || null
  const overlay = full[reel?.id]?.overlay || null
  const voiceUrl = full[reel?.id]?.voice || null
  /* `…#mix=orig,music` — the levels the author set in the composer. A url
     fragment, because the API has no field for them (BACKEND_NOTES #16); it
     never reaches the server and older reels simply carry none. */
  const authoredMix = React.useMemo(() => readAuthoredMix(track?.url), [track?.url])

  /* The media's intrinsic size — the overlay is anchored to the PICTURE, not
     to the card, so it needs to know how big the picture actually is. Read
     through a ref callback as well as the load event: a cached image is
     already `complete` by the time React attaches a handler, and the event
     never comes — which silently falls the overlay back to the whole card and
     puts stickers on the letterbox instead of on the photo. */
  const [mediaSize, setMediaSize] = React.useState({ w: 0, h: 0 })
  React.useEffect(() => { setMediaSize({ w: 0, h: 0 }) }, [reel?.id])
  const readIntrinsics = React.useCallback((el) => {
    if (!el) return
    const w = el.naturalWidth || el.videoWidth || 0
    const h = el.naturalHeight || el.videoHeight || 0
    if (w && h) setMediaSize(m => (m.w === w && m.h === h ? m : { w, h }))
  }, [])

  /* Both tracks play together, at the levels the AUTHOR set in the composer;
     the hook owns every write to either element's volume/muted (see
     hooks/useReelAudio.js). For a still reel the "clip" is a StillClock — same
     interface, no audio of its own — so the added track rides the still's 30
     seconds unchanged. */
  const audio = useReelAudio({
    videoRef,
    trackUrl: track?.url || null,
    voiceUrl,
    /* Three things re-key the mirror, because all three swap what videoRef
       points at: the reel itself; a clip that DIES (its <video> unmounts
       without the reel changing, and the track must not play on over a dead
       frame); and the still clock arriving, which happens one render after the
       image does. */
    srcKey: `${reel?.id || ''}${videoErr ? ':err' : ''}:${stillReady}`,
    muted,
    onBlocked: () => setNeedsSound(true),
    // the balance its author set before posting, if they set one
    authored: authoredMix,
  })

  // Old rows have no videoUrl and may carry an image cover → on load error,
  // hydrate the full post once (mediaUrls/mediaTypes have the real VIDEO).
  const hydrated = React.useRef(new Set())
  const onVideoError = () => {
    if (guest) failVideo(reel?.id)                     // a visitor has no second read: the public row is all there is
    else if (reel && !hydrated.current.has(reel.id)) {
      hydrated.current.add(reel.id)
      const id = reel.id
      api.posts.get(id)
        .then(full => {
          const vid = (full.media || []).find(m => m.type === 'VIDEO' && m.url)
          if (vid) {
            /* The full post names the SAME file that just failed (it is missing or unreadable on the server): nothing
               would change, the <video> would not reload and the spinner would turn for ever. That is a failure. */
            const cur = reelsRef.current.find(r => String(r.id) === String(id))?.media?.[0]
            if (cur?.type === 'VIDEO' && cur.url === vid.url) { failVideo(id); return }
            patchById(id, r => ({ ...r, media: [vid] })); return               // a different url → the video retries
          }
          /* Not a broken clip — a PHOTO reel the feed row could not label. It
             plays as a still, so this is a resolution, not a failure. */
          const img = (full.media || []).find(m => m.type === 'IMAGE' && m.url)
          if (img) { patchById(id, r => ({ ...r, media: [img] })); setVideoErr(false); return }
          failVideo(id)
        })
        .catch((e) => { if (e?.status === 404 || e?.status === 403) markGone(id); else failVideo(id) })
    } else failVideo(reel?.id)
  }
  /* A clip that keeps failing is skipped after MAX_FAILS tries (spec §11 #20); one that vanished mid-watch is replaced
     by a calm "no longer available" and the viewer moves on (§11 #7). */
  const failVideo = (id) => {
    setVideoErr(true)
    if (!id) return
    viewerEvent('error', id, { value: 'MEDIA_LOAD_FAILED' })
    const n = (failsRef.current.get(id) || 0) + 1
    failsRef.current.set(id, n)
    if (n >= MAX_FAILS) {
      setTimeout(() => {
        if (String(reelsRef.current[idxRef.current]?.id) !== String(id)) return   // already moved on
        showToast(reelText('skipped', lang))
        step(1)
      }, 1200)
    }
  }
  const markGone = (id) => {
    patchById(id, r => ({ ...r, _gone: true }))
    setTimeout(() => { if (String(reelsRef.current[idxRef.current]?.id) === String(id)) step(1) }, 2500)
  }

  /* The viewer is closing: report the reel on screen, flush, and free the server session.
     Declared BEFORE the per-reel effect so its cleanup runs first and the exit reason is 'back'. */
  React.useEffect(() => () => { reelTelemetry.close('back'); endReelSession() }, [])
  // Reel-watch view (§13.1/§26) + reset transient video state on reel change.
  const seenAt = React.useRef(0)
  const openedAt = React.useRef(0)          // performance.now() when the reel became active → time to first frame
  const firstFrame = React.useRef(false)
  const sent3s = React.useRef(false)
  React.useEffect(() => {
    seenAt.current = Date.now()
    openedAt.current = performance.now(); firstFrame.current = false; sent3s.current = false
    setVideoErr(false); setPlaying(true); setProgress(0); setBuffering(false); setBurst(null); setSheet(sh => (sh === 'caption' ? null : sh))
    if (reel && !guest) api.posts.recordView(reel.id).catch(() => {})   // counts the view (§11) — watch ≠ view; a visitor sends nothing
    if (reel) reelTelemetry.open(reel.id, idx, reel.durationMs)
    return () => {
      reelTelemetry.close('swipe')
      if (reel && guest) {
        /* A visitor's watching stays on this device: it counts toward the soft nudge and feeds "Use what I watched" after sign-up. */
        const ms = Date.now() - seenAt.current
        guestStore.recordWatch(Array.isArray(reel.tags) ? reel.tags : [], ms, reel.durationMs || Math.max(ms, 1000))
        if (guestStore.countReelView(ms) === 'soft') openNudge()
      }
      if (reel && !guest) {
        const watched = Math.round((Date.now() - seenAt.current) / 1000)
        api.reels.recordWatch(reel.id, watched).catch(() => {})   // watch-history session (§12.1)
        setFreshIds(ids => { if (!ids.has(String(reel.id))) return ids; const n = new Set(ids); n.delete(String(reel.id)); return n })
      }
    }
  }, [reel?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  /* The element's muted/volume are set imperatively (React's `muted` attr is
     flaky) — but by useReelAudio, which is the single writer of both: the
     master mute and the authored levels resolve there, and it re-asserts them
     on every reel change. A second effect writing `video.muted = muted` here
     would silently undo an author's music-only balance. */

  /* What the engine is told about playback: the clock only runs while the clip is actually playing. */
  React.useEffect(() => {
    if (reel) reelTelemetry.playing(reel.id, playing && !buffering && !videoErr, muted)
  }, [reel?.id, playing, buffering, videoErr, muted]) // eslint-disable-line react-hooks/exhaustive-deps

  /* ---- Playback settings (spec §5.1 P2 / §6) ------------------------------------------------------------------- */
  // Speed is per session (0.5–2×), re-applied to every new clip.
  React.useEffect(() => {
    const v = videoRef.current
    if (v && 'playbackRate' in v) { try { v.playbackRate = speed } catch { /* still element */ } }
  }, [speed, reel?.id, videoUrl, retryNonce])
  /* Quality: Auto lets hls.js adapt; Data saver caps it to the lowest rendition (and skips the next clip's warm-up).
     Captions: the reader's UI-language track when the reel has one, or none. Both act on the live hls.js instance —
     changing them never reloads the clip. Safari's native HLS chooses its own rendition (documented). */
  const applyHlsPrefs = React.useCallback((hls) => {
    if (!hls) return
    try { hls.autoLevelCapping = quality === 'saver' ? 0 : -1; if (quality === 'saver') hls.nextLevel = 0 } catch { /* levels not parsed yet */ }
    const subs = hls.subtitleTracks || []
    if (captions === 'off') { hls.subtitleDisplay = false }
    else if (subs.length) {
      const at = subs.findIndex(t => String(t.lang || '').toLowerCase() === lang)
      if (at >= 0) { hls.subtitleTrack = at; hls.subtitleDisplay = true }
    }
  }, [quality, captions, lang])
  const onHls = React.useCallback((hls) => {
    hlsRef.current = hls
    setHlsSubs(hls ? (hls.subtitleTracks || []).length : 0)
    applyHlsPrefs(hls)
  }, [applyHlsPrefs])
  React.useEffect(() => {
    applyHlsPrefs(hlsRef.current)
    applyTextTracks(videoRef.current, captions, lang)
  }, [applyHlsPrefs, captions, lang, reel?.id])
  // Posters of the next two reels are fetched ahead (one in Data saver), so a swipe lands on a picture, not black.
  React.useEffect(() => {
    const ahead = quality === 'saver' ? 1 : 2
    for (let k = 1; k <= ahead; k++) {
      const p = reels[idx + k]?.media?.[0]?.poster
      if (p) { const img = new Image(); img.decoding = 'async'; img.src = p }
    }
  }, [idx, reels, quality])

  /* Wellbeing (§14.10): when the engine asks for a break (suppressAutoplay, or a take-break nudge), autoplay is HELD —
     the current reel pauses and the next ones do not start on their own — until the viewer chooses "Keep watching".
     A gentle hold, never a lock: tap-to-play still works on any reel. The ref is written in an effect declared
     before the autoplay effects, so they read the current value within the same commit. */
  const holdAutoplay = !!(wellbeing && (wellbeing.suppressAutoplay || wellbeing.takeBreak || wellbeing.lateNight) && !nudgeGone)
  const holdRef = React.useRef(false)
  React.useEffect(() => { holdRef.current = holdAutoplay }, [holdAutoplay])

  // Sound ON by default: try to autoplay WITH audio. Browsers block unmuted
  // autoplay until a user gesture, so on rejection we fall back to muted
  // playback and raise a "tap for sound" nudge that the next tap clears.
  React.useEffect(() => {
    const v = videoRef.current
    if (!v || !videoUrl) return
    let cancelled = false
    audio.apply()
    if (holdRef.current) { v.pause(); setPlaying(false); return undefined }
    setPlayBlocked(false)
    const p = v.play()
    if (p && p.catch) p.catch(() => {
      if (cancelled) return
      if (muted) {
        /* Not even muted playback was allowed (data saver, low-power mode): a visitor sees the poster and a real play button. */
        if (guest) { setPlaying(false); setPlayBlocked(true) }
        return
      }
      v.muted = true; setMuted(true); setNeedsSound(true)
      v.play().catch(() => { if (!cancelled && guest) { setPlaying(false); setPlayBlocked(true) } })
    })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reel?.id, videoUrl])

  // While the unmute nudge is up, the very next gesture anywhere flips sound on.
  React.useEffect(() => {
    if (!needsSound) return
    const enable = () => {
      const v = videoRef.current
      if (v) { v.muted = false; v.play().catch(() => {}) }
      userActed = true; setActed(true)
      setMuted(false); setNeedsSound(false)
      audio.resume()          // the added track was blocked by the same policy
    }
    window.addEventListener('pointerdown', enable, { once: true })
    return () => window.removeEventListener('pointerdown', enable)
    // `audio` is a fresh object every render; listing it would re-arm this
    // one-shot listener continuously — and resume() reads the live levels
    // through the hook's own refs, so nothing here goes stale.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needsSound])

  React.useEffect(() => {
    const v = videoRef.current
    if (!v) return
    if (holdAutoplay) { if (!v.paused) { v.pause(); setPlaying(false) } }
    else if (v.paused) { const p = v.play(); if (p && p.then) p.then(() => setPlaying(true)).catch(() => {}); else setPlaying(true) }
    // Only the hold flipping drives this; reel changes are handled by the autoplay effects above.
  }, [holdAutoplay])

  // Momentary play/pause glyph — instant feedback for space-bar and taps.
  const [flash, setFlash] = React.useState(null)
  const togglePlay = () => {
    const v = videoRef.current; if (!v) return
    if (v.paused) { setFlash({ type: 'play', key: performance.now() }); v.play().then(() => setPlaying(true)).catch(() => {}) }
    else { setFlash({ type: 'pause', key: performance.now() }); v.pause(); setPlaying(false); if (reel) viewerEvent('pause', reel.id) }
  }
  /* The reader's own mute choice — the only writer of the remembered preference. Automatic fallbacks (a browser that
     blocks loud autoplay) change `muted` for the moment but never the saved choice. */
  const toggleMute = () => {
    setNeedsSound(false)
    userActed = true; setActed(true)
    if (reel) { reelTelemetry.interaction(reel.id, muted ? 'sound_on' : 'sound_off'); viewerEvent('mute_toggle', reel.id, { value: muted ? 'on' : 'off' }) }
    if (guest) guestSound = muted        // a visitor: sound stays on for the rest of this session (never saved)
    else setReelsMuted(!muted)
    setMuted(m => !m)
  }
  /* The play button a visitor gets when the browser blocked autoplay: the tap is the gesture, so it plays WITH sound, and sound stays on. */
  const playFromBlocked = () => {
    const v = videoRef.current; if (!v) return
    userActed = true; setActed(true)
    guestSound = true; v.muted = false; setMuted(false); setNeedsSound(false)
    v.play().then(() => { setPlaying(true); setPlayBlocked(false) }).catch(() => {
      v.muted = true; setMuted(true)
      v.play().then(() => { setPlaying(true); setPlayBlocked(false) }).catch(() => {})
    })
  }
  // Chunked / duration-less streams report duration:Infinity (or NaN before
  // metadata) — fall back to the end of the seekable range so the progress
  // fill and scrubbing work on every source the backend can produce.
  const durOf = (v) => {
    if (!v) return 0
    if (isFinite(v.duration) && v.duration > 0) return v.duration
    try { if (v.seekable && v.seekable.length) return v.seekable.end(v.seekable.length - 1) } catch { /* detached */ }
    return 0
  }
  const [buffered, setBuffered] = React.useState(0)
  /* The clip's duration, mirrored into state from the video's own events.
     The scrub readout used to call `durOf(videoRef.current)` inline in the
     JSX — a ref read DURING RENDER, which React cannot track: the element it
     points at can change without re-rendering, so the timestamp could show a
     stale duration (or 0) with nothing to invalidate it. Feeding it through
     state makes the readout a function of rendered data like everything else. */
  const [duration, setDuration] = React.useState(0)
  const onTime = (e) => {
    const v = e.target, d = durOf(v)
    if (!d) return
    setDuration(prev => (prev === d ? prev : d))     // functional: no churn, no stale closure
    try { if (v.buffered && v.buffered.length) setBuffered(Math.min(1, v.buffered.end(v.buffered.length - 1) / d)) } catch { /* ignore */ }
    if (!scrubbing.current) setProgress(v.currentTime / d)
    if (reel) {
      reelTelemetry.tick(reel.id, v.currentTime, d)
      if (!sent3s.current && v.currentTime >= 3) { sent3s.current = true; viewerEvent('view_3s', reel.id) }
    }
  }
  /* First frame on screen: report time-to-first-frame once (spec §9.3 / §10), and land on the restored second. */
  const onFirstFrame = (e) => {
    const v = e?.currentTarget
    if (reel && pendingSeek.current && pendingSeek.current.id === reel.id && v) {
      const t = pendingSeek.current.t
      pendingSeek.current = null
      try { if (t > 0) v.currentTime = t } catch { /* not seekable yet */ }
    }
    if (reel && !firstFrame.current) {
      firstFrame.current = true
      viewerEvent('view_start', reel.id, { ttffMs: msSince(openedAt.current) })
    }
  }
  const retryVideo = () => { setVideoErr(false); setRetryNonce(n => n + 1) }

  /* ---- A photo reel's transport --------------------------------------
     There is no <video> to run a still, so it gets a StillClock: the same
     interface (duration / currentTime / paused / play / pause / timeupdate),
     30 seconds long, looping. It is installed on the SAME ref the video would
     have used, which is what lets the seek bar, the space bar, the arrow keys,
     the tap-to-pause and the sound mirror keep working with no still-specific
     branches anywhere. `stillReady` re-keys the audio mirror, because the
     clock lands one render after the image does. */
  React.useEffect(() => {
    if (!stillUrl) return
    const clock = new StillClock(STILL_SECS)
    videoRef.current = clock
    const tick = () => onTime({ target: clock })
    clock.addEventListener('timeupdate', tick)
    clock.addEventListener('seeked', tick)
    if (holdRef.current) setPlaying(false)
    else { clock.play(); setPlaying(true) }
    setStillReady(n => n + 1)
    return () => {
      clock.removeEventListener('timeupdate', tick)
      clock.removeEventListener('seeked', tick)
      clock.destroy()
      if (videoRef.current === clock) videoRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stillUrl, reel?.id])

  // Single tap → play/pause · double tap → like + heart burst (Instagram-style).
  const lastTap = React.useRef(0)
  const onTap = (e) => {
    if (longFired.current) { longFired.current = false; return }   // the release of a long-press is not a tap
    if (clear) { setClear(false); return }                            // a tap brings the controls back
    const t = e.timeStamp                         // pure: event-provided timestamp
    const stage = e.currentTarget.getBoundingClientRect()
    if (t - lastTap.current < 280) {              // second tap → like
      lastTap.current = 0
      togglePlay()                                // revert the first tap's toggle — playback continues
      like(true)                                  // double-tap only ever likes (already liked → just the animation)
      setBurst({ x: e.clientX - stage.left, y: e.clientY - stage.top, key: t })
    } else {
      lastTap.current = t
      togglePlay()                                // instant response; a second tap reverts it
    }
  }
  /* Long-press (touch, pen or a held mouse button) and right-click open the quick menu (spec §6). A finger that moves
     is a swipe, not a press. */
  const longTimer = React.useRef(0)
  const longFired = React.useRef(false)
  const longStart = React.useRef(null)
  const onPressStart = (e) => {
    if (e.button != null && e.button !== 0) return
    longStart.current = { x: e.clientX, y: e.clientY }
    clearTimeout(longTimer.current)
    longTimer.current = setTimeout(() => { longFired.current = true; setSheet('quick') }, 550)
  }
  const onPressMove = (e) => {
    const p0 = longStart.current
    if (p0 && Math.hypot(e.clientX - p0.x, e.clientY - p0.y) > 10) { clearTimeout(longTimer.current); longStart.current = null }
  }
  const onPressEnd = () => { clearTimeout(longTimer.current); longStart.current = null }
  const onContext = (e) => { e.preventDefault(); clearTimeout(longTimer.current); setSheet('quick') }

  // Drag-scrub seek bar (pointer events so touch + mouse both feel native).
  // scrubUI mirrors the ref into state so CSS can dim the chrome and show the
  // time bubble while the finger is down.
  const scrubbing = React.useRef(false)
  /* The landing position, mirrored out of state. `onSeekUp` used to re-read
     `progress` from its closure — which, on a QUICK TAP, is still the position
     from BEFORE the tap: pointerdown's setProgress has not committed a render
     by the time pointerup runs, so releasing snapped the clip straight back to
     where it started. A drag hid the bug (the intermediate moves re-rendered);
     a tap on the bar never worked. */
  const scrubFrac = React.useRef(0)
  const [scrubUI, setScrubUI] = React.useState(false)
  const fmtT = (s) => { if (!isFinite(s) || s <= 0) return '0:00'; const m = Math.floor(s / 60); return m + ':' + String(Math.floor(s % 60)).padStart(2, '0') }
  const seekTo = (clientX, el) => {
    const v = videoRef.current; if (!v) return
    const rect = el.getBoundingClientRect()
    const frac = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width))
    scrubFrac.current = frac
    setProgress(frac)
    const d = durOf(v); if (!d) return
    const t = Math.min(frac * d, Math.max(0, d - .05))
    try {
      if (scrubbing.current && typeof v.fastSeek === 'function') v.fastSeek(t)   // keyframe-fast while dragging
      else v.currentTime = t
    } catch { /* not seekable yet */ }
  }
  const onSeekDown = (e) => { setRefValue(scrubbing, true); setScrubUI(true); e.currentTarget.setPointerCapture?.(e.pointerId); seekTo(e.clientX, e.currentTarget) }
  const onSeekMove = (e) => { if (scrubbing.current) seekTo(e.clientX, e.currentTarget) }
  const onSeekUp = () => {
    setRefValue(scrubbing, false); setScrubUI(false)
    if (reel) viewerEvent('scrub', reel.id, { value: 'drag' })
    const v = videoRef.current, d = durOf(v)                                     // land precisely where the finger left
    if (v && d) try { v.currentTime = Math.min(scrubFrac.current * d, Math.max(0, d - .05)) } catch { /* ignore */ }
  }

  const patch = (fn) => setReels(rs => rs.map((r, i) => i === idx ? fn(r) : r))
  /* The one door for a visitor: the action is held, the gate opens (lib/guest/requireAccount.js), and nothing else happens. */
  const gate = (action, target) => {
    /* The way back is THIS reel (the member feed has its own order), so the person lands on what they were watching. */
    const returnTo = target?.kind === 'reel' && target.id ? returnToFor(`/reels/${encodeURIComponent(target.id)}`, '') : undefined
    requireAccount(action, target, { opener: document.activeElement instanceof HTMLElement ? document.activeElement : undefined, returnTo })
  }
  /* LIKE / SAVE — optimistic, debounced, idempotent, offline-tolerant (lib/reelActions.js via reelToggles()). The
     screen changes now; the queue decides what the server hears and reports back through the listener below. */
  const like = (fromDouble = false) => {
    if (!reel) return
    if (guest) { gate('like', { kind: 'reel', id: String(reel.id) }); return }
    const was = !!reel.liked
    const want = fromDouble === true ? true : !was
    if (want === was) return
    if (want) reelTelemetry.interaction(reel.id, 'like'); else viewerEvent('unlike', reel.id)
    reactionAsked.current.add(reel.id)          // the viewer just decided: no read may overwrite it
    patch(r => ({ ...r, liked: want, myReaction: want ? (r.myReaction || 'LIKE') : null, likes: Math.max(0, (r.likes || 0) + (want ? 1 : -1)) }))
    reelToggles().set('like', reel.id, want, was)
  }
  /* HOLD the heart = the fired heart (LOVE), as on a post and in the mobile rail. A reel is a post, so it is the post's
     own reaction call (lib/postLikes.js); holding a heart that is already on fire takes the like back. Optimistic,
     rolled back on failure. */
  const fire = () => {
    if (!reel) return
    if (guest) { gate('like', { kind: 'reel', id: String(reel.id) }); return }
    const rid = reel.id
    if (reel.liked && isFired(reel.myReaction)) { like(); return }
    const was = !!reel.liked, prev = reel.myReaction || null
    if (!was) reelTelemetry.interaction(rid, 'like')
    reactionAsked.current.add(rid)
    patchById(rid, r => withReaction(r, true, FIRE_REACTION))
    setPostReaction(rid, FIRE_REACTION).catch((e) => {
      patchById(rid, r => withReaction(r, was, prev))
      showToast(reelErrorText(e, lang, reelText('likeFailed', lang)), 'err')
    })
  }
  const save = () => {
    if (!reel) return
    if (guest) { gate('save', { kind: 'reel', id: String(reel.id) }); return }
    const was = !!reel.saved
    if (!was) reelTelemetry.interaction(reel.id, 'save'); else viewerEvent('unsave', reel.id)
    patch(r => ({ ...r, saved: !was, saves: Math.max(0, (r.saves || 0) + (was ? -1 : 1)) }))
    showToast(was ? 'Removed from saved' : 'Saved')
    reelToggles().set('save', reel.id, !was, was)
  }
  const offlineToast = React.useRef(false)
  React.useEffect(() => {
    const onResult = (r) => {
      const field = r.kind === 'like' ? 'liked' : 'saved'
      const countKey = r.kind === 'like' ? 'likes' : 'saves'
      if (!r.ok) {
        patchById(r.id, x => (x[field] === r.value ? x : { ...x, [field]: r.value, [countKey]: Math.max(0, (x[countKey] || 0) + (r.value ? 1 : -1)) }))
        showToast(reelErrorText(r.error, lang, reelText(r.kind === 'like' ? 'likeFailed' : 'saveFailed', lang)), 'err')
      } else if (r.queued) {
        if (!offlineToast.current) { offlineToast.current = true; showToast(reelText('offlineQueued', lang)) }
      } else if (r.result && typeof r.result[countKey] === 'number') {
        patchById(r.id, x => ({ ...x, [countKey]: r.result[countKey] }))
      }
    }
    toggleListeners.add(onResult)
    return () => { toggleListeners.delete(onResult) }
  }, [lang])

  /* SHARE — the reel's own sheet (recent chats · repost · copy link · share via · more options · not interested ·
     report). "More options" is the app-wide share sheet with the social targets. */
  const share = () => {
    if (!reel || !perms.share) return
    if (guest) { moreShareOptions(); return }          // a visitor shares the LINK; "send to a friend in Nibras" is the gated part
    viewerEvent('share_open', reel.id)
    setSheet('share')
  }
  const moreShareOptions = () => openShare({
    kind: 'post', contentType: 'REEL', id: reel.id, title: reel.body ? reel.body.slice(0, 90) : 'this reel',
    count: reel.shares, onShared: (c) => { reelTelemetry.interaction(reel.id, 'share'); patch(r => ({ ...r, shares: c })) },
  })
  /* REPOST (P2) — an idempotent toggle on the viewer contract; an older backend makes a plain repost post. */
  const toggleRepost = async () => {
    if (!reel || !perms.repost || isSelf) return
    const rid = reel.id, was = !!reel.reposted
    patchById(rid, r => ({ ...r, reposted: !was, reposts: Math.max(0, (r.reposts || 0) + (was ? -1 : 1)) }))
    try {
      const res = await api.reelsViewer.setRepost(rid, !was)
      if (typeof res?.reposts === 'number') patchById(rid, r => ({ ...r, reposts: res.reposts }))
      if (!was) reelTelemetry.interaction(rid, 'share')
      showToast(was ? 'Repost removed' : (isHeld(res) ? 'Reposted — it goes out as soon as it clears a check' : 'Reposted to your profile'))
    } catch (e) {
      patchById(rid, r => ({ ...r, reposted: was, reposts: Math.max(0, (r.reposts || 0) + (was ? 1 : -1)) }))
      if (isModerationError(e)) showToast(moderationText(e), 'err')
      else showToast(reelErrorText(e, lang, 'Could not repost'), 'err')
    }
  }
  /* REPORT — the existing report system; the reel leaves this list once filed, with an offer to block. */
  const report = () => {
    if (guest) { gate('report', { kind: 'reel', id: String(reel.id) }); return }
    const v = videoRef.current
    const wasPlaying = !!(v && !v.paused)
    if (wasPlaying) { v.pause(); setPlaying(false) }
    const rid = reel.id, aid = reel.author
    viewerEvent('report_open', rid)
    openReport({ targetType: 'POST', targetId: rid, targetLabel: 'this reel' }).then(async filed => {
      if (!filed) {
        // The reader walked away from the dialog: the reel carries on where it was (it used to stay frozen).
        if (wasPlaying && !holdRef.current) { const p = v.play(); setPlaying(true); if (p && p.catch) p.catch(() => {}) }
        return
      }
      /* A report is the strongest "no" there is: the engine hears it at once, and the reel leaves this list. */
      reelTelemetry.feedback(rid, 'report', 'REPORTED')
      removeReel(rid)
      if (aid && await uiConfirm({ title: reelText('block', lang), message: 'Also block this account? You will not see each other’s content.', confirmLabel: reelText('block', lang), danger: true })) blockAuthor(aid)
    })
  }
  /* Take a reel out of the current list (reported / not interested). The viewer lands on its neighbour. */
  const removeReel = (rid) => setReels(rs => {
    const at = rs.findIndex(r => String(r.id) === String(rid))
    if (at < 0) return rs
    const next = rs.filter((_, i) => i !== at)
    setIdx(i => Math.max(0, Math.min(next.length - 1, i > at ? i - 1 : i)))
    return next
  })
  /* Delete / Undo anywhere (the shared flow, the post page, another tab): the reel leaves the viewer at once and Undo puts it back
     where it stood. */
  const stashRef = React.useRef(new Map())
  React.useEffect(() => onPostEvents({
    deleted: ({ id, own }) => {
      /* Somebody else's device deleted it while it is open here: keep the slot and say so calmly (no text, no error screen). */
      if (own === false) { patchById(id, r => ({ ...r, _gone: 'deleted' })); return }
      setReels(rs => {
        const next = applyDeleted(rs, id, stashRef.current)
        if (next === rs) return rs
        const at = rs.findIndex(r => String(r.id) === String(id))
        setIdx(i => Math.max(0, Math.min(next.length - 1, i > at ? i - 1 : i)))
        return next
      })
    },
    restored: ({ id }) => {
      patchById(id, r => (r._gone === 'deleted' ? { ...r, _gone: false } : r))
      setReels(rs => {
        const next = applyRestored(rs, id, stashRef.current)
        if (next === rs) return rs
        const at = next.findIndex(r => String(r.id) === String(id))
        setIdx(i => (at >= 0 && at <= i ? i + 1 : i))
        return next
      })
    },
    updated: (post) => { if (post?.id) patchById(post.id, r => ({ ...r, body: post.body ?? r.body, editedAt: post.editedAt ?? r.editedAt, version: post.version ?? r.version })) },
  }), [])
  /* Every reel by one creator (hide creator / mute / block). */
  const removeAuthor = (aid) => setReels(rs => {
    const before = rs.slice(0, idx).filter(r => String(r.author) === String(aid)).length
    const next = rs.filter(r => String(r.author) !== String(aid))
    setIdx(i => Math.max(0, Math.min(next.length - 1, i - before)))
    return next
  })
  const notInterested = (scope = 'REEL') => {
    if (!reel) return
    const rid = reel.id, aid = reel.author
    reelTelemetry.feedback(rid, scope === 'CREATOR' ? 'hide' : 'not_interested', scope === 'CREATOR' ? 'HIDE_CREATOR' : 'NOT_INTERESTED')
    setSheet(null)
    const snapshot = reels, at = idx
    if (scope === 'CREATOR') removeAuthor(aid); else removeReel(rid)
    /* The reel leaves at once (spec §5.8); "Undo" brings it back and withdraws the signal (DELETE /feed/feedback/{id}). */
    api.reelsViewer.notInterested(rid, scope)
      .then(r => {
        const fid = r?.feedbackId
        showFeedUndo(reelText('fewerLikeThis', lang), fid ? async () => {
          await api.reelsViewer.undoFeedback(fid).catch(() => {})
          setReels(snapshot); setIdx(at)
        } : null)
      })
      .catch((e) => {
        // The server did NOT take it: bring the reel back and say so (it used to claim success).
        setReels(snapshot); setIdx(at)
        showToast(reelErrorText(e, lang, reelText('notInterestedFailed', lang)), 'err')
      })
  }
  /* "Mute this creator" — the account-level mute (Settings → Privacy → Muted accounts): their reels leave every feed and
     the reader can undo it right here. Distinct from "Hide this creator's reels" (a feed signal) and from Block (they
     can't see you either). A failure brings the reels back and says so. */
  const muteCreator = async () => {
    if (!reel) return
    if (guest) { setSheet(null); gate('mute', { kind: 'profile', id: String(reel.author) }); return }
    const rid = reel.id, aid = reel.author
    setSheet(null)
    const snapshot = reels, at = idx
    removeAuthor(aid)
    try {
      await api.settings.privacy.muted.mute(aid)
      reelTelemetry.feedback(rid, 'hide', 'MUTE_CREATOR')
      api.feed.feedback({ postId: rid, kind: 'HIDE', scope: 'AUTHOR', reason: 'OTHER', surface: 'REELS' }).catch(() => {})
      showFeedUndo(reelText('mutedCreator', lang), async () => {
        await api.settings.privacy.muted.unmute(aid).catch(() => {})
        setReels(snapshot); setIdx(at)
        showToast(reelText('unmuteCreator', lang))
      })
    } catch (e) {
      setReels(snapshot); setIdx(at)
      showToast(reelErrorText(e, lang, reelText('muteFailed', lang)), 'err')
    }
  }
  const blockAuthor = (aid) => {
    api.users.block(aid).then(() => { showToast('Blocked'); removeAuthor(aid) }).catch(() => showToast('Could not block', 'err'))
  }
  // Reflect the REAL follow state for the current reel's author (so the button
  // reads "Following" when you already follow them, "Follow" otherwise).
  React.useEffect(() => {
    const id = reel?.author
    if (!id || !user?.id || String(id) === String(user.id)) return
    if (reel?.followState) return                                 // the viewer contract already says
    if (followed[id] !== undefined) return                        // already known
    api.users.socialStatus(id).then(s => setFollowed(f => ({ ...f, [id]: !!s.isFollowing }))).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reel?.author, user?.id])

  /* More reels: the engine / friends cursor, asked when the viewer is 3 from the end.
     `allCaughtUp` is the server saying there are no more GOOD reels — it never pads with filler. */
  React.useEffect(() => {
    const src = source.current
    if (loading || (authorId && !guest) || src.kind === 'legacy' || src.done || src.busy || idx < reels.length - 3) return
    src.busy = true
    let ask
    if (src.kind === 'guest') ask = api.guest.reels({ cursor: src.cursor, limit: 10 }).then(p => ({ items: p.items, nextCursor: p.next }))
    else if (src.kind === 'engine') ask = api.reels.feedV2({ cursor: src.cursor, sessionId: src.sessionId, batch: 10 })
    else if (src.kind === 'latest') ask = loadLatestPage(src.cursor).then(p => ({ items: p.items, nextCursor: p.next }))
    else if (src.kind === 'following') {
      ask = api.reels.following({ cursor: src.cursor, pageSize: 20 }).then(items => {
        const lastAt = items[items.length - 1]?.createdAt || null
        return { items, nextCursor: items.length >= 20 && lastAt ? lastAt : null }
      })
    } else ask = api.reels.friends({ cursor: src.cursor, limit: 20 })
    ask.then(r => {
      src.cursor = r.nextCursor
      if (!r.nextCursor) src.done = true
      if (src.kind === 'engine') {
        if (r.batchId) configureReelEvents({ batchId: r.batchId })
        setWellbeing(r.wellbeing || null)
        if (r.allCaughtUp && !r.nextCursor) setCaughtUp(true)
      }
      setReels(rs => { const seen = new Set(rs.map(x => String(x.id))); return [...rs, ...(r.items || []).filter(x => !seen.has(String(x.id)))] })
    }).catch(() => { src.done = true }).finally(() => { src.busy = false })
  }, [idx, reels.length, loading, authorId, guest])

  const step = (d) => setIdx(i => Math.max(0, Math.min(reels.length - 1, i + d)))
  /* In profile scope the tabs are the way OUT: pick one and the route drops
     the ?by= so the load effect above fetches that feed instead. */
  const pickTab = (t) => {
    const next = normalizeReelTab(t)
    if (!authorId && next === tab) return
    reelTelemetry.close('tab_switch'); void flushReelEvents()
    rememberReelTab(next)
    setTab(next)
    if (authorId) navigate('/reels', { replace: true })
  }
  /* Comments-sheet state, declared ABOVE the keydown effect that closes over
     `setCmtOpen`. It read fine before only because the listener runs after the
     first render, by which point the binding is initialised — but the source
     order said "used before declared", which is a real trip hazard the next
     time someone moves code here. Declaration order now matches use order. */
  const [cmtOpen, setCmtOpen] = React.useState(false)
  const [cmts, setCmts] = React.useState(null)          // null = not loaded yet
  const [cmtFor, setCmtFor] = React.useState(null)      // which reel the sheet was opened for — pins the SSE subscription
  const cmtForRef = React.useRef(null)                  // same value for async guards (a fetch resolving after a swipe)
  const seenCR = React.useRef(new Set())                // comment ids whose +1 already ran (fetch-seeded; replay exactly-once)
  const delCR = React.useRef(new Set())                 // comment ids whose -1 already ran
  const [cText, setCText] = React.useState('')
  const [cBusy, setCBusy] = React.useState(false)
  const [cErr, setCErr] = React.useState(null)          // a refused comment, shown inside the sheet
  /* Comment order (owner, 2026-12-29): Most relevant · Newest · Oldest, remembered for reels. The pinned comment leads
     in every order. `cSortRef` is what a request reads, so a page asked for mid-change belongs to the right order. */
  const [cOrder, setCOrder] = React.useState(() => readCommentOrder('reels'))
  const cSort = sortRequest('reels', cOrder).param       // the wire name: top | newest | oldest
  const cSortRef = React.useRef(cSort)
  const cReq = React.useRef(0)                           // numbers the first-page requests: a late answer for the old order is dropped
  const ownCR = React.useRef(new Set())                  // ids of comments the viewer wrote on this reel since it opened
  const [cEnabled, setCEnabled] = React.useState(true)   // false → "Comments are turned off for this reel"
  const [cPinned, setCPinned] = React.useState(null)     // the creator's pinned comment id
  const [cNext, setCNext] = React.useState(null)         // nextCursor of the comments page
  /* Comment PARITY with PostPage — a reel is a post, so its comments carry the
     full contract: like (toggleCommentReaction), threaded replies, delete for
     the owner, report for everyone else. The sheet used to render bare rows,
     which read as "reels comments are less real" — they are the same rows. */
  const [repliesMap, setRepliesMap] = React.useState({})   // commentId → [reply views]
  const [openReplies, setOpenReplies] = React.useState({}) // commentId → expanded?
  const [replyTo, setReplyTo] = React.useState(null)       // {commentId, handle} — the ONE composer switches target
  const [editingId, setEditingId] = React.useState(null)   // comment/reply being edited in place
  const [editValue, setEditValue] = React.useState('')
  const [editBusy, setEditBusy] = React.useState(false)
  const [editErr, setEditErr] = React.useState(null)       // a refused edit — shown beside its own input

  // Finger-follow paging: the track tracks the drag live (rubber-banding at
  // the ends), then springs to the settled reel on release. A small delta is
  // a tap (handled by the video's togglePlay), so only page past ~60px.
  const touchY = React.useRef(null)
  const trackRef = React.useRef(null)
  const rafId = React.useRef(0)
  const dragMoved = React.useRef(false)
  const [dragging, setDragging] = React.useState(false)
  // write the settled transform directly so the DOM and React's next render agree
  const settleTrack = (targetIdx) => { if (trackRef.current) trackRef.current.style.transform = `translateY(${targetIdx * -100}%)` }
  const onTouchStart = (e) => {
    if (scrubbing.current || e.target.closest?.('[data-reel-caption][data-open="true"]')) return   // expanded caption scrolls natively
    touchY.current = e.touches[0]?.clientY ?? null
    /* NO setState here. Most touches are TAPS — on the rail hearts above all —
       and a state flip on touchstart re-renders this whole tree (fifty cells,
       a playing video, six backdrop-filters) BEFORE the tap's click event even
       fires. That render is exactly the lag a like feels. `dragging` flips
       only once the finger has actually moved. */
    dragMoved.current = false
  }
  const onTouchMove = (e) => {
    if (scrubbing.current || touchY.current == null) return
    let dy = (e.touches[0]?.clientY ?? touchY.current) - touchY.current
    if (!dragMoved.current) {
      if (Math.abs(dy) <= 6) return                     // still a tap — do not wake the track
      dragMoved.current = true
      setDragging(true)
    }
    if ((idx === 0 && dy > 0) || (idx === reels.length - 1 && dy < 0)) dy *= .35
    cancelAnimationFrame(rafId.current)                 // imperative drag: zero React re-renders per frame
    rafId.current = requestAnimationFrame(() => {
      if (trackRef.current) trackRef.current.style.transform = `translateY(calc(${idx * -100}% + ${dy}px))`
    })
  }
  const endDrag = (e) => {
    cancelAnimationFrame(rafId.current)
    const moved = dragMoved.current
    dragMoved.current = false
    if (moved) setDragging(false)
    if (touchY.current == null) return
    const endY = e?.changedTouches?.[0]?.clientY ?? touchY.current
    const dy = endY - touchY.current
    touchY.current = null
    if (!moved) return                                  // a tap wrote no transform — nothing to settle
    const target = dy < -60 ? Math.min(idx + 1, reels.length - 1) : dy > 60 ? Math.max(idx - 1, 0) : idx
    settleTrack(target)
    if (target !== idx) setIdx(target)
  }
  const onTouchEnd = (e) => endDrag(e)
  const onTouchCancel = () => endDrag(null)             // OS-interrupted gesture springs home
  /* Two-finger scroll (and a mouse wheel) — the desktop way to move between
     reels; there is deliberately NO hold-and-drag with a mouse. The track
     follows the fingers live (same imperative transform as the touch drag,
     rubber-banded at the ends) and SNAPS once the gesture has travelled a
     page's worth; a gesture that stops short springs home. Deltas are
     normalised (Firefox mice report lines) and summed per gesture; after a
     page the gesture is DISARMED until the stream pauses, because a
     trackpad's momentum tail keeps sending events for a second after the
     fingers lift. (A per-event threshold never fired on a trackpad at all —
     its events are small and arrive every frame.) */
  const wheelAcc = React.useRef(0)
  const wheelAt = React.useRef(0)
  const wheelArmed = React.useRef(true)
  const wheelLive = React.useRef(false)          // the track is following the fingers
  const wheelIdle = React.useRef(0)              // stopped short of a page → spring home
  const onWheel = (e) => {
    if (scrubbing.current || e.target.closest?.('[data-reel-caption][data-open="true"]')) return   // it scrolls natively (the comments panel sits outside the stage)
    const now = Date.now()
    if (now - wheelAt.current > 220) { wheelAcc.current = 0; wheelArmed.current = true }   // a pause = a new gesture
    wheelAt.current = now
    if (!wheelArmed.current) return
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerHeight : 1
    wheelAcc.current += e.deltaY * unit
    const acc = wheelAcc.current
    const threshold = e.deltaMode === 1 ? 40 : 80          // a mouse notch pages at once; fingers travel a little first
    clearTimeout(wheelIdle.current)
    if (Math.abs(acc) >= threshold) {
      const target = acc > 0 ? Math.min(idx + 1, reels.length - 1) : Math.max(idx - 1, 0)
      wheelArmed.current = false; wheelAcc.current = 0; wheelLive.current = false
      cancelAnimationFrame(rafId.current)
      setDragging(false)                                   // transition back on → the snap animates from where the fingers left it
      if (target !== idx) setIdx(target); else settleTrack(idx)
      return
    }
    if (!wheelLive.current) { wheelLive.current = true; setDragging(true) }
    let dy = -acc
    if ((idx === 0 && dy > 0) || (idx === reels.length - 1 && dy < 0)) dy *= .35
    cancelAnimationFrame(rafId.current)
    rafId.current = requestAnimationFrame(() => {
      if (trackRef.current) trackRef.current.style.transform = `translateY(calc(${idx * -100}% + ${dy}px))`
    })
    wheelIdle.current = setTimeout(() => {
      wheelLive.current = false; wheelAcc.current = 0
      setDragging(false); settleTrack(idx)
    }, 220)
  }
  /* Something is on screen and running (a clip, or a photo on its clock) → the
     scrim, the pause glyph and the seek bar all belong to it. */
  const hasFrame = (!!videoUrl && !videoErr) || !!stillUrl
  /* Something can be HEARD: a clip always can (its own recording), a photo
     only if a sound or a voiceover was attached. */
  const hasAudio = hasFrame && (!stillUrl || !!track || !!voiceUrl)

  /* Held reel — see the head note: this can only be my own, and only because I
     arrived by deep link. `status` is "PENDING_REVIEW" for both PENDING and
     IN_REVIEW (the post wire collapses them), so the chip can honestly say no
     more than "Checking…" here — which moderationState() already does. */
  const reelState = moderationState(reel)
  const reelHeld = isSelf && isHeld(reel)
  /* A hold clears silently — no realtime moderation event exists anywhere, and
     the "your content is live" bell only fires for content that actually
     waited. So the one read that serves an author their own held post,
     GET /posts/{id}, is re-run on the POST back-off until the status moves.
     Only `status` is merged back: the row was built by a different adapter
     than this response and wholesale replacement would swap media shapes
     mid-playback. */
  useHeldWatch(reelHeld, 'POST', async () => {
    const fresh = await api.posts.get(reel.id)
    if (!fresh?.status) return
    patch(r => ({ ...r, status: fresh.status }))
    // The badge flip is silent otherwise — no verdict is ever pushed.
    if (moderationState(fresh) === 'live') showToast('Your reel is live — everyone can see it now.')
  })
  // Navigating already changes the route away from /reels (so the overlay unmounts) —
  // do NOT also call onClose(), which is navigate('/') and would race us to the home page.
  const goAuthor = () => { if (reel?.author) { viewerEvent('profile_open', reel.id); navigate(`/u/${guest ? (u?.handle || reel.author) : reel.author}`) } }
  /* FOLLOW pill (§5.4): Follow / Follow back → a short check, then the pill fades out; unfollowing lives in More. */
  const followState = followStateOf(reel, { isSelf, legacyFollowing: reel ? followed[reel.author] : undefined })
  const setAuthorFollow = (aid, state) => setReels(rs => rs.map(r => (String(r.author) === String(aid) ? { ...r, followState: state } : r)))
  const followAuthor = async () => {
    if (!reel) return
    if (guest) { gate('follow', { kind: 'profile', id: String(reel.author) }); return }
    const id = reel.author, prev = followState
    if (prev === 'FOLLOWING' || prev === 'MUTUAL' || prev === 'SELF') return
    if (prev === 'REQUESTED') {
      // "Requested" → cancel the pending request, after asking (spec §5.4; docs/privacy/PRIVATE_ACCOUNTS.md §4).
      if (!await uiConfirm({ title: pt('cancelRequestTitle'), message: pt('cancelRequestMsgAnon'), confirmLabel: pt('cancelRequest') })) return
      setAuthorFollow(id, 'NONE')
      api.users.cancelFollowRequest(id)
        .catch(e => { if (e?.status === 404 || e?.status === 405) return api.users.unfollow(id); throw e })
        .catch(() => { setAuthorFollow(id, prev); showToast(reelText('followFailed', lang), 'err') })
      return
    }
    reelTelemetry.interaction(reel.id, 'follow')
    setFollowed(f => ({ ...f, [id]: true }))
    setAuthorFollow(id, prev === 'FOLLOWS_YOU' ? 'MUTUAL' : 'FOLLOWING')
    setJustFollowed(id)
    setTimeout(() => setJustFollowed(j => (j === id ? null : j)), 1200)
    api.users.follow(id).then(res => {
      const next = stateAfterAction(res, prev, 'follow')
      if (next === 'REQUESTED') {
        // A private account: the follow became a request — no "followed" check, the pill now reads "Requested".
        setFollowed(f => ({ ...f, [id]: false }))
        setJustFollowed(null)
        setAuthorFollow(id, 'REQUESTED')
        showToast(reelText('requested', lang))
      } else if (next && next !== prev) setAuthorFollow(id, next)
    }).catch(() => {
      setFollowed(f => ({ ...f, [id]: false }))
      setAuthorFollow(id, prev)
      setJustFollowed(null)
      showToast(reelText('followFailed', lang), 'err')
    })
  }
  const unfollowAuthor = () => {
    if (!reel) return
    const id = reel.author, prev = followState
    setSheet(null)
    setFollowed(f => ({ ...f, [id]: false }))
    setAuthorFollow(id, prev === 'MUTUAL' ? 'FOLLOWS_YOU' : 'NONE')
    api.users.unfollow(id).catch(() => {
      setFollowed(f => ({ ...f, [id]: true }))
      setAuthorFollow(id, prev)
      showToast(reelText('followFailed', lang), 'err')
    })
  }

  // ---- In-place comments sheet (state hoisted above the keydown effect) ----
  React.useEffect(() => { setCmtOpen(false); setCmtFor(null); cmtForRef.current = null; ownCR.current = new Set(); setCmts(null); setCText(''); setCErr(null); setRepliesMap({}); setOpenReplies({}); setReplyTo(null); setEditingId(null); setEditErr(null); setProgress(0); setBuffered(0); setDuration(0) }, [reel?.id])
  /* LIVE WHILE WATCHING — realtime event → state → re-render, on the reel
     that is actually on screen. The rail's counts move as other people react
     (REACTION_ADDED and friends land as ±1 deltas via applyPostDelta), not
     only while the comments sheet is open. Two disciplines keep it cheap and
     correct on a swipe-heavy surface:

       · DEBOUNCE, not per-reel churn: the channel dials only after a reel has
         held the screen for a moment — a fast flick through ten reels opens
         nothing. Opening the sheet subscribes immediately (that is intent),
         and the realtime MANAGER dedupes the two paths onto one socket.
       · PINNED, not current: everything applies by the SUBSCRIBED id
         (patchById), never "whatever reel is on screen" — a swipe renders one
         frame where `reel` has advanced but the channel hasn't, and a late
         event must not patch the wrong row.

     The server filters our own echoes; the ledgers make replayed deliveries
     count exactly once (rows were already deduped by id — counters must
     match). */
  const [liveId, setLiveId] = React.useState(null)
  React.useEffect(() => {
    setLiveId(null)
    const id = reel?.id
    if (!id) return
    const t = setTimeout(() => setLiveId(id), 1200)
    return () => clearTimeout(t)
  }, [reel?.id])
  const liveFor = guest ? null : (cmtOpen && cmtFor ? cmtFor : liveId)
  useRealtime('posts', liveFor, {
    onEvent: (evt) => {
      const chan = cmtOpen && cmtFor ? cmtFor : liveId
      if (!chan) return
      const sheetLive = cmtOpen && cmtFor === chan && reel?.id === chan
      const t = evt.eventType
      if (t === 'COMMENT_CREATED' && evt.commentId) {
        if (seenCR.current.has(evt.commentId)) return
        seenCR.current.add(evt.commentId)
        patchById(chan, r => ({ ...r, comments: (r.comments || 0) + 1 }))
        if (!sheetLive) return               // counter moved; rows belong to an open sheet
        setCmts(cs => !cs || cs.some(c => c.id === evt.commentId) ? cs : [...cs, {
          id: evt.commentId,
          _author: { full: evt.actorUsername || 'Someone', handle: evt.actorUsername || 'member',
                     initials: (evt.actorUsername || 'M').slice(0, 2).toUpperCase(), avc: 'linear-gradient(135deg,#1f4e7e,#00172f)' },
          body: evt.textContent || '', time: 'now',
        }])
      } else if (t === 'COMMENT_DELETED' && evt.commentId) {
        if (delCR.current.has(evt.commentId)) return
        delCR.current.add(evt.commentId)
        patchById(chan, r => ({ ...r, comments: Math.max(0, (r.comments || 0) - 1) }))
        if (sheetLive) setCmts(cs => cs ? cs.filter(c => c.id !== evt.commentId) : cs)
      } else if (t === 'POST_DELETED') {
        /* The owner deleted this reel (this or another device): a calm card, the lists hear it too. No text travels. */
        emitPostDeleted({ id: chan, own: false })
      } else if (t === 'POST_RESTORED') {
        emitPostRestored({ id: chan })
      } else if (t === 'POST_UPDATED') {
        /* Edited while watched: re-read it and keep OUR counters (the same rule the post page follows). */
        api.posts.get(chan).then(p => { if (!p) return; patchById(chan, r => ({ ...r, body: p.body ?? r.body, editedAt: p.editedAt ?? r.editedAt, version: p.version ?? r.version, visibility: p.visibility ?? r.visibility })) }).catch(() => {})
      } else if (t !== 'REPLY_CREATED') {
        // REPLY_CREATED is deliberately counter-only-skipped too (this surface
        // does not bump the reel counter for replies anywhere, and a replayed
        // +1 could never be audited); everything else — reactions, views,
        // shares — rides the delta helper.
        patchById(chan, r => applyPostDelta(r, evt))
      }
    },
  })
  const openComments = () => {
    const rid = reel.id
    setCmtOpen(true)
    setCmtFor(rid)
    cmtForRef.current = rid
    /* Refetch on EVERY open — the sheet holds no socket while closed, so
       comments that landed in between would otherwise never appear (the old
       `cmts == null` guard kept a stale list forever). Existing rows stay on
       screen while the fresh page loads; the counter reconciles to at least
       the fetched truth. A swipe mid-fetch nulls cmtForRef, so a late resolve
       can never resurrect the previous reel's list onto the new one. */
    viewerEvent('comment_open', rid)
    loadComments(rid, cSortRef.current)
  }
  const loadComments = (rid, sort) => {
    const ask = ++cReq.current
    const read = guest
      ? api.guest.comments(rid, { limit: 20 }).then(p => ({ items: p.items, nextCursor: p.next, commentsEnabled: true }))
      : api.reelsViewer.comments(rid, { sort, limit: 30 })
    read.then(r => {
      if (cmtForRef.current !== rid || ask !== cReq.current) return
      const list = r?.items || []
      list.forEach(c => seenCR.current.add(c.id))
      /* a comment the viewer has just written (or is still sending) stays, even if this order puts it on a later page */
      setCmts(prev => keepOwnComments(orderComments(list, r?.pinnedCommentId, sort), prev, ownCR.current, 'end'))
      setCNext(r?.nextCursor || null)
      setCEnabled(r?.commentsEnabled !== false)
      setCPinned(r?.pinnedCommentId || null)
      patchById(rid, x => ({ ...x, comments: typeof r?.count === 'number' ? r.count : Math.max(x.comments || 0, list.length) }))
    }).catch(() => setCmts(cs => cs || []))
  }
  /* A new order starts again from the first page (a cursor belongs to its order). The rows on screen stay until the
     new page arrives. */
  const changeCommentOrder = (order) => {
    const next = rememberCommentOrder('reels', order)
    const wire = sortRequest('reels', next).param
    cSortRef.current = wire
    setCOrder(next)
    setCNext(null)
    if (reel && cmtForRef.current === reel.id) loadComments(reel.id, wire)
  }
  /* Creator tool (spec §7.1): pin one comment to the top. */
  const togglePinComment = (cid) => {
    if (!reel) return
    const on = !(cPinned && String(cPinned) === String(cid))
    const prev = cPinned
    setCPinned(on ? cid : null)
    setCmts(cs => (cs ? orderComments(cs.map(x => ({ ...x, pinned: on && String(x.id) === String(cid) })), on ? cid : null, cSort) : cs))
    api.reelsViewer.pinComment(reel.id, cid, on).catch(() => { setCPinned(prev); showToast('Could not change the pin', 'err') })
  }
  const moreComments = () => {
    if (!reel || !cNext) return
    const rid = reel.id, cursor = cNext, ask = cReq.current
    setCNext(null)
    const more = guest
      ? api.guest.comments(rid, { cursor, limit: 20 }).then(p => ({ items: p.items, nextCursor: p.next }))
      : api.reelsViewer.comments(rid, { sort: cSortRef.current, cursor, limit: 30 })
    more.then(r => {
      if (cmtForRef.current !== rid || ask !== cReq.current) return
      const list = r?.items || []
      list.forEach(c => seenCR.current.add(c.id))
      setCmts(cs => { const seen = new Set((cs || []).map(x => String(x.id))); return [...(cs || []), ...list.filter(x => !seen.has(String(x.id)))] })
      setCNext(r?.nextCursor || null)
    }).catch(() => { if (ask === cReq.current) setCNext(cursor) })
  }
  /* Posting a comment.
     Three things were wrong here the moment a comment could be REFUSED, and a
     moderation block is what makes all three visible: the box was cleared
     before the request was even sent, the optimistic `tmp-` bubble was never
     taken back off the list, and the +1 on the reel's counter was never rolled
     back. The result of a 400 was a phantom comment nobody else could see,
     an inflated count, and the author's sentence deleted. So: clear the box
     only once the server has actually accepted it, and undo BOTH optimistic
     writes on any failure.

     A HELD comment is indistinguishable from a clean one on this wire —
     CommentResponse carries no moderation field and none of its mappers write
     one — so there is nothing to badge and nothing to poll. The author simply
     keeps seeing their own row (the server's read filter carves them out) and
     everyone else silently does not. That is a backend gap, not something to
     paper over with a guess. */
  const postCmt = () => {
    if (guest) { gate(replyTo ? 'reply' : 'comment', replyTo ? { kind: 'comment', id: String(replyTo.commentId) } : { kind: 'reel', id: String(reel.id) }); return }
    const v = cText.trim(); if (!v || cBusy || v.length > COMMENT_MAX) return
    setCBusy(true); setCErr(null)
    /* Text moderation v2: the advisory nudge BEFORE the optimistic row goes in (only when the server says so, never slower than 700 ms).
       "Edit" keeps the draft in the box and does nothing else. */
    preflight({ surface: replyTo ? 'reply' : 'comment', text: v, parentId: replyTo ? String(replyTo.commentId) : undefined })
      .then(pf => { if (pf.status === 'edit') setCBusy(false); else postCmtNow(v) })
  }
  const postCmtNow = (v) => {
    const tmp = { id: tmpId(), _author: user, author: user?.id, body: v, time: 'now' }
    const target = replyTo
    if (target) {
      /* A REPLY: threads under its parent, bumps the parent's replyCount, and
         deliberately does NOT touch the reel's comment counter — the sheet's
         SSE handler skips REPLY_CREATED for the same reason, so the two paths
         must agree or the counter drifts on our own replies. */
      setRepliesMap(m => ({ ...m, [target.commentId]: [...(m[target.commentId] || []), tmp] }))
      setOpenReplies(o => ({ ...o, [target.commentId]: true }))
      api.reelsViewer.postComment(reel.id, v, target.commentId)
        .then(saved => {
          setCText(''); setReplyTo(null)
          if (saved?.id) setRepliesMap(m => ({ ...m, [target.commentId]: (m[target.commentId] || []).map(x => x.id === tmp.id ? saved : x) }))
          /* A HELD reply (`held: true`) stays on screen for its author as "Under review" and is not counted. */
          if (!isHeldResult(saved)) setCmts(cs => cs ? cs.map(x => x.id === target.commentId ? { ...x, replyCount: (x.replyCount || 0) + 1 } : x) : cs)
        })
        .catch(e => {
          setRepliesMap(m => ({ ...m, [target.commentId]: (m[target.commentId] || []).filter(x => x.id !== tmp.id) }))
          if (isModerationError(e)) setCErr(e)
          else showToast('Could not post reply')
        })
        .finally(() => setCBusy(false))
      return
    }
    sendComment(tmp, v)
  }
  /* One attempt at a top-level comment. The row shows "Sending…" at once; a network or server failure keeps the row
     with a Retry (spec §7.1); a moderation refusal takes the row back and shows the reason beside the words. */
  const sendComment = (tmp, v) => {
    const rid = reel.id
    setCmts(cs => (cs || []).some(c => c.id === tmp.id) ? cs.map(c => (c.id === tmp.id ? { ...tmp, _failed: false } : c)) : [...(cs || []), tmp])
    if (!tmp._counted) { tmp._counted = true; patchById(rid, r => ({ ...r, comments: (r.comments || 0) + 1 })) }
    setCText('')
    if (!tmp._key) tmp._key = (globalThis.crypto?.randomUUID?.() || tmp.id)    // one idempotency key per comment, kept for Retry
    api.reelsViewer.postComment(rid, v, undefined, tmp._key)
      .then(saved => {
        reelTelemetry.interaction(rid, 'comment')            // the engine's comment signal (= comment_post, §3)
        if (saved?.id) { ownCR.current.add(saved.id); setCmts(cs => (cs || []).map(c => c.id === tmp.id ? saved : c)) }
        /* Text moderation v2: a HELD comment is visible to its author alone ("Under review") and must not be counted — undo the optimistic +1. */
        if (isHeldResult(saved)) patchById(rid, r => ({ ...r, comments: Math.max(0, (r.comments || 0) - 1) }))
      })
      .catch(e => {
        if (isModerationError(e) || ['COMMENTS_OFF', 'COMMENT_RESTRICTED', 'COMMENT_TOO_LONG', 'COMMENT_EMPTY'].includes(e?.code)) {
          setCmts(cs => (cs || []).filter(c => c.id !== tmp.id))
          patchById(rid, r => ({ ...r, comments: Math.max(0, (r.comments || 0) - 1) }))
          setCText(v)
          if (e?.code === 'COMMENTS_OFF') setCEnabled(false)
          if (isModerationError(e)) setCErr(e)
          else showToast(reelErrorText(e, lang), 'err')
          return
        }
        setCmts(cs => (cs || []).map(c => (c.id === tmp.id ? { ...c, _failed: true } : c)))
      })
      .finally(() => setCBusy(false))
  }

  /* Like / unlike a comment or reply — optimistic, PostPage's exact pattern:
     one flip applied now, the same flip re-applied to revert on failure. */
  const flipLike = (rows, cid) => rows.map(x => x.id === cid
    ? { ...x, liked: !x.liked, likes: Math.max(0, (x.likes || 0) + (x.liked ? -1 : 1)) } : x)
  const likeCmt = (cid, parentId = null) => {
    if (guest) { if (cid) gate('comment_like', { kind: 'comment', id: String(cid) }); return }
    if (!cid || String(cid).startsWith('tmp-')) return
    const apply = () => parentId
      ? setRepliesMap(m => ({ ...m, [parentId]: flipLike(m[parentId] || [], cid) }))
      : setCmts(cs => (cs ? flipLike(cs, cid) : cs))
    apply()
    api.posts.toggleCommentReaction(reel.id, cid).catch(apply)
  }
  const toggleReplies = async (cid) => {
    const open = !openReplies[cid]
    setOpenReplies(o => ({ ...o, [cid]: open }))
    if (open && !repliesMap[cid]) {
      if (guest) { setRepliesMap(m => ({ ...m, [cid]: [] })); return }      // the public read carries no reply threads
      try { const list = await api.posts.replies(cid); setRepliesMap(m => ({ ...m, [cid]: list || [] })) }
      catch { setRepliesMap(m => ({ ...m, [cid]: [] })) }
    }
  }
  const startReply = (cid, handle) => {
    setReplyTo({ commentId: cid, handle })
    setCErr(null)
    setCText(t => (t.trim() ? t : `@${handle} `))
  }
  const delCmt = (cid) => {
    delCR.current.add(cid)     // our own delete — a replayed SSE echo must not double-decrement
    setCmts(cs => (cs ? cs.filter(x => x.id !== cid) : cs))
    patch(r => ({ ...r, comments: Math.max(0, (r.comments || 0) - 1) }))
    api.reelsViewer.deleteComment(reel.id, cid).catch(() => showToast('Could not delete comment'))
  }
  /* Inline edit — PostPage's exact contract: the input replaces the words,
     Enter saves (PATCH), Escape walks away, and a refused edit is shown beside
     the input it belongs to with the draft intact. */
  const startEdit = (row) => { setEditingId(row.id); setEditValue(row.body || ''); setEditErr(null) }
  const cancelEdit = () => { setEditingId(null); setEditValue(''); setEditErr(null) }
  const saveEdit = (cid, parentId = null) => {
    const v = editValue.trim(); if (!v || editBusy) return
    setEditBusy(true); setEditErr(null)
    preflight({ surface: parentId ? 'reply' : 'comment', text: v, parentId: parentId ? String(parentId) : undefined })
      .then(pf => (pf.status === 'edit' ? { __edit: true } : api.reelsViewer.editComment(reel.id, cid, v)))
      .then((res) => {
        if (res && res.__edit) return                         // "Edit": the box stays open with the draft
        const put = (rows) => rows.map(x => (x.id === cid ? { ...x, body: v } : x))
        if (parentId) setRepliesMap(m => ({ ...m, [parentId]: put(m[parentId] || []) }))
        else setCmts(cs => (cs ? put(cs) : cs))
        cancelEdit()
      })
      .catch(e => { if (isModerationError(e)) setEditErr(e); else showToast(reelErrorText(e, lang, 'Could not save the edit')) })
      .finally(() => setEditBusy(false))
  }
  const delReply = (cid, rid) => {
    setRepliesMap(m => ({ ...m, [cid]: (m[cid] || []).filter(x => x.id !== rid) }))
    setCmts(cs => (cs ? cs.map(x => x.id === cid ? { ...x, replyCount: Math.max(0, (x.replyCount || 0) - 1) } : x) : cs))
    api.reelsViewer.deleteComment(reel.id, rid).catch(() => showToast('Could not delete reply'))
  }

  const seekBy = (sec) => {
    const v = videoRef.current, d = durOf(v)
    if (!v || !d) return
    try { v.currentTime = Math.min(Math.max(0, v.currentTime + sec), d - .05) } catch { /* not seekable yet */ }
    if (reel) viewerEvent('scrub', reel.id, { value: sec > 0 ? 'forward' : 'back' })
  }

  /* ---- Picture-in-picture (v2 extras) ----------------------------------------------------------------------- */
  const [pipOn, setPipOn] = React.useState(false)
  const pipAvailable = !!(videoUrl && typeof document !== 'undefined' && (document.pictureInPictureEnabled || typeof HTMLVideoElement !== 'undefined' && 'webkitSetPresentationMode' in HTMLVideoElement.prototype))
  const pipToggle = async () => {
    const v = videoRef.current
    setSheet(null)
    if (!pipSupport(v)) { showToast(reelText('pipUnsupported', lang)); return }
    try { setPipOn(await togglePip(v)) } catch { showToast(reelText('pipUnsupported', lang)) }
  }
  React.useEffect(() => {
    // The floating window follows the element it was opened from; swapping reels closes it — keep the state honest.
    const v = videoRef.current
    if (!v || typeof v.addEventListener !== 'function') { setPipOn(false); return }
    const sync = () => setPipOn(isPipActive(v))
    sync()
    v.addEventListener('enterpictureinpicture', sync)
    v.addEventListener('leavepictureinpicture', sync)
    v.addEventListener('webkitpresentationmodechanged', sync)
    return () => {
      v.removeEventListener('enterpictureinpicture', sync)
      v.removeEventListener('leavepictureinpicture', sync)
      v.removeEventListener('webkitpresentationmodechanged', sync)
    }
  }, [reel?.id, retryNonce, videoUrl])

  /* Keyboard (spec §6, lib/reelShortcuts.js): Space/K play-pause · ↓/J/PageDown next · ↑/PageUp previous · ←/→ 5 s ·
     M mute · L like · C comments · Esc closes the open sheet. The handler reads the CURRENT actions through a ref, so
     it never acts on a stale reel. */
  const keyActions = React.useRef({})
  React.useEffect(() => {
    keyActions.current = {
      close: () => { if (sheet) setSheet(null); else if (cmtOpen) setCmtOpen(false); else if (clear) setClear(false) },
      togglePlay, next: () => step(1), prev: () => step(-1),
      seekForward: () => seekBy(5), seekBack: () => seekBy(-5),
      mute: () => { if (hasAudio) toggleMute() }, like: () => like(), comments: () => openComments(),
      pip: () => pipToggle(),
    }
  })
  React.useEffect(() => {
    const onKey = (e) => {
      /* J / K: next / previous reel. The shell's own J / K (CommandMenu: step through the list on screen) has already
         claimed the event by the time it gets here, so these two are read directly; everything else is the table. */
      const letter = !e.ctrlKey && !e.metaKey && !e.altKey && !isTypingTarget(e.target) && typeof e.key === 'string' && e.key.length === 1 ? e.key.toLowerCase() : ''
      const action = letter === 'j' || letter === 'k' ? reelShortcut({ key: letter, target: e.target }) : reelShortcut(e)   /* J/K: the shell's handler has already preventDefault-ed them */
      if (!action) return
      // Sheets own their keys except Esc; the comments panel's field already blocks shortcuts while typing.
      if (action !== 'close' && sheet) return
      const fn = keyActions.current[action]
      if (!fn) return
      e.preventDefault()
      fn()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [sheet])

  // The tab going away pauses the clip; coming back resumes it (unless the reader had paused, or wellbeing holds).
  const pausedByHide = React.useRef(false)
  React.useEffect(() => {
    const onVis = () => {
      const v = videoRef.current
      if (!v) return
      if (document.visibilityState === 'hidden') {
        if (isPipActive(v)) return                                 // floating in picture-in-picture: keep playing
        if (!v.paused) { pausedByHide.current = true; v.pause(); setPlaying(false) }
      }
      else if (pausedByHide.current && !holdRef.current) { pausedByHide.current = false; const p = v.play(); if (p && p.then) p.then(() => setPlaying(true)).catch(() => {}) }
    }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [])
  /* ---- Info-block inputs ------------------------------------------------------------------------------------- */
  // The sound row: the attached track when known, else the contract's sound, else nothing (never a guessed label).
  const soundLabel = !reel ? null
    : track ? (audio.failed ? reelText('soundUnavailable', lang) : (track.name || 'Added sound'))
    : reel.sound ? (reel.sound.hasAudio === false ? reelText('noSound', lang)
      : reel.sound.title ? reel.sound.title + (reel.sound.authorHandle ? ' · @' + reel.sound.authorHandle : '')
      : reelText('originalSound', lang, { handle: reel.sound.authorHandle ? '@' + reel.sound.authorHandle : '' }).replace(/\s·\s*$/, ''))
    : null
  // There is no sound page on the web yet: the sound opens a search for it (the closest honest destination).
  const openSound = () => {
    if (!reel) return
    viewerEvent('sound_open', reel.id)
    const q = reel.sound?.title || track?.name
    if (q) navigate(`/search?q=${encodeURIComponent(q)}`)
  }
  const openTag = (t) => { if (!reel) return; viewerEvent('tag_open', reel.id); setSheet(null); navigate(`/tags/${encodeURIComponent(t)}`) }

  const openInsights = () => {
    if (!reel) return
    const rid = reel.id
    setInsights(undefined)
    setSheet('insights')
    api.reelsViewer.insights(rid).then(d => setInsights(d || null)).catch(() => setInsights(null))
  }  /* The creator's own reel (spec §8): status banners (only they see them) and the Insights chip. The legacy
     PENDING_REVIEW badge still covers a backend without `ownerStatus`. */
  const os = isSelf ? reel?.ownerStatus : null
  const ownerSlot = !reel ? null : os && os.state && os.state !== 'PUBLISHED' ? (
    <div role="status" data-reel-status={String(os.state).toLowerCase()}
      className={cn('inline-flex flex-wrap items-center gap-1.5 self-start rounded-md border border-overlay-foreground/25 px-2.5 py-1.5 text-footnote font-semibold text-overlay-foreground [&_.ico]:size-3.5', os.state === 'REJECTED' ? 'bg-destructive/80' : 'bg-scrim')}>
      {os.state === 'PROCESSING' && <><Icon name="hourglass" className="xs"/>{reelText('processing', lang)}</>}
      {os.state === 'UNDER_REVIEW' && <><Icon name="shield" className="xs"/>{reelText('underReview', lang)} — {reelText('onlyYou', lang)}</>}
      {os.state === 'SCHEDULED' && <><Icon name="clock" className="xs"/>{reelText('scheduledFor', lang, { date: os.at ? fullDateLabel(os.at, { lang, timeZone, digits, prefix: false }) : '' })}</>}
      {os.state === 'REJECTED' && (
        <>
          <Icon name="eyeoff" className="xs"/>{reelText('unavailable', lang)}
          {os.reasonCategory && <span className="font-medium opacity-90"> · {reelText('rejectedReason', lang, { reason: os.reasonCategory })}</span>}
          {os.canAppeal && os.appealMediaId && (
            <button type="button" className="ms-1.5 min-h-8 rounded-pill bg-overlay-foreground px-3 text-xs font-bold text-[color:var(--nbr-stage)] outline-none focus-visible:ring-2 focus-visible:ring-overlay-foreground" onClick={() => askForAnotherLook(os.appealMediaId).then(r => { if (r) showToast('Appeal sent') })}>
              {reelText('appeal', lang)}
            </button>
          )}
        </>
      )}
    </div>
  ) : reelHeld ? (
    <div className="flex flex-col items-start gap-1">
      <ModerationBadge state={reelState}/>
      <span className="nbr-shadow text-footnote text-overlay-foreground">{reelText('onlyYou', lang)}</span>
    </div>
  ) : isSelf ? (
    <button type="button" onClick={() => openInsights()}
      className="inline-flex min-h-9 items-center gap-1.5 self-start rounded-pill border border-overlay-foreground/25 bg-scrim px-3 text-footnote font-bold text-overlay-foreground outline-none backdrop-blur-md hover:bg-overlay-foreground/20 focus-visible:ring-2 focus-visible:ring-overlay-foreground [&_.ico]:size-3.5">
      <Icon name="trending"/>{reelText('insights', lang)}
    </button>
  ) : null

  /* ---- Add to story (v2 extras §G) ---------------------------------------------------------------------------- */
  const addToStory = async () => {
    if (!reel) return
    const rid = reel.id
    setSheet(null)
    try {
      const r = await api.reelsViewer.share(rid, { target: 'STORY' })
      if (typeof r?.shares === 'number') patchById(rid, x => ({ ...x, shares: r.shares }))
      viewerEvent('share_target', rid, { value: 'STORY' })
      if (r?.storyId) showToast(reelText('addedToStory', lang))
      else {
        // An older server only counts the share: hand the link to the story composer instead.
        navigator.clipboard?.writeText(reelLink(rid)).catch(() => {})
        openCompose('STORY')
      }
    } catch (e) { showToast(reelErrorText(e, lang, 'Could not add to your story'), 'err') }
  }

  /* ---- Save long-press → collections ------------------------------------------------------------------------ */
  const saveHold = React.useRef({ timer: null, fired: false })
  const onSaveDown = () => {
    saveHold.current.fired = false
    clearTimeout(saveHold.current.timer)
    saveHold.current.timer = setTimeout(() => { saveHold.current.fired = true; setSheet('collection') }, 550)
  }
  const onSaveUp = () => clearTimeout(saveHold.current.timer)
  const onSaveClick = () => { if (saveHold.current.fired) { saveHold.current.fired = false; return } save() }

  /* ---- Sheet actions ------------------------------------------------------------------------------------------ */
  const copyLink = async () => {
    if (!reel) return
    const link = reelLink(reel.id)
    setSheet(null)
    const ok = await copyText(link)          // clipboard API, then the legacy route; the toast says what really happened
    if (ok) showToast(reelText('linkCopied', lang))
    else showToast(reelText('copyFailed', lang, { link }), 'err')
  }
  const saveToCollection = () => { if (reel) { if (guest) { setSheet(null); gate('save', { kind: 'reel', id: String(reel.id) }) } else setSheet('collection') } }
  const setSpeedPick = (x) => { setSpeed(x); if (reel) viewerEvent('speed_change', reel.id, { value: String(x) }) }
  const setQualityPick = (q) => { setQualityState(q); saveQuality(q); if (reel) viewerEvent('quality_change', reel.id, { value: q }) }
  const setCaptionsPick = (c) => { setCaptionsState(c); setCaptionsPref(c) }
  const setAutoScrollPick = (on) => { setAutoScrollState(on); saveAutoScroll(on) }
  const [, setTranslating] = React.useState(false)
  const translate = async (keepOpen = false) => {
    if (!reel) return
    const rid = reel.id
    if (keepOpen !== true) setSheet(null)     // the More menu closes; the caption panel stays open
    if (translated[rid]) { setTranslated(m => { const n = { ...m }; delete n[rid]; return n }); return }
    setTranslating(true)
    try {
      const r = await api.reelsViewer.translate(rid, lang)
      if (r?.unsupported) { showToast(reelText('translateUnsupported', lang)); return }
      const text = r?.text || r?.caption || r?.translation
      if (!text) { showToast(reelText('translateUnavailable', lang)); return }
      setTranslated(m => ({ ...m, [rid]: text }))
    } catch (e) { showToast(reelErrorText(e, lang, reelText('translateUnavailable', lang)), 'err') }
    finally { setTranslating(false) }
  }

  const creatorPatch = async (body, okText) => {
    if (!reel) return null
    const rid = reel.id
    try {
      const res = await api.reelsViewer.patch(rid, body)
      if (res && typeof res === 'object') patchById(rid, r => enrichOwn(r, res))
      if (okText) showToast(okText)
      return res
    } catch (e) {
      showToast(reelErrorText(e, lang, 'Could not save the change'), 'err')
      return null
    }
  }
  const enrichOwn = (row, dto) => {
    const next = reelCardFrom({ ...dto, reelId: row.id })
    return { ...row, body: next.body ?? row.body, countsVisible: next.countsVisible ?? row.countsVisible, permissions: next.permissions ?? row.permissions }
  }
  /* Change cover (creator): pick an image, upload it, PATCH the reel's coverUrl. The server validates ownership
     (COVER_INVALID) — a refusal is shown in words, never swallowed. */
  const coverInput = React.useRef(null)
  const bestUrl = (res) => {
    const rs = Array.isArray(res?.renditions) ? res.renditions : []
    const pick = rs.find(r => /full|large|feed/i.test(String(r.label || r.name || ''))) || rs[rs.length - 1] || rs[0]
    return pick?.url || res?.url || null
  }
  const onCoverPicked = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || !reel) return
    if (!/^image\//.test(file.type)) { showToast(reelText('coverFailed', lang), 'err'); return }
    const rid = reel.id
    showToast('…')
    try {
      const up = await api.media.upload(file, { type: 'IMAGE' })
      const url = bestUrl(up)
      if (!url) throw new Error('NO_URL')
      const res = await api.reelsViewer.patch(rid, { coverUrl: url })
      if (res && typeof res === 'object') patchById(rid, r => ({ ...enrichOwn(r, res), media: r.media }))
      showToast(reelText('coverUpdated', lang))
    } catch (err) { showToast(reelErrorText(err, lang, reelText('coverFailed', lang)), 'err') }
  }
  const memberActions = {
    changeCover: () => { setSheet(null); coverInput.current?.click() },
    copyLink, saveToCollection, toggleSave: () => { setSheet(null); save() },
    setSpeed: setSpeedPick, setQuality: setQualityPick, setCaptions: setCaptionsPick, setAutoScroll: setAutoScrollPick,
    translate: () => translate(false), details: () => setSheet('details'), whySeeing: () => { setSheet(null); if (reel) openWhySeeing({ postId: reel.id, contentType: 'POST', onFeedback: () => removeReel(reel.id) }) },
    notInterested, muteCreator, block: async () => {
      setSheet(null)
      if (guest) { if (reel) gate('block', { kind: 'profile', id: String(reel.author) }); return }
      if (reel && await uiConfirm({ title: reelText('block', lang), message: 'Block this account? You will not see each other’s content.', confirmLabel: reelText('block', lang), danger: true })) blockAuthor(reel.author)
    },
    report: () => { setSheet(null); report() },
    download: () => setSheet('download'),
    remix: () => setSheet('remix'),
    qr: () => setSheet('qr'),
    pip: pipToggle, pipOn, pipAvailable,
    toggleAllow: async (kind) => {
      const rid = reel?.id
      if (!rid) return
      const on = !(reel.permissions?.[kind] === true)
      const res = await creatorPatch({ permissions: { [kind]: on } }, reelText(kind === 'download' ? 'allowDownloads' : 'allowRemix', lang) + ': ' + reelText(on ? 'on' : 'off', lang))
      if (res) patchById(rid, r => ({ ...r, permissions: { ...(r.permissions || {}), [kind]: on } }))
    },
    followState, unfollow: unfollowAuthor,
    clearDisplay: () => { setSheet(null); setClear(true) },
    insights: openInsights,
    /* Edit own reel: the one edit dialog (caption, tags, cover, audience, comments); the video file is never changed. */
    edit: () => { setSheet(null); if (reel) openComposeEdit(reel) },
    setCommentsMode: async (mode) => {
      const rid = reel?.id
      if (!rid) return
      const before = owned[rid]?.commentsMode
      setOwned(o => ({ ...o, [rid]: { ...o[rid], commentsMode: mode } }))
      const res = await creatorPatch({ permissions: { comments: mode } })
      if (res) patchById(rid, r => ({ ...r, permissions: { ...(r.permissions || {}), comments: mode !== 'OFF' } }))
      else setOwned(o => ({ ...o, [rid]: { ...o[rid], commentsMode: before } }))      // the server said no: the choice goes back
    },
    toggleLikeCounts: async () => {
      if (!reel) return
      const hide = reel.countsVisible?.likes !== false
      const res = await creatorPatch({ hideLikeCounts: hide }, hide ? 'Like count hidden' : 'Like count shown')
      if (res) patchById(reel.id, r => ({ ...r, countsVisible: { ...(r.countsVisible || {}), likes: !hide } }))
    },
    togglePin: async () => {
      const rid = reel?.id
      if (!rid) return
      const pinned = !owned[rid]?.pinned
      try { await api.reelsViewer.pinToProfile(rid, pinned); setOwned(o => ({ ...o, [rid]: { ...o[rid], pinned } })); showToast(pinned ? 'Pinned to your profile' : 'Unpinned') }
      catch (e) { showToast(reelErrorText(e, lang, 'Could not change the pin'), 'err') }
    },
    toggleArchive: async () => {
      const rid = reel?.id
      if (!rid) return
      const archived = !owned[rid]?.archived
      try { await api.reelsViewer.archive(rid, archived); setOwned(o => ({ ...o, [rid]: { ...o[rid], archived } })); showToast(archived ? 'Archived — only you can see it' : 'Restored') }
      catch (e) { showToast(reelErrorText(e, lang, 'Could not change archive'), 'err') }
    },
    /* Delete through the one shared flow: confirm (Cancel is focused), the reel leaves every list at once, ONE toast with Undo for
       10 s. The viewer hears `ika:post-deleted` (below) and moves to the neighbour. */
    remove: () => { if (!reel) return; setSheet(null); deletePost(reel) },
  }  /* A visitor's menus carry only what a visitor can use: link, speed, quality, captions, picture-in-picture, details, and the gated
     mute / block / report. Everything else needs an account and is simply not drawn (no dead rows, no extra sign-up prompts). */
  const GUEST_HIDDEN = ['notInterested', 'translate', 'saveToCollection', 'qr', 'download', 'remix', 'whySeeing', 'unfollow', 'addToStory']
  // eslint-disable-next-line react-hooks/refs -- the handlers read refs only when called, never during render
  const sheetActions = guest ? Object.fromEntries(Object.entries(memberActions).filter(([k]) => !GUEST_HIDDEN.includes(k))) : memberActions

  const sheetState = {
    speed, quality, captions, autoScroll,
    hasCaptions: !!(reel?.captionTracks?.length || hlsSubs),
    translated: !!(reel && translated[reel.id]),
    commentsMode: (reel && owned[reel.id]?.commentsMode) || (reel?.permissions?.comments === false ? 'OFF' : 'EVERYONE'),
    pinned: !!(reel && owned[reel.id]?.pinned),
    archived: !!(reel && owned[reel.id]?.archived),
  }

  const reelOff = reelHeld || (isSelf && reel?.ownerStatus && reel.ownerStatus.state !== 'PUBLISHED')
  /* Everything the comments panel draws and calls — state and requests stay here (components/reels/ReelComments.jsx). */
  const commentsCtx = !reel ? null : {
    reel, user, lang, digits, now, timeZone, isSelf, guest,
    cmts, cPinned, cNext, repliesMap, openReplies, replyTo,
    order: cOrder, setOrder: changeCommentOrder,
    editingId, editValue, editBusy, editErr,
    cText, cBusy, cErr, max: COMMENT_MAX, enabled: cEnabled && perms.comments,
    openProfile: (id) => { if (id && !guest) navigate(`/u/${id}`) },   // the public comment read names no username to open
    retrySend: (row) => { setCBusy(true); sendComment(row, row.body) },
    onEditChange: (v) => { setEditErr(null); setEditValue(v) }, clearEditErr: () => setEditErr(null),
    saveEdit, cancelEdit, startEdit, startReply, cancelReply: () => setReplyTo(null),
    delCmt, delReply, likeCmt, toggleReplies, togglePin: togglePinComment, moreComments,
    report: (row, what) => guest ? gate('report', { kind: 'comment', id: String(row.id) }) : openReport({ targetType: 'COMMENT', targetId: row.id, targetLabel: what, subject: row.body }),
    onText: (v) => { setCText(v); if (cErr) setCErr(null) },   // the refusal was about the OLD text
    clearErr: () => setCErr(null), post: postCmt,
  }
  const mediaHandlers = {
    onClick: onTap, onPointerDown: onPressStart, onPointerMove: onPressMove,
    onPointerUp: onPressEnd, onPointerCancel: onPressEnd, onPointerLeave: onPressEnd, onContextMenu: onContext,
  }

  /* LAYOUT. From 600 px the viewer lives INSIDE the app shell: the sidebar / icon rail stays, the stage fills the
     content area (100dvh), the 9:16 video is centred with the rail beside it. Below 600 px it is the phone app: the
     video is edge to edge (it covers the shell's top bar) and the shell's bottom tabs stay, as the Reels tab does on
     mobile. The stage is dark in both themes (styles/nibras/reels.css). */
  return (
    <div className="nb nb-reels fixed inset-x-0 top-0 bottom-[calc(3.75rem+env(safe-area-inset-bottom))] z-[35] flex overflow-hidden sm:static sm:z-auto sm:h-dvh"
      data-pausable data-reel-root data-clear={clear || undefined}>
      {/* After sign-up / login a held comment, share or report reopens on the same reel (?focus=, lib/guest/replay.js). */}
      <FocusOnce ready={!loading && !!reel} handlers={{ comment: () => openComments(), reply: () => openComments(), share: () => share(), report: () => report() }}/>
      <section className="relative min-w-0 flex-1 overflow-hidden" aria-label="Reels">
        <div className="nbr-chrome pointer-events-none absolute inset-x-0 top-0 z-20 flex items-center justify-between gap-2 px-3 pt-[calc(0.5rem+env(safe-area-inset-top))] sm:px-4 sm:pt-3">
          <GlassButton icon="close" label="Close reels" onClick={onClose} className="pointer-events-auto"/>
          <div role="tablist" data-reel-tabs aria-label={reelText('tabsLabel', lang)} className="pointer-events-auto flex min-w-0 items-center gap-1.5">
            {authorId && (
              <span title="Reels from this profile" data-reel-scope
                className="inline-flex h-11 min-w-0 max-w-[8rem] items-center gap-1.5 rounded-pill bg-overlay-foreground px-3.5 text-sm font-semibold text-[color:var(--nbr-stage)] sm:h-9 sm:max-w-[11rem] [&_.ico]:size-3.5 [&_.ico]:flex-none">
                <Icon name="user"/><span className="truncate">{u?.handle ? '@' + u.handle : 'Profile'}</span>
              </span>
            )}
            {[['FOR_YOU', reelText('tabForYou', lang)], ['FOLLOWING', reelText('tabFollowing', lang)]].filter(([key]) => !(guest && key === 'FOLLOWING')).map(([key, label]) => {
              const on = !authorId && tab === key
              const badge = key === 'FOLLOWING' && freshIds.size > 0
              return (
                <button key={key} type="button" role="tab" aria-selected={on} onClick={() => pickTab(key)}
                  aria-label={badge ? reelText('followingNew', lang, { n: freshIds.size }) : undefined}
                  className={cn('inline-flex h-11 flex-none items-center gap-1.5 whitespace-nowrap rounded-pill px-4 text-sm font-semibold outline-none backdrop-blur-md transition-colors focus-visible:ring-2 focus-visible:ring-overlay-foreground focus-visible:ring-offset-2 focus-visible:ring-offset-transparent sm:h-9',
                    on ? 'bg-overlay-foreground text-[color:var(--nbr-stage)]' : 'border border-overlay-foreground/25 bg-scrim text-overlay-foreground hover:bg-overlay-foreground/20')}>
                  {label}
                  {badge && <span aria-hidden="true" className="grid h-[1.125rem] min-w-[1.125rem] place-items-center rounded-full bg-like px-1 text-xs font-bold leading-none tabular-nums text-overlay-foreground">{freshIds.size > 99 ? '99+' : freshIds.size}</span>}
                </button>
              )
            })}
          </div>
          {/* Camera: straight to the reel recorder (Create flow), where the mobile Reels tab has it. */}
          <GlassButton icon="camera" label="Record a reel" onClick={() => { if (guest) gate('create', null); else navigate('/create/reel/record') }} className="pointer-events-auto"/>
        </div>

        {/* Wellbeing (§14.10): a gentle hold, never a lock — autoplay pauses, the viewer decides. */}
        {!loading && holdAutoplay && (
          <div role="status" className="absolute inset-x-3 top-[4.5rem] z-20 mx-auto flex max-w-md flex-wrap items-center gap-2 rounded-card bg-popover p-3 ps-4 text-sm text-popover-foreground shadow-lg">
            <span className="min-w-40 flex-1">
              {wellbeing.takeBreak
                ? `You've been watching for ${wellbeing.continuousMinutes || wellbeing.breakAfterMinutes} minutes. Reels are paused — a short break might feel good.`
                : wellbeing.lateNight
                  ? "It's getting late. Reels are paused — consider winding down."
                  : 'Reels are paused for a moment.'}
            </span>
            <button type="button" onClick={() => setNudgeGone(true)} className="min-h-9 rounded-pill bg-primary px-3.5 text-sm font-semibold text-primary-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-popover">Keep watching</button>
            <button type="button" onClick={onClose} className="min-h-9 rounded-pill bg-muted px-3.5 text-sm font-semibold text-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">Take a break</button>
          </div>
        )}
        {!loading && caughtUp && idx === reels.length - 1 && (
          <div role="status" className="nbr-shadow pointer-events-none absolute inset-x-0 bottom-2 z-10 text-center text-footnote text-overlay-foreground/75 sm:bottom-0.5">You’re all caught up — no more reels for now.</div>
        )}

        {loading ? (
          <div className="nbr-frame">
            <div className="nbr-slot">
              <div className="nbr-card" role="status" aria-label="Loading reels">
                <div className="nbr-bg"/>
                <span className="nbr-sheen" aria-hidden="true"/>
                <div className="nbr-spin" aria-hidden="true"><i/></div>
              </div>
            </div>
          </div>
        ) : !reel ? (
          <div className="absolute inset-0 grid place-items-center p-6">
            <div role="status" className="flex max-w-sm flex-col items-center gap-3 text-center text-overlay-foreground">
              {unavailable ? (
                /* A deep link to a reel that is deleted, hidden, private, blocked, held or suspended (spec §3.3, §11 #29). */
                <>
                  <StateIcon name="eyeoff"/>
                  <p className="text-base font-semibold">{reelText('unavailable', lang)}</p>
                  <StagePill onClick={() => { setUnavailable(false); navigate('/reels', { replace: true }) }}>Watch other reels</StagePill>
                </>
              ) : tab === 'FOLLOWING' && !user?.id ? (
                <>
                  <StateIcon name="user"/>
                  <p className="text-base font-semibold">{reelText('signInForFollowing', lang)}</p>
                  <StagePill onClick={() => navigate('/login')}>{reelText('signIn', lang)}</StagePill>
                </>
              ) : loadError ? (
                <>
                  <StateIcon name="refresh"/>
                  <p className="text-base font-semibold">{reelText('feedLoadFailed', lang)}</p>
                  <StagePill onClick={() => setFeedNonce(n => n + 1)}>{reelText('retry', lang)}</StagePill>
                </>
              ) : (
                <>
                  <StateIcon name="video"/>
                  <p className="text-base font-semibold">{tab === 'FOLLOWING' ? reelText('emptyFollowing', lang) : reelText('emptyLatest', lang)}</p>
                </>
              )}
            </div>
          </div>
        ) : (
          <div className="nbr-stage absolute inset-0" data-scrub={scrubUI || undefined}
            onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd} onTouchCancel={onTouchCancel} onWheel={onWheel}>
            {/* buffers the next clip so advancing is instant (see nextVideoUrl) */}
            {nextVideoUrl && (
              <video key={'pre-' + (nextReel.id || idx + 1)} className="nbr-preload" src={nextVideoUrl}
                preload="auto" muted playsInline aria-hidden="true" tabIndex={-1}/>
            )}
            {/* same idea for a photo reel: fetch the image now, not on arrival */}
            {nextStillUrl && (
              <img key={'pres-' + (nextReel.id || idx + 1)} className="nbr-preload" src={nextStillUrl}
                alt="" aria-hidden="true" tabIndex={-1}/>
            )}
            {/* The track holds every reel as a full-height cell and slides to the active index — it follows the finger
                live, then springs to rest. Only the active cell mounts the real player; its neighbours show their poster. */}
            <div ref={trackRef} className={'nbr-track' + (dragging ? ' is-dragging' : '')} style={{ transform: `translateY(${idx * -100}%)` }}>
              {reels.map((r, i) => (
                <div key={r.id || i} className="nbr-cell" style={{ transform: `translate3d(0,${i * 100}%,0)` }}>
                  {i !== idx ? (Math.abs(i - idx) === 1 ? (
                    <div className="nbr-frame" aria-hidden="true">
                      <div className="nbr-slot">
                        <div className="nbr-card nbr-peek">
                          <div className="nbr-bg" style={r.media?.[0]?.poster ? { backgroundImage: `url(${r.media[0].poster})` } : r.media?.[0]?.bg ? { background: r.media[0].bg } : undefined}/>
                        </div>
                      </div>
                    </div>
                  ) : null) : (
                    <div className="nbr-frame">
                      <div className="nbr-slot">
                        <div className="nbr-card" data-reel-card>
                          {reel._gone ? (
                            <div role="status" className="absolute inset-0 z-[4] grid place-content-center justify-items-center gap-3 p-6 text-center">
                              <StateIcon name="eyeoff"/>
                              <p className="text-base font-semibold">{reel._gone === 'deleted' ? postActionText('post.deletedLive') : reelText('noLonger', lang)}</p>
                            </div>
                          ) : videoUrl && !videoErr ? (
                            <div className="nbr-media" {...mediaHandlers}>
                              {/* Ambient backdrop — the poster, blurred into a glow, fills the letterbox. */}
                              <div className="nbr-ambient" aria-hidden="true" style={m0?.poster ? { backgroundImage: `url(${m0.poster})` } : undefined}/>
                              <PlayableVideo
                                key={reel.id + ':' + retryNonce}
                                videoRef={videoRef}
                                onTimeUpdate={onTime}
                                src={videoUrl}
                                poster={m0?.poster || undefined}
                                className="nbr-video"
                                controls={false}
                                autoPlay
                                loop={!autoScroll}
                                onEnded={() => { if (autoScroll) step(1) }}
                                muted={muted}
                                preload={quality === 'saver' ? 'metadata' : 'auto'}
                                onError={onVideoError}
                                onLoadedData={onFirstFrame}
                                onHls={onHls}
                                captionLang={lang}
                                extraTracks={reel.captionTracks || null}
                                onCanPlay={(e) => { setBuffering(false); readIntrinsics(e.currentTarget) }}
                                onWaiting={() => { stallAt.current = Date.now(); setBuffering(true) }}
                                onPlaying={(e) => { onFirstFrame(e); if (stallAt.current && reel) { const ms = Date.now() - stallAt.current; if (ms > 250) reelTelemetry.stall(reel.id, ms) } stallAt.current = 0; setBuffering(false) }}
                                style={{ borderRadius: 0 }}
                              />
                              {overlay && <ReelOverlay doc={overlay} media={mediaSize} playing={playing && !buffering}/>}
                            </div>
                          ) : stillUrl ? (
                            /* PHOTO REEL — the same stage as a clip: ambient letterbox glow, tap to pause, double-tap to
                               like. The slow drift tells the eye this is a reel and not a stuck video; the StillClock
                               supplies the 30 seconds the seek bar and the sound run against. */
                            <div className="nbr-media" {...mediaHandlers}>
                              <div className="nbr-ambient" aria-hidden="true" style={{ backgroundImage: `url(${stillUrl})` }}/>
                              {stillDead
                                ? <MediaDead src={stillUrl} tone="overlay" className="nbr-still"/>
                                : <img className={'nbr-still' + (playing ? ' is-live' : '')} src={stillUrl}
                                    alt={reel.body ? reel.body.slice(0, 120) : 'Photo reel'} draggable={false}
                                    ref={readIntrinsics} onLoad={e => readIntrinsics(e.currentTarget)}
                                    onError={() => setStillDead(true)}/>}
                              {/* `drift`: the photo pans slowly for 30s, so the layer takes the same animation. */}
                              {overlay && <ReelOverlay doc={overlay} media={mediaSize} playing={playing} drift/>}
                            </div>
                          ) : m0?.withheld ? (
                            /* Media the server has not approved yet (quarantine / review / restricted): the quiet tile,
                               never a URL. The owner additionally gets the status line and the appeal action. */
                            <div className="nbr-media cursor-default">
                              <WithheldMedia assetId={m0.assetId} ratio={m0.width && m0.height ? m0.width / m0.height : 9 / 16}/>
                            </div>
                          ) : (
                            <>
                              <div className="nbr-bg" style={m0?.bg ? { background: m0.bg } : undefined}/>
                              <div className="nbr-center nbr-shadow">{reel.body?.slice(0, 80)}</div>
                            </>
                          )}

                          {/* shade — keeps caption and controls legible over any clip */}
                          {hasFrame && <div className="nbr-scrim" aria-hidden="true"/>}

                          {/* A clip that would not load: a clear Retry, never a frozen frame (spec §6, §11 #20). */}
                          {videoUrl && videoErr && !reel._gone && (
                            <div role="alert" className="absolute inset-0 z-[4] grid place-content-center justify-items-center gap-3 p-6 text-center">
                              <p className="text-base font-semibold">{reelText('couldNotLoad', lang)}</p>
                              <StagePill onClick={retryVideo}><Icon name="refresh"/>{reelText('retry', lang)}</StagePill>
                            </div>
                          )}

                          {/* buffering spinner — appears only after a short delay (CSS), so a quick stall never flashes one */}
                          {videoUrl && !videoErr && buffering && playing && (
                            <div className="nbr-spin is-late" aria-hidden="true"><i/></div>
                          )}

                          {/* double-tap heart burst (reduced motion: no burst — the heart icon itself changes) */}
                          {burst && (
                            <span key={burst.key} className="nbr-burst" style={{ left: burst.x, top: burst.y }} onAnimationEnd={() => setBurst(null)} aria-hidden="true">
                              <Icon name="heart"/>
                            </span>
                          )}

                          {/* paused glyph — non-interactive so it never blocks the rail */}
                          {hasFrame && !playing && !buffering && !flash && !playBlocked && (
                            <div className="pointer-events-none absolute inset-0 z-[3] grid place-items-center" aria-hidden="true">
                              <span className="grid size-[4.5rem] place-items-center rounded-full bg-scrim text-overlay-foreground backdrop-blur-sm [&_.ico]:size-7"><Icon name="play"/></span>
                            </div>
                          )}

                          {/* A visitor whose browser blocked autoplay: the poster stays and this is a real button (E26). */}
                          {guest && playBlocked && hasFrame && (
                            <div className="absolute inset-0 z-[5] grid place-items-center">
                              <button type="button" data-reel-play onClick={(e) => { e.stopPropagation(); playFromBlocked() }} aria-label={guestText('reel.play')}
                                className="grid size-[4.5rem] cursor-pointer place-items-center rounded-full bg-scrim text-overlay-foreground outline-none backdrop-blur-sm focus-visible:ring-2 focus-visible:ring-overlay-foreground [&_.ico]:size-7"><Icon name="play"/></button>
                            </div>
                          )}

                          {/* momentary play/pause flash — instant feedback for space & taps */}
                          {flash && (
                            <div key={flash.key} className="nbr-flash" onAnimationEnd={() => setFlash(null)} aria-hidden="true">
                              <span className="[&_.ico]:size-7"><Icon name={flash.type}/></span>
                            </div>
                          )}

                          {/* Web autoplay is muted until the reader acts (spec §6): a clear unmute button, not a dead end. */}
                          {hasFrame && hasAudio && (needsSound || (muted && !acted)) && !clear && (
                            <button type="button" data-reel-soundcue onClick={(e) => { e.stopPropagation(); toggleMute() }}
                              className="nbr-chrome absolute start-1/2 top-[4.25rem] z-[7] inline-flex min-h-11 -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-pill border border-overlay-foreground/25 bg-scrim px-4 text-sm font-semibold text-overlay-foreground outline-none backdrop-blur-md focus-visible:ring-2 focus-visible:ring-overlay-foreground sm:top-4 rtl:translate-x-1/2 [&_.ico]:size-4">
                              <Icon name="volume"/>{reelText('tapForSound', lang)}
                            </button>
                          )}

                          {/* The viewer's ONE audio control (the mix is the author's, set in the composer). A photo reel
                              with no sound has nothing to silence, so the button is not drawn for it at all. */}
                          {hasAudio && (
                            <GlassButton icon={muted ? 'mute' : 'volume'} label={reelText(muted ? 'unmute' : 'mute', lang)} aria-pressed={muted} onClick={toggleMute} data-reel-mute
                              className="nbr-chrome absolute end-3 top-[4.25rem] z-[6] sm:top-3"/>
                          )}

                          {/* The info block brings its OWN shade (.nbr-metawrap): it is as tall as the block, so an open
                              caption, a status line or a "reposted by" row that lifts the author row out of the card's
                              bottom scrim is still on dark. The wrapper spans the card (it also backs the phone rail)
                              and lets taps through; only the block itself takes them. */}
                          <div className="nbr-metawrap nbr-chrome nbr-fade pointer-events-none absolute inset-x-0 bottom-0 z-[4] flex max-h-[52%] flex-col justify-end pt-12">
                          <div className="nbr-meta pointer-events-auto me-16 min-h-0 overflow-y-auto overscroll-contain px-4 pb-8 pt-1 sm:me-0 sm:px-5" data-reel-meta>
                            <ReelInfo
                              reel={reel} lang={lang} digits={digits} now={now} timeZone={timeZone}
                              isSelf={isSelf} followState={followState} justFollowed={justFollowed != null && String(justFollowed) === String(reel.author)}
                              onFollow={followAuthor} onProfile={goAuthor}
                              onOpenComments={openComments}
                              soundLabel={soundLabel} onSound={soundLabel && soundLabel !== reelText('noSound', lang) ? openSound : undefined}
                              overlaySpoken={overlay && overlaySpoken(overlay) ? 'On the reel: ' + overlaySpoken(overlay) : null}
                              headline={headline}
                              translated={translated[reel.id] || null}
                              onShowOriginal={() => translate()}
                              statusSlot={ownerSlot}
                            />
                          </div>
                          </div>
                          {/* playback timeline — drag to scrub, pinned to the bottom of the reel. Media timelines stay
                              left-to-right in both directions (documented); ←/→ on the keyboard move it by 5 s. */}
                          {hasFrame && (
                            <div className="nbr-seek nbr-chrome" dir="ltr" role="slider" tabIndex={-1} aria-label="Seek"
                              aria-valuemin={0} aria-valuemax={Math.round(duration) || 0} aria-valuenow={Math.round(progress * duration) || 0}
                              aria-valuetext={`${fmtT(progress * duration)} / ${fmtT(duration)}`}
                              onPointerDown={onSeekDown} onPointerMove={onSeekMove} onPointerUp={onSeekUp} onPointerCancel={onSeekUp}>
                              {scrubUI && (
                                <span className="nbr-seek-time" style={{ '--x': `${Math.round(progress * 100)}%` }}>
                                  {fmtT(progress * duration)}<i>/ {fmtT(duration)}</i>
                                </span>
                              )}
                              <div className="nbr-seek-track">
                                <div className="nbr-seek-buf" style={{ width: `${Math.round(buffered * 100)}%` }}/>
                                <div className="nbr-seek-fill" style={{ width: `${Math.round(progress * 100)}%` }}/>
                                <span className="nbr-seek-thumb" style={{ left: `${Math.round(progress * 100)}%` }}/>
                              </div>
                            </div>
                          )}
                        </div>

                        {/* The action rail (spec §5.1): over the video's END edge on phones, BESIDE it from 600 px.
                            Nobody can like, comment on or share what nobody can see yet (it stays in place, inert). */}
                        <ReelRail reel={reel} isSelf={isSelf} perms={perms} lang={lang} digits={digits}
                          commentsOpen={cmtOpen} disabled={reelOff}
                          className="absolute bottom-8 end-1.5 z-[5] sm:bottom-6 sm:end-auto sm:start-[calc(100%+var(--nbr-gap))]"
                          onLike={() => like()} onFire={fire}
                          onComments={() => (cmtOpen ? setCmtOpen(false) : openComments())}
                          onCommentsOff={() => showToast(reelText('commentsOff', lang))}
                          onSaveClick={onSaveClick} onSaveDown={onSaveDown} onSaveUp={onSaveUp}
                          onSaveMenu={(e) => { e.preventDefault(); onSaveUp(); saveToCollection() }}
                          onShare={share} onRepost={toggleRepost} onMore={() => setSheet('more')}/>

                        {/* Previous / next, on the START side of the video from 600 px (phones swipe). */}
                        <div className="nbr-chrome absolute end-[calc(100%+var(--nbr-gap))] top-1/2 z-[5] hidden -translate-y-1/2 flex-col gap-3 sm:flex" data-reel-nav>
                          <GlassButton icon="chevup" label="Previous reel" aria-keyshortcuts="ArrowUp K" onClick={() => step(-1)} disabled={idx === 0}/>
                          <GlassButton icon="chevdown" label="Next reel" aria-keyshortcuts="ArrowDown J" onClick={() => step(1)} disabled={idx === reels.length - 1}/>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Comments: a panel beside the video from 900 px, a bottom drawer below (components/reels/ReelComments.jsx). */}
      {cmtOpen && reel && <ReelComments c={commentsCtx} onClose={() => setCmtOpen(false)}/>}

      {/* Sheets (spec §5.7, §6, §7.2, §8) — the video keeps playing behind them. */}
      {reel && sheet === 'more' && (
        <ReelMoreMenu reel={reel} isSelf={isSelf} lang={lang} a={sheetActions} s={sheetState} perms={perms} onClose={() => setSheet(null)}/>
      )}
      {reel && sheet === 'quick' && (
        <ReelQuickMenu reel={reel} isSelf={isSelf} lang={lang} a={sheetActions} s={sheetState} onClose={() => setSheet(null)}/>
      )}
      {reel && sheet === 'share' && (
        <ReelShareSheet reel={reel} lang={lang} perms={perms} isSelf={isSelf} onClose={() => setSheet(null)}
          onShared={(c) => { reelTelemetry.interaction(reel.id, 'share'); patchById(reel.id, r => ({ ...r, shares: c })) }}
          onRepost={toggleRepost} onMoreOptions={moreShareOptions}
          onQr={() => setSheet('qr')} onStory={addToStory}
          onNotInterested={() => notInterested('REEL')} onReport={report}/>
      )}
      {isSelf && <input ref={coverInput} type="file" accept="image/*" hidden onChange={onCoverPicked} tabIndex={-1} aria-hidden="true"/>}
      {reel && sheet === 'details' && (
        <ReelDetails reel={reel} lang={lang} digits={digits} timeZone={timeZone} onClose={() => setSheet(null)}
          onTag={openTag} onSound={soundLabel && soundLabel !== reelText('noSound', lang) ? openSound : undefined}
          soundLabel={soundLabel || reelText('noSound', lang)}/>
      )}
      {reel && sheet === 'insights' && (
        <ReelInsights reel={reel} lang={lang} digits={digits} data={insights} onClose={() => setSheet(null)}/>
      )}
      {reel && sheet === 'qr' && <ReelQrSheet reel={reel} lang={lang} onClose={() => setSheet(null)}/>}
      {reel && sheet === 'collection' && (
        <ReelCollectionSheet reel={reel} lang={lang} onClose={() => setSheet(null)}
          onSaved={(name, saves) => {
            const rid = reel.id
            if (!reel.saved) reelTelemetry.interaction(rid, 'save')
            patchById(rid, r => ({ ...r, saved: true, savedCollection: name, saves: typeof saves === 'number' ? saves : (r.saved ? r.saves : (r.saves || 0) + 1) }))
          }}
          onUnsave={() => { if (reel.saved) save() }}/>
      )}
      {reel && sheet === 'download' && perms.download && <ReelDownloadSheet reel={reel} lang={lang} onClose={() => setSheet(null)}/>}
      {reel && sheet === 'remix' && perms.remix && (
        <ReelRemixSheet reel={reel} lang={lang} onClose={() => setSheet(null)} onReady={() => { /* the toast says it; the remix lives on the reader's profile */ }}/>
      )}
    </div>
  )
}

function StateIcon({ name }) {
  return <span className="grid size-14 place-items-center rounded-full bg-overlay-foreground/15 text-overlay-foreground [&_.ico]:size-6"><Icon name={name}/></span>
}
