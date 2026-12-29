/* =========================================================
   One promise-based AlertDialog for the whole app (docs/post-actions BRIEF 4.3 / AC12): `askAlert(...)` resolves true for
   the action button and false for Cancel, Escape or a click outside. The host (components/postActions/PostActionsHost.jsx)
   draws it with the shadcn AlertDialog; focus starts on the CANCEL button (Radix does this for alert dialogs), so Enter
   never deletes by accident. Requests queue: only one dialog is on screen at a time.
   ========================================================= */
let current = null
const queue = []
const subs = new Set()
const notify = () => { for (const fn of [...subs]) fn() }

function pump() {
  if (current || !queue.length) return
  current = queue.shift()
  notify()
}

/* Where focus goes back to when the dialog closes: the element that asked, or, when a menu row asked, the button that opened
   that menu (the row is gone by then). Radix would return focus to the menu's trigger, but the dialog opens in the same tick
   and takes it, so without this a keyboard reader lands on the page top after Cancel. */
function openerOf() {
  if (typeof document === 'undefined') return null
  const a = document.activeElement
  if (!a || a === document.body) return null
  const menu = a.closest?.('[role="menu"]')
  const id = menu?.getAttribute('aria-labelledby')
  return (id && document.getElementById(id)) || a
}

/** @param opts { title, message?, confirmLabel, cancelLabel, danger? } @returns Promise<boolean> */
export function askAlert(opts) {
  return new Promise((resolve) => { queue.push({ opts: opts || {}, resolve, opener: openerOf() }); pump() })
}

export function settleAlert(value) {
  const c = current
  current = null
  notify()
  c?.resolve(!!value)
  pump()
}

export const getAlert = () => current
export const subscribeAlert = (fn) => { subs.add(fn); return () => subs.delete(fn) }
export const alertQueueLength = () => queue.length + (current ? 1 : 0)
