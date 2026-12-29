/* =========================================================
   Create-flow logic (brief §3) — pure, no DOM: steps and routes, selection validation, the Share gate, ratio labels,
   reordering, and the translation of a finished flow into a publish job.

   The flow UI (pages/CreatePage.jsx + components/create/*) only renders this state; the rules live here so they are
   unit-tested (tests/createFlow.test.js).
   ========================================================= */

export const FLOW_KINDS = ['POST', 'REEL', 'STORY']

export const STEPS = {
  POST: ['pick', 'edit', 'layout', 'details'],
  REEL: ['record', 'edit', 'details'],
  STORY: ['camera', 'edit', 'audience'],
}
const STEP_LABEL = {
  pick: 'stepPick', edit: 'stepEdit', layout: 'stepLayout', details: 'stepDetails',
  record: 'stepRecord', camera: 'stepCamera', audience: 'stepAudience',
}
export const stepLabelKey = (step) => STEP_LABEL[step] || 'stepEdit'

export const LIMITS = {
  maxItems: 10,                 // owner decision 4 (default)
  captionMax: 5000,             // the app's existing limit (ComposeModal)
  altMax: 1000,
  photoMaxBytes: 25 * 1024 * 1024,
  docMaxBytes: 50 * 1024 * 1024,
  reelMaxSeconds: 90,           // owner decision 9 (confirm)
  storyMaxSeconds: 60,
  storyLifetimeHours: 24,
}

export const kindSlug = (kind) => String(kind).toLowerCase()
export const kindFromSlug = (slug) => FLOW_KINDS.find(k => k.toLowerCase() === String(slug).toLowerCase()) || null

export const flowRoute = (kind, step) => `/create/${kindSlug(kind)}/${step}`
export const firstStep = (kind) => STEPS[kind]?.[0] || null
export const stepIndex = (kind, step) => (STEPS[kind] || []).indexOf(step)
export const stepCount = (kind) => (STEPS[kind] || []).length
export const isStep = (kind, step) => stepIndex(kind, step) >= 0
export const nextStep = (kind, step) => STEPS[kind]?.[stepIndex(kind, step) + 1] || null
export const prevStep = (kind, step) => { const i = stepIndex(kind, step); return i > 0 ? STEPS[kind][i - 1] : null }

/* ---------------------------------------------------------------- audiences */
export const AUDIENCES = {
  POST: ['PUBLIC', 'FOLLOWERS_ONLY', 'ONLY_ME'],
  REEL: ['PUBLIC', 'FOLLOWERS_ONLY', 'ONLY_ME'],
  STORY: ['PUBLIC', 'FOLLOWERS_ONLY', 'CLOSE_FRIENDS'],
}
export const AUDIENCE_LABEL = { PUBLIC: 'audPublic', FOLLOWERS_ONLY: 'audFollowers', ONLY_ME: 'audOnlyMe', CLOSE_FRIENDS: 'audClose' }
export const REPLY_POLICIES = ['EVERYONE', 'FRIENDS', 'OFF']
export const REPLY_LABEL = { EVERYONE: 'replyEveryone', FRIENDS: 'replyFriends', OFF: 'replyOff' }

import { applyLayoutResult } from './layoutApply.js'
import { payloadLayout } from './arrangement.js'

/* ---------------------------------------------------------------- state */
let seq = 0
const itemId = () => `it-${Date.now().toString(36)}-${(seq += 1).toString(36)}`

export function emptyFlow(kind) {
  return {
    kind, step: firstStep(kind), items: [], caption: '', audience: 'PUBLIC', replyPolicy: 'EVERYONE',
    settings: { commentsOff: false, hideLikes: false, allowDownload: false },
    layout: { mode: null, frameMode: 'FIRST', options: {} },        // null mode = "let the layout step decide" (original shape / carousel)
    layoutResult: null,                                              // the layout panel's last result (components/media) — applied when the job is built
    layoutKey: null,                                                 // the arrangement the author picked (COLUMNS | ROWS | GRID | SLIDES); null = the default for the first item (lib/create/arrangement.js)
    cover: { timeMs: 0 }, storyText: '', storyBg: null, storyEdited: false, poll: null, soundId: null, location: null,
    draftId: null, dirty: false,
  }
}

export const isVideoLike = (f) => /^video\//.test(String(f?.type || '')) || /\.(mp4|mov|m4v|webm|3gp)$/i.test(String(f?.name || ''))
export const isImageLike = (f) => /^image\//.test(String(f?.type || '')) || /\.(jpe?g|png|webp|gif|avif|heic|heif)$/i.test(String(f?.name || ''))

/**
 * Validate a picked batch against the current selection (spec §3.5).
 * @returns {{ accepted: File[], skipped: {file, reason:'EMPTY'|'UNSUPPORTED'|'LIMIT'|'TOO_BIG'|'VIDEO_TOO_LARGE'}[], warnings: {file, kind:'DUPLICATE'|'COMPRESS'}[] }}
 */
export function validatePicked(existing, picked, { max = LIMITS.maxItems, videoMaxBytes = 31_457_280, photoMaxBytes = LIMITS.photoMaxBytes } = {}) {
  const accepted = []
  const skipped = []
  const warnings = []
  const seen = new Set(existing.map(i => `${i.name}|${i.size}`))
  for (const file of picked) {
    if (!file || !(file.size > 0)) { skipped.push({ file, reason: 'EMPTY' }); continue }
    const vid = isVideoLike(file)
    if (!vid && !isImageLike(file)) { skipped.push({ file, reason: 'UNSUPPORTED' }); continue }
    if (existing.length + accepted.length >= max) { skipped.push({ file, reason: 'LIMIT' }); continue }
    if (!vid && file.size > photoMaxBytes) { skipped.push({ file, reason: 'TOO_BIG' }); continue }
    if (seen.has(`${file.name}|${file.size}`)) warnings.push({ file, kind: 'DUPLICATE' })
    // A video over the cap is NOT skipped: the compression path (or Trim) handles it. It carries a warning instead.
    if (vid && file.size > videoMaxBytes) warnings.push({ file, kind: 'COMPRESS' })
    seen.add(`${file.name}|${file.size}`)
    accepted.push(file)
  }
  return { accepted, skipped, warnings }
}

/** Reorder (long-press drag or the move buttons): returns a new array, positions re-numbered. */
export function moveItem(items, from, to) {
  if (from === to || from < 0 || to < 0 || from >= items.length || to >= items.length) return items
  const next = items.slice()
  const [it] = next.splice(from, 1)
  next.splice(to, 0, it)
  return next.map((x, i) => ({ ...x, position: i }))
}
export const removeItem = (items, id) => items.filter(i => i.id !== id).map((x, i) => ({ ...x, position: i }))
export function makeItem(file, extra = {}) {
  return { id: itemId(), position: 0, file, name: file.name, size: file.size, type: file.type || '', mediaKind: isVideoLike(file) ? 'VIDEO' : 'IMAGE',
    width: null, height: null, durationMs: null, alt: '', fitMode: 'FIT', focal: { x: 0.5, y: 0.5 }, ...extra }
}

/* ---------------------------------------------------------------- ratio label */
const COMMON = [[1, 1], [4, 5], [3, 4], [4, 3], [3, 2], [2, 3], [16, 9], [9, 16], [5, 4], [1.91, 1], [21, 9], [9, 21]]
/** "4:5", "9:16", "1.91:1" … the closest common shape within 2 %, else a reduced decimal "W:H". */
export function ratioLabel(width, height) {
  const w = Number(width); const h = Number(height)
  if (!(w > 0) || !(h > 0)) return ''
  const r = w / h
  for (const [a, b] of COMMON) if (Math.abs(r - a / b) / (a / b) <= 0.02) return `${a}:${b}`
  return r >= 1 ? `${(Math.round(r * 100) / 100)}:1` : `1:${(Math.round((1 / r) * 100) / 100)}`
}

/** Inside the accepted feed range (3:4 … 1.91:1) the item is shown exactly as it is, no options needed. */
export const FEED_RANGE = { min: 0.75, max: 1.91 }
export const insideFeedRange = (width, height) => { const r = width / height; return r >= FEED_RANGE.min && r <= FEED_RANGE.max }
export const needsLayoutOptions = (items) => items.length > 1 || items.some(i => i.width && i.height && !insideFeedRange(i.width, i.height))

/* ---------------------------------------------------------------- the Share gate */
/**
 * { ok, reasonKey } — Share is disabled ONLY when something is invalid, and the reason is text (spec §3.6).
 */
export function shareCheck(rawFlow, { busy = false, videoMaxBytes = 31_457_280 } = {}) {
  const { kind } = rawFlow
  const flow = rawFlow.layoutResult ? { ...rawFlow, items: applyLayoutResult(rawFlow.items, rawFlow.layoutResult).items } : rawFlow
  if (busy) return { ok: false, reasonKey: 'shareWait' }
  // The web cannot re-encode (no robust in-browser path): a video over the 30 MiB cap must be trimmed first, and we say so in text.
  if (flow.items.some(i => i.mediaKind === 'VIDEO' && i.size > videoMaxBytes)) return { ok: false, reasonKey: 'pickTooLong' }
  if (kind === 'POST') {
    if (!flow.items.length) return { ok: false, reasonKey: 'shareNeedsMedia' }
    if ((flow.caption || '').length > LIMITS.captionMax) return { ok: false, reasonKey: 'shareCaptionTooLong' }
  } else if (kind === 'REEL') {
    const clip = flow.items.find(i => i.mediaKind === 'VIDEO')
    if (!clip) return { ok: false, reasonKey: 'reelNeedVideo' }
    if (clip.durationMs && clip.durationMs > LIMITS.reelMaxSeconds * 1000) return { ok: false, reasonKey: 'reelTooLong', vars: { n: LIMITS.reelMaxSeconds } }
    if ((flow.caption || '').length > LIMITS.captionMax) return { ok: false, reasonKey: 'shareCaptionTooLong' }
  } else if (kind === 'STORY') {
    if (!flow.items.length && !(flow.storyText || '').trim()) return { ok: false, reasonKey: 'storyNeedContent' }
  }
  return { ok: true, reasonKey: null }
}

/** May the user move on from `step`? (Next is disabled with the same plain-text reason.) */
export function stepCheck(flow, step) {
  if (step === 'pick' || step === 'record' || step === 'camera') {
    if (flow.kind === 'POST' && !flow.items.length) return { ok: false, reasonKey: 'pickNeedOne' }
    if (flow.kind === 'REEL' && !flow.items.some(i => i.mediaKind === 'VIDEO')) return { ok: false, reasonKey: 'reelNeedVideo' }
    if (flow.kind === 'STORY' && !flow.items.length && !(flow.storyText || '').trim()) return { ok: false, reasonKey: 'storyNeedContent' }
  }
  return { ok: true, reasonKey: null }
}

/** Has the user done anything worth asking about on Close? (Close with nothing chosen leaves without asking.) */
export const hasWork = (flow) => flow.items.length > 0 || !!(flow.caption || '').trim() || !!(flow.storyText || '').trim()

/* ---------------------------------------------------------------- flow → publish job */
const VIS_BY_AUDIENCE = { PUBLIC: 'PUBLIC', FOLLOWERS_ONLY: 'FOLLOWERS_ONLY', ONLY_ME: 'ONLY_ME', CLOSE_FRIENDS: 'CLOSE_FRIENDS' }

/**
 * The publish-job spec for the manager: { kind, idempotencyKey, payload, files, mediaKinds }.
 * `payload` is JSON-serializable (it is persisted); `files` are the File objects.
 */
export function buildJobSpec(rawFlow, idempotencyKey) {
  const eff = rawFlow.layoutResult ? applyLayoutResult(rawFlow.items, rawFlow.layoutResult) : { items: rawFlow.items, layout: rawFlow.layout }
  const flow = { ...rawFlow, items: eff.items, layout: { ...rawFlow.layout, ...eff.layout } }
  const base = { kind: flow.kind, idempotencyKey, files: flow.items.map(i => i.file), mediaKinds: flow.items.map(i => i.mediaKind) }
  const visibility = VIS_BY_AUDIENCE[flow.audience] || 'PUBLIC'
  const itemsMeta = flow.items.map(i => ({ position: i.position, mediaKind: i.mediaKind, name: i.name, width: i.width, height: i.height, durationMs: i.durationMs, altText: i.alt || null, fitMode: i.fitMode, focal: i.focal }))
  if (flow.kind === 'POST') {
    return { ...base, payload: {
      target: 'POST', postType: 'EMBEDDED', visibility, text: flow.caption || '', items: itemsMeta,
      /* Two or more items: mode + `arrangement` (COLUMNS | ROWS, absent = automatic) from the picker — additive, the way mobile sends it. */
      layout: payloadLayout(flow, flow.items),
      settings: { commentsOff: !!flow.settings.commentsOff, hideLikeCount: !!flow.settings.hideLikes, allowDownload: !!flow.settings.allowDownload },
      draftId: flow.draftId || null,
    } }
  }
  if (flow.kind === 'REEL') {
    return { ...base, payload: {
      target: 'REEL', postType: 'REEL', visibility, text: flow.caption || '', items: itemsMeta, soundId: flow.soundId || null,
      coverTimeMs: flow.cover?.timeMs || 0, settings: { commentsOff: !!flow.settings.commentsOff, hideLikeCount: !!flow.settings.hideLikes, allowDownload: !!flow.settings.allowDownload },
      draftId: flow.draftId || null,
    } }
  }
  const textOnly = !flow.items.length
  return { ...base, payload: {
    target: 'STORY', storyType: textOnly ? 'TEXT' : (flow.items[0].mediaKind === 'VIDEO' ? 'VIDEO' : 'IMAGE'), visibility,
    text: textOnly ? (flow.storyText || '') : (flow.caption || flow.storyText || ''), items: itemsMeta, replyPolicy: flow.replyPolicy,
    poll: flow.poll || null,
    lifetimeHours: LIMITS.storyLifetimeHours, draftId: flow.draftId || null,
  } }
}

/** A stable idempotency key for ONE Share press: the same flow state (and draft) gives the same key, so a double press is one job. */
export function idempotencyKeyFor(flow, userId, nonce) {
  return `web-${userId || 'u'}-${flow.kind.toLowerCase()}-${nonce}`
}
