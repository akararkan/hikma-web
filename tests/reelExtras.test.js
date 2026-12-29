// Reels viewer v2 extras + private accounts — pure logic (REELS_VIEWER.md "v2 extras", PRIVATE_ACCOUNTS.md).
// Run: `node --test tests/`
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  pipSupport, isPipActive, togglePip, playbackUrl, lowestRendition, cleanCollectionName, normalizeCollections,
  collectionsFromSaved, downloadPollDelay, downloadState, downloadFileName, remixFileProblem, pickRecorderMime,
  recorderExt, remixState, cameraErrorKey, QR_OPTIONS, COLLECTION_NAME_MAX, REMIX_AUDIO,
} from '../src/lib/reelExtras.js'
import { enrichReelWith } from '../src/lib/reelItem.js'
import { reelShortcut } from '../src/lib/reelShortcuts.js'
import {
  stateFromStatus, stateAfterAction, optimisticFollow, followButton, profileLocked, batches, isFollowingState,
} from '../src/lib/followState.js'
import { pageOf, requestRowFrom, requestAge } from '../src/lib/followRequests.js'
import { REEL_STRINGS } from '../src/lib/reelStrings.js'
import { downloadUrlFresh, remixSourceUrl, syncTarget } from '../src/lib/reelExtras.js'
import { privacyText, PRIVACY_STRINGS } from '../src/lib/privacyStrings.js'

/* ---------- picture-in-picture ---------- */

test('pipSupport: standard API, Safari presentation mode, disabled, none', () => {
  const doc = { pictureInPictureEnabled: true }
  assert.equal(pipSupport({ requestPictureInPicture() {} }, doc), 'standard')
  assert.equal(pipSupport({ requestPictureInPicture() {}, disablePictureInPicture: true }, doc), null)
  assert.equal(pipSupport({ requestPictureInPicture() {} }, { pictureInPictureEnabled: false }), null)
  assert.equal(pipSupport({ webkitSetPresentationMode() {}, webkitSupportsPresentationMode: () => true }, {}), 'webkit')
  assert.equal(pipSupport({ webkitSetPresentationMode() {}, webkitSupportsPresentationMode: () => false }, {}), null)
  assert.equal(pipSupport({ currentTime: 0 }, doc), null)               // a photo reel's clock is not a <video>
  assert.equal(pipSupport(null, doc), null)
})

test('togglePip enters and leaves (standard)', async () => {
  const doc = { pictureInPictureEnabled: true, pictureInPictureElement: null, async exitPictureInPicture() { doc.pictureInPictureElement = null } }
  const v = { async requestPictureInPicture() { doc.pictureInPictureElement = v } }
  assert.equal(await togglePip(v, doc), true)
  assert.equal(isPipActive(v, doc), true)
  assert.equal(await togglePip(v, doc), false)
  assert.equal(isPipActive(v, doc), false)
})

test('togglePip enters and leaves (webkit) and refuses when unsupported', async () => {
  const v = { webkitPresentationMode: 'inline', webkitSetPresentationMode(m) { this.webkitPresentationMode = m } }
  assert.equal(await togglePip(v, {}), true)
  assert.equal(v.webkitPresentationMode, 'picture-in-picture')
  assert.equal(await togglePip(v, {}), false)
  assert.equal(v.webkitPresentationMode, 'inline')
  await assert.rejects(togglePip({}, {}), { code: 'PIP_UNSUPPORTED' })
})

/* ---------- data saver ---------- */

test('playbackUrl uses dataSaverUrl only in saver mode and only when present', () => {
  const reel = { media: [{ type: 'VIDEO', url: 'master.m3u8', dataSaverUrl: '480.m3u8' }] }
  assert.equal(playbackUrl(reel, 'auto'), 'master.m3u8')
  assert.equal(playbackUrl(reel, 'saver'), '480.m3u8')
  assert.equal(playbackUrl({ media: [{ type: 'VIDEO', url: 'a.mp4' }] }, 'saver'), 'a.mp4')
  assert.equal(playbackUrl({ media: [{ type: 'IMAGE', url: 'p.jpg' }] }, 'saver'), null)
  assert.equal(playbackUrl(null, 'auto'), null)
})

test('lowestRendition picks the smallest rung with a URL', () => {
  assert.equal(lowestRendition([{ rung: 720, hlsUrl: 'b' }, { rung: 360, hlsUrl: 'a' }, { rung: 240 }]).hlsUrl, 'a')
  assert.equal(lowestRendition([]), null)
  assert.equal(lowestRendition(null), null)
})

test('enrichReelWith maps v2 fields: renditions, dataSaverUrl, remixOf, viewer.collection', () => {
  const row = { id: 'r1', media: [{ type: 'VIDEO', url: 'old' }] }
  const out = enrichReelWith(row, {
    media: { hlsUrl: '/m.m3u8', dataSaverUrl: '/480.m3u8', renditions: [{ rung: 480, width: 480, height: 854, bitrate: 1300000, hlsUrl: '/480.m3u8' }, null] },
    remixOf: { reelId: 'o1', authorHandle: 'sara.k', authorId: 'u9', available: false },
    viewer: { saved: true, collection: 'Recipes' },
  }, { toUrl: (u) => 'https://x' + u })
  assert.equal(out.media[0].dataSaverUrl, 'https://x/480.m3u8')
  assert.equal(out.media[0].renditions.length, 1)
  assert.equal(out.media[0].renditions[0].hlsUrl, 'https://x/480.m3u8')
  assert.deepEqual(out.remixOf, { reelId: 'o1', authorId: 'u9', authorHandle: 'sara.k', available: false })
  assert.equal(out.savedCollection, 'Recipes')
  // an older server: nothing changes
  assert.deepEqual(enrichReelWith(row, {}), row)
  // default bucket
  assert.equal(enrichReelWith(row, { viewer: { collection: null } }).savedCollection, null)
})

/* ---------- collections ---------- */

test('cleanCollectionName strips controls, bidi, zero-width tricks; keeps ZWNJ; caps length', () => {
  assert.equal(cleanCollectionName('  Recipes  '), 'Recipes')
  assert.equal(cleanCollectionName('a‮b⁦c\u0007d'), 'abcd')
  assert.equal(cleanCollectionName('​‍﻿'), '')
  assert.equal(cleanCollectionName('می‌خوام'), 'می‌خوام')
  assert.equal(cleanCollectionName('a   b\n c'), 'a b c')
  assert.equal(COLLECTION_NAME_MAX, 64)                            // FINAL contract §B
  assert.equal(Array.from(cleanCollectionName('😀'.repeat(80))).length, COLLECTION_NAME_MAX)
  assert.equal(cleanCollectionName(null), '')
})

test('normalizeCollections: default bucket first, dedupe case-insensitively, counts kept', () => {
  const rows = normalizeCollections([{ name: 'Recipes', count: 3 }, { name: null, count: 10 }, { name: 'recipes', count: 1 }, { name: 'Books' }])
  assert.deepEqual(rows.map(r => r.name), [null, 'Recipes', 'Books'])
  assert.equal(rows[0].count, 10)
  assert.equal(rows[2].count, null)
  assert.deepEqual(normalizeCollections(null), [])
})

test('collectionsFromSaved derives names from saved posts', () => {
  const rows = collectionsFromSaved([{ savedCollectionName: 'A' }, { savedCollectionName: 'Default' }, { savedCollectionName: 'A' }, {}])
  assert.deepEqual(rows.map(r => r.name), [null, 'A'])
})

/* ---------- download ---------- */

test('download polling delay and state mapping', () => {
  assert.equal(downloadPollDelay(0), 1000)
  assert.equal(downloadPollDelay(2), 2000)
  assert.equal(downloadPollDelay(100), 5000)
  assert.deepEqual(downloadState({ status: 'READY', url: 'u', expiresAt: 'e' }), { state: 'ready', url: 'u', expiresAt: 'e', error: null })
  assert.equal(downloadState({ status: 'NONE' }).state, 'none')
  assert.equal(downloadState({ status: 'FAILED', error: 'DOWNLOAD_TOO_LARGE' }).error, 'DOWNLOAD_TOO_LARGE')
  assert.equal(downloadState({ status: 'FAILED' }).error, 'DOWNLOAD_FAILED')
  assert.equal(downloadState({ status: 'READY' }).state, 'pending')          // READY without a URL is not ready
  assert.equal(downloadState({ status: 'PENDING' }).state, 'pending')
  assert.equal(downloadState({ status: 'FAILED' }).state, 'failed')
  assert.equal(downloadState(null).state, 'pending')
})

test('downloadFileName is ASCII-safe', () => {
  assert.equal(downloadFileName({ id: '1234abcd-ef', _author: { handle: 'Sara.K' } }), 'nibras-sara.k-1234abcd.mp4')
  assert.equal(downloadFileName({ id: 'x', _author: { handle: 'سارا' } }), 'nibras-x.mp4')
  assert.equal(downloadFileName({}), 'nibras-reel.mp4')
})

/* ---------- remix ---------- */

test('remixFileProblem: empty, wrong type, too big, ok', () => {
  assert.equal(remixFileProblem(null), 'empty')
  assert.equal(remixFileProblem({ size: 0, type: 'video/mp4' }), 'empty')
  assert.equal(remixFileProblem({ size: 10, type: 'image/png' }), 'type')
  assert.equal(remixFileProblem({ size: 10, type: '', name: 'clip.mov' }), null)
  assert.equal(remixFileProblem({ size: 10, type: '', name: 'clip.txt' }), 'type')
  assert.equal(remixFileProblem({ size: 31_457_281, type: 'video/mp4' }, { maxBytes: 31_457_280 }), 'size')
  assert.equal(remixFileProblem({ size: 31_457_280, type: 'video/mp4' }, { maxBytes: 31_457_280 }), null)
})

test('pickRecorderMime prefers MP4, falls back to WebM, handles no support', () => {
  assert.equal(pickRecorderMime((m) => m === 'video/mp4'), 'video/mp4')
  assert.equal(pickRecorderMime((m) => m.startsWith('video/webm;codecs=vp8')), 'video/webm;codecs=vp8,opus')
  assert.equal(pickRecorderMime(() => false), '')
  assert.equal(pickRecorderMime(undefined), '')
  assert.equal(pickRecorderMime(() => { throw new Error('x') }), '')
  assert.equal(recorderExt('video/mp4;codecs=avc1'), 'mp4')
  assert.equal(recorderExt('video/webm'), 'webm')
})

test('remixState and camera error keys', () => {
  assert.equal(remixState({ status: 'READY', reelId: 'r' }), 'ready')
  assert.equal(remixState({ status: 'READY' }), 'processing')
  assert.equal(remixState({ status: 'FAILED' }), 'failed')
  assert.equal(remixState({ status: 'PROCESSING' }), 'processing')
  assert.equal(cameraErrorKey({ name: 'NotAllowedError' }), 'cameraDenied')
  assert.equal(cameraErrorKey({ name: 'NotFoundError' }), 'cameraMissing')
  assert.equal(cameraErrorKey({ name: 'NotReadableError' }), 'cameraBusy')
  assert.equal(cameraErrorKey({}), 'cameraFailed')
  assert.deepEqual(REMIX_AUDIO, ['ORIGINAL', 'MINE', 'BOTH'])
})

/* ---------- QR / shortcuts / strings ---------- */

test('QR colours are Oxford Blue on white — never yellow', () => {
  assert.equal(QR_OPTIONS.color.dark, '#002147')
  assert.equal(QR_OPTIONS.color.light, '#ffffff')
})

test('P toggles picture-in-picture, not while typing or with modifiers', () => {
  assert.equal(reelShortcut({ key: 'p', target: { tagName: 'DIV' } }), 'pip')
  assert.equal(reelShortcut({ key: 'P', target: { tagName: 'DIV' } }), 'pip')
  assert.equal(reelShortcut({ key: 'p', target: { tagName: 'INPUT' } }), null)
  assert.equal(reelShortcut({ key: 'p', ctrlKey: true, target: { tagName: 'DIV' } }), null)
})

test('every v2 extras string exists in English, and drafts fall back rather than show raw keys', () => {
  const keys = ['pip', 'qrCode', 'addToStory', 'allSaved', 'newCollection', 'preparingDownload', 'remixWith', 'audioBOTH',
    'cameraDenied', 'translateUnsupported', 'err_DOWNLOAD_DISABLED', 'err_REMIX_DISABLED', 'err_COLLECTION_EXISTS']
  for (const k of keys) assert.ok(REEL_STRINGS.en[k], k)
  for (const l of ['ar', 'ckb', 'kmr']) for (const k of keys) assert.ok(REEL_STRINGS[l][k] || REEL_STRINGS.en[k], l + ':' + k)
})

/* ---------- private accounts: follow state ---------- */

test('stateFromStatus: explicit field wins; derived from flags on an older server', () => {
  assert.equal(stateFromStatus({ followState: 'REQUESTED', isFollowing: false }), 'REQUESTED')
  assert.equal(stateFromStatus({ isRequested: true }), 'REQUESTED')
  assert.equal(stateFromStatus({ isFollowing: true }), 'FOLLOWING')
  assert.equal(stateFromStatus({ isFollowing: true, isFollowedBy: true }), 'MUTUAL')
  assert.equal(stateFromStatus({ isFollowedBy: true }), 'FOLLOWS_YOU')
  assert.equal(stateFromStatus({}), 'NONE')
  assert.equal(stateFromStatus({ followState: 'BOGUS', isFollowing: true }), 'FOLLOWING')
  assert.equal(stateFromStatus(null), null)
})

test('stateAfterAction: request, follow, unfollow, cancel, and body-less answers', () => {
  assert.equal(stateAfterAction({ action: 'REQUESTED', updatedStatus: { followState: 'REQUESTED' } }, 'NONE', 'follow'), 'REQUESTED')
  assert.equal(stateAfterAction({ action: 'REQUESTED' }, 'NONE', 'follow'), 'REQUESTED')
  assert.equal(stateAfterAction({ action: 'FOLLOWED', updatedStatus: { followState: 'MUTUAL' } }, 'FOLLOWS_YOU', 'follow'), 'MUTUAL')
  assert.equal(stateAfterAction({ action: 'FOLLOWED' }, 'FOLLOWS_YOU', 'follow'), 'MUTUAL')
  assert.equal(stateAfterAction({ action: 'UNFOLLOWED' }, 'MUTUAL', 'unfollow'), 'FOLLOWS_YOU')
  assert.equal(stateAfterAction({ action: 'REQUEST_CANCELLED' }, 'REQUESTED', 'cancel'), 'NONE')
  assert.equal(stateAfterAction(undefined, 'REQUESTED', 'cancel'), 'NONE')                  // 204 No Content
  assert.equal(stateAfterAction(undefined, 'NONE', 'follow'), 'FOLLOWING')
  assert.equal(stateAfterAction({ updatedStatus: { isFollowing: true } }, 'NONE', 'follow'), 'FOLLOWING') // older server
})

test('optimistic follow and the button for every state', () => {
  assert.equal(optimisticFollow('NONE'), 'FOLLOWING')
  assert.equal(optimisticFollow('FOLLOWS_YOU'), 'MUTUAL')
  assert.equal(optimisticFollow('NONE', { knownPrivate: true }), 'REQUESTED')
  assert.deepEqual(followButton('NONE'), { label: 'follow', action: 'follow', tone: 'primary' })
  assert.deepEqual(followButton('FOLLOWS_YOU'), { label: 'followBack', action: 'follow', tone: 'primary' })
  assert.deepEqual(followButton('REQUESTED'), { label: 'requested', action: 'cancel', tone: 'secondary' })
  assert.deepEqual(followButton('FOLLOWING'), { label: 'following', action: 'unfollow', tone: 'secondary' })
  assert.deepEqual(followButton('MUTUAL'), { label: 'friends', action: 'unfollow', tone: 'secondary' })
  assert.deepEqual(followButton('SELF'), { label: null, action: null, tone: null })
  assert.equal(isFollowingState('MUTUAL'), true)
  assert.equal(isFollowingState('REQUESTED'), false)
})

test('profileLocked: own profile never; canViewContent decides; private flag alone locks until told otherwise', () => {
  assert.equal(profileLocked({ isSelf: true, accountPrivate: true, canViewContent: false }), false)
  assert.equal(profileLocked({ accountPrivate: true, canViewContent: true }), false)
  assert.equal(profileLocked({ accountPrivate: true }), true)
  assert.equal(profileLocked({ accountPrivate: false }), false)
  assert.equal(profileLocked({ canViewContent: false }), true)
})

test('batches splits ids into ≤100, deduped', () => {
  const ids = Array.from({ length: 250 }, (_, i) => 'u' + i).concat(['u1', null])
  const b = batches(ids)
  assert.deepEqual(b.map(x => x.length), [100, 100, 50])
})

/* ---------- follow requests ---------- */

test('pageOf reads Spring pages and bare arrays', () => {
  assert.deepEqual(pageOf({ content: [1, 2], totalPages: 2, number: 0 }), { items: [1, 2], last: false })
  assert.deepEqual(pageOf({ content: [3], totalPages: 2, number: 1 }), { items: [3], last: true })
  assert.deepEqual(pageOf({ content: [], last: false }), { items: [], last: false })
  assert.deepEqual(pageOf([1]), { items: [1], last: true })
  assert.deepEqual(pageOf(null), { items: [], last: true })
})

test('requestRowFrom maps incoming and sent rows', () => {
  const now = Date.parse('2026-12-20T10:00:00Z')
  const r = requestRowFrom({ requesterId: 'u1', username: 'omar', displayName: 'Omar', avatarUrl: 'a', verified: true, requestedAt: '2026-12-20T09:58:00Z', followState: 'FOLLOWS_YOU' }, now)
  assert.deepEqual(r, { id: 'u1', handle: 'omar', name: 'Omar', avatarUrl: 'a', verified: true, when: '2m', followState: 'FOLLOWS_YOU' })
  assert.equal(requestRowFrom({ targetId: 'u2', username: '@sara' }, now).handle, 'sara')
  assert.equal(requestRowFrom({ id: 'u3' }, now).name, 'Member')
  assert.equal(requestAge('2026-12-20T07:00:00Z', now), '3h')
  assert.equal(requestAge('2026-12-18T10:00:00Z', now), '2d')
  assert.equal(requestAge('nope', now), '')
})

/* ---------- closing pass: FINAL contracts ---------- */

test('download links: a 10-minute presigned URL is renewed once it is about to expire', () => {
  const now = Date.parse('2026-12-20T10:00:00Z')
  assert.equal(downloadUrlFresh('2026-12-20T10:09:00Z', now), true)
  assert.equal(downloadUrlFresh('2026-12-20T10:00:20Z', now), false)   // inside the 30 s margin
  assert.equal(downloadUrlFresh(null, now), true)                       // unknown expiry → try it
})

test('remix preview source: light MP4 ≤ 720 first, then the lowest HLS rung, then the reel url', () => {
  const reel = { media: [{ type: 'VIDEO', url: 'm.m3u8', renditions: [
    { rung: 1080, hlsUrl: 'h1080', mp4Url: '1080.mp4' }, { rung: 360, hlsUrl: 'h360', mp4Url: null }, { rung: 720, hlsUrl: 'h720', mp4Url: '720.mp4' }] }] }
  assert.equal(remixSourceUrl(reel), '720.mp4')
  assert.equal(remixSourceUrl({ media: [{ type: 'VIDEO', url: 'm.m3u8', renditions: [{ rung: 480, hlsUrl: 'h480' }, { rung: 360, hlsUrl: 'h360' }] }] }), 'h360')
  assert.equal(remixSourceUrl({ media: [{ type: 'VIDEO', url: 'a.mp4' }] }), 'a.mp4')
  assert.equal(remixSourceUrl({ media: [{ type: 'IMAGE', url: 'p.jpg' }] }), null)
})

test('remix sync: seek only when drift exceeds 0.25 s, hold at the original end', () => {
  assert.equal(syncTarget(5, 5.1, 30), null)
  assert.equal(syncTarget(5, 4, 30), 5)
  assert.equal(syncTarget(0, 12, 30), 0)                                 // your clip looped → original restarts
  assert.equal(syncTarget(40, 10, 30), 29.95)                            // past the original's end → hold near it
  assert.equal(syncTarget(NaN, 1, 30), null)
})

test('private-account copy: every English key exists in the drafts or falls back; Arabic uses six plural forms', () => {
  for (const l of ['ar', 'ckb', 'kmr']) for (const k of Object.keys(PRIVACY_STRINGS.en)) assert.ok(privacyText(k, l, { n: 2, handle: '@x' }, 2), l + ':' + k)
  assert.equal(privacyText('approvedCount', 'en', { n: 1 }, 1), '1 request approved')
  assert.equal(privacyText('approvedCount', 'en', { n: 5 }, 5), '5 requests approved')
  assert.equal(privacyText('approvedCount', 'ar', { n: 1 }, 1), 'تمت الموافقة على طلب واحد')
  assert.equal(privacyText('approvedCount', 'ar', { n: 2 }, 2), 'تمت الموافقة على طلبين')
  assert.equal(privacyText('approvedCount', 'ar', { n: 3 }, 3), 'تمت الموافقة على 3 طلبات')
  assert.equal(privacyText('approvedCount', 'ar', { n: 11 }, 11), 'تمت الموافقة على 11 طلبًا')
  assert.equal(privacyText('approvedCount', 'ar', { n: 100 }, 100), 'تمت الموافقة على 100 طلب')
  assert.equal(privacyText('waiting', 'en', { n: 0 }, 0), 'No pending requests')
  assert.equal(privacyText('cancelRequestMsg', 'en', { handle: '@sara' }), "@sara won't see your request any more.")
  assert.equal(privacyText('nope', 'ar'), '')
})

test('FINAL error codes have words in all four languages', () => {
  for (const code of ['SHARE_STORY_NOT_PUBLIC', 'DOWNLOAD_NOT_READY', 'DOWNLOAD_TOO_LARGE', 'REMIX_TIMEOUT', 'TRANSLATION_EMPTY', 'COLLECTION_LIMIT', 'NOT_SAVED']) {
    for (const l of ['en', 'ar', 'ckb', 'kmr']) assert.ok(REEL_STRINGS[l]['err_' + code], l + ':' + code)
  }
  for (const k of ['reelDefaultsTitle', 'allowDownloadsDesc', 'allowRemixDesc']) assert.ok(REEL_STRINGS.en[k], k)
})
