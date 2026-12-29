/* =========================================================
   What a visitor keeps on this device (docs/guest/BRIEF.md 4.4, 4.5, 4.6, 5.5). Nothing here is ever sent to the server except
   the guest id, which rides on public API requests as X-Guest-Id so the server can count requests per device:

     ika_guest_id      localStorage  16 random bytes, base64url (generateGuestId). Not derived from the device, the network or an account.
     ika_guest_intent  sessionStorage  the action the visitor tried, until sign-up or log-in finishes (30 minutes, parseIntent on the way out)
     ika_guest_nudge   localStorage  the soft-nudge counters (NudgeState), reset every local day by the rules
     ika_guest_watch   localStorage  what the visitor watched: tags + watched/duration time, newest 200, for "Use what I watched"
     ika_guest_seen    localStorage  the last day the visitor was active (for the 14-day cleanup)

   Every function takes its storage from a `createGuestStore({ local, session, now, random })` so tests run without a browser.
   The default store reads the globals lazily. Nothing here logs.
   ========================================================= */
import {
  generateGuestId, isValidGuestId, buildIntent, parseIntent, sanitizeReturnTo, INTENT_TTL_MS, onReelViewed, onNudgeDismissed, countsAsView, NUDGE_START, SIGNALS, topicsFromWatch,
} from './guest.js'

export const GUEST_KEYS = {
  id: 'ika_guest_id',
  intent: 'ika_guest_intent',
  back: 'ika_guest_return',
  nudge: 'ika_guest_nudge',
  watch: 'ika_guest_watch',
  seen: 'ika_guest_seen',
}
export const CLEANUP_AFTER_MS = 14 * 24 * 60 * 60 * 1000

const globalOf = (name) => { try { return typeof globalThis[name] !== 'undefined' ? globalThis[name] : null } catch { return null } }   // private mode can throw on access
const browserRandom16 = () => { const b = new Uint8Array(16); globalThis.crypto.getRandomValues(b); return b }

/** Local calendar day "YYYY-MM-DD" (the nudge counters reset at local midnight). */
export function localDay(ms) {
  const d = new Date(ms)
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

export function createGuestStore({ local, session, now = () => Date.now(), random = browserRandom16 } = {}) {
  const ls = () => local ?? globalOf('localStorage')
  const ss = () => session ?? globalOf('sessionStorage')
  const get = (area, key) => { try { return area?.getItem(key) ?? null } catch { return null } }
  const set = (area, key, value) => { try { area?.setItem(key, value) } catch { /* storage full or blocked: the feature degrades, nothing breaks */ } }
  const del = (area, key) => { try { area?.removeItem(key) } catch { /* ignore */ } }
  const readJson = (area, key) => { const raw = get(area, key); if (raw === null) return null; try { return JSON.parse(raw) } catch { return null } }

  /* ---- the guest id ---- */
  let memoryId = null     // when storage is blocked the id lives for this page only
  function guestId() {
    const saved = get(ls(), GUEST_KEYS.id)
    if (isValidGuestId(saved)) return saved
    if (isValidGuestId(memoryId)) return memoryId
    const made = generateGuestId(random())
    if (!made.ok) return null
    memoryId = made.value
    set(ls(), GUEST_KEYS.id, made.value)
    return made.value
  }
  /** The id if one already exists; never creates one (used where merely asking must not leave a mark). */
  const peekGuestId = () => { const s = get(ls(), GUEST_KEYS.id); return isValidGuestId(s) ? s : (isValidGuestId(memoryId) ? memoryId : null) }

  /* ---- the intent: what they tried, finished after sign-up (brief 4.4 "Remembering") ---- */
  let pending = null      // in memory from the moment the gate opens; written to sessionStorage only when the person taps Create account / Log in
  /** Build the intent for a gate that just opened. → the Result of buildIntent; the value is kept in memory. */
  function holdIntent(action, target, returnTo) {
    const r = buildIntent(action, target, returnTo, now())
    pending = r.ok ? r.value : null
    return r
  }
  /** The person chose Create account / Log in: write the held intent where it survives the code wait. → true when something was written. */
  function persistIntent() {
    if (!pending) return false
    set(ss(), GUEST_KEYS.intent, JSON.stringify(pending))
    return true
  }
  /** "Not now", Esc, tap outside: forget it everywhere. */
  function clearIntent() { pending = null; del(ss(), GUEST_KEYS.intent); del(ss(), GUEST_KEYS.back) }
  /** Read the stored intent back as hostile input (parseIntent). Missing, expired or invalid → null (and the stored copy is dropped). */
  function readIntent() {
    const raw = readJson(ss(), GUEST_KEYS.intent)
    if (raw === null) return null
    const r = parseIntent(raw, now())
    if (!r.ok) { del(ss(), GUEST_KEYS.intent); return null }
    return r.value
  }
  /** Read once and forget (replay happens once). */
  function takeIntent() { const i = readIntent(); pending = null; del(ss(), GUEST_KEYS.intent); return i }

  /* ---- a bare return path (an account-only address opened by a visitor: the small gate page, no action to replay) ---- */
  /** Remember where a visitor was going. Only a path the rules accept (parseRoute) is kept; it lasts as long as an intent. */
  function saveReturn(path) {
    const clean = sanitizeReturnTo(path)
    set(ss(), GUEST_KEYS.back, JSON.stringify({ v: 1, returnTo: clean, createdAt: now() }))
    return clean
  }
  /** Read once and forget. Hostile input: it must still be exactly what sanitizeReturnTo makes of it, and not older than 30 minutes. */
  function takeReturn() {
    const raw = readJson(ss(), GUEST_KEYS.back)
    del(ss(), GUEST_KEYS.back)
    if (!raw || typeof raw !== 'object' || raw.v !== 1 || typeof raw.returnTo !== 'string' || !Number.isSafeInteger(raw.createdAt)) return null
    const age = now() - raw.createdAt
    if (age > INTENT_TTL_MS || age < -60_000) return null
    return sanitizeReturnTo(raw.returnTo) === raw.returnTo ? raw.returnTo : null
  }

  /* ---- the soft nudge ---- */
  const readNudge = () => {
    const s = readJson(ls(), GUEST_KEYS.nudge)
    if (!s || typeof s !== 'object') return NUDGE_START
    const num = (n) => (Number.isSafeInteger(n) && n >= 0 ? n : 0)
    return {
      day: typeof s.day === 'string' ? s.day.slice(0, 10) : '', viewedToday: num(s.viewedToday), sinceNudge: num(s.sinceNudge),
      lastNudgeAt: Number.isSafeInteger(s.lastNudgeAt) ? s.lastNudgeAt : null, dismissals: num(s.dismissals),
    }
  }
  const writeNudge = (s) => { set(ls(), GUEST_KEYS.nudge, JSON.stringify(s)); touch() }
  /** One reel was on screen for `visibleMs`. Only 1,500 ms or more counts. → 'soft' when the nudge should show now, else 'none'. */
  function countReelView(visibleMs) {
    if (!countsAsView(visibleMs)) return 'none'
    const t = now()
    const r = onReelViewed(readNudge(), localDay(t), t)
    writeNudge(r.state)
    return r.show === 'soft' ? 'soft' : 'none'     // there is no hard wall (decision D2): a 'hard' answer is never acted on
  }
  const nudgeDismissed = () => writeNudge(onNudgeDismissed(readNudge()))
  const nudgeState = readNudge

  /* ---- what was watched (device only; feeds topicsFromWatch after sign-up) ---- */
  const readWatch = () => {
    const list = readJson(ls(), GUEST_KEYS.watch)
    return Array.isArray(list) ? list.filter(e => e && typeof e === 'object' && Array.isArray(e.tags)) : []
  }
  /** Remember one watched reel: its tags and how long it played. Fewer than 2 tags is still kept; the rules decide what counts. */
  function recordWatch(tags, watchedMs, durationMs) {
    const clean = (Array.isArray(tags) ? tags : []).filter(t => typeof t === 'string').slice(0, SIGNALS.maxTagsPerEvent)
    if (!clean.length || !(durationMs > 0) || !Number.isFinite(watchedMs) || watchedMs < 0) return
    const list = readWatch().slice(-(SIGNALS.maxEvents - 1))
    list.push({ tags: clean, watchedMs: Math.round(watchedMs), durationMs: Math.round(durationMs), at: now() })
    set(ls(), GUEST_KEYS.watch, JSON.stringify(list))
    touch()
  }
  /** Up to 8 topics from what was watched (topicsFromWatch). Computed here on the device; the person decides whether to send it. */
  const topics = () => topicsFromWatch(readWatch())
  const clearWatch = () => del(ls(), GUEST_KEYS.watch)

  /* ---- housekeeping ---- */
  function touch() { set(ls(), GUEST_KEYS.seen, String(now())) }
  /** 14-day rule: watch events older than 14 days go; a visitor silent for 14 days loses everything kept here. Call once per start. */
  function cleanup() {
    const t = now()
    const last = Number(get(ls(), GUEST_KEYS.seen))
    if (Number.isFinite(last) && last > 0 && t - last > CLEANUP_AFTER_MS) { forgetAll(); return }
    const fresh = readWatch().filter(e => Number.isFinite(e.at) && t - e.at <= CLEANUP_AFTER_MS)
    if (fresh.length) set(ls(), GUEST_KEYS.watch, JSON.stringify(fresh)); else clearWatch()
  }
  /** After the interests step (and when an account exists): the watch events and nudge counters are deleted. */
  function endGuestSession() { clearWatch(); del(ls(), GUEST_KEYS.nudge); del(ls(), GUEST_KEYS.seen); del(ls(), GUEST_KEYS.id); memoryId = null; clearIntent() }
  function forgetAll() { endGuestSession() }

  return { guestId, peekGuestId, holdIntent, persistIntent, clearIntent, readIntent, takeIntent, saveReturn, takeReturn, countReelView, nudgeDismissed, nudgeState, recordWatch, topics, readWatch, clearWatch, cleanup, endGuestSession, forgetAll, touch, heldIntent: () => pending }
}

/** The one store the app uses. */
export const guestStore = createGuestStore()
