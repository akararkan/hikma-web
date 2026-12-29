/* =========================================================
   The public report form (docs/guest/BRIEF.md decision D7, Phase 7): what a person without an account may send, and how it is checked.

   Pure: no window, no storage, no network, no logging. The page (pages/guest/ReportPage.jsx) draws it; publicReport.js sends it.

     what is reported   kind (post | reel | profile | comment) + an id, or a pasted Nibras address (/p/, /posts/, /reels/, /u/)
     reason             the SAME codes and labels the signed-in report dialog uses (REPORT_REASONS)
     details            optional, 1000 characters
     contact e-mail     optional, only used to follow up (254 characters)
     website            the HONEYPOT: a field people never see; a robot fills it; it must stay empty

   Hostile input: ids and usernames are checked by the same rules as the shared guest rules (guest.js: R_ID, R_USER). A prefill from the
   address bar (?kind=&id=) that fails them is ignored, not repaired. Nothing here ever echoes input back into an address or markup.
   ========================================================= */
/* eslint-disable no-control-regex -- the address rules name control characters on purpose (they are what they refuse) */
import { REPORT_REASONS } from '../../api/settings.js'

export const REPORT_KINDS = ['post', 'reel', 'profile', 'comment']
export const KIND_LABELS = { post: 'Post', reel: 'Reel', profile: 'Profile', comment: 'Comment' }
export const DETAILS_MAX = 1000
export const DETAILS_COUNTER_AT = 800
export const EMAIL_MAX = 254
export const REASONS = REPORT_REASONS
export const REASON_CODES = REPORT_REASONS.map(([code]) => code)
export const REPORT_PATH = '/help/report'

/* The same shapes as src/lib/guest/guest.js (R_ID, R_USER); those constants are private there, so they are repeated here and a test pins them together. */
export const ID_RE = /^[A-Za-z0-9_-]{1,64}$/
export const USERNAME_RE = /^(?!.*\.\.)[a-z0-9][a-z0-9._]{1,28}[a-z0-9]$/
const EMAIL_RE = /^[^\s@<>()[\],;:"\\]+@[^\s@<>()[\],;:"\\]+\.[^\s@<>()[\],;:"\\]{2,}$/

export const isKind = (k) => typeof k === 'string' && REPORT_KINDS.includes(k)

/** Is `id` an acceptable id for this kind? A profile may be named by its username or by its account id. */
export function isValidTargetId(kind, id) {
  if (!isKind(kind) || typeof id !== 'string') return false
  if (ID_RE.test(id)) return true
  return kind === 'profile' && USERNAME_RE.test(id)
}

/** ?kind=post&id=abc → { kind, id }. Both must be valid or the prefill is ignored entirely (an empty { kind: '', id: '' }). */
export function parsePrefill(search) {
  const none = { kind: '', id: '' }
  if (typeof search !== 'string' || search.length === 0 || search.length > 300) return none
  let q
  try { q = new URLSearchParams(search) } catch { return none }
  const kind = q.get('kind')
  const id = q.get('id')
  if (!isKind(kind) || !isValidTargetId(kind, id)) return none
  return { kind, id }
}

/** The address of the form for a target, or the bare address when the target cannot be prefilled (a hostile id never reaches an address). */
export function reportLinkFor(target) {
  if (!target || !isKind(target.kind) || !isValidTargetId(target.kind, target.id)) return REPORT_PATH
  return `${REPORT_PATH}?kind=${encodeURIComponent(target.kind)}&id=${encodeURIComponent(target.id)}`
}

const HEAD_KIND = { p: 'post', posts: 'post', reels: 'reel', u: 'profile' }

/** A pasted Nibras address (absolute http(s), or a path) → { kind, id }, or null. Only the path is read; the host, query and fragment are dropped. */
export function parseReportUrl(input) {
  if (typeof input !== 'string') return null
  let text = input.trim()
  if (text.length === 0 || text.length > 600 || /[\u0000-\u001f\u007f\\]/.test(text)) return null
  let path
  if (/^https?:\/\//i.test(text)) {
    try { path = new URL(text).pathname } catch { return null }
  } else if (text.startsWith('/') && !text.startsWith('//')) {
    path = text.split('#')[0].split('?')[0]
  } else if (/^[a-z0-9.-]+\.[a-z]{2,}\/\S+/i.test(text)) {      // "nibras.app/p/abc" pasted without the scheme
    path = '/' + text.split('/').slice(1).join('/').split('#')[0].split('?')[0]
  } else return null
  const segs = []
  for (const s of path.split('/').filter(Boolean)) {
    let d
    try { d = decodeURIComponent(s) } catch { return null }
    if (d === '.' || d === '..' || /[/\\\u0000-\u001f\u007f]/.test(d)) return null
    segs.push(d)
  }
  const kind = HEAD_KIND[segs[0]]
  if (!kind || segs.length !== 2) return null
  const id = kind === 'profile' ? segs[1].replace(/^@/, '') : segs[1]
  return isValidTargetId(kind, id) ? { kind, id } : null
}

/** What the person typed in "link or ID" + the chosen kind → { kind, id, fromUrl } or null when it is not usable. */
export function resolveTarget(kind, text) {
  const raw = typeof text === 'string' ? text.trim() : ''
  if (!raw) return null
  const looksLikeAddress = /[/]/.test(raw) || /^https?:/i.test(raw)
  if (looksLikeAddress) { const u = parseReportUrl(raw); return u ? { ...u, fromUrl: true } : null }
  const id = kind === 'profile' ? raw.replace(/^@/, '') : raw
  return isValidTargetId(kind, id) ? { kind, id, fromUrl: false } : null
}

export const EMPTY_FORM = Object.freeze({ kind: 'post', target: '', reason: '', details: '', email: '', website: '' })

/** A form (strings as typed) → { ok, errors, payload }. Errors are codes the page maps to sentences; payload is exactly the wire shape. */
export function validateReport(form) {
  const f = { ...EMPTY_FORM, ...(form || {}) }
  const errors = {}
  const target = resolveTarget(f.kind, f.target)
  if (!String(f.target ?? '').trim()) errors.target = 'required'
  else if (!target) errors.target = 'invalid'
  if (!REASON_CODES.includes(f.reason)) errors.reason = 'required'
  const details = String(f.details ?? '').trim()
  if (Array.from(details).length > DETAILS_MAX) errors.details = 'long'
  const email = String(f.email ?? '').trim()
  if (email && (email.length > EMAIL_MAX || !EMAIL_RE.test(email))) errors.email = 'invalid'
  if (Object.keys(errors).length) return { ok: false, errors, payload: null }
  const payload = { targetKind: target.kind, targetId: target.id, reason: f.reason, website: String(f.website ?? '') }
  if (details) payload.details = details
  if (email) payload.contactEmail = email
  return { ok: true, errors: {}, payload }
}

/** A robot that filled the hidden field is thanked and nothing is sent. */
export const honeypotTripped = (form) => String(form?.website ?? '').trim().length > 0

/** One request at a time: a second tap while the first is in flight does nothing. */
export function createSubmitGuard() {
  let busy = false
  return {
    get busy() { return busy },
    async run(fn) {
      if (busy) return { skipped: true }
      busy = true
      try { return await fn() } finally { busy = false }
    },
  }
}
