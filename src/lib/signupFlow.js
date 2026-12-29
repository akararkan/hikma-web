/* The web's sign-up flow, steps 1-6 — the parts that are not rules and not pixels.
   The rules (names, username, birthday, password, the step machine, phone parsing) live in src/lib/signup (generated; do not edit).
   This file holds what the pages share: the URL of each step, what is remembered between screens and where, how a server answer
   is turned into a friendly error, and the guard that decides whether a person may be on a step.

   PRIVACY. Only the sign-up session id survives a reload (sessionStorage). The phone number, the code, the birth date and the
   password live in the page that is typing them, or — for the number, between the phone screen and the code screen — in memory
   only. Nothing here logs. */
import { STEPS, START, canEnter, completeStep, nextStep, parseNumber, regionOf, callingCodeOf, splitCountry } from './signup/index.js'
import { COUNTRIES } from './dialCodes.js'
import { SIGNUP_CODES } from './signupStrings.js'
import { isBlocked } from './moderation.js'
import { textmodText } from './textmodStrings.js'

/* ---------- where each step lives ----------
   Steps 1-6 (identity) exist before the account does; steps 7-11 (personalise) need the signed-in person and can all be skipped.
   The two tables are kept apart on purpose: only the identity pages are IDENTITY_PATHS (a signed-in visitor is sent away from them),
   while the personalise pages are the opposite — a signed-out visitor is sent to /login. routeFor() reads both. */
export const ROUTES = {
  phone: '/signup',
  otp: '/signup/code',
  name: '/signup/name',
  birthday: '/signup/birthday',
  username: '/signup/username',
  secure: '/signup/password',
}
/** Steps 7-11, by the step id of signup-core (the photo step is `avatar`, its page is /signup/photo). */
export const PERSONALIZE_ROUTES = {
  interests: '/signup/interests',
  avatar: '/signup/photo',
  contacts: '/signup/contacts',
  follow: '/signup/follow',
  notifications: '/signup/notifications',
}
export const BLOCKED_ROUTE = '/signup/blocked'
/** Where a finished (or skipped-all) onboarding goes. */
export const HOME_ROUTE = '/'
/** Steps whose pages exist before the account does. A signed-in visitor is sent away from these (never from steps 7-11). */
export const IDENTITY_PATHS = [...Object.values(ROUTES), BLOCKED_ROUTE]
export const ONBOARDING_PATHS = Object.values(PERSONALIZE_ROUTES)
export const routeFor = (stepId) => ROUTES[stepId] ?? PERSONALIZE_ROUTES[stepId] ?? null
const clean = (pathname) => String(pathname).replace(/\/+$/u, '') || '/'
export const isIdentityPath = (pathname) => IDENTITY_PATHS.includes(clean(pathname))
export const isOnboardingPath = (pathname) => ONBOARDING_PATHS.includes(clean(pathname))

const stepIndex = (id) => STEPS.findIndex(s => s.id === id)
/** The route of the step after `stepId`, or null after the last one. */
export const nextRoute = (stepId) => routeFor(STEPS[stepIndex(stepId) + 1]?.id)
/** The route of the step before `stepId`, or null on the first. */
export const prevRoute = (stepId) => routeFor(STEPS[stepIndex(stepId) - 1]?.id)
/** Position for the progress bar: step n of the total (always all 11). */
export const stepPosition = (stepId) => ({ n: Math.max(0, stepIndex(stepId)) + 1, total: STEPS.length })

/** What a redirect may tell the next screen (location.state.notice) → the strings key of the sentence. Never anything private. */
export const NOTICE_KEYS = { expired: 'noticeExpired', number_again: 'noticeNumberAgain', username_taken: 'noticeUsernameTaken', account_exists: 'noticeAccountExists' }

/* ---------- what is remembered ---------- */
const SESSION_KEY = 'nibras:signup:session'
const DEVICE_KEY = 'nibras:signup:device'
const store = (kind) => { try { return globalThis[kind] ?? null } catch { return null } }

/** The sign-up session id, or ''. It is the only thing that survives a reload. */
export function getSessionId() {
  try { return store('sessionStorage')?.getItem(SESSION_KEY) || '' } catch { return '' }
}
export function setSessionId(id) {
  try { id ? store('sessionStorage')?.setItem(SESSION_KEY, String(id)) : store('sessionStorage')?.removeItem(SESSION_KEY) } catch { /* private mode: the flow still works until a reload */ }
}
export const clearSessionId = () => setSessionId('')

/** A random install id (the API wants >= 16 characters; the server keeps only an HMAC of it). Created once, never a hardware id. */
export function deviceId() {
  const ls = store('localStorage')
  try {
    const have = ls?.getItem(DEVICE_KEY)
    if (have && have.length >= 16) return have
  } catch { /* fall through and make one */ }
  const c = globalThis.crypto
  let id
  if (c?.randomUUID) id = c.randomUUID()
  else {
    const b = new Uint8Array(16)
    if (c?.getRandomValues) c.getRandomValues(b); else for (let i = 0; i < b.length; i++) b[i] = Math.floor(Math.random() * 256)
    id = Array.from(b, x => x.toString(16).padStart(2, '0')).join('')
  }
  try { ls?.setItem(DEVICE_KEY, id) } catch { /* private mode: a new id per page load is acceptable */ }
  return id
}

/* The number and region between the phone screen and the code screen. In memory ONLY: a reload loses it on purpose,
   and the code screen then sends the person back to type it again. */
let pending = null
export const setPending = (p) => { pending = p ? { phone: p.phone, region: p.region, resendAt: p.resendAt ?? 0, sends: p.sends ?? 1 } : null }
export const getPending = () => pending
export const clearPending = () => { pending = null }

/** When the resend button may be used again, from the server's `resendAfterMs` (a 30 s guess if it is missing). */
export const resendAtFrom = (resendAfterMs, now = Date.now()) => now + (Number(resendAfterMs) > 0 ? Number(resendAfterMs) : 30_000)
/** A random seed for the username suggestions (the shared generator is seeded so tests repeat; the page wants a different set each visit). */
export const randomSeed = () => Math.floor(Math.random() * 2 ** 31)

/* While the account is being created the sign-up routes must not bounce a freshly signed-in person home before the page
   has chosen where to go next (see SignupGate). */
let completing = false
export const beginCompletion = () => { completing = true }
export const endCompletion = () => { completing = false }
export const isCompleting = () => completing

/** Forget everything this flow remembers (a finished or abandoned sign-up). */
export function resetFlow() { clearSessionId(); clearPending() }

/* ---------- after the account exists ----------
   goAfterSecure is the ONE place that decides where a person goes when step 6 ends: the first personalise step (interests).
   Every step from there on can be skipped, and "Skip all" on interests ends it (see onboardFlow.js). */
export function goAfterSecure(navigate) {
  resetFlow()
  navigate(PERSONALIZE_ROUTES.interests, { replace: true })
}

/* ---------- resume ---------- */
const RESUME_ORDER = ['name', 'birthday', 'username', 'secure']

/** The signup-core state a server `resumeStep` stands for (phone and code are done once a session exists). null for an unknown step. */
export function stateFromResume(resumeStep) {
  const at = RESUME_ORDER.indexOf(resumeStep)
  if (at < 0) return null
  const done = ['phone', 'otp', ...RESUME_ORDER.slice(0, at)]
  let s = START
  for (const id of done) { const r = completeStep(s, id); if (!r.ok) return null; s = r.value }
  return s
}

/** May this person be on `stepId`, given where the server says they are? → { ok: true } | { ok: false, to } */
export function guardStep(resumeStep, stepId) {
  const st = stateFromResume(resumeStep)
  if (!st) return { ok: false, to: ROUTES.phone }
  if (canEnter(st, stepId)) return { ok: true }
  return { ok: false, to: routeFor(nextStep(st)) ?? ROUTES.phone }
}

/* ---------- phone ---------- */
/** ISO region from the browser's language list (["en-US", "ar-IQ"] → "US"), if it is one we can send codes to. Otherwise Iraq. */
export function defaultRegion(languages, supported) {
  for (const tag of languages || []) {
    const m = /^[A-Za-z]{2,3}(?:-[A-Za-z]{4})?-([A-Za-z]{2})(?:-|$)/u.exec(String(tag))
    const region = m?.[1]?.toUpperCase()
    if (region && supported.has(region)) return region
  }
  return 'IQ'
}

/** The countries the picker offers, Iraq first then A-Z. Only countries the shared parser knows a calling code for. */
export function countryOptions(list = COUNTRIES) {
  const out = []
  for (const c of list) {
    const calling = callingCodeOf(c.iso2)
    if (calling) out.push({ iso2: c.iso2, name: c.name, calling })
  }
  out.sort((a, b) => a.name.localeCompare(b.name))
  const iq = out.findIndex(c => c.iso2 === 'IQ')
  if (iq > 0) out.unshift(...out.splice(iq, 1))
  return out
}

/** Digits in any script → 0-9. Anything else is kept. */
export function toAsciiDigits(s) {
  let out = ''
  for (const ch of String(s ?? '')) {
    const c = ch.codePointAt(0)
    out += c >= 0x0660 && c <= 0x0669 ? String.fromCharCode(48 + c - 0x0660) : c >= 0x06f0 && c <= 0x06f9 ? String.fromCharCode(48 + c - 0x06f0) : ch
  }
  return out
}

/** What is typed in the phone box → { state, e164?, region? }. state: empty | invalid | not_mobile | ok.
 *  `parse` defaults to the built-in parser (no dependency, so this module stays small); the screens use signupPhone.js, which passes libphonenumber. */
export function readPhone(raw, region, parse = parseNumber) {
  if (!String(raw ?? '').trim()) return { state: 'empty' }
  const p = parse(raw, region)
  if (!p) return { state: 'invalid' }
  if (!p.mobile) return { state: 'not_mobile' }
  const international = /^\s*(?:\+|00)/u.test(toAsciiDigits(raw))
  return { state: 'ok', e164: p.e164, region: (international ? regionOf(p.e164) : null) ?? region }
}

/** "+9647501234567" → "+964 750 123 4567" (display only). */
export function formatPhone(e164) {
  const sp = splitCountry(e164)
  if (!sp) return e164
  const n = sp.national
  const groups = n.length <= 4 ? [n] : [n.slice(0, 3), n.slice(3, 6), n.slice(6)].filter(Boolean)
  return `+${sp.calling} ${groups.join(' ')}`
}

/** The code as typed → six ASCII digits at most (spaces, dashes and Arabic-Indic digits are fine). */
export const cleanCode = (raw) => toAsciiDigits(raw).replace(/\D/gu, '').slice(0, 6)

/* ---------- birthday ---------- */
export const todayUtc = (now = new Date()) => now.toISOString().slice(0, 10)
export const daysInMonth = (year, month) => new Date(Date.UTC(year || 2000, month, 0)).getUTCDate()
/** day, month (1-12) and year as the selects hold them (strings) → "YYYY-MM-DD", or '' when one is missing. */
export function isoFromParts(day, month, year) {
  if (!day || !month || !year) return ''
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

/* ---------- errors ----------
   Turns anything the api client throws into { key, kind, field?, attemptsLeft?, retryAfterMs? }. `key` is a signupStrings key
   (group.code); signupErrorText() makes the sentence. Branch on `kind`, never on message text. */
const KNOWN = Object.fromEntries(Object.entries(SIGNUP_CODES).map(([g, list]) => [g, new Set(list)]))
const pick = (group, code, fallback) => (KNOWN[group].has(code) ? `${group}.${code}` : fallback)

export function errorInfo(err) {
  const status = Number(err?.status) || 0
  const code = String(err?.code || '')
  /* Text moderation v2: a refused first name, last name or username (400 CONTENT_REJECTED + messageKey, or text_not_allowed). A name is never a
     strike and has nothing to appeal: "This name can't be used. Please choose another." Always a NAME sentence here, whatever the server's
     key says: sign-up only has names. `details.field` (last / lname) picks the last-name box; the first-name box is the default. */
  if (isBlocked(err)) {
    const f = String(err?.details?.field ?? err?.payload?.field ?? '').toLowerCase()
    return { key: 'mod.blockName', text: textmodText('mod.blockName'), kind: 'field', field: f === 'last' || f === 'lname' || f === 'lastname' ? 'last' : (f === 'username' ? 'username' : 'first') }
  }
  const d = err?.details || err?.payload?.details || {}
  const retryAfterMs = Number.isFinite(d.retryAfterMs) ? d.retryAfterMs : (Number.isFinite(err?.retryAfterSeconds) ? err.retryAfterSeconds * 1000 : 0)
  switch (code) {
    case 'SIGNUP_PHONE_INVALID': return { key: pick('phone', d.code, 'phone.invalid'), kind: 'field', field: 'phone' }
    case 'SIGNUP_COUNTRY_UNSUPPORTED': return { key: 'api.SIGNUP_COUNTRY_UNSUPPORTED', kind: 'field', field: 'phone' }
    case 'SIGNUP_RATE_LIMITED': return { key: pick('rate', d.why, 'api.SIGNUP_RATE_LIMITED'), kind: 'rate', retryAfterMs, why: d.why ?? null }
    case 'SIGNUP_CODE_INVALID': return { key: 'api.SIGNUP_CODE_INVALID', kind: 'field', field: 'code', attemptsLeft: Number.isFinite(d.attemptsLeft) ? d.attemptsLeft : null }
    case 'SIGNUP_BLOCKED': return { key: 'api.SIGNUP_BLOCKED', kind: 'blocked' }
    case 'SIGNUP_SESSION_EXPIRED': return { key: 'api.SIGNUP_SESSION_EXPIRED', kind: 'expired' }
    case 'SIGNUP_NAME_INVALID': return { key: pick('name', d.code, 'api.VALIDATION_FAILED'), kind: 'field', field: String(d.code || '').startsWith('last') ? 'last' : 'first' }
    case 'SIGNUP_BIRTHDATE_INVALID': return { key: pick('birth', d.code, 'birth.invalid_date'), kind: 'field', field: 'birth' }
    case 'SIGNUP_USERNAME_INVALID': return { key: pick('user', d.code, 'user.bad_char'), kind: 'field', field: 'username' }
    case 'SIGNUP_USERNAME_UNAVAILABLE': return { key: 'api.SIGNUP_USERNAME_UNAVAILABLE', kind: 'username_taken', field: 'username' }
    case 'SIGNUP_PASSWORD_INVALID': return { key: pick('pw', d.code, 'pw.too_short'), kind: 'field', field: 'password' }
    case 'SIGNUP_PHONE_TAKEN': return { key: 'api.SIGNUP_PHONE_TAKEN', kind: 'phone_taken' }
    case 'SIGNUP_STEP_ORDER': return { key: 'api.SIGNUP_STEP_ORDER', kind: 'step_order' }
    case 'VALIDATION_FAILED': return { key: 'api.VALIDATION_FAILED', kind: 'other' }
    default: break
  }
  if (status === 410) return { key: 'api.SIGNUP_SESSION_EXPIRED', kind: 'expired' }
  if (status === 429) return { key: 'api.RATE_LIMITED', kind: 'rate', retryAfterMs }
  if (!status || code === 'NETWORK') return { key: 'api.NETWORK', kind: 'network' }
  if (status >= 500) return { key: 'api.SERVER', kind: 'server' }
  return { key: 'api.UNKNOWN', kind: 'other' }
}

/** The key for a rule result `{ ok: false, code }` of one of the shared validators (group: name | user | pw | birth). */
export const ruleKey = (group, code) => pick(group, code, group === 'name' ? 'api.VALIDATION_FAILED' : 'api.UNKNOWN')
