/* =========================================================
   When to ask for notification permission (brief §4) — the pure rules, so they are unit-tested and the UI is just a host.
   · NEVER at first launch: only after a meaningful moment — the first message sent, the first follow, the first post.
   · A pre-permission sheet explains in one line what they get; only "Allow" triggers the browser's own dialog.
   · "Not now" is remembered: ask again only after another meaningful moment, at most once every 14 days, at most 3 times — then stop.
   · Denied in the browser: never ask again (the inbox shows one calm banner — see NotificationsPage).
   · Already granted / unsupported: nothing to ask.
   Storage is one small JSON object; `now` and the browser permission are injected.
   ========================================================= */
export const MOMENTS = ['message', 'follow', 'post']
export const ASK_GAP_DAYS = 14
export const MAX_ASKS = 3
const DAY = 864e5
export const STORE_KEY = 'ika_notif_ask'

/** @param {{browser:'default'|'granted'|'denied'|'unsupported', asks?:number, lastAskAt?:number, optedOut?:boolean}} s */
export function shouldAsk(moment, s, now = Date.now()) {
  if (!MOMENTS.includes(moment)) return false
  if (s.browser !== 'default') return false                 // granted, denied or unsupported: nothing to ask
  if (s.optedOut) return false
  const asks = s.asks || 0
  if (asks >= MAX_ASKS) return false
  if (asks > 0 && now - (s.lastAskAt || 0) < ASK_GAP_DAYS * DAY) return false
  return true
}

export function readStore() {
  try { return JSON.parse(localStorage.getItem(STORE_KEY) || '{}') || {} } catch { return {} }
}
export function writeStore(patch) {
  try { localStorage.setItem(STORE_KEY, JSON.stringify({ ...readStore(), ...patch })) } catch { /* private mode: the ask just may repeat once */ }
}
/** Record that the sheet was shown ("Not now" or dismissed counts as one ask). */
export function recordAsk(now = Date.now()) {
  const s = readStore()
  writeStore({ asks: (s.asks || 0) + 1, lastAskAt: now })
}
