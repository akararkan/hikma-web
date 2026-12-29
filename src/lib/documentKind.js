/* Which files the in-page document reader opens (owner, 2026-12-27: "every pdf … must be read in the application").
   Browsers draw PDF and plain text in a frame; Word, sheets and slides still download. Pure module. */

/** The extension of a file name or of a URL's path (query and fragment ignored), lower-case. */
export function extensionOf(s) {
  const path = String(s || '').split(/[?#]/)[0]
  const last = path.split('/').pop() || ''
  const dot = last.lastIndexOf('.')
  return dot > 0 ? last.slice(dot + 1).toLowerCase() : ''
}

/** A PDF or plain-text file the browser can show inside the page. */
export function isReadableInPage({ url, name, mime } = {}) {
  const m = String(mime || '').split(';')[0].trim().toLowerCase()
  if (m) return m === 'application/pdf' || m === 'text/plain' || m === 'text/markdown'
  const ext = extensionOf(name) || extensionOf(url)
  return ext === 'pdf' || ext === 'txt' || ext === 'md'
}

/** Only web addresses are ever loaded into the reader. */
export function isWebUrl(url) {
  return /^https?:\/\/[^\s/]+/i.test(String(url || ''))
}
