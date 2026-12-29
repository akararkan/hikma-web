/* =========================================================
   ONE shared minute clock for every relative date on screen (spec §4.4).

   All subscribers share a single setInterval (never one timer per reel). It also ticks when the page becomes visible
   again (a tab left in the background for an hour must not still say "3m") and when the server clock offset first
   becomes known (lib/serverClock.js). The value is the SERVER-corrected time of the last tick, in epoch ms — read it
   as "now" for every label; it is a snapshot, so render stays pure.
   ========================================================= */
import { useSyncExternalStore } from 'react'
import { serverNow, SERVER_CLOCK_EVENT } from '../lib/serverClock.js'

let stamp = serverNow()
let timer = null
const listeners = new Set()

function bump() { stamp = serverNow(); for (const l of listeners) l() }
function onVisible() { if (typeof document !== 'undefined' && document.visibilityState === 'visible') bump() }

function subscribe(listener) {
  listeners.add(listener)
  if (!timer && typeof window !== 'undefined') {
    stamp = serverNow()
    timer = window.setInterval(bump, 60 * 1000)
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener(SERVER_CLOCK_EVENT, bump)
  }
  return () => {
    listeners.delete(listener)
    if (!listeners.size && timer) {
      window.clearInterval(timer); timer = null
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener(SERVER_CLOCK_EVENT, bump)
    }
  }
}

const getSnapshot = () => stamp

/** The server-corrected "now" (epoch ms), refreshed once a minute for every subscriber together. */
export function useMinuteTick() {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}
