/* =========================================================
   Hosts — how non-React code opens the three text-moderation sheets (the pattern of lib/guest/requireAccount.js).

     askNudge({surface})   → Promise<'edit' | 'anyway'>   the "This may hurt someone" sheet (components/textmod/NudgeDialog.jsx)
     askAppeal({decisionId}) → Promise<{sent:boolean}>     the "Ask for a review" dialog
     showCare()            → void                           the self-harm care card (flag OFF unless the server says so)

   <TextmodHost/> (mounted once in Layout) registers here. With NO host mounted (a test, a guest shell) the nudge answers 'anyway' and
   the others do nothing: moderation must never be the reason a post cannot be sent (fail open).
   ========================================================= */
const hosts = { nudge: null, appeal: null, care: null }
let nudgeOpen = null
/* What to answer if the host goes away while a sheet is open (Layout remounts on sign-in / sign-out). Without this the asking composer would
   wait forever (its spinner stuck) and `nudgeOpen` would stay set, so every later nudge would silently answer 'edit' (review M3). */
const settle = { nudge: null, appeal: null }
const GONE = { nudge: 'edit', appeal: { sent: false } }

export function registerTextmodHost(name, fn) {
  hosts[name] = fn
  return () => {
    if (hosts[name] !== fn) return
    hosts[name] = null
    if (settle[name]) { const done = settle[name]; settle[name] = null; done(GONE[name]) }   // "Edit": nothing is posted, the draft stays
    if (name === 'nudge') nudgeOpen = null
  }
}

/** One nudge at a time. A second ask while one is open (a double tap) answers 'edit': it must not post twice. */
export function askNudge(info = {}) {
  if (!hosts.nudge) return Promise.resolve('anyway')
  if (nudgeOpen) return Promise.resolve('edit')
  const open = new Promise((resolve) => {
    settle.nudge = resolve
    Promise.resolve().then(() => hosts.nudge(info)).then(resolve, () => resolve('edit'))     // a host that throws never strands the composer
  }).finally(() => { settle.nudge = null; if (nudgeOpen === open) nudgeOpen = null })
  nudgeOpen = open
  return open
}

export function askAppeal(info = {}) {
  if (!hosts.appeal) return Promise.resolve({ sent: false })
  return new Promise((resolve) => {
    settle.appeal = resolve
    Promise.resolve().then(() => hosts.appeal(info)).then(resolve, () => resolve({ sent: false }))
  }).finally(() => { settle.appeal = null })
}

export function showCare() { hosts.care?.() }

export const nudgeIsOpen = () => !!nudgeOpen
export function resetTextmodHosts() { hosts.nudge = null; hosts.appeal = null; hosts.care = null; nudgeOpen = null; settle.nudge = null; settle.appeal = null }
