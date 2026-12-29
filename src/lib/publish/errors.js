/* =========================================================
   Classify a publish failure into the job state it should land in (Create-flow brief §5.6–§5.7) — pure.

   { state, code, messageKey, retryable, waitNetwork, authNeeded }
     state        FAILED_RETRYABLE | FAILED_FINAL | REJECTED | PAUSED | CANCELLED
     messageKey   a key of lib/createStrings.js (jobErr*)
   Moderation is a RESULT, not an error: a refusal becomes REJECTED with a neutral message and the server's reason code
   (no explicit detail is ever returned to the client). Everything unknown is retryable up to the attempt cap.
   ========================================================= */

const BLOCK_CODES = new Set(['CONTENT_REJECTED', 'CONTENT_BLOCKED_BY_POLICY', 'MEDIA_NSFW_BLOCKED'])
const REVIEW_CODES = new Set(['CONTENT_UNDER_REVIEW'])
const TOO_LARGE = new Set(['VIDEO_TOO_LARGE', 'SIZE_MISMATCH', 'FILE_TOO_LARGE', 'DURATION_TOO_LONG'])
const FORMAT = new Set(['CORRUPT_FILE', 'UNSUPPORTED_FORMAT', 'INVALID_VIDEO', 'UNSUPPORTED_MEDIA_TYPE', 'IMAGE_HEIC_UNSUPPORTED', 'MEDIA_TYPE_NOT_ALLOWED'])

export function classifyError(e, { online = true } = {}) {
  const status = Number(e?.status ?? 0)
  const code = String(e?.code || '')
  if (e?.name === 'AbortError') return { state: 'CANCELLED', code: 'ABORTED', messageKey: null, retryable: false }

  // A moderation verdict is a result (REJECTED), including the multipart-create 500 that wraps it.
  if (BLOCK_CODES.has(code) || (code === 'post_create_failed' && /community guidelines/i.test(e?.message || ''))) {
    return { state: 'REJECTED', code: code || 'CONTENT_REJECTED', messageKey: 'jobErrRejected', retryable: false }
  }
  if (REVIEW_CODES.has(code)) return { state: 'FAILED_RETRYABLE', code, messageKey: 'jobErrBusy', retryable: true }

  if (TOO_LARGE.has(code) || status === 413) return { state: 'FAILED_FINAL', code: code || 'VIDEO_TOO_LARGE', messageKey: 'jobErrTooLarge', retryable: false }
  if (FORMAT.has(code) || status === 415) return { state: 'FAILED_FINAL', code: code || 'UNSUPPORTED_FORMAT', messageKey: 'jobErrFormat', retryable: false }

  if (status === 401) return { state: 'PAUSED', code: code || 'AUTH', messageKey: 'jobErrNetwork', retryable: true, authNeeded: true }

  // No response at all (XHR onerror → status 0 'NETWORK', or a fetch TypeError): wait for the network.
  if (status === 0 && (code === 'NETWORK' || e instanceof TypeError || /network|failed to fetch|load failed/i.test(String(e?.message || '')))) {
    return { state: 'PAUSED', code: 'NETWORK', messageKey: 'jobErrNetwork', retryable: true, waitNetwork: true }
  }
  if (!online) return { state: 'PAUSED', code: 'NETWORK', messageKey: 'jobErrNetwork', retryable: true, waitNetwork: true }

  if (status === 429 || status === 503 || code === 'RATE_LIMITED') {
    return { state: 'FAILED_RETRYABLE', code: code || 'BUSY', messageKey: 'jobErrBusy', retryable: true, retryAfterSeconds: e?.retryAfterSeconds ?? null }
  }
  if (status >= 500 || status === 408 || status === 504) return { state: 'FAILED_RETRYABLE', code: code || `HTTP_${status}`, messageKey: 'jobErrBusy', retryable: true }

  // 4xx the user cannot fix by waiting (validation, forbidden): final, with the server's own sentence available.
  if (status >= 400) return { state: 'FAILED_FINAL', code: code || `HTTP_${status}`, messageKey: 'jobErrGeneric', retryable: false }
  return { state: 'FAILED_RETRYABLE', code: code || 'UNKNOWN', messageKey: 'jobErrGeneric', retryable: true }
}
