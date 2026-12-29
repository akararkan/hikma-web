/* =========================================================
   Upload-error UX — the client half of the IMAGE moderation gate
   (backend: docs/moderation/image-moderation.md; client contract:
    docs/moderation/image-moderation-frontend.md)

   Every image a user uploads — post photos, stories, avatars, covers, chat
   pictures, GIFs, research figures, and the poster frame of every video — is
   scored for NSFW content server-side, inside the one ingest funnel. So there
   is NOTHING NEW TO CALL: every existing upload path (http.upload / uploadX
   and the chunked-session complete step alike) can now answer with exactly two
   new codes, and this module is the single source of truth for what a surface
   does with them.

     MEDIA_NSFW_BLOCKED (400)            — terminal. The same bytes score the
                                           same, so NEVER offer retry (including
                                           re-encoded/resized versions). Show the
                                           server's message at the file, keep the
                                           rest of the composer state intact.
     MEDIA_MODERATION_UNAVAILABLE (503)  — transient (admins set FAIL_CLOSED and
                                           the scorer is down). Offer "Try again"
                                           and KEEP the selected file so retry is
                                           one tap.

   Rules inherited from the text-moderation contract (lib/moderation.js):
   branch on err.code, never on message text; show the server's message
   verbatim (false positives — beach/medical/art photos — are expected, and
   the copy is tuned to leave room for that); never explain how detection
   works or what threshold applied.

   Three batch/timing traps every caller must know:
   - Multi-file requests roll back ATOMICALLY: if file 3 of 5 is blocked the
     whole request fails and nothing was stored. The response cannot say WHICH
     file tripped — surface the error against the batch and let the user drop
     the culprit, or upload sequentially where it matters.
   - Videos too: the poster frame is screened, so a video upload can return
     MEDIA_NSFW_BLOCKED exactly like an image.
   - Chunked sessions get the verdict at the COMPLETE step, i.e. after 100%
     progress — a progress UI must be able to go 100% → failed.

   There is deliberately NO "pending review" state to render: review-band
   images publish normally and are invisible to clients until a moderator
   rejects one, at which point the ASSET is deleted and its URL starts 404ing
   (the post/story/message row survives). That case is handled by the dead-media
   placeholders on every <img>, not by anything here.
   ========================================================= */
import { codeOf } from './errors.js'
import { isVideoUploadError, videoErrorText, currentVideoLang } from '../lib/videoLimit.js'
import { HEIC_UNSUPPORTED_MESSAGE } from '../lib/heic.js'

export const MEDIA_NSFW_BLOCKED = 'MEDIA_NSFW_BLOCKED'
export const MEDIA_MODERATION_UNAVAILABLE = 'MEDIA_MODERATION_UNAVAILABLE'

/* Fallbacks only — mirrors of MediaMessages.*_MSG, used when a proxy mangled
   the body. The server always sends `message` and its copy wins. Exported for
   the mock classifier (src/mock/handlers/moderation.js), which answers with
   these exact sentences so mock mode and the live wire can never disagree. */
export const NSFW_BLOCKED_FALLBACK =
  "This image appears to contain explicit content and can't be uploaded here."
export const SCREENING_DOWN_FALLBACK =
  'Image screening is temporarily unavailable — please try again in a moment.'

/** 400 — the gate refused the bytes; nothing was stored. Terminal. */
export function isNsfwBlocked(err) {
  return codeOf(err) === MEDIA_NSFW_BLOCKED
}

/** 503 — the scorer is down under FAIL_CLOSED. Retry after a few seconds. */
export function isScreeningDown(err) {
  return codeOf(err) === MEDIA_MODERATION_UNAVAILABLE
}

/**
 * The one switch a composer's catch block needs.
 * → `{ code, retryable, message }` for the two gate codes, null for everything
 * else (fall through to the surface's existing generic handling).
 *
 * `message` is the server's own sentence whenever one arrived — display it
 * verbatim and never concatenate detail onto it (a precise refusal is a
 * working oracle for probing the classifier).
 */
export function describeUploadError(err) {
  /* Video contract (413 VIDEO_TOO_LARGE, SIZE_MISMATCH, UNSUPPORTED_FORMAT, INVALID_VIDEO, DURATION_TOO_LONG): localized
     sentence, never retryable as-is (the same bytes fail the same way) except a size mismatch caused by a flaky connection. */
  if (isVideoUploadError(err)) {
    return { code: codeOf(err), retryable: codeOf(err) === 'SIZE_MISMATCH', message: videoErrorText(err, currentVideoLang()) }
  }
  /* HEIC/HEIF: the server refuses it; the browser could not convert it (lib/heic.js). Terminal for THIS file. */
  if (codeOf(err) === 'IMAGE_HEIC_UNSUPPORTED') {
    return { code: 'IMAGE_HEIC_UNSUPPORTED', retryable: false, message: err?.message || HEIC_UNSUPPORTED_MESSAGE }
  }
  if (isNsfwBlocked(err)) {
    return { code: MEDIA_NSFW_BLOCKED, retryable: false, message: err?.message || NSFW_BLOCKED_FALLBACK }
  }
  if (isScreeningDown(err)) {
    return { code: MEDIA_MODERATION_UNAVAILABLE, retryable: true, message: err?.message || SCREENING_DOWN_FALLBACK }
  }
  return null
}
