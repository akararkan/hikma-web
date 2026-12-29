/* =========================================================
   POST /api/v1/public/reports — the public report form's one request (docs/guest/BRIEF.md D7).

   Credential-free like the other public calls (`credentials: 'omit'`, no Authorization, no cookie, no guest id). The server answers
     202 { received: true }   always, also for a hidden or unknown target: the page never says whether the target exists
     400                      malformed → the page asks the person to check the form
     429 + Retry-After        too many → "Please wait N seconds"
   Never logs, never stores: the text a person types exists in the page's memory and in this one request body. The transport is
   injectable (a fetch-compatible function), so tests need no network.
   ========================================================= */
import { buildUrl } from '../../api/http.js'

export const REPORTS_PATH = '/api/v1/public/reports'
const defaultTransport = (url, init) => fetch(url, init)

export function retryAfterOf(res) {
  const header = parseInt(res?.headers?.get?.('Retry-After') ?? '', 10)
  return Number.isFinite(header) && header > 0 ? Math.min(header, 3600) : 30
}

/** payload (from validateReport) → { ok: true } | { ok: false, reason: 'invalid' | 'rate' | 'offline' | 'error', retryAfterSeconds? }. Never throws. */
export async function submitPublicReport(payload, { transport = defaultTransport } = {}) {
  let res
  try {
    res = await transport(buildUrl(REPORTS_PATH), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload),
      credentials: 'omit',
      cache: 'no-store',
    })
  } catch {
    return { ok: false, reason: 'offline' }
  }
  if (res.status === 202 || res.status === 200 || res.status === 201 || res.status === 204) return { ok: true }
  if (res.status === 400 || res.status === 422) return { ok: false, reason: 'invalid' }
  if (res.status === 429) return { ok: false, reason: 'rate', retryAfterSeconds: retryAfterOf(res) }
  return { ok: false, reason: 'error' }
}
