/* =========================================================
   Reels viewer — web keyboard shortcuts (spec §6).

     Space           play / pause
     ↓ · PageDown · J  next reel
     ↑ · PageUp · K    previous reel
     ← / →           back / forward 5 s        (the media timeline stays left-to-right in both directions, as video
                                                timelines do; only the layout, chevrons and swipe gestures mirror)
     M  mute · L  like · C  comments · P  picture-in-picture · Esc  close the open sheet or menu

   J / K step next / previous everywhere in the web app (feed rows, question rows — components/nibras/CommandMenu.jsx), so
   they do the same here; K was play/pause until the shadcn port (2026-12-28). Space plays and pauses.

   Shortcuts never fire while the reader is typing (inputs, textareas, contenteditable, role=textbox), never with
   Ctrl/⌘/Alt held (browser and OS shortcuts win), and Space is left alone on a focused button or link so native
   activation keeps working. Esc always works.
   ========================================================= */

const TYPING_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT'])

export function isTypingTarget(t) {
  if (!t) return false
  if (TYPING_TAGS.has(t.tagName)) return true
  if (t.isContentEditable) return true
  const role = typeof t.getAttribute === 'function' ? t.getAttribute('role') : null
  return role === 'textbox' || role === 'combobox' || role === 'searchbox'
}

function isActivatable(t) {
  if (!t) return false
  if (t.tagName === 'BUTTON' || t.tagName === 'A') return true
  const role = typeof t.getAttribute === 'function' ? t.getAttribute('role') : null
  return role === 'button' || role === 'menuitem' || role === 'link' || role === 'slider'
}

/** Map a keydown event to a viewer action name, or null. */
export function reelShortcut(e) {
  if (!e || e.defaultPrevented) return null
  if (e.key === 'Escape') return 'close'
  if (e.ctrlKey || e.metaKey || e.altKey) return null
  const t = e.target
  if (isTypingTarget(t)) return null
  const k = e.key
  if (k === ' ' || k === 'Spacebar' || e.code === 'Space') return isActivatable(t) ? null : 'togglePlay'
  switch (k.length === 1 ? k.toLowerCase() : k) {
    case 'ArrowDown': case 'PageDown': case 'j': return 'next'
    case 'ArrowUp': case 'PageUp': case 'k': return 'prev'
    case 'ArrowRight': return isActivatable(t) && t.getAttribute?.('role') === 'slider' ? null : 'seekForward'
    case 'ArrowLeft': return isActivatable(t) && t.getAttribute?.('role') === 'slider' ? null : 'seekBack'
    case 'm': return 'mute'
    case 'l': return 'like'
    case 'c': return 'comments'
    case 'p': return 'pip'
    default: return null
  }
}

/** The shortcut list, for the help line in More → Details and the docs. */
export const REEL_SHORTCUTS = [
  ['Space', 'Play or pause'],
  ['↓ / J / Page Down', 'Next reel'],
  ['↑ / K / Page Up', 'Previous reel'],
  ['← / →', 'Back or forward 5 seconds'],
  ['M', 'Mute or unmute'],
  ['L', 'Like'],
  ['C', 'Comments'],
  ['P', 'Picture-in-picture'],
  ['Esc', 'Close the open sheet'],
]
