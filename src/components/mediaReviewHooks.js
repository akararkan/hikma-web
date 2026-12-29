/* Hooks + actions behind MediaReviewNotice / MediaDead (kept out of the .jsx files so fast refresh stays happy). */
import React from 'react'
import { api } from '../api/index.js'
import { showToast } from './ui.jsx'
import { uiPrompt } from './Dialog.jsx'
import { APPEAL_COPY, APPEAL_MAX_CHARS, APPEAL_MIN_CHARS, recheckDelays, reviewState } from '../lib/mediaModeration.js'

/** The status read + its back-off polling. → { review, notMine, state } ; `state` is 'reading' until the first answer. */
export function useMediaReview(assetId, { onCleared } = {}) {
  const [load, setLoad] = React.useState({ review: null, notMine: false, read: false })
  const cb = React.useRef(onCleared)
  React.useEffect(() => { cb.current = onCleared }, [onCleared])

  React.useEffect(() => {
    if (!assetId) return undefined
    let cancelled = false
    const timers = []
    const read = async () => {
      try { return { review: await api.media.moderation(assetId), notMine: false, read: true } }
      catch (e) {
        if (e?.status === 403 || e?.status === 404) return { review: null, notMine: true, read: true }
        return null   // a failed read is a missed slot, not an answer
      }
    }
    const apply = (next) => {
      if (cancelled) return false
      setLoad(next)
      if (next.review && reviewState(next.review) === 'live') { cancelled = true; cb.current?.(); return false }
      return true
    }
    ;(async () => {
      const first = await read()
      if (!first || !apply(first) || first.notMine) return
      for (const at of recheckDelays(reviewState(first.review))) {
        timers.push(setTimeout(async () => {
          if (cancelled) return
          const fresh = await read()
          if (fresh) apply(fresh)
        }, at))
      }
    })()
    return () => { cancelled = true; timers.forEach(clearTimeout) }
  }, [assetId])

  const state = load.notMine ? 'notMine' : load.review ? reviewState(load.review) : 'reading'
  return { ...load, state, setLoad }
}

/** Opens the appeal dialog; resolves the fresh review or null. Safe to call twice (the server allows one per decision). */
export async function askForAnotherLook(assetId) {
  const text = await uiPrompt({
    title: APPEAL_COPY.sheetTitle,
    label: APPEAL_COPY.sheetNote,
    placeholder: APPEAL_COPY.placeholder,
    confirmLabel: APPEAL_COPY.submit,
    multiline: true,
    icon: 'lock',
  })
  if (text == null) return null
  const clean = String(text).trim().slice(0, APPEAL_MAX_CHARS)
  if (clean.length < APPEAL_MIN_CHARS) { showToast(APPEAL_COPY.tooShort, 'err'); return null }
  try {
    const fresh = await api.media.appeal(assetId, clean)
    showToast(APPEAL_COPY.sent)
    return fresh
  } catch (e) {
    showToast(e?.message && e.status && e.status < 500 ? e.message : APPEAL_COPY.failed, 'err')
    return null
  }
}

