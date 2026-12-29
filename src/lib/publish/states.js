/* =========================================================
   PublishJob state machine (Create-flow brief §5.3) — pure.

   Only the transitions below are allowed; anything else is rejected (and logged by the manager). `REJECTED` is a
   MODERATION result; nothing is ever public before `PUBLISHED` (fail closed).
   ========================================================= */

export const JOB_STATES = [
  'DRAFT', 'PREPARING', 'COMPRESSING', 'UPLOADING', 'PROCESSING', 'MODERATION_PENDING', 'PUBLISHED',
  'PAUSED', 'FAILED_RETRYABLE', 'FAILED_FINAL', 'REJECTED', 'CANCELLED',
]

export const JOB_KINDS = ['POST', 'REEL', 'STORY', 'HIGHLIGHT', 'AVATAR', 'COVER', 'CHAT_ATTACHMENT']

/** i18n key (lib/createStrings.js) for each state's label. */
export const STATE_LABEL_KEY = {
  DRAFT: 'jobDraft', PREPARING: 'jobPreparing', COMPRESSING: 'jobCompressing', UPLOADING: 'jobUploading',
  PROCESSING: 'jobProcessing', MODERATION_PENDING: 'jobReview', PUBLISHED: 'jobPublished', PAUSED: 'jobPaused',
  FAILED_RETRYABLE: 'jobFailedRetry', FAILED_FINAL: 'jobFailedFinal', REJECTED: 'jobRejected', CANCELLED: 'jobCancelled',
}
export const KIND_LABEL_KEY = {
  POST: 'jobKindPost', REEL: 'jobKindReel', STORY: 'jobKindStory', HIGHLIGHT: 'jobKindHighlight',
  AVATAR: 'jobKindAvatar', COVER: 'jobKindCover', CHAT_ATTACHMENT: 'jobKindChat',
}

const T = {
  DRAFT:              ['PREPARING', 'CANCELLED'],
  PREPARING:          ['COMPRESSING', 'UPLOADING', 'PAUSED', 'FAILED_RETRYABLE', 'FAILED_FINAL', 'CANCELLED'],
  COMPRESSING:        ['UPLOADING', 'PAUSED', 'FAILED_RETRYABLE', 'FAILED_FINAL', 'CANCELLED'],
  UPLOADING:          ['PROCESSING', 'MODERATION_PENDING', 'PUBLISHED', 'PAUSED', 'FAILED_RETRYABLE', 'FAILED_FINAL', 'REJECTED', 'CANCELLED'],
  PROCESSING:         ['MODERATION_PENDING', 'PUBLISHED', 'FAILED_RETRYABLE', 'FAILED_FINAL', 'REJECTED', 'CANCELLED'],
  MODERATION_PENDING: ['PUBLISHED', 'REJECTED', 'FAILED_FINAL'],
  PAUSED:             ['PREPARING', 'COMPRESSING', 'UPLOADING', 'CANCELLED', 'FAILED_FINAL'],
  FAILED_RETRYABLE:   ['PREPARING', 'UPLOADING', 'CANCELLED', 'FAILED_FINAL'],
  FAILED_FINAL:       ['DRAFT', 'CANCELLED'],
  REJECTED:           [],
  PUBLISHED:          [],
  CANCELLED:          [],
}

export const canTransition = (from, to) => (T[from] || []).includes(to)
export const allowedFrom = (from) => [...(T[from] || [])]
export const isTerminal = (s) => s === 'PUBLISHED' || s === 'REJECTED' || s === 'CANCELLED'
/** Jobs the manager is (or will be) working on — drives the tracker and the logout guard. */
export const isActive = (s) => ['PREPARING', 'COMPRESSING', 'UPLOADING', 'PROCESSING', 'MODERATION_PENDING', 'PAUSED', 'FAILED_RETRYABLE'].includes(s)
/** States where bytes are moving or work is in flight (a cancel has something to stop). */
export const isRunning = (s) => ['PREPARING', 'COMPRESSING', 'UPLOADING', 'PROCESSING'].includes(s)

/** What the user can do next (button set) per state — the labels are i18n keys, the actions are manager methods. */
export function actionsFor(state, { failCode = null } = {}) {
  switch (state) {
    case 'DRAFT': return ['continue', 'remove']
    case 'PREPARING': case 'COMPRESSING': case 'PROCESSING': return ['cancel']
    case 'UPLOADING': return ['pause', 'cancel']
    case 'MODERATION_PENDING': return []
    case 'PUBLISHED': return ['view']
    case 'PAUSED': return ['resume', 'cancel']
    case 'FAILED_RETRYABLE': return ['retry', 'cancel']
    case 'FAILED_FINAL': return failCode === 'VIDEO_TOO_LARGE' ? ['trim', 'remove'] : failCode === 'UNSUPPORTED_FORMAT' ? ['chooseAnother', 'remove'] : ['remove']
    case 'REJECTED': return ['seeReason', 'appeal', 'remove']
    case 'CANCELLED': return ['remove']
    default: return []
  }
}
