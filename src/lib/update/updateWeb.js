/* =========================================================
   The web update prompt: one small controller (docs/update/BRIEF.md 4.7, 4.8, 5.2, 5.3, E22, E23).
   The RULES are the generated, tested ones (update.js: parseWebVersion, decideWebUpdate, afterWebLater, shouldPollWeb,
   chunkErrorAction). This file only does the doing: fetch, remember, ask "busy?", tell the screen what to show.

     none   nothing on screen
     soft   a persistent toast: "A new version of Nibras is ready"  [Refresh] [Later]
     force  a dialog nobody can close: one button, Refresh (below minBuild, or a chunk that failed twice)

   Everything outside the rules is injected (fetch, clock, storage, timers, visibility, busy, drafts, reload), so the
   whole thing runs under node --test with a fake clock. Rules it keeps:
     · it fetches /version.json only when shouldPollWeb says so: visible tab, at least 5 minutes since the last fetch;
       `cache: 'no-store'`, no cookies, no custom headers, a timeout (4 s), and a failed fetch is silent: the last good
       answer stays;
     · a hidden tab or a busy person never gets a prompt put over them (decision.defer): it waits and shows afterwards;
     · a forced person who stays busy waits at most 5 minutes (BRIEF 4.8), a hidden tab waits for the tab to be seen;
     · a development build (devBuild) never prompts; a build that does not know its own number never prompts either;
     · no telemetry of any kind: nothing here sends the version, the decision or a click anywhere.
   ========================================================= */
import { parseWebVersion, decideWebUpdate, afterWebLater, shouldPollWeb, chunkErrorAction, WEB_POLL_MIN_MS } from './update.js'
import { readWebState, writeWebState, readChunkReload, writeChunkReload, localStore, sessionStore } from './webStore.js'

export const FETCH_TIMEOUT_MS = 4000
/** A forced person who is busy waits at most this long, then sees the dialog anyway (BRIEF 4.8). */
export const FORCE_BUSY_MAX_MS = 5 * 60_000
/** Two chunk events inside one page life and this window are ONE failure (the event and the error boundary both report it). */
export const CHUNK_DEDUPE_MS = 3000

const NONE = Object.freeze({ mode: 'none', reason: null, target: null })

export function createWebUpdater({
  current,                                    // the running build number (from __APP_BUILD_NUMBER__), or null when unknown
  devBuild = false,
  url = '/version.json',
  fetchFn = (...a) => globalThis.fetch(...a),
  now = () => Date.now(),
  local = localStore(),
  session = sessionStore(),
  isVisible = () => (typeof document === 'undefined' ? true : document.visibilityState !== 'hidden'),
  isBusy = () => false,
  saveDrafts = async () => {},
  reload = () => globalThis.location.reload(),
  timers = { setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: (t) => clearTimeout(t) },
  events = { on: () => () => {} },            // events.on(name, fn) → off; names: 'visibility'
  timeoutMs = FETCH_TIMEOUT_MS,
} = {}) {
  const promptsOff = devBuild || !Number.isSafeInteger(current) || current < 0
  let latest = null                           // last GOOD version.json answer
  let lastPolledAt = null
  let inflight = null
  let forceWaitSince = null
  let chunkPrompt = false
  let lastChunkAt = null
  let refreshing = false
  let mem = null                              // "Later" kept in memory too: a storage that refuses the write still hides the toast
  let snapshot = NONE
  let timer = null
  let started = false
  let offs = []
  const listeners = new Set()

  const set = (next) => {
    if (next.mode === snapshot.mode && next.reason === snapshot.reason && next.target === snapshot.target) return
    snapshot = next
    for (const fn of [...listeners]) { try { fn(snapshot) } catch { /* a bad listener must not stop the others */ } }
  }

  /** Work out what to show right now, from what is known. Safe to call at any time; never throws. */
  function evaluate() {
    try {
      if (devBuild) return set(NONE)
      if (chunkPrompt) return set({ mode: 'force', reason: 'chunk', target: null })
      if (promptsOff || !latest) return set(NONE)
      const t = now()
      const stored = readWebState(local)
      const state = mem && mem.snoozeUntil > stored.snoozeUntil ? mem : stored
      const d = decideWebUpdate(current, latest, state, { now: t, busy: !!isBusy(), hidden: !isVisible() })
      if (d.level === 'none') { forceWaitSince = null; return set(NONE) }
      if (d.level === 'force') {
        if (snapshot.mode === 'force') return                       // already showing: stays until the page reloads
        if (!d.defer) { forceWaitSince = null; return set({ mode: 'force', reason: d.reason, target: d.target }) }
        // deferred: a hidden tab waits to be seen; a busy visible person waits at most 5 minutes
        if (isVisible()) {
          forceWaitSince ??= t
          if (t - forceWaitSince >= FORCE_BUSY_MAX_MS) { forceWaitSince = null; return set({ mode: 'force', reason: d.reason, target: d.target }) }
        } else forceWaitSince = null
        return undefined
      }
      // soft
      forceWaitSince = null
      if (d.defer) return                                           // not shown over a busy or hidden tab; an open toast stays
      if (snapshot.mode === 'force') return
      return set({ mode: 'soft', reason: d.reason, target: d.target })
    } catch { /* the prompt must never break the page */ }
    return undefined
  }

  async function fetchLatest() {
    const ctrl = typeof AbortController === 'undefined' ? null : new AbortController()
    let t
    try {
      const timeout = new Promise((_, reject) => { t = timers.setTimeout(() => { try { ctrl?.abort() } catch { /* ignore */ } reject(new Error('timeout')) }, timeoutMs) })
      const res = await Promise.race([
        fetchFn(url, { cache: 'no-store', credentials: 'omit', headers: { Accept: 'application/json' }, signal: ctrl?.signal }),
        timeout,
      ])
      if (!res?.ok) return
      const parsed = parseWebVersion(await Promise.race([res.json(), timeout]))
      if (parsed.ok) latest = parsed.value
    } catch { /* offline, slow, not JSON: keep the last good answer */ } finally { timers.clearTimeout(t) }
  }

  /** One poll attempt. Resolves true when a request was made. */
  function poll() {
    if (promptsOff || inflight) return inflight ?? Promise.resolve(false)
    const t = now()
    if (!shouldPollWeb(lastPolledAt, t, isVisible())) { evaluate(); return Promise.resolve(false) }
    lastPolledAt = t
    inflight = fetchLatest().then(() => { inflight = null; evaluate(); return true }, () => { inflight = null; return false })
    return inflight
  }

  function arm() {
    timers.clearTimeout(timer)
    // 5 minutes + a little slack, so the tick never lands a hair before shouldPollWeb's 5 minutes are up
    timer = timers.setTimeout(() => { poll().finally(() => { if (started) arm() }) }, WEB_POLL_MIN_MS + 1000)
  }

  return {
    start() {
      if (started || devBuild) return
      started = true
      if (!promptsOff) {
        offs.push(events.on('visibility', () => { if (isVisible()) poll(); else evaluate() }))
        poll()
        arm()
      }
    },
    stop() {
      started = false
      timers.clearTimeout(timer)
      for (const off of offs) { try { off() } catch { /* ignore */ } }
      offs = []
    },
    /** Something that gates the prompt changed (busy flag, tab shown): look again with what is already known. */
    recheck: evaluate,
    poll,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) },
    getSnapshot: () => snapshot,

    /** "Later": hide the toast for one hour for this build (afterWebLater), remembered in localStorage. */
    later() {
      if (snapshot.mode !== 'soft' || snapshot.target === null) return
      mem = afterWebLater(snapshot.target, now())
      writeWebState(mem, local)
      set(NONE)
      evaluate()
    },

    /** "Refresh": save every draft first (bounded, never throws), then reload. A second click does nothing. */
    async refresh() {
      if (refreshing) return
      refreshing = true
      try { await saveDrafts() } catch { /* saving is best effort: the reload still happens */ }
      try { reload() } catch { /* the button works again below */ }
      timers.setTimeout(() => { refreshing = false }, 5000)   // a reload that did not happen must not leave a dead button
    },

    /** A lazy chunk failed. First failure: reload once. A second one within 5 minutes, or a busy person: the dialog. */
    onChunkError() {
      if (devBuild) return 'ignored'
      const t = now()
      if (lastChunkAt !== null && t >= lastChunkAt && t - lastChunkAt < CHUNK_DEDUPE_MS) return 'duplicate'
      lastChunkAt = t
      const action = chunkErrorAction(readChunkReload(session), t, !!isBusy())
      /* The reload time MUST be remembered or the reloaded page cannot tell it already reloaded: a storage that refuses the
         write would loop for ever, so then the dialog is shown instead of a reload. */
      if (action === 'reload' && writeChunkReload(t, session)) {
        try { reload() } catch { /* nothing to do */ }
        return 'reload'
      }
      chunkPrompt = true
      evaluate()
      return 'prompt'
    },
  }
}
