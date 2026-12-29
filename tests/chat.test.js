// Pure-helper tests for the chat client (media, voice, location, groups). Run: `node --test tests/`
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  CHAT_LIMITS, attachmentKindOf, capForKind, checkSelection, isDuplicateSelection, safeDisplayName, middleEllipsis,
  isolate, pickRecorderMime, extForMime, voiceCountdown, judgeRecording, decodeWaveform, waveformBars, voiceAriaLabel,
  isFinalState, pollDelayMs, chatText, chatMediaErrorText, selectionErrorText, RECORDER_MIMES,
} from '../src/lib/chatMedia.js'
import {
  validCoords, parseCoord, roundApprox, haversineMeters, speedKmh, isImpossibleJump, accuracyTier, shouldSendUpdate,
  freshnessOf, updatedAgo, remainingText, formatCoords, mapsUrl, geoUri, lonLatToTileXY, tileMosaic, tileUrl,
  LIVE_DURATIONS, DEFAULT_LIVE_SECONDS, LIVE_POLICY,
} from '../src/lib/geo.js'
import {
  permsOf, composerLockReason, attachAllowed, slowModeLeft, mentionsEveryone, activeMentionQuery, sortMembers,
  memberActions, jumpTargets, catalogLang, renderSystemMessage, plainText, auditLabel, inviteUrl, tokenFromInput,
  groupErrorText, labelOf, SLOW_MODE_PRESETS,
} from '../src/lib/chatGroups.js'
import { setVideoMaxBytes, VIDEO_MAX_BYTES } from '../src/lib/videoLimit.js'

const f = (name, size, type = '') => ({ name, size, type, lastModified: 1 })

/* ------------------------------ media ------------------------------ */
test('attachment kinds: recorded audio is VOICE, picked audio is AUDIO_FILE, svg is a download-only FILE', () => {
  assert.equal(attachmentKindOf(f('a.jpg', 1, 'image/jpeg')), 'IMAGE')
  assert.equal(attachmentKindOf(f('a.mp4', 1, 'video/mp4')), 'VIDEO')
  assert.equal(attachmentKindOf(f('a.mp3', 1, 'audio/mpeg')), 'AUDIO_FILE')
  assert.equal(attachmentKindOf(f('voice.webm', 1, 'audio/webm'), { voice: true }), 'VOICE')
  assert.equal(attachmentKindOf(f('x.svg', 1, 'image/svg+xml')), 'FILE')
  assert.equal(attachmentKindOf(f('x.pdf', 1, 'application/pdf')), 'FILE')
})

test('limits: photos 25 MB, files 50 MB, video follows the 30 MiB rule exactly', () => {
  setVideoMaxBytes(VIDEO_MAX_BYTES)
  assert.equal(capForKind('IMAGE'), CHAT_LIMITS.photoBytes)
  assert.equal(capForKind('FILE'), 50 * 1024 * 1024)
  assert.equal(capForKind('VIDEO'), 31_457_280)
  const at = checkSelection([f('v.mp4', 31_457_280, 'video/mp4')])
  assert.equal(at.ok.length, 1, 'exactly 30 MiB is accepted')
  const over = checkSelection([f('v.mp4', 31_457_281, 'video/mp4')])
  assert.equal(over.ok.length, 0)
  assert.equal(over.errors[0].code, 'VIDEO_TOO_LARGE')
  assert.equal(checkSelection([f('p.jpg', 26_214_401, 'image/jpeg')]).errors[0].code, 'TOO_LARGE')
  assert.equal(checkSelection([f('p.pdf', 50 * 1024 * 1024 + 1, 'application/pdf')]).errors[0].code, 'TOO_LARGE')
})

test('selection: blocked extensions, empty files, attachment and photo caps', () => {
  assert.equal(checkSelection([f('setup.exe', 10)]).errors[0].code, 'BLOCKED_TYPE')
  assert.equal(checkSelection([f('run.JS', 10)]).errors[0].code, 'BLOCKED_TYPE')
  assert.equal(checkSelection([f('a.txt', 0)]).errors[0].code, 'EMPTY')
  const many = Array.from({ length: 12 }, (_, i) => f(`p${i}.jpg`, 10, 'image/jpeg'))
  const r = checkSelection(many)
  assert.equal(r.ok.length, 10)
  assert.equal(r.errors.length, 2)
  assert.equal(r.errors[0].code, 'TOO_MANY')
  const tray = Array.from({ length: 10 }, (_, i) => f(`d${i}.pdf`, 10, 'application/pdf'))
  assert.equal(checkSelection([f('one.pdf', 10, 'application/pdf')], { already: tray }).errors[0].code, 'TOO_MANY')
  assert.ok(isDuplicateSelection(f('a.pdf', 5), [f('a.pdf', 5)]))
  assert.ok(!isDuplicateSelection(f('a.pdf', 6), [f('a.pdf', 5)]))
})

test('file names: hidden direction characters are removed, the extension is never hidden', () => {
  const spoof = 'invoice‮fdp.exe'
  assert.equal(safeDisplayName(spoof), 'invoicefdp.exe')
  assert.equal(safeDisplayName('..\\..\\etc/passwd'), 'passwd')
  assert.equal(safeDisplayName('  '), 'file')
  assert.equal(safeDisplayName('کتێب‌ی نوێ.pdf'), 'کتێب‌ی نوێ.pdf', 'ZWNJ is kept (Persian/Kurdish)')
  const long = 'a'.repeat(200) + '.pdf'
  assert.ok(Array.from(safeDisplayName(long)).length <= 120)
  assert.ok(safeDisplayName(long).endsWith('.pdf'))
  const m = middleEllipsis('very-long-document-name-for-testing-purposes.pdf', 24)
  assert.ok(m.endsWith('.pdf') && m.includes('…'))
  assert.ok(Array.from(m).length <= 24)
  assert.equal(middleEllipsis('short.txt', 24), 'short.txt')
  assert.equal(isolate('Sara'), '⁨Sara⁩')
})

test('voice: container order, extension, countdown, judgement', () => {
  assert.equal(pickRecorderMime(t => t === 'audio/mp4;codecs=mp4a.40.2'), 'audio/mp4;codecs=mp4a.40.2')
  assert.equal(pickRecorderMime(t => t === 'audio/webm;codecs=opus'), 'audio/webm;codecs=opus')
  assert.equal(pickRecorderMime(() => false), '')
  assert.equal(RECORDER_MIMES[0], 'audio/ogg;codecs=opus', 'the pinned order is load-bearing')
  assert.equal(extForMime('audio/mp4;codecs=mp4a.40.2'), 'm4a')
  assert.equal(extForMime('audio/ogg;codecs=opus'), 'ogg')
  assert.equal(extForMime('audio/webm'), 'webm')
  assert.equal(voiceCountdown(800), null)
  assert.equal(voiceCountdown(870), 30)
  assert.equal(voiceCountdown(899), 1)
  assert.equal(judgeRecording({ durationMs: 400, peak: 200 }), 'TOO_SHORT')
  assert.equal(judgeRecording({ durationMs: 3000, peak: 3 }), 'NO_SOUND')
  assert.equal(judgeRecording({ durationMs: 3000, peak: 90 }), 'OK')
  assert.equal(voiceAriaLabel(42_000, 'Sara'), 'Voice message, 0:42, from Sara')
})

test('waveform: decode + resample survive bad input', () => {
  const bytes = decodeWaveform(btoa(String.fromCharCode(0, 255, 128, 64)))
  assert.deepEqual([...bytes], [0, 255, 128, 64])
  assert.equal(decodeWaveform('!!!not base64!!!').length >= 0, true)
  assert.equal(decodeWaveform(null).length, 0)
  const bars = waveformBars(bytes, 8)
  assert.equal(bars.length, 8)
  assert.ok(bars.every(b => b >= 0.06 && b <= 1))
  assert.equal(waveformBars(new Uint8Array(0), 5).length, 5)
})

test('attachment states and polling backoff', () => {
  for (const s of ['READY', 'FAILED', 'BLOCKED', 'DELETED']) assert.ok(isFinalState(s))
  for (const s of ['UPLOADING', 'PROCESSING']) assert.ok(!isFinalState(s))
  assert.ok(pollDelayMs(0) < pollDelayMs(5))
  assert.ok(pollDelayMs(100) <= 4000)
})

test('error copy: four languages, placeholders, English fallback, unknown codes pass through', () => {
  assert.equal(chatText('chat.upload.too_many', { n: 10 }, 'en'), 'You can send up to 10 attachments at once.')
  assert.match(chatText('chat.upload.too_many', { n: 10 }, 'ar'), /10/)
  assert.match(chatText('chat.upload.type_blocked', {}, 'ckb'), /فایل/)
  assert.match(chatText('chat.upload.type_blocked', {}, 'kmr'), /pel/i)
  assert.equal(chatText('chat.upload.type_blocked', {}, 'xx'), "This file type can't be sent.")
  assert.equal(chatText('no.such.key'), 'no.such.key')
  assert.equal(chatMediaErrorText({ code: 'CHAT_FILE_TOO_LARGE', details: { maxBytes: 52_428_800 } }), 'This file is too large. The maximum size is 50 MB.')
  assert.equal(chatMediaErrorText({ code: 'LIVE_LOCATION_NOT_ALLOWED' }, 'en'), 'Live location needs an accepted chat.')
  assert.equal(chatMediaErrorText({ code: 'SOMETHING_ELSE' }), null)
  assert.match(selectionErrorText({ file: f('a.exe', 1), code: 'BLOCKED_TYPE' }), /a\.exe/)
})

/* ------------------------------ location ------------------------------ */
test('coordinates: validation, parsing, approximation', () => {
  assert.ok(validCoords(36.19, 44.01, 12))
  assert.ok(!validCoords(91, 0))
  assert.ok(!validCoords(0, 181))
  assert.ok(!validCoords(0, 0, -1))
  assert.ok(!validCoords(NaN, 0))
  assert.ok(!validCoords('1', 2))
  assert.equal(parseCoord('36,19'), 36.19)
  assert.equal(parseCoord(' -44.01° '), -44.01)
  assert.ok(Number.isNaN(parseCoord('abc')))
  assert.ok(Number.isNaN(parseCoord('')))
  assert.equal(roundApprox(36.19876), 36.199)
  assert.equal(formatCoords(36.19, 44.01), '36.19000, 44.01000')
})

test('distance, speed and the impossible-jump rule', () => {
  const a = { lat: 36.19, lng: 44.01, t: 0 }
  const near = { lat: 36.1902, lng: 44.01, t: 60_000 }
  assert.ok(haversineMeters(a, near) > 20 && haversineMeters(a, near) < 25)
  assert.ok(Math.abs(haversineMeters(a, a)) < 1e-6)
  const far = { lat: 40.19, lng: 44.01, t: 60_000 }                      // ~444 km in a minute
  assert.ok(speedKmh(a, far) > 1000)
  assert.ok(isImpossibleJump(a, far))
  assert.ok(!isImpossibleJump(a, near))
  assert.equal(accuracyTier(12), 'good')
  assert.equal(accuracyTier(250), 'poor')
  assert.equal(accuracyTier(undefined), 'unknown')
})

test('live update policy: 20 m / 30 s moving, 2 min still, never under 10 s', () => {
  const p = LIVE_POLICY
  const base = { lat: 36.19, lng: 44.01, t: 1_000_000 }
  assert.ok(shouldSendUpdate(null, base))
  assert.ok(!shouldSendUpdate(base, { ...base, lat: 36.2, t: base.t + 5_000 }), 'never faster than 10 s, however far')
  assert.ok(shouldSendUpdate(base, { ...base, lat: 36.1905, t: base.t + p.floorMs }), 'moved ≥ 20 m')
  assert.ok(!shouldSendUpdate(base, { ...base, t: base.t + 60_000 }), 'standing still: not yet')
  assert.ok(shouldSendUpdate(base, { ...base, t: base.t + p.stillEveryMs }), 'standing still: heartbeat')
  assert.ok(shouldSendUpdate(base, { ...base, lat: 36.19003, t: base.t + p.movingEveryMs }), 'drifting: every 30 s')
  assert.deepEqual(LIVE_DURATIONS.map(d => d.seconds), [900, 3600, 28800])
  assert.equal(DEFAULT_LIVE_SECONDS, 3600)
})

test('freshness and remaining time', () => {
  const now = 10_000_000
  assert.equal(freshnessOf(now - 5_000, now), 'FRESH')
  assert.equal(freshnessOf(now - 130_000, now), 'STALE')
  assert.equal(freshnessOf(now - 250_000, now), 'UNAVAILABLE')
  assert.equal(freshnessOf(undefined, now), 'UNAVAILABLE')
  assert.equal(updatedAgo(now - 12_000, now), 'Updated 12 s ago')
  assert.equal(updatedAgo(now - 180_000, now), 'Updated 3 min ago')
  assert.equal(remainingText(now + 12 * 60_000, now), '12 min left')
  assert.equal(remainingText(now + 65 * 60_000, now), '1 h 5 min left')
  assert.equal(remainingText(now - 1, now), 'Ended')
})

test('map links: template, geo URI, invalid input', () => {
  assert.equal(mapsUrl(36.19, 44.01, 'https://maps.example/?q={lat},{lng}'), 'https://maps.example/?q=36.19,44.01')
  assert.match(mapsUrl(36.19, 44.01), /openstreetmap\.org/)
  assert.equal(mapsUrl(999, 0), null)
  assert.equal(geoUri(36.19, 44.01), 'geo:36.19,44.01')
  assert.equal(geoUri(null, 0), null)
})

test('tile mosaic: slippy-map maths', () => {
  const { x, y } = lonLatToTileXY(0, 0, 1)
  assert.equal(x, 1); assert.ok(Math.abs(y - 1) < 1e-9)
  const m = tileMosaic(36.19, 44.01, 15, 1)
  assert.equal(m.tiles.length, 9)
  assert.equal(m.cols, 3)
  assert.ok(m.marker.px > 256 && m.marker.px < 512 && m.marker.py > 256 && m.marker.py < 512, 'the marker sits in the centre tile')
  assert.equal(tileUrl('https://t.example/{z}/{x}/{y}.png', { z: 15, x: 1, y: 2 }), 'https://t.example/15/1/2.png')
  const edge = tileMosaic(85, 179.99, 3, 1)                              // wraps in x, clips in y
  assert.ok(edge.tiles.every(t => t.x >= 0 && t.x < 8 && t.y >= 0 && t.y < 8))
})

/* ------------------------------ groups ------------------------------ */
test('permissions: missing keys are false, staff is derived from the role', () => {
  const p = permsOf({ myRole: 'ADMIN', myPermissions: { sendMessages: true, editInfo: true } })
  assert.equal(p.sendMessages, true)
  assert.equal(p.deleteGroup, false)
  assert.equal(p.isStaff, true)
  assert.equal(permsOf(null).isStaff, false)
  assert.equal(permsOf({ myRole: 'MEMBER' }).role, 'MEMBER')
})

test('composer lock: announcement mode, restricted, removed', () => {
  const member = permsOf({ myRole: 'MEMBER', myPermissions: { sendMessages: false } })
  assert.match(composerLockReason({ perms: member, myStatus: 'ACTIVE' }), /Only admins/)
  const admin = permsOf({ myRole: 'ADMIN', myPermissions: { sendMessages: false } })
  assert.equal(composerLockReason({ perms: admin, myStatus: 'ACTIVE' }), null, 'admins are exempt')
  assert.match(composerLockReason({ perms: member, myStatus: 'RESTRICTED' }), /muted/)
  assert.match(composerLockReason({ perms: member, myStatus: 'REMOVED' }), /no longer a member/)
  assert.deepEqual(attachAllowed(permsOf({ myPermissions: { sendMedia: false, createPolls: true, sendLinks: true } })), { media: false, polls: true, links: true })
})

test('slow mode clock and mentions', () => {
  assert.equal(slowModeLeft(1000, 30, 1000 + 12_000), 18)
  assert.equal(slowModeLeft(1000, 30, 1000 + 40_000), 0)
  assert.equal(slowModeLeft(null, 30), 0)
  assert.equal(slowModeLeft(1000, 0), 0)
  assert.ok(mentionsEveryone('hello @everyone'))
  assert.ok(mentionsEveryone('@EVERYONE look'))
  assert.ok(!mentionsEveryone('mail me at a@everyone.com'))
  assert.deepEqual(activeMentionQuery('hi @sa', 6), { query: 'sa', start: 3 })
  assert.equal(activeMentionQuery('hi there', 8), null)
  assert.deepEqual(activeMentionQuery('@رێ', 3), { query: 'رێ', start: 0 })
})

test('member order and the actions staff may take', () => {
  const sorted = sortMembers([
    { role: 'MEMBER', fullName: 'Zara' }, { role: 'ADMIN', fullName: 'Bob' },
    { role: 'MEMBER', fullName: 'Aram' }, { role: 'OWNER', fullName: 'Yusuf' },
  ])
  assert.deepEqual(sorted.map(m => m.fullName), ['Yusuf', 'Bob', 'Aram', 'Zara'])
  assert.deepEqual(memberActions({ myRole: 'OWNER', theirRole: 'ADMIN' }), { remove: true, ban: true, promote: false, demote: true, transfer: true })
  assert.equal(memberActions({ myRole: 'ADMIN', theirRole: 'ADMIN' }).remove, false, 'an admin can never act on an admin')
  assert.equal(memberActions({ myRole: 'ADMIN', theirRole: 'OWNER' }).remove, false)
  assert.equal(memberActions({ myRole: 'ADMIN', theirRole: 'MEMBER' }).promote, false)
  assert.equal(memberActions({ myRole: 'ADMIN', theirRole: 'MEMBER', adminsCanPromote: true }).promote, true)
  assert.equal(memberActions({ myRole: 'OWNER', theirRole: 'MEMBER', isMe: true }).remove, false)
})

test('jump targets', () => {
  assert.deepEqual(jumpTargets(null), [])
  const t = jumpTargets({ unread: 3, mentions: 1, firstMentionMessageId: '99', lastReadMessageId: '50' })
  assert.deepEqual(t.map(x => x.kind), ['MENTION', 'UNREAD'])
  assert.deepEqual(jumpTargets({ unread: 0, mentions: 0 }), [])
})

test('system messages: params, plurals, isolates, fallbacks', () => {
  const strings = {
    'chat.group.member_added': '{actor} added {target}',
    'chat.group.member_added.other': '{actor} added {n} members',
    'chat.group.title_changed': '{actor} changed the group name to “{title}”',
  }
  const one = renderSystemMessage({ k: 'chat.group.member_added', p: { actor: '@aram', target: '@sara' } }, strings, 'en')
  assert.equal(plainText(one), '@aram added @sara')
  assert.ok(one.includes('⁨@aram⁩'), 'names are isolated')
  const many = renderSystemMessage({ k: 'chat.group.member_added', p: { actor: '@aram', n: 3 } }, strings, 'en')
  assert.equal(plainText(many), '@aram added 3 members')
  assert.ok(!many.includes('⁨3⁩'), 'plain numbers are not isolated')
  assert.equal(renderSystemMessage('{"k":"chat.group.title_changed","p":{"actor":"A","title":"X"}}', strings), '⁨A⁩ changed the group name to “⁨X⁩”')
  assert.equal(renderSystemMessage({ k: 'nope' }, strings), null)
  assert.equal(renderSystemMessage(null, strings), null)
  assert.equal(renderSystemMessage('not json', strings), null)
  assert.equal(catalogLang('ku'), 'ckb'); assert.equal(catalogLang('ar-EG'), 'ar'); assert.equal(catalogLang('ku-Latn'), 'kmr'); assert.equal(catalogLang('fr'), 'en')
})

test('audit labels, invite URLs and error copy', () => {
  assert.equal(auditLabel('MEMBER_BANNED'), 'Member banned')
  assert.equal(auditLabel('SOMETHING_NEW'), 'Something new')
  assert.equal(inviteUrl('abc 123', 'https://app.example'), 'https://app.example/join/abc%20123')
  assert.equal(tokenFromInput('https://app.example/join/abc%20123?x=1'), 'abc 123')
  assert.equal(tokenFromInput('rawtoken'), 'rawtoken')
  assert.match(groupErrorText({ code: 'PIN_LIMIT' }), /3 messages/)
  assert.equal(groupErrorText({ code: 'UNKNOWN', message: 'server said' }), 'server said')
  assert.equal(labelOf(SLOW_MODE_PRESETS, 'seconds', 60), '1 minute')
})
