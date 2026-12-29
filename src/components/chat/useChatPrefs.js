/* =========================================================
   useChatPrefs — the chat preference document (GET/PUT /api/v1/chat/settings): auto-download per type and network,
   who can add me to groups, blur media from people I don't follow, link previews, default voice speed.
   ---------------------------------------------------------
   One module-level store shared by every consumer (bubbles read it per message, so it must not be per-component state),
   loaded once on first use, updated optimistically and rolled back on failure. When the feature is off server-side the
   defaults stand and nothing breaks.
   ========================================================= */
import React from 'react'
import { api } from '../../api/index.js'
import { prefsFrom } from '../../api/chatMedia.js'
import { showToast } from '../ui.jsx'
import { getMediaPrefs, setMediaPref } from './mediaPrefs.js'

let state = prefsFrom(null)
let loaded = false
let loading = null
const listeners = new Set()
const emit = () => listeners.forEach(fn => { try { fn() } catch { /* isolate */ } })

function ensureLoaded() {
  if (loaded || loading) return
  loading = api.chatMedia.prefs.get()
    .then(p => {
      state = p; loaded = true; emit()
      /* The account's default voice speed seeds the players' shared store ONCE, when this device has never chosen one
         (the store's own value is the per-device choice and wins afterwards). */
      if (getMediaPrefs().voiceRate === 1 && p.voiceSpeed !== 1) setMediaPref('voiceRate', p.voiceSpeed)
    })
    .catch(() => { loaded = true })          // feature off / offline: the defaults stand
    .finally(() => { loading = null })
}

/** Merge a patch (autodownload merges per type/network) into the local copy. */
function merged(cur, patch) {
  const next = { ...cur, ...patch }
  if (patch.autodownload) {
    next.autodownload = { ...cur.autodownload }
    for (const t of Object.keys(patch.autodownload)) next.autodownload[t] = { ...cur.autodownload[t], ...patch.autodownload[t] }
  }
  return next
}

export async function updateChatPrefs(patch) {
  const before = state
  state = merged(state, patch); emit()
  try { state = await api.chatMedia.prefs.update(patch); emit() }
  catch (e) { state = before; emit(); showToast(e?.message || 'Could not save that setting'); throw e }
}

export function useChatPrefs() {
  React.useEffect(() => { ensureLoaded() }, [])
  const prefs = React.useSyncExternalStore(
    (fn) => { listeners.add(fn); return () => listeners.delete(fn) },
    () => state, () => state,
  )
  return { prefs, update: updateChatPrefs }
}

/** True when this browser is on a metered / slow connection (the Network Information API, where it exists). */
export function onMobileData() {
  const c = typeof navigator !== 'undefined' ? navigator.connection : null
  if (!c) return false
  if (c.saveData) return true
  return c.type === 'cellular' || ['slow-2g', '2g', '3g'].includes(c.effectiveType)
}

/** Should a received `kind` (photos | voice | video | document) download automatically right now? */
export function shouldAutoDownload(prefs, kind, mobile = onMobileData()) {
  const cell = prefs?.autodownload?.[kind]
  if (!cell) return true
  return mobile ? !!cell.mobile : !!cell.wifi
}
