/* =========================================================
   "Busy" for the update prompt (docs/update/BRIEF.md 4.8) and the draft savers it calls before a reload.

   A person who is signing in or up, recording, uploading, or typing something not yet sent must not have a prompt appear
   over them: the decision stays the same and comes back with `defer: true`, and the host waits (decideWebUpdate).
   Two sources feed ONE answer:
     · explicit signals: a component calls useBusy('recording', on) (src/lib/update/useBusy.js) while it is active;
     · the page itself: `pageBusy()` looks for an unsent text (a non-empty textarea or contenteditable editor), which
       covers every composer on the web (post, comment, chat, question, research) without wiring each one.
   Pure module state, no React, so node --test can drive it.

   Savers: a composer that keeps a draft registers `registerDraftSaver(fn)`; Refresh runs them all first (`saveAllDrafts`),
   each with a time limit and inside try/catch, so a broken saver can never stop the reload.
   ========================================================= */

/** Pages where the person is signing in or up (no prompt over them). */
export const AUTH_PATH_RE = /^\/(?:login|register|signup)(?:\/|$)/

export const isAuthPath = (pathname) => AUTH_PATH_RE.test(String(pathname || ''))

const reasons = new Map()          // token → reason
const listeners = new Set()
let seq = 0

const emit = () => { for (const fn of [...listeners]) { try { fn() } catch { /* a bad listener must not stop the others */ } } }

/** Mark something busy. Returns a release function (idempotent). Several holders of one reason are counted separately. */
export function holdBusy(reason) {
  const token = ++seq
  reasons.set(token, String(reason))
  emit()
  let done = false
  return () => { if (done) return; done = true; reasons.delete(token); emit() }
}

export const busyReasons = () => [...new Set(reasons.values())]
export const subscribeBusy = (fn) => { listeners.add(fn); return () => listeners.delete(fn) }
export const resetBusy = () => { reasons.clear(); listeners.clear(); savers.clear() }

const TEXT_SELECTOR = 'textarea, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]'

/** A text that was typed and not yet sent, anywhere on the page. `doc` is injectable (tests pass a small fake). */
export function pageBusy(doc = typeof document === 'undefined' ? null : document) {
  try {
    if (!doc?.querySelectorAll) return false
    for (const el of doc.querySelectorAll(TEXT_SELECTOR)) {
      if (el.disabled || el.readOnly) continue
      const text = 'value' in el && typeof el.value === 'string' ? el.value : (el.textContent || '')
      if (text.trim()) return true
    }
  } catch { /* an odd DOM must never break the prompt */ }
  return false
}

/** The one answer the updater asks. */
export const isBusy = (doc) => reasons.size > 0 || pageBusy(doc)

/* ---------------- draft savers ---------------- */
const savers = new Set()
export function registerDraftSaver(fn) {
  savers.add(fn)
  return () => savers.delete(fn)
}

export const SAVE_LIMIT_MS = 2500

/** Run every saver (in parallel), each inside try/catch and cut off after `limitMs`. Never throws; resolves when all are done. */
export async function saveAllDrafts({ limitMs = SAVE_LIMIT_MS, setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  const run = [...savers].map(async (fn) => {
    let timer
    try {
      await Promise.race([
        Promise.resolve().then(fn),
        new Promise((resolve) => { timer = setTimer(resolve, limitMs) }),
      ])
    } catch { /* one saver failing must not stop the others, or the reload */ } finally { clearTimer(timer) }
  })
  await Promise.all(run)
}
