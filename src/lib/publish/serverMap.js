/* Pure helpers for the publish-jobs API (no network imports, so the runner and the tests can use them). */

/** Server job state → what the local manager should do. Pure (tested). */
export function mapServerState(job) {
  const s = job?.state
  if (s === 'PUBLISHED') return { kind: 'published', targetId: job.targetId }
  if (s === 'MODERATION_PENDING') return { kind: 'held', targetId: job.targetId }
  if (s === 'REJECTED') return { kind: 'rejected', code: job.reasonCode || 'MODERATION_NOT_APPROVED' }
  if (s === 'FAILED_FINAL' || s === 'FAILED_RETRYABLE') return { kind: 'failed', retryable: s === 'FAILED_RETRYABLE', code: job.failCode || 'UPLOAD_FAILED', hint: job.failHint || null }
  if (s === 'CANCELLED') return { kind: 'cancelled' }
  if (s === 'PROCESSING') return { kind: 'processing' }
  return { kind: 'working' }
}

/** Server fail code → an error the local classifier understands (so one set of rules covers both runners). */
export function errorFromServerJob(m) {
  const code = m.code
  const base = { code }
  if (code === 'VIDEO_TOO_LARGE') return Object.assign(new Error('Video too large'), { status: 413, ...base })
  if (code === 'UNSUPPORTED_FORMAT') return Object.assign(new Error('Unsupported format'), { status: 415, ...base })
  if (code === 'MODERATION_NOT_APPROVED') return Object.assign(new Error('Not approved'), { status: 400, code: 'CONTENT_REJECTED' })
  if (code === 'NETWORK_LOST') return Object.assign(new Error('Network error'), { status: 0, code: 'NETWORK' })
  if (code === 'SERVER_BUSY') return Object.assign(new Error('Busy'), { status: 503, code })
  return Object.assign(new Error(m.hint || code), { status: m.retryable ? 500 : 400, code })
}
