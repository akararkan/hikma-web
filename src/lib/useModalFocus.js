/* =========================================================
   useModalFocus — the three focus duties every modal shell
   owes a keyboard user, in one hook:

     1. move focus INTO the dialog when it opens (aria-modal
        announces a modal; a reader left focused on the page
        behind it is told about a room it was never taken to);
     2. keep Tab inside it (wrap first↔last);
     3. put focus BACK on the opener when it closes.

   Pass the shell's ref. `initial` is an optional selector for
   the element that should hold focus first (e.g. the cancel
   button of a danger confirm); without it, the first focusable
   child wins. If something inside is already focused by the
   time the hook looks (React `autoFocus`, an input-select
   effect declared before this hook), it is left alone.

   The listener is bound to the shell node itself, so stacked
   modals (console → confirm dialog) never fight: each traps
   only the presses that happen inside it.
   ========================================================= */
import React from 'react'

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),textarea:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])'

// display:none / visibility:hidden children match the selector but can't take
// focus; getClientRects is the cheap truth (offsetParent lies inside fixed
// overlays, which is exactly where modals live).
const visible = (el) => el.getClientRects().length > 0

export function useModalFocus(ref, initial) {
  /* The opener is whoever held focus when the modal RENDERED — captured in a
     state initializer because by effect time React's `autoFocus` has already
     moved focus inside, and the modal would remember itself as its opener. */
  const [opener] = React.useState(() => document.activeElement)

  React.useEffect(() => {
    const node = ref.current
    if (!node) return undefined

    const raf = requestAnimationFrame(() => {
      if (node.contains(document.activeElement)) return
      const target = (initial && node.querySelector(initial))
        || [...node.querySelectorAll(FOCUSABLE)].find(visible)
        || node
      target.focus?.()
    })

    const onKey = (e) => {
      if (e.key !== 'Tab') return
      const items = [...node.querySelectorAll(FOCUSABLE)].filter(visible)
      if (!items.length) { e.preventDefault(); return }
      const first = items[0]
      const last = items[items.length - 1]
      const cur = document.activeElement
      if (e.shiftKey && (cur === first || !node.contains(cur))) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && cur === last) { e.preventDefault(); first.focus() }
    }
    node.addEventListener('keydown', onKey)

    return () => {
      cancelAnimationFrame(raf)
      node.removeEventListener('keydown', onKey)
      /* A cleanup with the shell still in the document is StrictMode's
         replay, not a close — restoring focus now would yank it out of the
         open modal. A real unmount detaches the node first. */
      if (node.isConnected) return
      /* Restore only if the opener still exists and focus hasn't already been
         placed somewhere deliberate (a close handler that navigates, another
         modal that opened). Losing this race is fine; stealing focus isn't. */
      const cur = document.activeElement
      /* `!cur.isConnected` covers the double-unmount commit: a confirm dialog
         and the shell it guarded closing together leave focus on a node that
         is already out of the document. */
      if (opener?.isConnected && (cur === document.body || cur === null || !cur.isConnected || node.contains(cur))) {
        opener.focus?.()
      }
    }
  }, [ref, initial, opener])
}
