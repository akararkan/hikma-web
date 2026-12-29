/* =========================================================
   Publish jobs, drafts and create analytics — client for the backend contract
   (nibras-backend/docs/create/CREATE_FLOW.md; written against the DRAFT, re-verify at FINAL).

   Everything here is OPTIONAL for the app: `publishJobs.available()` asks once per page whether the server has the API
   (404 / 405 / 501 / 503 → no) and the callers fall back to the legacy create endpoints + the local queue.
   ========================================================= */
import { http } from './http.js'

const BASE = '/api/v1/publish-jobs'
const GONE = new Set([404, 405, 501, 503])

let availability = null   // null = unknown, true/false after the first probe

export const publishJobs = {
  /** Does this server speak the publish-jobs API? Probed once (a cheap list call); cached. */
  async available({ fresh = false } = {}) {
    if (availability != null && !fresh) return availability
    try { await http.get(BASE, { limit: 1 }); availability = true }
    catch (e) { availability = GONE.has(Number(e?.status)) ? false : (availability ?? false) }
    return availability
  },
  _setAvailable(v) { availability = v },

  create(body, idempotencyKey, opts) { return http.post(BASE, body, { headers: { 'Idempotency-Key': idempotencyKey }, ...opts }) },
  get(id, opts) { return http.get(`${BASE}/${id}`, undefined, opts) },
  list(query) { return http.get(BASE, query) },
  pause(id, reason = 'USER') { return http.post(`${BASE}/${id}/pause`, { reason }) },
  resume(id) { return http.post(`${BASE}/${id}/resume`, {}) },
  cancel(id) { return http.post(`${BASE}/${id}/cancel`, {}) },
  retry(id) { return http.post(`${BASE}/${id}/retry`, {}) },
  /** Client phases: { phase: 'PREPARING'|'COMPRESSING'|'UPLOADING', progressPct, itemPosition } or { failCode, itemPosition }. */
  phase(id, body) { return http.post(`${BASE}/${id}/phase`, body) },
  /** Attach an upload to an item: one of { mediaId } | { imageId } | { uploadSessionId }. */
  attach(id, position, body) { return http.put(`${BASE}/${id}/items/${position}`, body) },

  /* ---- drafts ---- */
  putDraft(id, kind, data) { return http.put(`/api/v1/drafts/${id}`, { kind, data }) },
  listDrafts(query) { return http.get('/api/v1/drafts', query) },
  deleteDraft(id) { return http.del(`/api/v1/drafts/${id}`) },
  deleteAllDrafts() { return http.del('/api/v1/drafts?all=true') },

  /* ---- preferences + analytics ---- */
  settings() { return http.get('/api/v1/settings/create') },
  saveSettings(body) { return http.put('/api/v1/settings/create', body) },
  analytics(events) { return http.post('/api/v1/create/analytics', { events }) },
}

export { mapServerState, errorFromServerJob } from '../lib/publish/serverMap.js'
