/* =========================================================
   storyPlayback — the rules of playing a story queue (pure, no DOM, no React)
   ---------------------------------------------------------
   Everything a story viewer DECIDES lives here so it can be tested without a
   browser and shared in spirit with the mobile viewer: how long a frame lasts,
   where a tap lands, what a swipe means, what "next" and "previous" do across
   authors, when the whole thing is FINISHED, how progress is clocked while the
   frame is held / buffering / under a sheet, and when a "seen" is worth sending.

   The model is the one Instagram, Facebook and TikTok Stories converged on:

     · a QUEUE of authors, unseen first; each author has 1..n frames in time order;
     · the viewer starts at the first UNSEEN frame of the author you opened;
     · tap the far side = next frame, tap the near side = previous frame
       (the zones MIRROR in right-to-left);
     · press-and-hold pauses; release resumes from the same instant;
     · swipe sideways = next / previous AUTHOR, swipe down = close, swipe up =
       reply (or the viewers list on your own story);
     · each frame auto-advances when it ends; after an author's last frame the
       next author with unseen frames starts by itself; after the LAST author the
       viewer finishes (closes) and the tray rings update.
   ========================================================= */

/* ---- tunables (one place) ------------------------------------------------ */
export const IMAGE_MS = 5000          // a photo frame
export const TEXT_MS = 5000           // a text-only frame
export const POLL_MS = 10000          // a frame with a poll sticker: time to read and vote
export const VIDEO_MIN_MS = 1000
export const VIDEO_MAX_MS = 60000     // a story clip is capped at 60 s
export const VIDEO_DEFAULT_MS = 15000 // until the clip's real duration is known
export const HOLD_MS = 180            // press longer than this = hold-to-pause, not a tap
export const TAP_SLOP_PX = 10         // a press that moves more than this is not a tap
export const SWIPE_MIN_PX = 56        // horizontal swipe distance for author navigation
export const SWIPE_CLOSE_PX = 90      // downward swipe distance that closes
export const SWIPE_UP_PX = 70         // upward swipe distance that asks for the reply / viewers
export const PREV_ZONE = 0.3          // the near 30 % of the stage goes back; the rest goes forward
export const RESTART_WITHIN_MS = 1200 // "previous" within this of a frame's start leaves it; later restarts it
export const SEEN_MIN_PLAY_MS = 1000  // a frame counts as seen after this much play (or once advanced past)
export const SEEN_FLUSH_MS = 1500     // seen ids are sent in one batch per this window

export const QUICK_REACTIONS = ['❤️', '😂', '😮', '😢', '👏', '🔥']

/* ---- durations ----------------------------------------------------------- */
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v))

/** How long a frame plays. `item` is `{ type, durationMs?, poll? }`. */
export function itemDurationMs(item) {
  const type = String(item?.type || '').toUpperCase()
  if (type === 'VIDEO') {
    const d = num(item?.durationMs)
    if (d > 0) return Math.min(VIDEO_MAX_MS, Math.max(VIDEO_MIN_MS, Math.round(d)))
    return VIDEO_DEFAULT_MS
  }
  if (item?.poll) return POLL_MS
  if (type === 'TEXT' || (!item?.hasMedia && !item?.mediaUrl && item?.text)) return TEXT_MS
  return IMAGE_MS
}

/* ---- input resolution (taps and swipes) ---------------------------------- */
export const isRtl = (dir) => String(dir || '').toLowerCase() === 'rtl'

/**
 * Which way does a tap at `x` go? The "back" zone is the near edge: the left 30 % in LTR, the right 30 % in RTL.
 * @returns {'prev'|'next'}
 */
export function resolveTap(x, left, width, dir = 'ltr') {
  if (!(width > 0)) return 'next'
  const f = Math.min(1, Math.max(0, (x - left) / width))
  const inBack = isRtl(dir) ? f >= 1 - PREV_ZONE : f <= PREV_ZONE
  return inBack ? 'prev' : 'next'
}

/**
 * What does a finished drag mean?
 * dx/dy are the pointer travel in px (right and down are positive), dt in ms.
 * Forward (next author) is a swipe TOWARD the start edge: left in LTR, right in RTL.
 * @returns {'nextAuthor'|'prevAuthor'|'close'|'up'|null}
 */
export function resolveSwipe({ dx = 0, dy = 0, dt = 0 } = {}, dir = 'ltr') {
  const ax = Math.abs(dx), ay = Math.abs(dy)
  const quick = dt > 0 && dt < 260                       // a flick needs less distance
  const minX = quick ? SWIPE_MIN_PX * 0.6 : SWIPE_MIN_PX
  if (ax >= minX && ax > ay * 1.25) {
    const forward = isRtl(dir) ? dx > 0 : dx < 0
    return forward ? 'nextAuthor' : 'prevAuthor'
  }
  if (ay > ax * 1.25) {
    if (dy >= (quick ? SWIPE_CLOSE_PX * 0.7 : SWIPE_CLOSE_PX)) return 'close'
    if (-dy >= (quick ? SWIPE_UP_PX * 0.7 : SWIPE_UP_PX)) return 'up'
  }
  return null
}

/**
 * Classify a pointer press once it ends.
 * @returns {'hold'|'tap'|'swipe'|'none'} — 'hold' means it was already paused by the long press and just resumes.
 */
export function classifyPress({ downMs = 0, dx = 0, dy = 0 } = {}) {
  const moved = Math.hypot(dx, dy)
  if (moved > TAP_SLOP_PX) return 'swipe'
  if (downMs >= HOLD_MS) return 'hold'
  return 'tap'
}

/* ---- navigation across the queue ----------------------------------------- */
/**
 * State is `{ a, i }`: author index into the queue, item index inside that author.
 * `ctx` supplies what the pure code cannot know:
 *   counts[a]   number of frames author a has, or undefined when not loaded yet
 *   seen(a, i)  has frame i of author a been seen (to skip fully-seen authors on auto-advance)
 */
export const startIndex = (frames, isSeen) => {
  const list = frames || []
  for (let i = 0; i < list.length; i++) if (!isSeen(list[i])) return i
  return 0                      // everything seen → replay from the first frame
}

/** Where to start an author. `-1` is "not loaded yet — resolve to the first unseen frame when it arrives". */
export const PENDING_START = -1
function startOf(ctx, a) {
  if (typeof ctx?.startAt !== 'function') return 0
  const i = ctx.startAt(a)
  return Number.isInteger(i) && i >= PENDING_START ? i : 0
}

const framesOf = (ctx, a) => {
  const n = ctx?.counts?.[a]
  return typeof n === 'number' && n >= 0 ? n : null
}

/** Is author `a` fully seen? Unknown counts are treated as NOT fully seen (play them, never skip blind). */
function authorFullySeen(ctx, a) {
  const n = framesOf(ctx, a)
  if (n == null || n === 0) return n === 0
  if (typeof ctx.seen !== 'function') return false
  for (let i = 0; i < n; i++) if (!ctx.seen(a, i)) return false
  return true
}

/**
 * The next frame, automatically (a frame ended) or by a tap.
 * Auto-advance SKIPS authors whose frames are all seen (so "next author with unseen stories"), a manual tap does not.
 * @returns {{state:{a:number,i:number}}|{done:true}}
 */
export function advance(state, ctx, { auto = true } = {}) {
  const total = ctx?.total ?? (ctx?.counts?.length || 0)
  const n = framesOf(ctx, state.a)
  if (n != null && state.i + 1 < n) return { state: { a: state.a, i: state.i + 1 } }
  for (let a = state.a + 1; a < total; a++) {
    if (auto && authorFullySeen(ctx, a)) continue
    return { state: { a, i: startOf(ctx, a) } }
  }
  return { done: true }
}

/**
 * The previous frame by a tap. At the first frame it restarts the frame if it has played for a while, otherwise it goes
 * to the previous AUTHOR's first frame; with nothing before it, it restarts.
 * @returns {{state}|{restart:true}}
 */
export function retreat(state, ctx, elapsedMs = 0) {
  if (state.i > 0) return elapsedMs > RESTART_WITHIN_MS ? { restart: true } : { state: { a: state.a, i: state.i - 1 } }
  if (elapsedMs > RESTART_WITHIN_MS) return { restart: true }
  if (state.a > 0) return { state: { a: state.a - 1, i: 0 } }
  return { restart: true }
}

/**
 * Jump to the next / previous AUTHOR (swipe, arrow keys, the peek cards).
 * Forward goes to that author's first UNSEEN frame, back goes to the first frame.
 * @returns {{state}|{done:true}|{stay:true}}
 */
export function jumpAuthor(state, delta, ctx) {
  const total = ctx?.total ?? (ctx?.counts?.length || 0)
  const a = state.a + delta
  if (a < 0) return { stay: true }
  if (a >= total) return { done: true }
  return { state: { a, i: delta > 0 ? startOf(ctx, a) : 0 } }
}

/* ---- progress segments --------------------------------------------------- */
/** Fill fraction (0..1) of every segment: done before the current, the live fraction on it, empty after. */
export function segmentFills(count, index, currentFraction = 0) {
  const out = []
  const cur = Math.min(1, Math.max(0, Number.isFinite(currentFraction) ? currentFraction : 0))
  for (let k = 0; k < count; k++) out.push(k < index ? 1 : k === index ? cur : 0)
  return out
}

/* ---- the playback clock --------------------------------------------------
   Time only accrues while the frame is genuinely PLAYING: not held, not buffering, not under a sheet, not in a hidden
   tab. The caller feeds `setRunning(bool, now)`; `now` is injectable so the clock is testable without timers. */
export class PlaybackClock {
  constructor(durationMs = IMAGE_MS) {
    this.durationMs = durationMs
    this.banked = 0
    this.since = null
  }

  get running() { return this.since != null }

  setDuration(ms) { if (ms > 0) this.durationMs = ms }

  elapsed(now) { return this.banked + (this.since != null ? Math.max(0, now - this.since) : 0) }

  fraction(now) { return this.durationMs > 0 ? Math.min(1, this.elapsed(now) / this.durationMs) : 0 }

  remaining(now) { return Math.max(0, this.durationMs - this.elapsed(now)) }

  finished(now) { return this.elapsed(now) >= this.durationMs }

  setRunning(on, now) {
    if (on && this.since == null) this.since = now
    else if (!on && this.since != null) { this.banked += Math.max(0, now - this.since); this.since = null }
  }

  /** Seek to an absolute position (a video's own currentTime drives the bar). */
  seek(ms, now) { this.banked = Math.max(0, ms); if (this.since != null) this.since = now }

  restart(now) { this.banked = 0; if (this.since != null) this.since = now }
}

/** Can the clock run right now? One predicate so every surface agrees. */
export const shouldRun = ({ held = false, buffering = false, hostPaused = false, hidden = false, replying = false, errored = false, loading = false } = {}) =>
  !(held || buffering || hostPaused || hidden || replying || errored || loading)

/* ---- seen batching -------------------------------------------------------
   A frame is "seen" once it has played ≥ SEEN_MIN_PLAY_MS or the viewer moved past it. Ids are collected and sent as ONE
   request per flush window (never one request per frame); a failed send is retried once with the next batch. */
export function createSeenBatcher({ send, flushMs = SEEN_FLUSH_MS, maxBatch = 25, setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  const sent = new Set()
  let pending = new Set()
  let timer = null
  let retried = new Set()

  const flush = async () => {
    if (timer != null) { clearTimer(timer); timer = null }
    if (!pending.size) return
    const batch = [...pending].slice(0, maxBatch)
    for (const id of batch) pending.delete(id)
    try {
      await send(batch)
      for (const id of batch) sent.add(id)
    } catch {
      for (const id of batch) {
        if (retried.has(id)) continue          // one retry, then drop — a seen mark is never worth a loop
        retried.add(id); pending.add(id)
      }
    }
    if (pending.size) timer = setTimer(flush, flushMs)
  }

  return {
    /** Queue a story id; ignored if already sent or queued. */
    add(id) {
      if (id == null) return
      const key = String(id)
      if (sent.has(key) || pending.has(key)) return
      pending.add(key)
      if (timer == null) timer = setTimer(flush, flushMs)
    },
    flush,
    get pendingCount() { return pending.size },
    get sentCount() { return sent.size },
    has: (id) => sent.has(String(id)) || pending.has(String(id)),
  }
}

/** Should the seen mark be queued for a frame that has played `playedMs` (or that the viewer just advanced past)? */
export const worthMarkingSeen = (playedMs, advancedPast = false) => advancedPast || playedMs >= SEEN_MIN_PLAY_MS

/* ---- the queue ------------------------------------------------------------ */
/**
 * Order the authors for playback and find where to start.
 * `rows` are tray rows `{ authorId, author, at, count, unseen }` already in display order (unseen first).
 * Mine (when present) leads, like the rail. Returns `{ queue, start }`.
 */
export function buildQueue({ me, hasMine = false, rows = [], startAuthorId }) {
  const queue = []
  if (hasMine && me?.id != null) queue.push({ authorId: me.id, author: me, mine: true, count: 0, unseen: false })
  for (const r of rows || []) {
    if (r?.authorId == null) continue
    if (hasMine && String(r.authorId) === String(me?.id)) continue
    queue.push({ authorId: r.authorId, author: r.author, mine: false, count: r.count || 0, unseen: !!r.unseen, at: r.at })
  }
  let start = queue.findIndex(q => String(q.authorId) === String(startAuthorId))
  if (start < 0) {
    // opened an author who is not in the tray (a profile ring, a deep link): play just them
    queue.length = 0
    queue.push({ authorId: startAuthorId, author: null, mine: String(startAuthorId) === String(me?.id), count: 0, unseen: false })
    start = 0
  }
  return { queue, start }
}

/** When opened from a profile / deep link the viewer plays ONE author and then closes. */
export const singleAuthorQueue = (authorId, author, me) => ({
  queue: [{ authorId, author: author || null, mine: String(authorId) === String(me?.id), count: 0, unseen: false }],
  start: 0,
})

/* ---- the live-delete case ------------------------------------------------- */
/** A frame disappeared under the viewer (deleted / expired / moderated). Returns the corrected `{a, i}` or `{done}`. */
export function afterRemoval(state, ctx, removedIndex) {
  const n = framesOf(ctx, state.a)
  if (n == null) return { state }
  const left = n - 1                                  // counts BEFORE the removal
  if (left > 0) {
    if (removedIndex < state.i) return { state: { a: state.a, i: state.i - 1 } }
    return { state: { a: state.a, i: Math.min(state.i, left - 1) } }
  }
  // the author has no frames left → move on
  const next = advance({ a: state.a, i: 0 }, { ...ctx, counts: ctx.counts.map((c, k) => (k === state.a ? 0 : c)) }, { auto: false })
  return next
}
