/* =========================================================
   What the web update prompt remembers (docs/update/WEB.md). Browser storage can throw, be full, be blocked or come back
   empty (private mode, a managed browser, a quota): EVERY read and write below is inside try/catch, and a value that is
   not the expected shape counts as "nothing saved". Nothing here is ever sent anywhere.

     localStorage   ika:update:web:v1    { snoozedBuild, snoozeUntil }   "Later" for one build, one hour (afterWebLater)
     sessionStorage ika:update:chunk:v1  the time of the last chunk-failure reload (chunkErrorAction)
   `storage` is injectable so the tests can pass a store that throws.
   ========================================================= */
import { WEB_UPDATE_START } from './update.js'

export const WEB_STATE_KEY = 'ika:update:web:v1'
export const CHUNK_RELOAD_KEY = 'ika:update:chunk:v1'

/* Reading the property itself can throw (a blocked storage), so even getting the object is guarded. */
export const localStore = () => { try { return globalThis.localStorage ?? null } catch { return null } }
export const sessionStore = () => { try { return globalThis.sessionStorage ?? null } catch { return null } }

const safeInt = (n) => (typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : null)

export function readWebState(storage = localStore()) {
  try {
    const raw = storage?.getItem(WEB_STATE_KEY)
    if (!raw) return WEB_UPDATE_START
    const o = JSON.parse(raw)
    if (!o || typeof o !== 'object') return WEB_UPDATE_START
    return { snoozedBuild: safeInt(o.snoozedBuild), snoozeUntil: safeInt(o.snoozeUntil) ?? 0 }
  } catch { return WEB_UPDATE_START }
}

/** True when the value was written (false when storage refused it: "Later" then lasts until the page is reloaded only). */
export function writeWebState(state, storage = localStore()) {
  try { storage.setItem(WEB_STATE_KEY, JSON.stringify({ snoozedBuild: state.snoozedBuild, snoozeUntil: state.snoozeUntil })); return true } catch { return false }
}

export function readChunkReload(storage = sessionStore()) {
  try {
    const raw = storage?.getItem(CHUNK_RELOAD_KEY)
    if (raw === null || raw === undefined || raw === '') return null
    return safeInt(Number(raw))
  } catch { return null }
}

export function writeChunkReload(at, storage = sessionStore()) {
  try { storage.setItem(CHUNK_RELOAD_KEY, String(at)); return true } catch { return false }
}
