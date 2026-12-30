/* =========================================================
   API barrel — single import surface for the whole app.
     import { api } from '../api'
   ========================================================= */
export { API_BASE, assetUrl, session } from './config.js'
export { http, ApiError, setStepUpPrompt } from './http.js'
/* Error taxonomy (frontend-error-handling.md): branch on codes via these
   predicates, display via errorText, count down via cooldownSecondsFrom —
   never string-match `message` and never hardcode copy the backend sends. */
export {
  codeOf, detailsOf, isNotFound, isDuplicate, duplicateField, isConflict, isVersionConflict, isFieldNotEditable, isCoverInvalid, isNotOwner, isOffline,
  isRateLimited, isStepUp, isTransient, isNetworkError, isClientBug,
  isUnhydratedParam, needsLargeAudienceConfirm, cooldownSecondsFrom,
  fieldErrorMap, traceRef, errorText, logApiError,
} from './errors.js'
export { openStream, applyPostDelta, applyResearchDelta } from './realtime.js'
export {
  convoFrom, msgFrom, memberFrom, requestFrom, participantFrom,
  settingsFrom, scheduledFrom, pollFrom, draftFrom,
} from './chat.js'
export { SEARCH_TYPES, CURSOR_HEAD, hitHref } from './search.js'
export {
  VISIBILITY_LEVELS, VISIBILITY_LABELS, PRIVACY_GROUPS, PRESENCE_POLICIES,
  NOTIFICATION_CHANNELS, CHANNEL_LABELS, NOTIFICATION_GROUPS, LOCKED_NOTIFICATION_TYPES,
  DND_DAYS, REPORT_TARGET_TYPES, REPORT_REASONS, REPORT_OUTCOME_LABELS,
  MEDIA_TIERS, POLICY_KEYS,
} from './settings.js'
export { OTP_PURPOSES } from './security.js'
export { MEDIA_STATUS_FAILED } from './media.js'
export { REINDEX_CORPORA } from './admin.js'
export {
  MODERATION_REDACTED, REDACTED_ENTITY_TYPES, isRedactedText, isRedactedType,
  MODERATION_STATUSES, MODERATION_VERDICTS, MODERATED_ENTITY_TYPES, MODERATION_LABELS,
  FALLBACK_POLICIES, MODEL_VERSION_STATUSES, TRAINING_SOURCES, REASON_CODES,
  BLOCKLIST_SEVERITIES, REVIEW_SORTS, QUEUE_SOURCES, QUEUE_BULK_ACTIONS, REQUIRES_STEP_UP,
  entityTypeName, entityTypeKey, labelsTo, goldenLabelsOf, isImageCase,
} from './moderation.js'
export {
  MEDIA_NSFW_BLOCKED, MEDIA_MODERATION_UNAVAILABLE,
  isNsfwBlocked, isScreeningDown, describeUploadError,
} from './uploadErrors.js'
export * as adapters from './adapters.js'
export { FEED_SURFACE } from './feed.js'
export { publicApi, PublicNotAvailable, isNotAvailable, isOfflineError, isRateLimitedError } from './publicApi.js'

import { auth } from './auth.js'
import { signup } from './signup.js'
import { onboarding } from './onboarding.js'
import { users, closeFriends } from './users.js'
import { posts } from './posts.js'
import { reels } from './reels.js'
import { feed } from './feed.js'
import { stories, highlights, closeCircle } from './stories.js'
import { sounds } from './sounds.js'
import { qna } from './qna.js'
import { research } from './research.js'
import { search } from './search.js'
import { tags } from './tags.js'
import { searchV2, tagsV2 } from './searchV2.js'
import { activity } from './activity.js'
import { activityManage } from './activityManage.js'
import { mentions } from './mentions.js'
import { notifications } from './notifications.js'
import { notificationsV2 } from './notificationsV2.js'
import { share } from './share.js'
import { chat } from './chat.js'
import { admin } from './admin.js'
import { moderation } from './moderation.js'
import { textmod } from './textmod.js'
import { settings } from './settings.js'
import { security } from './security.js'
import { media } from './media.js'
import { chatMedia } from './chatMedia.js'
import { chatGroups } from './chatGroups.js'
import { chatEvents } from './chatEvents.js'
import { reelsViewer, collections as savedCollections } from './reelsViewer.js'
import { publicApi } from './publicApi.js'

export const api = {
  auth, signup, onboarding, users, posts, reels, feed, stories,
  // Reels viewer contract (backend docs/feed/REELS_VIEWER.md) with legacy fallbacks.
  reelsViewer, savedCollections, closeFriends, closeCircle, highlights, sounds,
  qna, research, search, tags,
  // Tag & search engine v2 (docs/search/TAG_SEARCH.md): /search/v2, suggest, trending, history, feedback, tag pages.
  searchV2, tagsV2,
  activity,
  // Your activity, manage side (docs/activity-manage): Posts / Comments / Likes lists, counts, bulk delete / unlike / restore.
  activityManage,
  mentions, notifications, chat,
  // Notifications v2 (inbox cursor/filter, seen vs read, controls) + share/links — docs/notifications/WEB.md.
  notificationsV2, share,
  // Search-index maintenance (ROLE_ADMIN only).
  admin,
  // Automated-moderation console (ADMIN/MODERATOR, some routes widen to
  // ANALYST): review queue, decision-engine settings, classifier registry, and
  // the pre-existing reactive queue + keyword blocklist. Seven writes need a
  // step-up marker — wrap those in security.withStepUp (see REQUIRES_STEP_UP).
  moderation,
  // Text moderation v2, the AUTHOR'S half (docs/moderation/DESIGN.md): advisory check, my decisions, appeals.
  textmod,
  // Settings module (SETTINGS docs): cosmetics + privacy resolver + presence +
  // discovery/QR + consent + notification matrix + storage + data + safety + app.
  settings,
  // Security surface: sessions, 2FA, login history, step-up, phone/OTP.
  security,
  // Media upload pipeline (upload-intent → PUT → complete → poll).
  media,
  // Chat attachments / voice / location / link previews / preferences (docs/chat/CHAT_MEDIA_LOCATION.md).
  chatMedia,
  // Group chat v2: permissions, invites, bans, join requests, gallery, counters, audit (docs/chat/CHAT_GROUPS.md).
  chatGroups,
  chatEvents,
  // Guest mode (docs/guest/BRIEF.md): the credential-free /api/v1/public reads — the ONE seam for what a visitor sees.
  guest: publicApi,
}
