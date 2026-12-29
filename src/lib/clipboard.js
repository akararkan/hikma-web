/* =========================================================
   Copy text to the clipboard — and say honestly whether it worked.

   `navigator.clipboard` exists only in a secure context (https / localhost) and can be refused by permissions;
   the Reels "Copy link" button used to swallow that failure and still close the menu, so nothing was copied and nobody
   was told. This tries the modern API, then the old `execCommand('copy')` route (works on http and in older Safari),
   and resolves true / false so the caller can show the right message.
   ========================================================= */

export async function copyText(text) {
  const value = String(text ?? '')
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText && (typeof window === 'undefined' || window.isSecureContext !== false)) {
      await navigator.clipboard.writeText(value)
      return true
    }
  } catch { /* fall through to the legacy route */ }
  return legacyCopy(value)
}

function legacyCopy(value) {
  if (typeof document === 'undefined' || !document.body) return false
  const ta = document.createElement('textarea')
  ta.value = value
  ta.setAttribute('readonly', '')
  ta.setAttribute('aria-hidden', 'true')
  ta.style.cssText = 'position:fixed;inset-block-start:0;inset-inline-start:0;inline-size:1px;block-size:1px;opacity:0;pointer-events:none'
  const active = document.activeElement
  document.body.appendChild(ta)
  let ok
  try {
    ta.focus({ preventScroll: true })
    ta.select()
    ta.setSelectionRange(0, value.length)
    ok = document.execCommand('copy') === true
  } catch { ok = false }
  ta.remove()
  try { active?.focus?.({ preventScroll: true }) } catch { /* the opener may be gone */ }
  return ok
}
