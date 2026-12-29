/* =========================================================
   Chat service — /api/v1 messaging (conversations, messages,
   members, requests, presence + the single per-user SSE stream)
   ---------------------------------------------------------
   Two storage engines sit behind this one module, and they page
   differently — the shapes below are NOT interchangeable:
     - conversations / members / requests → Postgres, Spring `Page`
       (page/size) → normalised to { items, total, hasMore, page }
     - messages → Cassandra, CURSOR paging (limit clamped 1..100)
       → { items, nextCursor, hasMore }, newest → older

   Wire ids: conversations/users are UUIDs; `messageId` is a 64-bit
   Snowflake — an 18-digit long that does NOT fit in a JS number
   (355456387759665152 comes back out of a double as …150, and the
   backend 404s that). So message ids stay EXACT DECIMAL STRINGS:
   http.js quotes them at parse time, `mid()` normalises them, and
   ordering/dedupe/gap-sync go through cmpId/maxId/gteId (./ids.js).
   Never `-`, `>=` or Math.max on a message id.

   Counters (unread, reaction counts) are deliberately ABSENT from
   SSE payloads — consumers apply +1/-1 deltas locally, exactly like
   the posts/research realtime model in realtime.js.
   ========================================================= */
import { http, parseJson } from './http.js'
import { mockEnabled } from '../mock/flag.js'
import { API_BASE, assetUrl, session } from './config.js'
import { authorFrom, handleOf, timeAgo } from './adapters.js'
import { mid } from './ids.js'
import { eventFrom } from '../lib/chatEventsModel.js'
import { shareCardFrom } from './share.js'
/* ---------- small shared helpers ---------- */

/** Spring `Page` → the list shape the rest of the app uses (same as users.js). */
const pageOf = (res, map) => ({
  items: (res?.content || res || []).map(map),
  total: res?.totalElements ?? null,
  hasMore: res ? !res.last : false,
  page: res?.number ?? 0,
})

/* Message ids are Snowflakes — 18-digit longs that do NOT fit in a JS number.
   `mid()` (./ids.js) keeps them as their exact decimal string; ordering and
   high-water comparisons go through cmpId/maxId/gteId, never `-`/`>=`. */

/** The backend clamps message page size to 1..100 — clamp here too so a caller
 *  typo becomes a sane request instead of a 400. */
const clampLimit = (n, dflt = 40) => Math.min(100, Math.max(1, Number(n) || dflt))

/* =========================================================
   Adapters — DTO → view shape. Every adapter attaches a resolved
   `_author`-style object so <Avatar>/<Verify> render unchanged.
   ========================================================= */

/** MessageMedia → view media. Backend media URLs are RELATIVE → assetUrl them
 *  or <img>/<video>/<audio> would resolve them against the frontend origin. */
function mediaFrom(m) {
  /* The multipart classifier NOW labels audio/* uploads VOICE (messages.md
     §2.2) — but the AUDIO→VOICE and FILE-with-audio-mime→VOICE rescues stay:
     every row stored before that change (and any deploy still running the old
     classifier) carries AUDIO, or FILE for a container the old classifier did
     not recognise (m4a from Safari/newer Chrome, ogg from Firefox). Normalised
     here so every surface (player, reply strip, starred, pinned label) treats
     audio as playable with one rule: a scrubber and a speed control beat a
     bare download for ANY audio. */
  const audioMime = /^audio\//i.test(m?.mime || '')
  /* Belt for rows the mime rule cannot reach: uploads from the broken
     mp4-first recorder window (and any server that stored no mime) are only
     recognisable by name. Bare audio extensions are unambiguous; `.webm` is
     both a video and an audio container, so it only counts when it wears the
     recorder's own `voice-<ts>` prefix. */
  const audioName = /\.(m4a|mp3|ogg|oga|opus|aac|wav|weba)$/i.test(m?.fileName || '')
    || /^voice-\d+\.webm$/i.test(m?.fileName || '')
  return {
    kind: (m?.kind === 'AUDIO' || (m?.kind === 'FILE' && (audioMime || audioName)))
      ? 'VOICE' : (m?.kind || 'FILE'),   // IMAGE | VIDEO | VOICE | FILE
    storageKey: m?.storageKey || null,
    url: assetUrl(m?.url || null),
    thumbnailKey: m?.thumbnailKey || null,
    thumbnailUrl: assetUrl(m?.thumbnailUrl || null),
    mime: m?.mime || '',
    bytes: m?.bytes ?? 0,
    width: m?.width ?? null,
    height: m?.height ?? null,
    durationMs: m?.durationMs ?? null,
    waveform: m?.waveform || null,              // VOICE: sampled amplitudes for the scrubber
    /* The chat_attachments id (null on legacy refs) — the voice player reports "heard" with it, view-once opens with it. */
    attachmentId: m?.attachmentId || null,
    fileName: m?.fileName || '',
    altText: m?.altText || '',
    /* READY | DELETED | BLOCKED (null on legacy refs and realtime frames). DELETED/BLOCKED arrive with no url/key/thumb:
       the bytes are gone (deleted for everyone, expired, an admin take-down, a later scan) — render a placeholder. */
    state: m?.state || null,
    gone: m?.state === 'DELETED' || m?.state === 'BLOCKED',
    /* View-once photo / voice (backend §15.2): no url ever rides on the ref — the recipient opens it once.
       viewOnceStatus: recipient AVAILABLE | OPENED | EXPIRED · sender SENT | OPENED (≥ 1 recipient opened). */
    viewOnce: m?.viewOnce === true,
    viewOnceStatus: m?.viewOnceStatus || null,
    /* Optimized chat photo (backend §16, image pipeline ACTIVE only): presigned private `opt*` URLs + placeholders.
       Never present on view-once / DELETED / BLOCKED refs; absent → render `url` as before. */
    variants: chatVariantsFrom(m),
    thumbhash: m?.viewOnce || m?.state === 'DELETED' || m?.state === 'BLOCKED' ? null : (m?.thumbhash || null),
    dominantColor: m?.viewOnce || m?.state === 'DELETED' || m?.state === 'BLOCKED' ? null : (m?.dominantColor || null),
  }
}

/** Presigned variant map of a chat photo (absolute already; assetUrl keeps relative ones working). */
function chatVariantsFrom(m) {
  const raw = m?.variants
  if (!raw || m?.viewOnce || m?.state === 'DELETED' || m?.state === 'BLOCKED') return null
  const out = {}
  for (const k of Object.keys(raw)) if (raw[k]) out[k] = assetUrl(raw[k])
  return Object.keys(out).length ? out : null
}

/** PollResponse → view poll (the in-POST poll; story A/B polls are separate).
 *  Quiz `correctOptionIndex`/`explanation` are withheld by the server until the
 *  viewer votes or the poll closes, so `null` there means "not yet revealed",
 *  never "no correct answer" — `revealed` says which it is. */
export function pollFrom(dto) {
  if (!dto) return null
  const options = (dto.options || []).map((o, i) => ({
    index: o?.index ?? i,
    text: o?.text || '',
    voterCount: o?.voterCount ?? 0,
  }))
  const total = dto.totalVoters ?? 0
  const myVotes = (dto.myVotes || []).map(Number)
  return {
    question: dto.question || '',
    options: options.map(o => ({
      ...o,
      // Share of voters, not of votes — with multi-answer polls those differ.
      pct: total > 0 ? Math.round((o.voterCount / total) * 100) : 0,
      mine: myVotes.includes(o.index),
    })),
    allowsMultipleAnswers: !!dto.allowsMultipleAnswers,
    anonymous: dto.anonymous !== false,
    quiz: !!dto.quiz,
    correctOptionIndex: dto.correctOptionIndex ?? null,
    explanation: dto.explanation || '',
    closed: !!dto.closed,
    closesAt: dto.closesAt || null,        // the deadline, if any — render a countdown and treat as closed after it
    totalVoters: total,
    myVotes,
    voted: myVotes.length > 0,
    revealed: !!dto.closed || myVotes.length > 0,
  }
}

/** `systemParams` arrives as a JSON string; a bad payload must never break the thread. */
function parseSystemParams(raw) {
  if (!raw) return null
  if (typeof raw === 'object') return raw
  try { return JSON.parse(raw) } catch { return null }
}

/** LocationDto — round-tripped verbatim by the server. */
function locationFrom(l) {
  if (!l) return null
  return {
    latitude: l.latitude, longitude: l.longitude,
    name: l.name || '', address: l.address || '',
    live: !!l.live, livePeriodSeconds: l.livePeriodSeconds ?? null,
    /* CH1 additions (all optional): the device's reported accuracy, whether the sender chose "approximate" (the server
       already rounded the coordinates), a mocked-position flag the server turned into `unverified`, and — for a live
       share — the session id and end time. A LIVE_LOCATION message carries NO coordinates by design. */
    accuracyMeters: l.accuracyMeters ?? null,
    approximate: !!l.approximate,
    unverified: !!l.unverified,
    sessionId: l.sessionId || null,
    endsAt: l.endsAt || null,
  }
}

/** ContactDto — `userId` is set when the contact is a platform user. */
function contactFrom(c) {
  if (!c) return null
  const fullName = [c.firstName, c.lastName].filter(Boolean).join(' ').trim()
  return {
    phone: c.phone || '', firstName: c.firstName || '', lastName: c.lastName || '',
    userId: c.userId || null,
    fullName: fullName || c.phone || 'Contact',
  }
}

/** MessageResponse → view message. */
export function msgFrom(dto) {
  if (!dto) return null
  const sender = authorFrom({ id: dto.senderId, username: dto.senderUsername, fullName: dto.senderFullName })
  const type = dto.type || 'TEXT'
  return {
    id: mid(dto.messageId),
    conversationId: dto.conversationId || null,
    senderId: dto.senderId || null,
    sender,
    type,
    body: dto.body || '',
    media: (dto.media || []).map(mediaFrom),
    replyToId: mid(dto.replyToId),
    replyTo: dto.replyTo
      ? {
          messageId: mid(dto.replyTo.messageId),
          senderId: dto.replyTo.senderId || null,
          type: dto.replyTo.type || 'TEXT',
          snippet: dto.replyTo.snippet || '',
          deleted: !!dto.replyTo.deleted,
          limited: dto.replyTo.limited === true,   // the QUOTED message sits behind a warning: its words must not leak through the quote
        }
      : null,
    forwardedFrom: dto.forwardedFrom || null,
    mentions: dto.mentions || [],
    reactions: (dto.reactions || []).map(r => ({
      emoji: r?.emoji || '',
      count: r?.count ?? 0,
      reactedByMe: !!r?.reactedByMe,
    })),
    editedAt: dto.editedAt || null,
    /* Text moderation v2. `limited`: the recipient sees a placeholder with Show (and the sender a quiet note). `hint`: the send answer's
       one-line nudge for the SENDER ("mod.nudgeSent"); never stored, never shown to anyone else. Held text is not a thing in chat. */
    ...(dto.limited === true ? { limited: true } : null),
    ...(typeof dto.hint === 'string' && dto.hint.startsWith('mod.') ? { hint: dto.hint } : null),
    deleted: !!dto.deleted,
    /* Who tombstoned it, when the server says so. The REST page does not
       carry it today (the field is read opportunistically under three
       plausible names), so the bubble's copy has to stay impersonal when it
       is null rather than assuming the sender removed their own message —
       in a group an admin very often did. The live `message.deleted` frame
       DOES carry an actor, and useThread stamps it from there. */
    deletedBy: dto.deletedBy || dto.deletedByUserId || dto.deletedByUser?.userId || null,
    // Per-VIEWER bookmark: the same row is `true` for me and `false` for
    // everyone else. Computed server-side at read time via a bulk lookup.
    starred: !!dto.starred,
    systemEvent: dto.systemEvent || null,
    /* SYSTEM messages: { k: 'chat.group.member_added', p: { actor, target, n, … } } — rendered with the group catalog
       (lib/chatGroups.renderSystemMessage); `body` stays the English fallback. Null on every other type. */
    systemParams: parseSystemParams(dto.systemParams),
    createdAt: dto.createdAt || null,
    /* REMOVED_BY_ADMIN is the marker on a TOMBSTONE (an admin deleted a member's message), not a timeline notice. */
    isSystem: type === 'SYSTEM' || (!!dto.systemEvent && dto.systemEvent !== 'REMOVED_BY_ADMIN'),
    time: timeAgo(dto.createdAt),               // convenience label; bubbles may format their own

    /* ---- typed payloads (present only for their own `type`) ---- */
    poll: pollFrom(dto.poll),
    location: locationFrom(dto.location),
    contact: contactFrom(dto.contact),
    /* A shared post / reel / profile arrives as a reference card (docs/notifications contract §6); null for every other type. */
    share: shareCardFrom(dto.share),
  }
}

/** ConversationResponse → view conversation. */
export function convoFrom(dto) {
  if (!dto) return null
  const type = dto.type || 'DIRECT'
  const isGroup = type === 'GROUP'
  // The private "Saved messages" self-chat (one member, the owner) — titled from the type, never from a peer.
  const isSaved = type === 'SAVED'
  // DMs render as a person (avatar + verify); groups render as a title + group art.
  const peer = dto.peer
    ? authorFrom({ id: dto.peer.userId, username: dto.peer.username, fullName: dto.peer.fullName })
    : null
  const mutedUntil = dto.mutedUntil || null
  const at = dto.lastMessageAt || dto.createdAt || null
  const markedUnread = !!dto.markedUnread
  return {
    id: dto.id,
    type,
    isGroup,
    isSaved,
    title: dto.title || '',
    description: dto.description || '',
    avatarUrl: assetUrl(dto.avatarUrl || null),
    avatarKey: dto.avatarKey || null,
    ownerId: dto.ownerId || null,
    memberCount: dto.memberCount ?? (isGroup ? 0 : 2),
    lastMessageId: mid(dto.lastMessageId),
    lastMessageAt: dto.lastMessageAt || null,
    lastMessagePreview: dto.lastMessagePreview || '',
    settings: dto.groupSettings || null,
    // 0 = off. Anything above is the per-message Cassandra TTL applied to
    // messages sent AFTER the timer was set (existing rows are untouched).
    disappearingSeconds: dto.disappearingSeconds ?? 0,
    /* Slow mode throttles NON-ADMIN members to one message per window; the
       owner and admins are exempt, so this number alone never tells the
       composer whether to count down — pair it with `myRole`. 0 = off. */
    slowModeSeconds: dto.groupSettings?.slowModeSeconds ?? 0,
    myRole: dto.myRole || 'MEMBER',
    myStatus: dto.myStatus || 'ACTIVE',
    lastReadMessageId: mid(dto.lastReadMessageId),
    lastDeliveredMessageId: mid(dto.lastDeliveredMessageId),
    unreadCount: dto.unreadCount ?? 0,
    // `markedUnread` forces the dot on even with a zero count (POST …/unread).
    hasUnread: dto.hasUnread ?? ((dto.unreadCount ?? 0) > 0 || markedUnread),
    markedUnread,
    /* The peer's own markers, so re-opening a DM paints the right tick on my
       history immediately instead of showing a lone "Sent" until the peer
       happens to emit a fresh receipt. `null` when either side has read
       receipts off — that is a privacy answer, not a missing value. */
    peerLastReadMessageId: mid(dto.peerLastReadMessageId),
    peerLastDeliveredMessageId: mid(dto.peerLastDeliveredMessageId),
    mutedUntil,
    // `mutedUntil` is an instant, not a flag — a past value means the mute lapsed.
    muted: !!mutedUntil && new Date(mutedUntil).getTime() > Date.now(),
    /* Server-backed mention state (backend CHAT_GROUPS §12): "mentions only" mute, the unread mention badge, and the
       two jump targets — the oldest unread mention, and the read marker to load AFTER for "jump to first unread". */
    mentionsOnly: !!dto.mentionsOnly,
    unreadMentionCount: dto.unreadMentionCount ?? 0,
    firstUnreadMentionMessageId: mid(dto.firstUnreadMentionMessageId),
    jumpToUnreadAfterMessageId: mid(dto.jumpToUnreadAfterMessageId),
    pinned: !!dto.pinned,
    archived: !!dto.archived,
    peer,
    createdAt: dto.createdAt || null,
    time: timeAgo(at),
    displayTitle: isSaved ? 'Saved messages'
      : isGroup ? (dto.title || 'Group') : (peer?.full || dto.title || 'Conversation'),
    _author: (isGroup || isSaved) ? null : peer,
  }
}

/** MemberResponse → view member row. */
export function memberFrom(dto) {
  if (!dto) return null
  const _author = authorFrom({ id: dto.userId, username: dto.username, fullName: dto.fullName })
  return {
    userId: dto.userId,
    username: dto.username || '',
    handle: handleOf(dto.username),
    fullName: dto.fullName || _author.full,
    role: dto.role || 'MEMBER',
    status: dto.status || 'ACTIVE',
    joinedAt: dto.joinedAt || null,
    _author,
  }
}

/** MessageRequestResponse → view request row (stranger's first messages). */
export function requestFrom(dto) {
  if (!dto) return null
  const requester = authorFrom({ id: dto.requesterId, username: dto.requesterUsername, fullName: dto.requesterFullName })
  return {
    id: dto.id,
    conversationId: dto.conversationId || null,
    requesterId: dto.requesterId || null,
    requester,
    status: dto.status || 'PENDING',
    firstMessageId: mid(dto.firstMessageId),
    messageCount: dto.messageCount ?? 0,
    createdAt: dto.createdAt || null,
    time: timeAgo(dto.createdAt),
  }
}

/** ReactionSummary[] → view reactions (used by react/unreact/reactions). */
const reactionsFrom = (rows) => (rows || []).map(r => ({
  emoji: r?.emoji || '', count: r?.count ?? 0, reactedByMe: !!r?.reactedByMe,
}))

/** PresenceResponse[] → normalised rows ('online' | 'offline' lowercase). */
const presenceFrom = (rows) => (rows || []).map(p => ({
  userId: p?.userId,
  status: String(p?.status || p?.presenceStatus || 'offline').toLowerCase(),
  lastSeenEpochMs: p?.lastSeenEpochMs ?? null,
}))

/** ParticipantSummary → author card (seen-by lists). */
export function participantFrom(dto) {
  if (!dto) return null
  const _author = authorFrom({ id: dto.userId, username: dto.username, fullName: dto.fullName })
  return {
    userId: dto.userId,
    username: dto.username || '',
    handle: handleOf(dto.username),
    fullName: dto.fullName || _author.full,
    _author,
  }
}

/** ChatSettingsResponse → view settings. Absent row = every switch ON. */
export function settingsFrom(dto) {
  return {
    readReceiptsEnabled: dto?.readReceiptsEnabled ?? true,
    lastSeenVisible: dto?.lastSeenVisible ?? true,
    typingIndicatorsEnabled: dto?.typingIndicatorsEnabled ?? true,
  }
}

/** ScheduledMessageResponse → view row (send-later queue). */
export function scheduledFrom(dto) {
  if (!dto) return null
  const status = dto.status || 'PENDING'
  return {
    id: dto.id,
    conversationId: dto.conversationId || null,
    type: dto.type || 'TEXT',
    body: dto.body || '',
    media: (dto.media || []).map(mediaFrom),
    replyToId: mid(dto.replyToId),
    scheduledAt: dto.scheduledAt || null,
    status,                                     // PENDING | SENT | CANCELLED | FAILED
    pending: status === 'PENDING',
    sentMessageId: mid(dto.sentMessageId),
    createdAt: dto.createdAt || null,
  }
}

/** DraftResponse → view draft. */
export function draftFrom(dto) {
  if (!dto) return null
  return {
    conversationId: dto.conversationId || null,
    body: dto.body || '',
    media: (dto.media || []).map(mediaFrom),
    replyToId: mid(dto.replyToId),
    updatedAt: dto.updatedAt || null,
    empty: !dto.body && !(dto.media || []).length,
  }
}

/* =========================================================
   SSE — the ONE per-user chat stream, /api/v1/messaging/stream
   ========================================================= */

const STREAM_PATH = '/api/v1/messaging/stream'

/* Wire event name → handler key. These are the documented `event:` names. */
const EVENT_HANDLER = {
  'connected':            'onConnected',
  'message.new':          'onMessage',
  'message.edited':       'onEdited',
  /* Text moderation v2 (docs/moderation/DESIGN.md §4): a late check limited a delivered message. `{conversationId, messageId, limited:true}`, never text.
     An older client ignores the unknown event; this one blurs the bubble for its reader. */
  'message.updated':      'onUpdated',
  'message.deleted':      'onDeleted',
  'message.reaction':     'onReaction',
  'receipt.read':         'onRead',
  'receipt.delivered':    'onDelivered',
  'typing':               'onTyping',
  'presence':             'onPresence',
  'conversation.updated': 'onConversation',
  'member.changed':       'onMember',
  'request.new':          'onRequest',
  /* `poll.updated` is viewer-NEUTRAL (no myVotes). */
  'poll.updated':         'onPoll',
  /* ---- chat media / location / groups (backend docs/chat/*) ---- */
  'attachment.ready':     'onAttachment',     // sender only — AttachmentView
  'attachment.updated':   'onAttachment',     // sender only — FAILED / BLOCKED (failCode)
  'voice.heard':          'onVoiceHeard',     // sender only — a listener played the note
  'live_location.update': 'onLive',           // members with the map open — LiveLocationView with a position
  'live_location.ended':  'onLive',           // everyone who reads the chat, once — no position
  'member.added':         'onGroupEvent',
  'member.removed':       'onGroupEvent',
  'group.join_request':   'onGroupEvent',     // to admins
  'group.invitation':     'onGroupEvent',     // to the invitee
  'pin.changed':          'onGroupEvent',
  /* ---- BF1 additions (backend CHAT_MEDIA_LOCATION §15.8) ---- */
  'view_once.opened':      'onViewOnceOpened',     // the sender — a recipient opened a view-once message
  'attachment.taken_down': 'onAttachmentGone',     // every member — drop that bubble's media
  'group.event':           'onScheduleEvent',      // every member — a group event / meeting point changed
}

/* An unnamed `message` frame (or a server that switched casing) carries its own
   discriminator — MESSAGE_NEW / message.new / RECEIPT_READ … Normalise both
   spellings onto the dotted lower-case name so routing can never silently die. */
function normalizeEventName(name) {
  return String(name || '').trim().toLowerCase().replace(/_/g, '.')
}

/** Adapt a raw SSE payload into VIEW shapes — consumers never see DTOs.
 *  `type` is always the dotted wire name so a generic subscriber can switch on it. */
function adaptEvent(type, d = {}) {
  switch (type) {
    case 'message.new':
      return { type, conversationId: d.conversationId, message: msgFrom(d.message) }
    case 'message.edited':
      return { type, conversationId: d.conversationId, messageId: mid(d.messageId), body: d.body || '', editedAt: d.editedAt || null }
    case 'message.updated':
      return { type, conversationId: d.conversationId, messageId: mid(d.messageId), limited: d.limited === true }
    case 'message.deleted':
      /* The actor rides under whichever name the server uses; all three are
         read because this is the ONLY place the deleter is ever knowable —
         the message row itself comes back without one. */
      return {
        type, conversationId: d.conversationId, messageId: mid(d.messageId),
        userId: d.userId || d.deletedBy || d.actorId || null,
      }
    case 'message.reaction':
      return { type, conversationId: d.conversationId, messageId: mid(d.messageId), userId: d.userId, emoji: d.emoji || '', added: !!d.added }
    case 'receipt.read':
      return { type, conversationId: d.conversationId, userId: d.userId, lastReadMessageId: mid(d.lastReadMessageId) }
    case 'receipt.delivered':
      return { type, conversationId: d.conversationId, userId: d.userId, messageId: mid(d.messageId) }
    case 'typing':
      return {
        type, conversationId: d.conversationId, userId: d.userId, isTyping: !!d.isTyping,
        // Optional richer state ("recording a voice note", "sending a photo").
        // The documented request only carries `isTyping`; we send `activity`
        // best-effort and read it back from any server that echoes it. A
        // backend that drops the field degrades to a plain "typing…".
        activity: d.activity || d.typingActivity || null,
      }
    case 'presence':
      return {
        type, userId: d.userId,
        presenceStatus: d.presenceStatus || null,
        status: String(d.presenceStatus || 'offline').toLowerCase(),
        lastSeenEpochMs: d.lastSeenEpochMs ?? null,
      }
    case 'conversation.updated':
      return { type, conversationId: d.conversationId, conversation: d.conversation ? convoFrom(d.conversation) : null, memberChange: d.memberChange || null }
    case 'member.changed':
      return { type, conversationId: d.conversationId, userId: d.userId, memberChange: d.memberChange || null, role: d.role || null }
    case 'request.new':
      return { type, conversationId: d.conversationId, request: requestFrom(d.request) }

    /* ---- chat media / location ---- */
    case 'attachment.ready':
    case 'attachment.updated':
      return { type, conversationId: d.conversationId, attachment: d.attachment || null }
    case 'voice.heard':
      return { type, conversationId: d.conversationId, messageId: mid(d.messageId), userId: d.userId }
    case 'live_location.update':
    case 'live_location.ended':
      return { type, conversationId: d.conversationId, liveLocation: d.liveLocation || null, messageId: mid(d.messageId ?? d.liveLocation?.messageId) }

    /* ---- groups ---- */
    case 'member.added':
    case 'member.removed':
    case 'group.join_request':
    case 'group.invitation':
    case 'pin.changed':
      return {
        type, conversationId: d.conversationId, userId: d.userId || null,
        memberChange: d.memberChange || null, role: d.role || null, messageId: mid(d.messageId),
      }

    /* ---- BF1 additions ---- */
    case 'view_once.opened':
      return {
        type, conversationId: d.conversationId, messageId: mid(d.payload?.messageId ?? d.messageId),
        attachmentId: d.payload?.attachmentId || null, userId: d.payload?.userId || null, allOpened: !!d.payload?.allOpened,
      }
    case 'attachment.taken_down':
      return { type, conversationId: d.conversationId, messageId: mid(d.payload?.messageId ?? d.messageId), attachmentId: d.payload?.attachmentId || null }
    case 'group.event':
      /* The broadcast copy has myResponse:null and canEdit:false — consumers re-read their own view. */
      return { type, conversationId: d.conversationId, change: d.payload?.change || null, event: eventFrom(d.payload?.event) }

    /* ---- polls ---- */
    case 'poll.updated':
      /* The aggregate is viewer-neutral: `myVotes` is absent, so merging this
         wholesale over a local poll would wipe the viewer's own selection.
         Consumers must keep their `myVotes` and take only the counts. */
      return { type, messageId: mid(d.messageId), poll: pollFrom(d.poll), conversationId: d.conversationId || null }

    default:
      return { type, ...d }
  }
}

/**
 * Open the per-user chat stream. Returns an unsubscribe fn.
 *
 * Hardening (mirrors realtime.js / stories.js):
 *  - the JWT is read INSIDE connect() on every attempt — the access token rotates
 *    ~hourly via the 401 refresh, and a long-lived tab will reconnect after that;
 *    capturing it once would re-dial forever with a dead token.
 *  - both the dotted lower-case event names AND the unnamed `message` frame are
 *    handled (EventSource delivers each frame to exactly one listener, so nothing
 *    double-fires and a server-side casing change can't kill live updates).
 *  - a 60s-silence watchdog closes BEFORE reconnecting, so we never hold two
 *    sockets and trip the per-user SSE cap.
 *  - `onError(readyState)` — readyState 2 (CLOSED) is a hard close (usually an
 *    expired token) the browser will NOT retry; the caller should re-subscribe.
 */
function stream(handlers = {}) {

  /* Mock mode: EventSource does not pass through request(), so nothing can
     intercept it — opening one only retry-loops against a server that is not
     running. Report connected and stay silent. */
  if (mockEnabled()) {
    const t = setTimeout(() => handlers.onConnected?.({ mock: true }), 0)
    return () => { clearTimeout(t) }
  }
  let es = null
  let closed = false
  let lastBeat = Date.now()

  /* `parseJson`, not `JSON.parse`: a live frame carries the same 18-digit
     Snowflakes as the REST payloads, and a rounded id here would not match
     the one already in the message map. */
  const parse = (e) => { try { return parseJson(e.data) } catch { return {} } }

  const dispatch = (rawName, data) => {
    lastBeat = Date.now()
    const type = normalizeEventName(rawName || data?.eventType || data?.type)
    if (type === 'heartbeat' || !type) return
    const key = EVENT_HANDLER[type]
    const evt = adaptEvent(type, data)
    handlers[key]?.(evt)
    handlers.onAny?.(evt)          // optional firehose (ChatContext re-broadcasts to subscribers)
  }

  const connect = () => {
    if (closed) return
    const token = session.getToken()
    const url = `${API_BASE}${STREAM_PATH}` + (token ? `?token=${encodeURIComponent(token)}` : '')
    es = new EventSource(url, { withCredentials: true })

    for (const name of Object.keys(EVENT_HANDLER)) {
      es.addEventListener(name, (e) => dispatch(name, parse(e)))
      // defensive: some deploys emit the raw enum (MESSAGE_NEW) as the event name
      const upper = name.toUpperCase().replace(/\./g, '_')
      if (upper !== name) es.addEventListener(upper, (e) => dispatch(name, parse(e)))
    }
    es.addEventListener('heartbeat', () => { lastBeat = Date.now() })
    es.addEventListener('HEARTBEAT', () => { lastBeat = Date.now() })
    es.onmessage = (e) => dispatch(null, parse(e))     // unnamed frames → route by payload
    es.onerror = () => handlers.onError?.(es?.readyState ?? 2)
  }
  connect()

  const watchdog = setInterval(() => {
    if (closed) return
    if (Date.now() - lastBeat > 60000) {
      try { es?.close() } catch { /* noop */ }
      lastBeat = Date.now()
      connect()
    }
  }, 15000)

  return () => {
    closed = true
    clearInterval(watchdog)
    try { es?.close() } catch { /* noop */ }
    es = null
  }
}

/* =========================================================
   The service object
   ========================================================= */

export const chat = {
  /* ---------- conversations (Postgres, page/size) ---------- */
  conversations: {
    async list({ page = 0, size = 30 } = {}) {
      return pageOf(await http.get('/api/v1/conversations', { page, size }), convoFrom)
    },
    async archived({ page = 0, size = 30 } = {}) {
      return pageOf(await http.get('/api/v1/conversations/archived', { page, size }), convoFrom)
    },
    async create(body) { return convoFrom(await http.post('/api/v1/conversations', body)) },
    createDirect(recipientId) { return chat.conversations.create({ type: 'DIRECT', recipientId }) },
    createGroup({ title, description, memberIds = [], avatarKey } = {}) {
      return chat.conversations.create({
        type: 'GROUP', title, memberIds,
        description: description || undefined,
        avatarKey: avatarKey || undefined,
      })
    },
    async get(id)            { return convoFrom(await http.get(`/api/v1/conversations/${id}`)) },
    // { title?, description?, avatarKey?, settings? } — null fields are left unchanged.
    async update(id, body)   { return convoFrom(await http.patch(`/api/v1/conversations/${id}`, body)) },
    remove(id)               { return http.del(`/api/v1/conversations/${id}`) },                           // 204
    /** Per-user "clear chat": floors all MY future reads at the current last
     *  message, so the thread empties on my side but the row STAYS in the
     *  inbox (unlike `remove`, which also hides it until someone writes
     *  again). The other side sees nothing. Idempotent; 200. */
    clear(id)                { return http.post(`/api/v1/conversations/${id}/clear`, {}) },
    read(id, lastReadMessageId) { return http.post(`/api/v1/conversations/${id}/read`, { lastReadMessageId }) },
    /** Flag the thread unread in MY inbox until I next open it. Purely
     *  personal: no receipt, nothing broadcast, cleared by the next …/read. */
    unread(id)               { return http.post(`/api/v1/conversations/${id}/unread`, {}) },
    mute(id, mutedUntil)     { return http.post(`/api/v1/conversations/${id}/mute`, { mutedUntil: mutedUntil ?? null }) },  // null = unmute
    pin(id, pinned)          { return http.post(`/api/v1/conversations/${id}/pin`, { pinned: !!pinned }) },
    archive(id, archived)    { return http.post(`/api/v1/conversations/${id}/archive`, { archived: !!archived }) },
    /** Conversation-wide auto-delete. `0` turns it off. Applies a Cassandra
     *  TTL to messages sent AFTER this call — existing rows never expire. */
    disappearing(id, seconds) { return http.post(`/api/v1/conversations/${id}/disappearing`, { seconds: Math.max(0, Number(seconds) || 0) }) },
  },

  /* ---------- messages (Cassandra, cursor paging) ---------- */
  messages: {
    /** Newest → older. Pass the previous `nextCursor` to walk back. */
    async page(convId, { cursor, limit = 40 } = {}) {
      const res = await http.get(`/api/v1/conversations/${convId}/messages`, { cursor, limit: clampLimit(limit) })
      return {
        items: (res?.items || []).map(msgFrom),
        nextCursor: res?.nextCursor ?? null,
        hasMore: !!res?.hasMore,
      }
    },
    /** Gap-sync after a reconnect: everything ASCENDING after `afterId`. */
    async sync(convId, afterId, limit = 100) {
      const rows = await http.get(`/api/v1/conversations/${convId}/messages/sync`, { after: afterId ?? undefined, limit: clampLimit(limit, 100) })
      return (rows || []).map(msgFrom)
    },
    /** `opts` forwards an AbortSignal — ChatSearchPanel cancels in-flight
     *  queries as you type so a slow earlier response can't land after a
     *  newer one and clobber the results. */
    async search(convId, q, limit = 30, opts) {
      const rows = await http.get(`/api/v1/conversations/${convId}/messages/search`, { q, limit: clampLimit(limit, 30) }, opts)
      return (rows || []).map(msgFrom)
    },
    /** `clientNonce` makes the send idempotent AND lets the sender reconcile its
     *  own optimistic bubble when the echo arrives on the stream.
     *
     *  The typed payload must MATCH `type` — a `location` on a TEXT, or a
     *  LOCATION with no `location`, is a 400. Each one is therefore attached
     *  only under its own type rather than "whatever the caller passed", so a
     *  composer that forgets to clear stale state cannot poison the send. */
    async send(convId, { clientNonce, type = 'TEXT', body, replyToId, media, poll, location, contact, viewOnce } = {}) {
      return msgFrom(await http.post(`/api/v1/conversations/${convId}/messages`, {
        clientNonce, type, body,
        replyToId: replyToId ?? undefined,
        media: media || undefined,
        /* View once: exactly ONE uploaded IMAGE or VOICE attachment; the server refuses anything else (VIEW_ONCE_KIND). */
        viewOnce: viewOnce ? true : undefined,
        poll:     type === 'POLL'     ? poll     : undefined,
        location: type === 'LOCATION' ? location : undefined,
        contact:  type === 'CONTACT'  ? contact  : undefined,
      }))
    },
    /** Multipart send. `replyToId` is sent best-effort: the documented parts
     *  are clientNonce/body/files, so a backend that ignores it simply posts
     *  an unthreaded attachment rather than failing the upload. `durationMs`
     *  and `waveform` ride the same way for voice notes — verified live that
     *  today's backend drops them (the echo carries neither), so until it
     *  learns the parts a receiver first paints a 0:00 clock and the
     *  synthetic id-seeded waveform; the moment the backend stores them,
     *  every receiver gets the real length and the real shape for free. */
    async sendFiles(convId, { clientNonce, body, files = [], replyToId, durationMs, waveform, onProgress, signal } = {}) {
      const fd = new FormData()
      fd.append('clientNonce', clientNonce)
      if (body) fd.append('body', body)
      if (replyToId != null) fd.append('replyToId', String(replyToId))
      if (durationMs != null) fd.append('durationMs', String(Math.round(durationMs)))
      if (waveform) fd.append('waveform', waveform)
      for (const f of files) fd.append('files', f)          // repeatable part name
      /* uploadX = XHR under the hood: same funnel guarantees as http.upload,
         plus real byte-level progress and cancellation for the composer bar. */
      return msgFrom(await http.uploadX(`/api/v1/conversations/${convId}/messages/upload`, fd, { onProgress, signal }))
    },
    async get(messageId)          { return msgFrom(await http.get(`/api/v1/messages/${messageId}`)) },   // full reaction detail
    async edit(messageId, body)   { return msgFrom(await http.patch(`/api/v1/messages/${messageId}`, { body })) },
    /** Two WhatsApp-style deletes behind one verb, selected by `scope`:
     *   'everyone' (default) — tombstone for ALL members (sender or a group
     *                          admin only); the stub stays in the timeline.
     *   'me'                 — hide from MY page/sync/search/starred only;
     *                          works on ANY readable message, no broadcast. */
    remove(messageId, scope = 'everyone') {
      return http.del(`/api/v1/messages/${messageId}`, { query: { scope } })                             // 204
    },
    async forward(messageId, targetConversationId, clientNonce) {
      return msgFrom(await http.post(`/api/v1/messages/${messageId}/forward`, { targetConversationId, clientNonce }))
    },
    delivered(messageId)          { return http.post(`/api/v1/messages/${messageId}/delivered`, {}) },
    async react(messageId, emoji) { return reactionsFrom(await http.post(`/api/v1/messages/${messageId}/react`, { emoji })) },
    async unreact(messageId)      { return reactionsFrom(await http.del(`/api/v1/messages/${messageId}/react`)) },
    async reactions(messageId)    { return reactionsFrom(await http.get(`/api/v1/messages/${messageId}/reactions`)) },
    pin(convId, messageId)        { return http.post(`/api/v1/conversations/${convId}/messages/${messageId}/pin`, {}) },
    unpin(convId, messageId)      { return http.del(`/api/v1/conversations/${convId}/messages/${messageId}/pin`) },
    async pinned(convId)          { return ((await http.get(`/api/v1/conversations/${convId}/pinned`)) || []).map(msgFrom) },

    /* ---- starred (private bookmarks) ----
       A star is per-viewer, invisible to everyone else, survives edits, and is
       dropped when the message is deleted for everyone. Both writes are
       idempotent; the flag rides back on `MessageResponse.starred`. */
    star(messageId)               { return http.post(`/api/v1/messages/${messageId}/star`, {}) },        // 200
    unstar(messageId)             { return http.del(`/api/v1/messages/${messageId}/star`) },             // 204
    /** My starred messages across ALL conversations, most-recently-starred
     *  first. Postgres-paged but returns a bare List, not a Spring Page. */
    async starred({ page = 0, size = 30 } = {}) {
      const rows = await http.get('/api/v1/messaging/starred', { page, size })
      return (rows || []).map(msgFrom)
    },

    /** Group "Seen by". Symmetrically gated: EMPTY if I turned read receipts
     *  off, and readers who turned theirs off are omitted. Excludes the
     *  sender. An empty array is a normal answer, not an error. */
    async seenBy(messageId) {
      const rows = await http.get(`/api/v1/messages/${messageId}/seen-by`)
      return (rows || []).map(participantFrom).filter(Boolean)
    },

    /* ---- shared-media gallery ----
       Backed by the `media_by_conversation` index (one row per attachment,
       plus LINK rows for bodies containing a URL) — NOT a timeline scan, so it
       stays cheap on a conversation with fifty thousand messages. An album comes back
       once, as its single message. */
    async media(convId, { kind, before, limit = 40 } = {}) {
      const rows = await http.get(`/api/v1/conversations/${convId}/media`, {
        kind: kind || undefined, before: before || undefined, limit: clampLimit(limit),
      })
      return (rows || []).map(msgFrom).filter(Boolean)
    },

    /* ---- in-post polls ----
       Every write broadcasts `poll.updated` with the viewer-NEUTRAL aggregate,
       so the caller keeps its own `myVotes` and takes only the counts. Quiz
       answers are final: `retractVote` 400s on a quiz by design. */
    async vote(messageId, optionIndexes) {
      const idx = (Array.isArray(optionIndexes) ? optionIndexes : [optionIndexes]).map(Number)
      return pollFrom(await http.post(`/api/v1/messages/${messageId}/poll/votes`, { optionIndexes: idx }))
    },
    async retractVote(messageId) {
      return pollFrom(await http.del(`/api/v1/messages/${messageId}/poll/votes`))
    },
    /** Author, or an admin holding `canEditMessages`. */
    async closePoll(messageId) {
      return pollFrom(await http.post(`/api/v1/messages/${messageId}/poll/close`, {}))
    },
  },

  /* ---------- drafts (per conversation, PER USER, server-side) ----------
     A half-written message follows the account across devices. One row per
     (conversation, user) — `save` overwrites rather than appends. Sending into
     the conversation clears it server-side, so the client must not re-save a
     draft it has just sent or the cleared row comes straight back. */
  drafts: {
    async get(convId) {
      // 404 is the documented answer for "no draft", not a failure.
      try { return draftFrom(await http.get(`/api/v1/conversations/${convId}/draft`)) }
      catch (e) { if (e?.status === 404) return null; throw e }
    },
    async save(convId, { body, media, replyToId } = {}) {
      return draftFrom(await http.put(`/api/v1/conversations/${convId}/draft`, {
        body: body || '',
        media: media?.length ? media : undefined,
        replyToId: replyToId ?? undefined,
      }))
    },
    discard(convId) { return http.del(`/api/v1/conversations/${convId}/draft`) },    // 204, idempotent
    /** Every draft of mine across chats, newest first — a second device restores them (backend §15.6). */
    async all({ limit = 100 } = {}) {
      const rows = await http.get('/api/v1/chat/drafts', { limit })
      return (rows || []).map(draftFrom).filter(Boolean)
    },
  },

  /** My private "Saved messages" conversation (created on first call). Use the normal message APIs with its id. */
  async saved() { return convoFrom(await http.get('/api/v1/chat/saved')) },

  /* ---------- scheduled (send-later) messages ----------
     The row lives in Postgres; a poller fires it through the NORMAL send path
     ~every 15s, so permission, idempotency, fan-out and realtime are identical
     to a live send. Permission is re-checked at fire time: a message queued
     before you were blocked/removed lands FAILED, never delivered. */
  scheduled: {
    async create(convId, { scheduledAt, clientNonce, type = 'TEXT', body, replyToId, media } = {}) {
      return scheduledFrom(await http.post(`/api/v1/conversations/${convId}/messages/schedule`, {
        scheduledAt, clientNonce, type, body,
        replyToId: replyToId ?? undefined, media: media || undefined,
      }))
    },
    /** My still-PENDING queue for this conversation, soonest first. */
    async list(convId) {
      const rows = await http.get(`/api/v1/conversations/${convId}/scheduled`)
      return (rows || []).map(scheduledFrom).filter(Boolean)
    },
    cancel(scheduledId) { return http.del(`/api/v1/messaging/scheduled/${scheduledId}`) },               // 204
    /** Every PENDING scheduled message of mine across chats, soonest first. */
    async all() {
      const rows = await http.get('/api/v1/chat/scheduled')
      return (rows || []).map(scheduledFrom).filter(Boolean)
    },
    /** There is no edit endpoint: an edit is cancel + schedule again (a fresh nonce, so the new row is not
     *  deduplicated against the cancelled one). The cancel goes first — if it fails nothing changes. */
    async reschedule(row, { scheduledAt, body } = {}) {
      await chat.scheduled.cancel(row.id)
      return chat.scheduled.create(row.conversationId, {
        scheduledAt: scheduledAt || row.scheduledAt,
        clientNonce: (globalThis.crypto?.randomUUID?.() || `s-${Date.now()}-${Math.random().toString(36).slice(2)}`),
        type: row.type, body: body ?? row.body, replyToId: row.replyToId,
        media: (row.media || [])
          .map(m => (m.attachmentId ? { attachmentId: m.attachmentId }
            : { kind: m.kind, storageKey: m.storageKey, mime: m.mime, bytes: m.bytes, fileName: m.fileName,
                durationMs: m.durationMs ?? undefined, waveform: m.waveform ?? undefined }))
          .filter(m => m.attachmentId || m.storageKey),
      })
    },
  },

  /* ---------- chat privacy settings (the symmetric gates) ----------
     Read receipts and last-seen are RECIPROCAL — turning yours off stops you
     sending AND receiving that signal. Typing is one-way (off = you emit
     none, you still see others'). A user with no row behaves as all-on. */
  settings: {
    async get()          { return settingsFrom(await http.get('/api/v1/messaging/settings')) },
    /** Partial: omit a field to leave it unchanged. Returns the full state. */
    async update(patch)  { return settingsFrom(await http.put('/api/v1/messaging/settings', patch || {})) },
  },

  /* ---------- group membership ---------- */
  members: {
    /** Default size 30 — the documented server default for this list, kept in
     *  sync so an argument-less call and a bare GET agree. Every real call
     *  site passes an explicit size anyway (the info panel asks for 256, the
     *  whole-roster cutoff). */
    async list(convId, { page = 0, size = 30 } = {}) {
      return pageOf(await http.get(`/api/v1/conversations/${convId}/members`, { page, size }), memberFrom)
    },
    add(convId, userIds)                { return http.post(`/api/v1/conversations/${convId}/members`, { userIds }) },
    remove(convId, userId)              { return http.del(`/api/v1/conversations/${convId}/members/${userId}`) },
    setRole(convId, userId, role)       { return http.post(`/api/v1/conversations/${convId}/members/${userId}/role`, { role }) },        // ADMIN | MEMBER
    restrict(convId, userId, restricted){ return http.post(`/api/v1/conversations/${convId}/members/${userId}/restrict`, { restricted: !!restricted }) },
    leave(convId)                       { return http.post(`/api/v1/conversations/${convId}/leave`, {}) },
    transferOwner(convId, newOwnerId)   { return http.post(`/api/v1/conversations/${convId}/transfer-owner`, { newOwnerId }) },
    /** → { conversationId, token, expiresAt, maxUses, useCount } — kept raw (no view shape needed). */
    createInvite(convId, { expiresInHours, maxUses } = {}) {
      return http.post(`/api/v1/conversations/${convId}/invite-link`, {
        expiresInHours: expiresInHours ?? undefined, maxUses: maxUses ?? undefined,
      })
    },
    revokeInvite(convId)                { return http.del(`/api/v1/conversations/${convId}/invite-link`) },
    /** Redeem an invite token. The wire answer is a `JoinByTokenResponse`
     *  envelope `{ status, conversation }`; older deployments answered with the
     *  bare conversation, and the unwrap tolerates both. */
    async join(token) {
      const res = await http.post('/api/v1/conversations/join', { token })
      const dto = res?.conversation ?? (res?.id ? res : null)
      return { conversation: dto ? convoFrom(dto) : null }
    },
  },

  /* ---------- message requests (strangers get 3 pre-acceptance messages) ---------- */
  requests: {
    async list({ status = 'PENDING', page = 0, size = 20 } = {}) {
      return pageOf(await http.get('/api/v1/message-requests', { status, page, size }), requestFrom)
    },
    async count()   { const r = await http.get('/api/v1/message-requests/count'); return r?.count ?? 0 },
    accept(id)      { return http.post(`/api/v1/message-requests/${id}/accept`, {}) },
    decline(id)     { return http.post(`/api/v1/message-requests/${id}/decline`, {}) },
    block(id)       { return http.post(`/api/v1/message-requests/${id}/block`, {}) },
  },

  /* ---------- realtime + misc ---------- */
  /** Batch presence lookup. Empty input short-circuits (never send `userIds=`). */
  async presence(userIds) {
    const ids = (Array.isArray(userIds) ? userIds : [userIds]).filter(Boolean)
    if (!ids.length) return []
    return presenceFrom(await http.get('/api/v1/presence', { userIds: ids.join(',') }))
  },
  /** `activity` (TYPING | RECORDING_VOICE | SENDING_PHOTO | SENDING_VIDEO |
   *  SENDING_VOICE | SENDING_FILE) is an optional extra the receiver renders
   *  Telegram-style; servers that only know `isTyping` simply ignore it. */
  typing(convId, isTyping, activity) {
    return http.post(`/api/v1/conversations/${convId}/typing`, {
      isTyping: !!isTyping, ...(isTyping && activity ? { activity } : {}),
    })
  },
  async unreadCount()      { const r = await http.get('/api/v1/messaging/unread-count'); return r?.count ?? 0 },
  async searchAll(q, limit = 30, opts) {
    const rows = await http.get('/api/v1/messaging/search', { q, limit: clampLimit(limit, 30) }, opts)
    return (rows || []).map(msgFrom)
  },

  /** Idempotency key for a send. randomUUID is unavailable on older Safari and
   *  in non-secure contexts, so fall back to time + randomness. */
  newNonce() {
    const uuid = globalThis.crypto?.randomUUID?.()
    if (uuid) return uuid
    return `n-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
  },

  stream,
}
