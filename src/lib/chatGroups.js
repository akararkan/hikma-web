/* =========================================================
   Group chat — the pure half.
   ---------------------------------------------------------
   Presets and labels, the permission reading the UI greys controls from,
   send-denial copy, system-message rendering (key + params + plural + bidi
   isolates), member ordering and jump targets. The server enforces every
   rule (docs/chat/CHAT_GROUPS.md §3); this module only decides what to SHOW.
   No DOM, no network — unit-tested with `node --test`.
   ========================================================= */
import { isolate } from './chatMedia.js'
import { pluralCategory } from './plural.js'

/** Permissions the UI reads from `GET …/group/settings` → `myPermissions`; a missing key is `false`. */
export const PERMISSION_KEYS = [
  'sendMessages', 'sendMedia', 'sendLinks', 'createPolls', 'addMembers', 'editInfo', 'pinMessages',
  'createInviteLink', 'resetInviteLink', 'changeSettings', 'deleteAnyMessage', 'banMembers',
  'approveJoinRequests', 'mentionEveryone', 'viewAuditLog', 'transferOwnership', 'deleteGroup',
]

/** Normalise the server's `myPermissions` so callers can read any key without a guard. */
export function permsOf(res) {
  const raw = res?.myPermissions || {}
  const out = {}
  for (const k of PERMISSION_KEYS) out[k] = !!raw[k]
  out.role = res?.myRole || 'MEMBER'
  out.isStaff = out.role === 'OWNER' || out.role === 'ADMIN'
  return out
}

/* ---- presets (the server accepts only these values) ---- */
export const SLOW_MODE_PRESETS = [
  { seconds: 0, label: 'Off' }, { seconds: 10, label: '10 seconds' }, { seconds: 30, label: '30 seconds' },
  { seconds: 60, label: '1 minute' }, { seconds: 300, label: '5 minutes' },
]
export const DISAPPEARING_PRESETS = [
  { seconds: 0, label: 'Off' }, { seconds: 86_400, label: '24 hours' },
  { seconds: 604_800, label: '7 days' }, { seconds: 7_776_000, label: '90 days' },
]
export const HISTORY_MODES = [
  { value: 'OFF', label: 'Hidden', hint: 'New members see only what is sent after they join.' },
  { value: 'LAST_50', label: 'Last 50 messages', hint: 'New members see the 50 most recent messages.' },
  { value: 'ALL', label: 'Everything', hint: 'New members see the whole history.' },
]
export const WHO_CAN = [
  { value: 'ALL_MEMBERS', label: 'All members' },
  { value: 'ADMINS_ONLY', label: 'Only admins' },
]
export const NEW_MEMBER_RESTRICT_PRESETS = [
  { minutes: 0, label: 'Off' }, { minutes: 10, label: '10 minutes' }, { minutes: 60, label: '1 hour' }, { minutes: 1440, label: '24 hours' },
]
export const PIN_EXPIRY_PRESETS = [
  { hours: 0, label: 'Until I unpin it' }, { hours: 24, label: '24 hours' }, { hours: 168, label: '7 days' }, { hours: 720, label: '30 days' },
]
export const INVITE_EXPIRY_PRESETS = [
  { hours: 0, label: 'Never' }, { hours: 24, label: '24 hours' }, { hours: 168, label: '7 days' }, { hours: 720, label: '30 days' },
]
export const INVITE_USE_PRESETS = [
  { uses: 0, label: 'Unlimited' }, { uses: 1, label: '1 use' }, { uses: 10, label: '10 uses' }, { uses: 50, label: '50 uses' }, { uses: 100, label: '100 uses' },
]
export const MUTE_OPTIONS = [
  { value: '8h', label: 'For 8 hours' }, { value: '1w', label: 'For 1 week' }, { value: 'always', label: 'Always' }, { value: 'off', label: 'Unmute' },
]

export function labelOf(list, key, value) {
  return list.find(x => x[key] === value)?.label || String(value ?? '')
}

/* ---- error copy for the codes the group API documents (English; the four-language catalog is for system messages) ---- */
const GROUP_ERRORS = {
  ANNOUNCEMENT_MODE: 'Only admins can send messages in this group.',
  MEDIA_ADMINS_ONLY: 'Only admins can send photos, files and voice messages here.',
  LINKS_ADMINS_ONLY: 'Only admins can send links here.',
  POLLS_ADMINS_ONLY: 'Only admins can create polls here.',
  NEWCOMER_LIMIT: "New members can't send links or media yet. Try again in a little while.",
  EVERYONE_ADMINS_ONLY: 'Only admins can mention everyone.',
  READ_ONLY: "You're muted in this group — you can read, but not post.",
  EDIT_WINDOW_EXPIRED: 'This message can no longer be edited.',
  DELETE_WINDOW_EXPIRED: 'This message can no longer be deleted for everyone.',
  PIN_LIMIT: 'You can pin up to 3 messages.',
  GROUP_FULL: 'This group is full.',
  INVITE_INVALID: 'This invite link is invalid or has expired.',
  INVITATION_INVALID: 'This invitation is no longer valid.',
  ANONYMOUS_POLL: 'Votes in this poll are anonymous.',
  SLOW_MODE_VALUE: 'Choose one of the slow-mode options.',
}
/** True when `code` is one of the group codes this module has copy for. */
export function isGroupErrorCode(code) { return !!code && Object.prototype.hasOwnProperty.call(GROUP_ERRORS, code) }
export function groupErrorText(err, fallback) {
  const code = err?.code || err?.errorCode
  return GROUP_ERRORS[code] || fallback || err?.message || 'Something went wrong.'
}

/**
 * Why the composer is locked for me in this group, or null when it is open. `perms` comes from permsOf(); the server
 * is still the authority — this only avoids a doomed send.
 */
export function composerLockReason({ perms, myStatus }) {
  if (myStatus && myStatus !== 'ACTIVE' && myStatus !== 'RESTRICTED') return "You're no longer a member of this group."
  if (myStatus === 'RESTRICTED') return GROUP_ERRORS.READ_ONLY
  if (perms && perms.sendMessages === false && !perms.isStaff) return GROUP_ERRORS.ANNOUNCEMENT_MODE
  return null
}

/** Which attach-menu entries a member may use in a group (media, polls). */
export function attachAllowed(perms) {
  if (!perms) return { media: true, polls: true, links: true }
  return { media: perms.sendMedia !== false, polls: perms.createPolls !== false, links: perms.sendLinks !== false }
}

/* ---- slow mode ---- */
/** Seconds left on a local slow-mode clock, given when I last sent. */
export function slowModeLeft(lastSentAtMs, windowSeconds, nowMs = Date.now()) {
  if (!windowSeconds || !lastSentAtMs) return 0
  return Math.max(0, Math.ceil((lastSentAtMs + windowSeconds * 1000 - nowMs) / 1000))
}

/* ---- mentions ---- */
/** True when the draft mentions everyone (so the UI can warn that it rings every member). */
export function mentionsEveryone(text) {
  return /(^|[\s(])@everyone\b/i.test(String(text || ''))
}

/** The `@query` being typed at the caret, or null. */
export function activeMentionQuery(text, caret) {
  const upto = String(text || '').slice(0, caret ?? String(text || '').length)
  const m = /(^|[\s(])@([\p{L}\p{N}_.]{0,32})$/u.exec(upto)
  return m ? { query: m[2], start: upto.length - m[2].length - 1 } : null
}

/* ---- members ---- */
const ROLE_RANK = { OWNER: 0, ADMIN: 1, MEMBER: 2 }
/** Owner first, then admins, then members; names compared with the reader's collation (Arabic / Kurdish aware). */
export function sortMembers(list, locale = 'en') {
  let collator
  try { collator = new Intl.Collator(locale, { sensitivity: 'base', numeric: true }) } catch { collator = new Intl.Collator('en') }
  return list.slice().sort((a, b) => {
    const r = (ROLE_RANK[a.role] ?? 3) - (ROLE_RANK[b.role] ?? 3)
    if (r) return r
    return collator.compare(a.fullName || a.username || '', b.fullName || b.username || '')
  })
}

/** What a staff member may do to a given member (mirrors the server matrix; the server enforces it). */
export function memberActions({ myRole, theirRole, adminsCanPromote = false, isMe = false }) {
  if (isMe || theirRole === 'OWNER') return { remove: false, ban: false, promote: false, demote: false, transfer: false }
  const owner = myRole === 'OWNER'
  const admin = myRole === 'ADMIN'
  return {
    remove: owner || (admin && theirRole === 'MEMBER'),
    ban: owner || (admin && theirRole === 'MEMBER'),
    promote: theirRole === 'MEMBER' && (owner || (admin && adminsCanPromote)),
    demote: owner && theirRole === 'ADMIN',
    transfer: owner,
  }
}

/* ---- counters / jump targets ---- */
/** The buttons the thread offers: jump to my first unread, jump to my first mention. */
export function jumpTargets(counters) {
  if (!counters) return []
  const out = []
  if (counters.mentions > 0 && counters.firstMentionMessageId) out.push({ kind: 'MENTION', messageId: counters.firstMentionMessageId, count: counters.mentions })
  if (counters.unread > 0) out.push({ kind: 'UNREAD', afterMessageId: counters.lastReadMessageId ?? null, count: counters.unread })
  return out
}

/* ---- system messages ---- */
/** Language code the group catalog is served in (`GET /chat/i18n/groups?lang=`). */
export function catalogLang(lang) {
  const l = String(lang || 'en').toLowerCase()
  if (l.startsWith('ar')) return 'ar'
  if (l === 'ku' || l.startsWith('ckb')) return 'ckb'
  if (l.startsWith('kmr') || l === 'ku-latn') return 'kmr'
  return 'en'
}

/**
 * Render a SYSTEM message from `systemParams` ({ k, p }) and the catalog (`strings`). Plural form is picked with
 * Intl.PluralRules (`k + '.' + category`, then the bare key). Every inserted name/number is wrapped in a Unicode
 * isolate so mixed-script names cannot reorder their neighbours. Returns null when nothing matches → the caller shows
 * the server's English `body` fallback.
 */
export function renderSystemMessage(systemParams, strings, lang = 'en') {
  if (!systemParams || !strings) return null
  let parsed = systemParams
  if (typeof systemParams === 'string') {
    try { parsed = JSON.parse(systemParams) } catch { return null }
  }
  const key = parsed?.k
  if (!key) return null
  const params = parsed.p || {}
  let template = strings[key]
  if (params.n != null) {
    const category = pluralCategory(catalogLang(lang), Number(params.n))
    template = strings[`${key}.${category}`] ?? strings[`${key}.other`] ?? template
  }
  if (!template) return null
  return String(template).replace(/\{(\w+)\}/g, (_, name) => {
    if (params[name] == null) return `{${name}}`
    return name === 'n' || name === 'duration' ? String(params[name]) : isolate(params[name])
  })
}

/** Strip the isolates again for a plain-text surface (aria-label, notification preview). */
export function plainText(s) { return String(s ?? '').replace(/[\u2066-\u2069]/g, '') }

/* ---- audit log ---- */
const AUDIT_LABELS = {
  MEMBER_ADDED: 'Member added', MEMBER_REMOVED: 'Member removed', MEMBER_BANNED: 'Member banned', MEMBER_UNBANNED: 'Ban lifted',
  MEMBER_LEFT: 'Member left', ROLE_CHANGED: 'Role changed', OWNERSHIP_TRANSFERRED: 'Ownership transferred',
  SETTINGS_CHANGED: 'Settings changed', INFO_CHANGED: 'Group info changed', INVITE_RESET: 'Invite link reset',
  INVITE_CREATED: 'Invite link created', JOIN_APPROVED: 'Join request approved', JOIN_DECLINED: 'Join request declined',
  MESSAGE_PINNED: 'Message pinned', MESSAGE_UNPINNED: 'Message unpinned', MESSAGE_DELETED_BY_ADMIN: 'Message removed by an admin',
  DISAPPEARING_CHANGED: 'Disappearing timer changed',
}
export function auditLabel(action) {
  return AUDIT_LABELS[action] || String(action || '').toLowerCase().replace(/_/g, ' ').replace(/^./, c => c.toUpperCase())
}

/* ---- invite links ---- */
/** The public join URL for an invite token (the web's own /join/:token route). */
export function inviteUrl(token, origin) {
  const base = origin || (typeof location !== 'undefined' ? location.origin : '')
  return `${base}/join/${encodeURIComponent(token)}`
}

/** Pull the token out of a pasted invite URL or a bare token. */
export function tokenFromInput(input) {
  const s = String(input || '').trim()
  const m = /\/join\/([^/?#\s]+)/.exec(s)
  return decodeURIComponent(m ? m[1] : s)
}
