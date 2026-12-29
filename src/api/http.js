/* =========================================================
   Core HTTP client
   - Attaches `Authorization: Bearer <jwt>` (and sends cookies)
   - Parses BOTH backend error-envelope shapes:
       Posts:        { errorCode, message, fieldErrors, traceId, ... }
       QnA/Research: { error, message, path, ... }  (error = code)
   - Handles "bare-body" responses (401/403/404 with no JSON)
   - Returns parsed JSON, or null for 204 No Content
   - Self-reports every failure once (status/code/traceId) via
     logApiError, flags Deprecation'd routes and unhydrated
     path params, and — being the single funnel — owns the two
     global recovery dances: 401 refresh-retry-logout and
     403 STEP_UP_REQUIRED arm-and-replay (<StepUpHost/>).
   ========================================================= */
import { shareInflight } from './inflight.js'
import { API_BASE, session } from './config.js'
import { logApiError } from './errors.js'
import { findOversizeVideo, getVideoMaxBytes, videoTooLargeText, currentVideoLang } from '../lib/videoLimit.js'
import { isHeicFile, convertHeicToJpeg } from '../lib/heic.js'
import { uiLang, hasUiLangChoice } from '../lib/uiLang.js'
import { noteServerDate } from '../lib/serverClock.js'
import { guestModeOn } from '../lib/guest/guestMode.js'
import { noteFailedRequest } from '../lib/guest/expiredAction.js'

/* ---------- big-integer-safe JSON ----------
   Message ids are Snowflakes — 18-digit longs, an order of magnitude ABOVE
   Number.MAX_SAFE_INTEGER (9007199254740991). `JSON.parse` turns them into
   doubles, and the double's shortest decimal form is a DIFFERENT integer:
   355456387759665152 comes back out of `String(n)` as 355456387759665150,
   which the backend answers with 404. Ids are identity, never arithmetic, so
   every integer too large to survive the round trip is kept as its exact
   decimal STRING and compared with the helpers in ./ids.js.

   The alternation consumes whole string literals first, so digits inside a
   string are never touched, and a number is only quoted when it is preceded
   by a JSON delimiter (`:`/`,`/`[`/space) — which is why the fractional part
   of `1.2345678901234567` can't be mistaken for an id. */
const BIG_INT_RE = /"(?:\\.|[^"\\])*"|([:,[\s])(-?\d{16,})(?![\d.eE])/g

function quoteBigInts(text) {
  return text.replace(BIG_INT_RE, (whole, lead, digits) => {
    if (digits === undefined) return whole                       // a string literal — leave it alone
    return Number.isSafeInteger(Number(digits)) ? whole : `${lead}"${digits}"`
  })
}

/** JSON.parse that never silently rounds a Snowflake. Exported because the
 *  SSE stream parses its own frames and must agree with the REST layer. */
export function parseJson(text) {
  return JSON.parse(quoteBigInts(text))
}

export class ApiError extends Error {
  constructor(status, code, message, payload) {
    super(message || code || `HTTP ${status}`)
    this.name = 'ApiError'
    this.status = status
    this.code = code || null          // machine-readable code (errorCode OR error)
    this.payload = payload || null    // full parsed body when present
    this.fieldErrors = payload?.fieldErrors || null
    this.traceId = payload?.traceId || null
    this.details = payload?.details || null   // per-error context: {retryAfterSeconds, maxSize, field, hint, resetsAt, …}
    /* 429 rate-limit hints. Older modules put them at the envelope top level
       (REALTIME guide §10); the Settings module nests them under `details`
       (ApiErrorResponse.details = {action, retryAfterSeconds}). Read both. */
    this.retryAfterSeconds = payload?.retryAfterSeconds ?? payload?.details?.retryAfterSeconds ?? null
    this.action = payload?.action ?? payload?.details?.action ?? null
  }
}

/* Minimal toast poke — replicated here (not imported from ui.jsx) to avoid an
   api→ui circular import. Surfaces a friendly "slow down" on 429s app-wide.
   Mirrors showToast(): tone class BEFORE the text (the live-region announces
   on the text swap), assertive for anything that isn't a confirmation. */
let _toastTimer
function flashToast(msg, tone = 'warn') {
  if (typeof document === 'undefined') return
  const el = document.getElementById('toast')
  if (!el) return
  el.className = 'toast show t-' + tone
  el.setAttribute('aria-live', tone === 'ok' ? 'polite' : 'assertive')
  const m = el.querySelector('.tmsg'); if (m) m.textContent = msg
  clearTimeout(_toastTimer)
  _toastTimer = setTimeout(() => el.classList.remove('show'), tone === 'ok' ? 2600 : 3600)
}

/* The reader's chosen UI language rides on every OWN-API call as `X-App-Language`, so the server can localise error
   messages (chat / group / location errors are translated into ar · ckb · kmr — backend docs/chat §15.10). Only when
   the reader picked a language (nothing saved = the English default, header omitted so the server's own
   Accept-Language fallback is unchanged), and never on absolute URLs (presigned storage PUTs must carry exactly the
   headers they were signed for). CORS allows any header (SecurityConfig: allowedHeaders "*"). */
function withAppLanguage(path, headers) {
  if (typeof path === 'string' && path.startsWith('http')) return headers
  try {
    if (hasUiLangChoice() && !headers['X-App-Language']) headers['X-App-Language'] = uiLang()
  } catch { /* storage unavailable — omit */ }
  return headers
}

export function buildUrl(path, query) {
  const base = API_BASE || ''
  let url = path.startsWith('http') ? path : base + path
  if (query && Object.keys(query).length) {
    const usp = new URLSearchParams()
    for (const [k, v] of Object.entries(query)) {
      if (v === undefined || v === null || v === '') continue
      /* An array becomes a REPEATABLE param (?type=A&type=B) — the Spring
         convention for multi-value filters. append(k, array) would join with
         commas, which the server reads as one (invalid) enum value. */
      if (Array.isArray(v)) { for (const item of v) { if (item != null && item !== '') usp.append(k, item) } }
      else usp.append(k, v)
    }
    const qs = usp.toString()
    if (qs) url += (url.includes('?') ? '&' : '?') + qs
  }
  return url
}

/** Body text + status (+ Retry-After header seconds) → ApiError. Shared by the
 *  fetch funnel and the XHR upload funnel so both speak the same envelope. */
function errorFromText(status, text, retryAfterHeaderSeconds) {
  let body = null
  if (text) { try { body = parseJson(text) } catch { /* bare / non-json body */ } }

  // 429 can arrive as a JSON envelope OR a bare proxy/edge body that only carries a
  // `Retry-After` header — handle both so the friendly message + cooldown seconds work
  // regardless of who throttled the request (REALTIME guide §10).
  if (status === 429) {
    const nested = body?.details?.retryAfterSeconds            // Settings module nests the hint
    const retry = (body && typeof body.retryAfterSeconds === 'number') ? body.retryAfterSeconds
      : (typeof nested === 'number') ? nested
      : (Number.isFinite(retryAfterHeaderSeconds) ? retryAfterHeaderSeconds : null)
    const message = (body && body.message) || `Slow down — try again in ${retry ?? 5}s`
    const err = new ApiError(429, (body && (body.errorCode || body.error)) || 'RATE_LIMITED', message, body)
    if (retry != null) err.retryAfterSeconds = retry
    if (body && body.action) err.action = body.action
    return err
  }

  if (body && typeof body === 'object' && body.error && typeof body.error === 'object' && typeof body.error.code === 'string') {
    /* The video upload contract nests everything under `error`:
       { error: { code, message, i18nKey, maxBytes, receivedBytes } } (VIDEO_TOO_LARGE, SIZE_MISMATCH, …).
       Flatten it into the same ApiError every other module produces so codeOf(e) / detailsOf(e) keep working. */
    const { code, message, ...rest } = body.error
    return new ApiError(status, code, message || null, { ...body, details: rest })
  }
  if (body && typeof body === 'object') {
    // Posts envelope uses `errorCode`; QnA/Research use `error` as the code.
    const code = body.errorCode || body.error || null
    const message = body.message || (typeof body.error === 'string' ? body.error : null)
    return new ApiError(status, code, message, body)
  }
  // Bare-body (no JSON) — common for Posts 401/403/404.
  const fallback = {
    401: 'You need to sign in to do that.',
    403: 'You do not have permission to do that.',
    404: 'Not found.',
  }[status] || `Request failed (${status})`
  return new ApiError(status, null, fallback, null)
}

async function parseError(res) {
  const text = await res.text().catch(() => '')
  return errorFromText(res.status, text, parseInt(res.headers.get('Retry-After') || '', 10))
}

/* ---------- 401 auto-refresh-and-retry (USER_API §18.2) ----------
   When the 1-hour access token expires, transparently rotate it via
   POST /auth/refresh and retry the original request ONCE. Concurrent
   401s share a single in-flight refresh (no stampede). A revoked token
   or a failed refresh is terminal → clear the session and signal the
   app to route to login. */
let refreshing = null

function isAuthPath(path) { return path.includes('/api/v1/auth/') }   // never refresh-retry the auth calls themselves

function refreshOnce() {
  if (!refreshing) refreshing = doRefresh().finally(() => { refreshing = null })
  return refreshing
}

/** → {ok:true} | {ok:false, code} — the code is the refresh endpoint's OWN
 *  errorCode (AUTH_REFRESH_TOKEN_EXPIRED/_INVALID/_MISSING/_NOT_FOUND/_REUSED),
 *  every one of which is terminal per the error guide §2.1. It matters because
 *  _REUSED means the server detected token reuse and revoked EVERY session —
 *  the sign-out copy must say so, not claim an ordinary expiry. */
async function doRefresh() {
  try {
    const res = await fetch(buildUrl('/api/v1/auth/refresh'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: '{}',                            // refresh token comes from the HttpOnly cookie (or this body if present)
      credentials: 'include',
    })
    if (res.ok) {
      const data = await res.json().catch(() => null)
      if (data?.accessToken) { session.setToken(data.accessToken); return { ok: true } }   // Bearer beats cookie (§2) — must adopt the fresh one
      return { ok: false, code: null }
    }
    const body = await res.json().catch(() => null)
    return { ok: false, code: body?.errorCode || body?.error || null }
  } catch { return { ok: false, code: null } }
}

const SIGNED_OUT_COPY = 'Your session expired. Please sign in again.'
const SIGNED_OUT_REUSED_COPY = 'You were signed out of all devices for security. Please sign in again.'

function endSession(reason = SIGNED_OUT_COPY, method, path) {
  session.clear()
  if (typeof window === 'undefined') return
  /* Guest mode (docs/guest/BRIEF.md E13): the person becomes a visitor on the SAME page, with the action they tried remembered so the gate
     can open for it. No redirect, so no parked "why am I here?" line and no error toast. With the kill switch off nothing changes. */
  if (guestModeOn()) {
    noteFailedRequest(method, path)
    window.dispatchEvent(new Event('ika:auth-expired'))
    return
  }
  /* Parked for the login screen: the redirect unmounts the toast host, so the
     "why am I here?" line has to survive the navigation. AuthPage reads and
     clears it on mount. */
  try { sessionStorage.setItem('ika:signed-out', reason) } catch { /* private mode */ }
  window.dispatchEvent(new Event('ika:auth-expired'))   // AuthProvider → setUser(null) → RequireAuth redirects
}

/* ---------- 403 STEP_UP_REQUIRED — arm-and-replay (guide §2.2) ----------
   Not a permission failure: the user IS allowed, they just have to re-prove
   presence. <StepUpHost/> (mounted once in the Layout) registers a prompt that
   collects the password / TOTP code, POSTs /api/v1/security/step-up, and
   resolves true — at which point the ORIGINAL request is replayed once. The
   server-side window (~5 min) then covers the rest of the batch, so a run of
   sensitive actions prompts once, not per click. With no host registered
   (signed-out shell, tests) the 403 falls through to the caller unchanged. */
let stepUpPrompt = null
export function setStepUpPrompt(fn) { stepUpPrompt = fn }
function isStepUpPath(path) { return path.includes('/api/v1/security/step-up') }

/** `attachment; filename="2026-07-27_09-15-03.mp4"` → the bare filename.
 *  RFC 5987's `filename*=UTF-8''…` wins when present (it is the one that can
 *  carry non-ASCII). Returns '' when the header says nothing useful. */
function filenameFrom(disposition) {
  const d = String(disposition || '')
  const ext = /filename\*=(?:UTF-8'')?([^;]+)/i.exec(d)
  if (ext) { try { return decodeURIComponent(ext[1].trim().replace(/^"|"$/g, '')) } catch { /* fall through */ } }
  const plain = /filename="?([^";]+)"?/i.exec(d)
  return plain ? plain[1].trim() : ''
}

/* ---- mock mode ----------------------------------------------------------
   One switch (VITE_USE_MOCK, or localStorage.ika_mock) serves the whole app
   from src/mock/data.json. It is intercepted HERE, at the single funnel every
   REST call passes through, so the fixture still travels the real path —
   adapters, defensive parsing, error envelopes. A miss falls through to the
   network, so a partial fixture degrades to the live API rather than to a
   blank screen. When the flag is off the mock module is never imported. */
/* Statically false in a production build with the flag unset, so the bundler
   drops the dynamic import and the fixture never ships. */
const MOCK_BUILD = String(import.meta.env?.VITE_USE_MOCK ?? '').toLowerCase() !== 'never'

/** `{hit:false}` | `{hit:true, value}` — a plain object rather than a shared
 *  Symbol, so nothing has to be imported just to recognise a miss. */
async function tryMock(method, path, opts) {
  const mock = await import('../mock/index.js')
  if (!mock.mockEnabled()) return { hit: false }
  return mock.resolveMock(method, path, opts)
}

/* A path segment that is the literal 'undefined'/'null' is always a component
   that fetched before its variable was hydrated — the server answers 400
   TYPE_MISMATCH with hint=frontend_path_param_unhydrated. Catch it on the way
   OUT too, so the console names the bug even when the mock layer absorbs it. */
const UNHYDRATED_PATH_RE = /\/(?:undefined|null)(?=\/|$|\?)/

/* PERF: identical GETs that are in flight at the same moment share ONE network request (see ./inflight.js).
   Several components ask for the same thing during boot and navigation (the current user, taxonomy, unread counts…);
   every duplicate costs a round trip, battery and data on a phone, and a server query. Rules:
     - only plain JSON GETs with no abort signal / keepalive / retry flags (a caller that can abort must own its request);
     - the key is method + URL + headers + token + language, so another account or language never shares a response;
     - the entry lives only while the request is pending — nothing is cached, a later call always asks again;
     - every caller still gets its OWN copy of the data (callers mutate results). */
export function request(method, path, opts = {}) {
  if (method !== 'GET' || opts.signal || opts.keepalive || opts.as === 'blob' || opts._retried || opts._stepUpRetried || opts.multipart || opts.body !== undefined) {
    return requestOnce(method, path, opts)
  }
  let key
  try { key = `${path}|${buildUrl('', opts.query)}|${JSON.stringify(opts.headers || {})}|${opts.as || 'json'}|${session.getToken() || ''}|${document.documentElement.lang || ''}` } catch { return requestOnce(method, path, opts) }
  return shareInflight(key, () => requestOnce(method, path, opts))
}

async function requestOnce(method, path, opts = {}) {
  const { body, query, headers = {}, multipart = false, signal, keepalive = false, as = 'json', _retried = false, _stepUpRetried = false } = opts

  if (UNHYDRATED_PATH_RE.test(path)) {
    console.error(`[api] ${method} ${path} — a path segment is the JS literal 'undefined'/'null': the call site fetched before its variable was hydrated. Guard it (e.g. \`if (!id) return\`).`)
  }

  if (MOCK_BUILD) {
    let mocked
    try {
      mocked = await tryMock(method, path, { ...opts, query })
    } catch (e) {
      /* A handler that threw mockError() is a deliberate failure path — surface
         it as the real client would. Anything else is a broken fixture, and a
         broken fixture must not silently turn into a live request. */
      if (e?.__mockStatus) {
        const err = new ApiError(e.__mockStatus, e.__mockBody?.errorCode, e.__mockBody?.message, e.__mockBody)
        /* The fixture speaks the same step-up dialect as the backend — replay
           through the same dance so mock mode exercises the real flow. */
        if (err.status === 403 && err.code === 'STEP_UP_REQUIRED' && !_stepUpRetried && stepUpPrompt && !isStepUpPath(path)) {
          let armed
          try { armed = await stepUpPrompt(err) } catch { armed = false }
          if (armed) return request(method, path, { ...opts, _stepUpRetried: true })
          err.stepUpCancelled = true
        }
        logApiError(err, method, path)
        throw err
      }
      throw e
    }
    if (mocked.hit) return mocked.value
  }

  /* `as: 'blob'` is for authed BINARY downloads (the live-stream recording).
     It must go through this function rather than an <a href> or a bare fetch:
     the download is Bearer-authed, so a plain link sends no token, and going
     around `request` would also skip the 401→refresh→retry recovery — which is
     exactly what a long-open page hitting a rotated token needs. Note the
     failure path is unchanged: a non-ok response is still parsed as an error
     envelope (a missing recording answers 404 with JSON, not with bytes). */
  const finalHeaders = withAppLanguage(path, { Accept: as === 'blob' ? '*/*' : 'application/json', ...headers })
  const token = session.getToken()
  if (token) finalHeaders.Authorization = `Bearer ${token}`

  let payload
  if (multipart) {
    payload = body                          // FormData — let the browser set boundary
  } else if (body !== undefined) {
    finalHeaders['Content-Type'] = 'application/json'
    payload = JSON.stringify(body)
  }

  const res = await fetch(buildUrl(path, query), {
    method,
    headers: finalHeaders,
    body: payload,
    credentials: 'include',                 // send the access_token cookie too
    signal,
    /* `keepalive` lets a request outlive the document — the only way to land a
       "I'm leaving" call from a `pagehide` handler, where an ordinary fetch is
       cancelled as the tab goes away. Preferred over navigator.sendBeacon
       because that cannot set an Authorization header. Browsers cap the total
       keepalive body at 64 KB, so only use it for small, fire-and-forget
       writes. A failure here is unobservable by design. */
    keepalive: keepalive || undefined,
  })
  /* The API server's clock, read once from the first Date header (lib/serverClock.js): relative dates ("3d") must
     not follow a wrong device clock. Unreadable cross-origin unless the server exposes it — then the offset stays 0. */
  noteServerDate(res.headers.get('Date'))

  /* Deprecation contract (guide §4): a legacy alias still answers, but stamps
     `Deprecation: true` + a Link successor. Log it so future re-homings
     self-report instead of rotting until the alias is removed. */
  if (res.headers.get('Deprecation') === 'true') {
    console.warn(`[api] deprecated route: ${method} ${path} — migrate to ${res.headers.get('Link') || '(successor not announced)'}`)
  }

  if (res.ok) {
    if (res.status === 204) return null
    if (as === 'blob') {
      return {
        blob: await res.blob(),
        filename: filenameFrom(res.headers.get('content-disposition')),
        type: res.headers.get('content-type') || '',
      }
    }
    const text = await res.text()
    if (!text) return null
    try { return parseJson(text) } catch { return text }   // some endpoints return plain string
  }

  const err = await parseError(res)

  // 429 rate-limit (REALTIME guide §10): surface a friendly "slow down" toast with
  // the server's retry hint. Callers can still read err.retryAfterSeconds / err.action
  // (or cooldownSecondsFrom(err) — it also folds MEDIA_QUOTA_EXCEEDED's resetsAt)
  // to disable the submit button during the cooldown. Never auto-retry a 429.
  if (res.status === 429) {
    const secs = err.retryAfterSeconds ?? 5
    /* `quiet429`: an ADVISORY call (the text check, lib/textmod) that the person never asked for. Its 429 must not scold them
       — the caller posts without the nudge and the write decides. The error is still thrown, so the caller sees it. */
    if (!opts.quiet429) flashToast(err.message || `Slow down — try again in ${secs}s`, 'warn')
    if (!opts.noLog) logApiError(err, method, path)
    throw err
  }

  // 403 STEP_UP_REQUIRED → collect a fresh credential, arm, replay ONCE (§2.2).
  if (res.status === 403 && err.code === 'STEP_UP_REQUIRED' && !_stepUpRetried && stepUpPrompt && !isStepUpPath(path)) {
    let armed
    try { armed = await stepUpPrompt(err) } catch { armed = false }
    if (armed) return request(method, path, { ...opts, _stepUpRetried: true })
    err.stepUpCancelled = true          // tells withStepUp-style wrappers not to prompt AGAIN
  }

  // Only attempt recovery when we believe we're signed in, on a non-auth path, once.
  if (res.status === 401 && token && !_retried && !isAuthPath(path)) {
    if (err.code === 'TOKEN_REVOKED') { endSession(undefined, method, path); logApiError(err, method, path); throw err }   // terminal — logged out elsewhere / token reused
    const refreshed = await refreshOnce()             // expired/invalid access token → try ONE rotation
    if (refreshed.ok) return request(method, path, { ...opts, _retried: true })
    /* Refresh refused → the session is dead, and every AUTH_REFRESH_TOKEN_*
       code is terminal. _REUSED gets its own copy: the server revoked ALL
       sessions after detecting token reuse — saying "expired" would hide a
       security event from the person it happened to. */
    endSession(refreshed.code === 'AUTH_REFRESH_TOKEN_REUSED' ? SIGNED_OUT_REUSED_COPY : SIGNED_OUT_COPY, method, path)
    logApiError(err, method, path)
    throw err
  }

  if (!opts.noLog) logApiError(err, method, path)
  throw err
}

/* ---- upload quality ----------------------------------------------------
   MediaSettings.uploadQuality is documented server-side as "a hint that saves
   the user's bandwidth — the client may pre-compress to it". Every multipart
   upload in the app funnels through http.upload, so honouring the setting
   here is what makes one preference cover avatars, covers, chat attachments,
   post and research media at once, instead of each call site remembering.

   Only oversized raster images are touched (mediaTier skips GIF/SVG/video and
   never upscales), and every failure path returns the original FormData — a
   compression helper must never be why an upload cannot happen. */
async function withTierApplied(formData) {
  if (typeof FormData === 'undefined' || !(formData instanceof FormData)) return formData
  try {
    const { prepareUpload } = await import('../lib/mediaTier.js')
    let touched = false
    const out = new FormData()
    for (const [key, value] of formData.entries()) {
      if (typeof File !== 'undefined' && value instanceof File && value.type?.startsWith('image/')) {
        const next = await prepareUpload(value)
        if (next !== value) touched = true
        out.append(key, next, next.name)
      } else {
        out.append(key, value)
      }
    }
    return touched ? out : formData
  } catch {
    return formData
  }
}

/* ---- upload guards ------------------------------------------------------
   Two things must happen BEFORE a multipart body leaves the browser:
   - a video over the limit (30 MiB, nibras.video.limits.max-upload-bytes) is refused locally with the same
     error body the server's 413 carries — nothing is read into the request, the composer shows the localized
     VIDEO_TOO_LARGE sentence (lib/videoLimit.js). The server stays the authority and re-checks every byte.
   - a HEIC/HEIF photo is converted to JPEG where the browser can decode it; where it cannot, the person is told
     once and plainly (the server refuses HEIC with IMAGE_HEIC_UNSUPPORTED). */
function assertVideoWithinLimit(formData) {
  if (typeof FormData === 'undefined' || !(formData instanceof FormData)) return
  const over = findOversizeVideo(formData, getVideoMaxBytes())
  if (!over) return
  const message = videoTooLargeText(currentVideoLang(), over.maxBytes)
  const { code, ...rest } = over
  throw new ApiError(413, code, message, { error: over, details: rest })
}

async function withHeicConverted(formData) {
  if (typeof FormData === 'undefined' || !(formData instanceof FormData) || typeof File === 'undefined') return formData
  let any = false
  for (const [, v] of formData.entries()) if (v instanceof File && isHeicFile(v)) { any = true; break }
  if (!any) return formData
  const out = new FormData()
  for (const [k, v] of formData.entries()) {
    if (v instanceof File && isHeicFile(v)) { const f = await convertHeicToJpeg(v); out.append(k, f, f.name) }
    else out.append(k, v)
  }
  return out
}

async function prepareBody(formData) {
  assertVideoWithinLimit(formData)
  return withTierApplied(await withHeicConverted(formData))
}

/* ---- progress-aware uploads (XHR) --------------------------------------
   fetch has no upload-progress events, so the progress/cancel path runs on
   XMLHttpRequest. Same funnel guarantees as `request`: Bearer + cookies, the
   shared error envelope (errorFromText), one 401 refresh-retry, the step-up
   arm-and-replay, and the 429 toast. `onProgress(fraction)` fires from the
   browser's own byte counter — real progress, not a spinner. */
function xhrExchange(method, path, { body, headers, onProgress, signal }) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open(method, buildUrl(path))
    xhr.withCredentials = true
    for (const [k, v] of Object.entries(headers || {})) xhr.setRequestHeader(k, v)
    if (xhr.upload && onProgress) {
      xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total, e) }
    }
    const onAbort = () => xhr.abort()
    const cleanup = () => { if (signal) signal.removeEventListener('abort', onAbort) }
    if (signal) {
      if (signal.aborted) { reject(new DOMException('Aborted', 'AbortError')); return }
      signal.addEventListener('abort', onAbort, { once: true })
    }
    xhr.onerror = () => { cleanup(); reject(new ApiError(0, 'NETWORK', 'Network error during upload')) }
    xhr.onabort = () => { cleanup(); reject(new DOMException('Aborted', 'AbortError')) }
    xhr.onload = () => {
      cleanup()
      resolve({
        status: xhr.status,
        text: xhr.responseText || '',
        retryAfter: parseInt(xhr.getResponseHeader('Retry-After') || '', 10),
      })
    }
    xhr.send(body)
  })
}

async function xhrRequest(method, path, opts = {}) {
  const { body, headers = {}, onProgress, signal, _retried = false, _stepUpRetried = false } = opts

  /* Same mock interception as request(): a progress upload must not slip past
     mock mode just because it rides XHR — the post composer's multipart create
     (uploadX) is exactly this path, and it is where the moderation markers
     (blockme / nsfwme file names) need rehearsing. A hit "uploads" instantly,
     so the one observable difference is that the progress bar jumps to done. */
  if (MOCK_BUILD) {
    let mocked
    try {
      mocked = await tryMock(method, path, opts)
    } catch (e) {
      if (e?.__mockStatus) {
        const err = new ApiError(e.__mockStatus, e.__mockBody?.errorCode, e.__mockBody?.message, e.__mockBody)
        if (err.status === 403 && err.code === 'STEP_UP_REQUIRED' && !_stepUpRetried && stepUpPrompt && !isStepUpPath(path)) {
          let armed
          try { armed = await stepUpPrompt(err) } catch { armed = false }
          if (armed) return xhrRequest(method, path, { ...opts, _stepUpRetried: true })
          err.stepUpCancelled = true
        }
        logApiError(err, method, path)
        throw err
      }
      throw e
    }
    if (mocked.hit) { onProgress?.(1); return mocked.value }
  }

  const finalHeaders = withAppLanguage(path, { Accept: 'application/json', ...headers })
  const token = session.getToken()
  if (token) finalHeaders.Authorization = `Bearer ${token}`
  // FormData sets its own boundary — only raw bodies carry an explicit type.

  const res = await xhrExchange(method, path, { body, headers: finalHeaders, onProgress, signal })

  if (res.status >= 200 && res.status < 300) {
    if (!res.text) return null
    try { return parseJson(res.text) } catch { return res.text }
  }

  const err = errorFromText(res.status, res.text, res.retryAfter)

  if (res.status === 429) {
    flashToast(err.message || 'Slow down — try again shortly', 'warn')
    logApiError(err, method, path)
    throw err
  }
  if (res.status === 403 && err.code === 'STEP_UP_REQUIRED' && !_stepUpRetried && stepUpPrompt && !isStepUpPath(path)) {
    let armed
    try { armed = await stepUpPrompt(err) } catch { armed = false }
    if (armed) return xhrRequest(method, path, { ...opts, _stepUpRetried: true })
    err.stepUpCancelled = true
  }
  if (res.status === 401 && token && !_retried && !isAuthPath(path)) {
    if (err.code === 'TOKEN_REVOKED') { endSession(undefined, method, path); logApiError(err, method, path); throw err }
    const refreshed = await refreshOnce()
    if (refreshed.ok) return xhrRequest(method, path, { ...opts, _retried: true })
    endSession(refreshed.code === 'AUTH_REFRESH_TOKEN_REUSED' ? SIGNED_OUT_REUSED_COPY : SIGNED_OUT_COPY, method, path)
    logApiError(err, method, path)
    throw err
  }

  logApiError(err, method, path)
  throw err
}

export const http = {
  get:   (path, query, opts)        => request('GET', path, { query, ...opts }),
  post:  (path, body, opts)         => request('POST', path, { body, ...opts }),
  patch: (path, body, opts)         => request('PATCH', path, { body, ...opts }),
  put:   (path, body, opts)         => request('PUT', path, { body, ...opts }),
  del:   (path, opts)               => request('DELETE', path, opts),
  async upload(path, formData, opts) {
    return request('POST', path, { body: await prepareBody(formData), multipart: true, ...opts })
  },
  /** Multipart POST with REAL upload progress + cancel. Same image pre-compression
   *  and recovery dances as `upload`; use this from any composer that shows a bar.
   *  `onProgress(fraction 0..1)`; abort via `signal` (AbortController). */
  async uploadX(path, formData, { onProgress, signal, ...opts } = {}) {
    return xhrRequest('POST', path, { body: await prepareBody(formData), onProgress, signal, ...opts })
  },
  /** Raw-body PUT (chunked upload chunks) with progress + cancel. */
  putRaw: (path, blob, { onProgress, signal, contentType = 'application/octet-stream', ...opts } = {}) =>
    xhrRequest('PUT', path, { body: blob, headers: { 'Content-Type': contentType }, onProgress, signal, ...opts }),
  /** Authed binary GET → `{ blob, filename, type }`. See the `as: 'blob'` note
   *  in `request`; use `saveBlob` below to actually put it on disk. */
  download:(path, query, opts)      => request('GET', path, { query, as: 'blob', ...opts }),
}

/** Hand a fetched blob to the browser's downloader.
 *  Kept next to `http.download` because the two are only ever used together:
 *  the object URL MUST be revoked or the blob is pinned in memory for the life
 *  of the document, and a whole recording is not a small leak. */
export function saveBlob({ blob, filename } = {}, fallbackName = 'download') {
  if (!blob || typeof document === 'undefined') return
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename || fallbackName
  document.body.appendChild(a)
  a.click()
  a.remove()
  // Safari needs the URL alive until the click is actually processed.
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}
