/* =========================================================
   requireAccount — the one door every account action goes through (docs/guest/BRIEF.md 4.3, 4.4).

     if (!requireAccount('like', { kind: 'reel', id })) return     // signed in → true, carry on; a visitor → the gate opens, false

   The decision is the shared rules' decideAction (guest.js): an open action is allowed, a gated action is allowed for a signed-in
   person and a gate for everyone else, an unknown action or a bad target is refused for EVERYBODY and opens nothing (fail closed).
   The gate itself is drawn by <GateHost/> (components/guest/GateHost.jsx), which registers here. Rules:
     · one sheet at a time: a double tap opens one, and a gate closed a moment ago for the same action does not reopen at once;
     · this module never navigates and never calls the network;
     · the intent is held in memory when the gate opens (buildIntent) and written to sessionStorage only when the person chooses
       Create account or Log in (GateHost); "Not now", Esc and a tap outside clear it.
   ========================================================= */
import { decideAction } from './guest.js'
import { session } from '../../api/config.js'
import { returnToFor } from './paths.js'

export const REOPEN_QUIET_MS = 1200

let host = null           // { open(request) } while <GateHost/> is mounted
let active = null         // the open request, or null
let lastClosed = { key: '', at: 0 }
let clock = () => Date.now()

/** Registered by <GateHost/>. Returns the unregister function. */
export function registerGateHost(h) {
  host = h
  return () => { if (host === h) { host = null; active = null } }
}
export const setGateClock = (fn) => { clock = fn || (() => Date.now()) }
export const gateIsOpen = () => !!active
/** Called by <GateHost/> when its sheet closes. */
export function gateClosed(request) {
  if (active === request || active === null) { lastClosed = { key: request?.key || '', at: clock() }; active = null }
}
export function resetGate() { host = null; active = null; lastClosed = { key: '', at: 0 } }

const keyOf = (action, target) => `${action}:${target?.kind || ''}:${target?.id || ''}`
const currentReturnTo = () => {
  try { return returnToFor(window.location.pathname, window.location.search) } catch { return '/reels' }
}

function open(request) {
  if (active) return                                              // one sheet at a time
  if (request.key && request.key === lastClosed.key && clock() - lastClosed.at < REOPEN_QUIET_MS) return   // closed a moment ago for the same thing
  if (!host) return
  active = request
  host.open(request)
}

/**
 * May the person do `action` now? true = yes, carry on. false = no: a gate was opened (visitor), or the request was refused.
 * `opts.signedIn` and `opts.returnTo` exist for tests and for callers that already know them.
 */
export function requireAccount(action, target = null, opts = {}) {
  const signedIn = opts.signedIn ?? session.isAuthed()
  const d = decideAction({ signedIn }, action, target)
  if (d.kind === 'allow') return true
  if (d.kind === 'deny') return false                             // unknown action / bad target: refused for everybody, nothing opens
  const returnTo = opts.returnTo ?? currentReturnTo()
  open({ kind: 'action', copy: d.copy, action: d.action, target: d.target, returnTo, key: keyOf(d.action, d.target), opener: opts.opener ?? null })
  return false
}

/** The soft nudge: the same sheet with gate.nudge, no action to remember. Opened by the reel viewer's counters, never on a timer. */
export function openNudge(opts = {}) {
  if (session.isAuthed()) return false
  open({ kind: 'nudge', copy: 'gate.nudge', action: null, target: null, returnTo: opts.returnTo ?? currentReturnTo(), key: 'nudge', opener: null })
  return true
}

/** A visitor tapped a tab or a link that needs an account (Chats, Me): the same sheet, no action to remember, only the way back. The tab does not change. */
export function gateForPath(returnTo, opts = {}) {
  if (session.isAuthed()) return false
  open({ kind: 'path', copy: 'gate.generic', action: null, target: null, returnTo: returnToFor(returnTo, ''), key: `path:${returnTo}`, opener: opts.opener ?? null })
  return true
}
