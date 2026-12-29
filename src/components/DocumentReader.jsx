/* =========================================================
   The in-page document reader (owner, 2026-12-27: "every pdf … must be read
   in the application"). A paper's PDF, a source file, a Q&A attachment or a
   chat file opens over the page in the browser's own PDF viewer — scroll,
   zoom, find, print — instead of a new tab.

     openDocument({ url, name, mime, size })   → true when it opened

   Only http(s) addresses load. Files a browser cannot draw (Word, sheets,
   slides) return false so the caller downloads them as before.
   ========================================================= */
/* eslint-disable react-refresh/only-export-components -- the open functions live with their host, like Dialog.jsx */
import React from 'react'
import { createPortal } from 'react-dom'
import { Icon } from './ui.jsx'
import { isReadableInPage, isWebUrl } from '../lib/documentKind.js'

let openFn = null
let seq = 0

export function openDocument(doc = {}) {
  if (!openFn || !isWebUrl(doc.url) || !isReadableInPage(doc)) return false
  openFn({ key: ++seq, url: doc.url, name: doc.name || 'Document', size: doc.size ?? null })
  return true
}

/** For a link's onClick: read a PDF in the page instead of following the link. Plain clicks only — a middle-click or
 *  Ctrl/Cmd-click still opens a new tab, as the user asked. */
export function readInPage(e, doc) {
  if (e && (e.defaultPrevented || e.button > 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)) return false
  if (!openDocument(doc)) return false
  e?.preventDefault?.()
  e?.stopPropagation?.()
  return true
}

function sizeText(n) {
  if (n == null || n <= 0) return ''
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`
  return `${(n / (1024 * 1024)).toFixed(1)} MB`
}

export function DocumentReaderHost() {
  const [doc, setDoc] = React.useState(null)
  const closeRef = React.useRef(null)
  React.useEffect(() => { openFn = (d) => setDoc(d); return () => { openFn = null } }, [])
  const close = React.useCallback(() => setDoc(null), [])

  React.useEffect(() => {
    if (!doc) return undefined
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close() } }
    window.addEventListener('keydown', onKey, true)
    closeRef.current?.focus()
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', onKey, true); document.body.style.overflow = prev }
  }, [doc, close])

  if (!doc) return null
  const sub = ['PDF', sizeText(doc.size)].filter(Boolean).join(' · ')

  return createPortal(
    <div className="docr" role="dialog" aria-modal="true" aria-label={doc.name}>
      <header className="docr-bar">
        <button ref={closeRef} type="button" className="docr-btn" onClick={close} aria-label="Close (Esc)"><Icon name="close"/></button>
        <div className="docr-title">
          <b dir="auto">{doc.name}</b>
          <small>{sub}</small>
        </div>
        <a className="docr-btn" href={doc.url} download={doc.name} rel="noopener noreferrer" aria-label="Download" title="Download">
          <Icon name="download"/>
        </a>
      </header>
      {/* No sandbox attribute: browsers refuse to run their PDF viewer in a sandboxed frame. The file is served from
          the storage origin, never this app's, so it cannot reach the page around it. */}
      <iframe key={doc.key} className="docr-frame" src={doc.url} title={doc.name} referrerPolicy="no-referrer"/>
    </div>,
    document.body
  )
}
