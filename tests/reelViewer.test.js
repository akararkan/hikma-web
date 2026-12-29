// Reels viewer pure logic: publish-date labels (§4.2), count formatter (§5.2), name sanitiser / graphemes / bidi
// (§3.2), keyboard shortcut map (§6), the toggle queue (§5.3) and the server clock (§4.4). Run: `node --test tests/`
import test from 'node:test'
import assert from 'node:assert/strict'
import { shortDateLabel, fullDateLabel, formatCount, countA11y, reelText, spokenAge, monthDayLabel, publishedAtOf } from '../src/lib/reelFormat.js'
import { sanitizeName, displayNameOf, truncateGraphemes, graphemeLength, cleanHandle, handleKey, isolateHandle, stripIsolates } from '../src/lib/reelNames.js'
import { reelShortcut, isTypingTarget } from '../src/lib/reelShortcuts.js'
import { createToggleQueue, isNetworkFailure } from '../src/lib/reelActions.js'
import { noteServerDate, noteServerTime, serverNow, serverOffsetMs, resetServerClock } from '../src/lib/serverClock.js'
import { REEL_STRINGS } from '../src/lib/reelStrings.js'

const MIN = 60e3, HOUR = 60 * MIN, DAY = 24 * HOUR
const NOW = Date.parse('2026-12-20T12:00:00Z')
const iso = (ms) => new Date(ms).toISOString()
const label = (ageMs, o = {}) => shortDateLabel(iso(NOW - ageMs), { now: NOW, timeZone: 'UTC', ...o })

/* ---------------- §4.2 every row ---------------- */

test('date: under one minute and the future read "Just now"', () => {
  assert.equal(label(0), 'Just now')
  assert.equal(label(59 * 1000), 'Just now')
  assert.equal(label(-3 * HOUR), 'Just now')            // device clock wrong / server ahead → never "in 3 hours"
})

test('date: 1–59 minutes → "12m"', () => {
  assert.equal(label(MIN), '1m')
  assert.equal(label(12 * MIN + 30e3), '12m')
  assert.equal(label(59 * MIN + 59e3), '59m')
})

test('date: 1–23 hours → "5h"', () => {
  assert.equal(label(HOUR), '1h')
  assert.equal(label(5 * HOUR + 59 * MIN), '5h')
  assert.equal(label(23 * HOUR + 59 * MIN), '23h')
})

test('date: 1–6 days → "3d"', () => {
  assert.equal(label(DAY), '1d')
  assert.equal(label(3 * DAY + 5 * HOUR), '3d')
  assert.equal(label(6 * DAY + 23 * HOUR), '6d')
})

test('date: 7–27 days → "2w"', () => {
  assert.equal(label(7 * DAY), '1w')
  assert.equal(label(14 * DAY), '2w')
  assert.equal(label(27 * DAY + 23 * HOUR), '3w')
})

test('date: 28 days+ within the current year → "Dec 12"-style day and month', () => {
  assert.equal(shortDateLabel('2026-11-12T10:00:00Z', { now: NOW, timeZone: 'UTC' }), 'Nov 12')
  assert.equal(shortDateLabel('2026-01-02T10:00:00Z', { now: NOW, timeZone: 'UTC' }), 'Jan 2')
})

test('date: earlier years → day, month and year', () => {
  assert.equal(shortDateLabel('2025-12-12T10:00:00Z', { now: NOW, timeZone: 'UTC' }), 'Dec 12, 2025')
  assert.equal(shortDateLabel('2019-03-01T10:00:00Z', { now: NOW, timeZone: 'UTC' }), 'Mar 1, 2019')
})

test('date: the year boundary follows the VIEWER\'s zone, not UTC', () => {
  // 2026-01-01 03:00 UTC is still 2025-12-31 in New York; viewed on 2026-02-15 it is "last year" there only.
  const now = Date.parse('2026-02-15T12:00:00Z')
  assert.equal(shortDateLabel('2026-01-01T03:00:00Z', { now, timeZone: 'UTC' }), 'Jan 1')
  assert.equal(shortDateLabel('2026-01-01T03:00:00Z', { now, timeZone: 'America/New_York' }), 'Dec 31, 2025')
})

test('date: daylight-saving changes are handled by Intl (Europe/London, US)', () => {
  // 2026-03-29 is the UK spring-forward day: 00:30 UTC = 00:30 GMT, 01:30 UTC = 02:30 BST.
  const full = fullDateLabel('2026-03-29T01:30:00Z', { lang: 'en', timeZone: 'Europe/London', hourCycle: 'h23' })
  assert.match(full, /Sunday, March 29, 2026/)
  assert.match(full, /02:30/)
  const winter = fullDateLabel('2026-01-15T01:30:00Z', { lang: 'en', timeZone: 'Europe/London', hourCycle: 'h23' })
  assert.match(winter, /01:30/)
  // A 25-hour local day (US fall-back, 2026-11-01) still counts elapsed time, not calendar hours.
  const now = Date.parse('2026-11-02T06:00:00Z')
  assert.equal(shortDateLabel('2026-11-01T05:00:00Z', { now, timeZone: 'America/New_York' }), '1d')
})

test('date: full label on tap uses the locale long form and the device hour cycle', () => {
  const s = fullDateLabel('2026-12-12T21:41:00Z', { lang: 'en', timeZone: 'UTC', hourCycle: 'h12' })
  assert.equal(s, 'Published Saturday, December 12, 2026 at 9:41 PM')
  const h24 = fullDateLabel('2026-12-12T21:41:00Z', { lang: 'en', timeZone: 'UTC', hourCycle: 'h23' })
  assert.match(h24, /21:41/)
})

test('date: Arabic plurals and Arabic-Indic digits', () => {
  assert.equal(label(1 * DAY, { lang: 'ar' }), 'يوم')
  assert.equal(label(2 * DAY, { lang: 'ar' }), 'يومان')
  assert.equal(label(3 * DAY, { lang: 'ar' }), '3 أيام')
  assert.equal(label(3 * DAY, { lang: 'ar', digits: 'arab' }), '٣ أيام')
  assert.equal(label(15 * MIN, { lang: 'ar' }), '15 دقيقة')
  assert.equal(label(0, { lang: 'ckb' }), 'ئێستا')
  assert.equal(label(5 * HOUR, { lang: 'kmr' }), '5 saet')
})

test('date: a locale without engine data falls back to English months, never a raw key', () => {
  const s = shortDateLabel('2025-12-12T10:00:00Z', { now: NOW, timeZone: 'UTC', lang: 'kmr' })
  assert.ok(s.length > 0)
  assert.ok(!/unit|month|\{/.test(s))
  assert.equal(monthDayLabel(Date.parse('2026-06-05T00:00:00Z'), { lang: 'en', timeZone: 'UTC' }), 'Jun 5')
})

test('date: invalid input gives an empty label; publishedAt beats createdAt', () => {
  assert.equal(shortDateLabel('not a date', { now: NOW }), '')
  assert.equal(publishedAtOf({ publishedAt: 'a', createdAt: 'b' }), 'a')
  assert.equal(publishedAtOf({ createdAt: 'b' }), 'b')
  assert.equal(publishedAtOf(null), null)
})

test('date: spoken age for screen readers', () => {
  assert.equal(spokenAge(iso(NOW - 3 * DAY), { now: NOW, lang: 'en' }), '3 days ago')
  assert.equal(spokenAge(iso(NOW + HOUR), { now: NOW, lang: 'en' }), 'now')
})

/* ---------------- §5.2 counts ---------------- */

test('count: 0 → icon only, 1–999 exact', () => {
  assert.equal(formatCount(0), '')
  assert.equal(formatCount(-4), '')
  assert.equal(formatCount(null), '')
  assert.equal(formatCount(1), '1')
  assert.equal(formatCount(999), '999')
})

test('count: 1,000–9,999 → one TRUNCATED decimal', () => {
  assert.equal(formatCount(1000), '1K')
  assert.equal(formatCount(1200), '1.2K')
  assert.equal(formatCount(1299), '1.2K')
  assert.equal(formatCount(1999), '1.9K')          // never rounded up to 2K
  assert.equal(formatCount(9999), '9.9K')
})

test('count: 10,000–999,999 → whole thousands, truncated', () => {
  assert.equal(formatCount(10000), '10K')
  assert.equal(formatCount(12400), '12K')
  assert.equal(formatCount(12999), '12K')
  assert.equal(formatCount(999999), '999K')
})

test('count: millions (and billions) → one truncated decimal', () => {
  assert.equal(formatCount(1000000), '1M')
  assert.equal(formatCount(1250000), '1.2M')
  assert.equal(formatCount(1999999), '1.9M')
  assert.equal(formatCount(123456789), '123.4M')
  assert.equal(formatCount(1500000000), '1.5B')
})

test('count: localized suffix and digits', () => {
  assert.equal(formatCount(1200, { lang: 'ar' }), '1.2 ألف')
  assert.equal(formatCount(1200, { lang: 'ar', digits: 'arab' }), '١٫٢ ألف')
  assert.equal(formatCount(12400, { lang: 'ckb' }), '12 هەزار')
  assert.equal(formatCount(2500000, { lang: 'kmr' }), '2,5 mîlyon')          // Kurmanji decimal comma (CLDR `ku`)
})

test('count: spoken labels carry the exact count with plural forms', () => {
  assert.equal(countA11y('likeA11y', 12400), 'Like, 12,400 likes')
  assert.equal(countA11y('likeA11y', 1), 'Like, 1 like')
  assert.equal(countA11y('likeA11y', 0), 'Like')
  assert.equal(countA11y('commentA11y', 2, { lang: 'ar' }), 'التعليقات، تعليقان')
  assert.equal(countA11y('commentA11y', 5, { lang: 'ar' }), 'التعليقات، 5 تعليقات')
})

test('strings: every language falls back to English for a missing key, never the key itself', () => {
  for (const lang of ['ar', 'ckb', 'kmr']) {
    for (const k of Object.keys(REEL_STRINGS.en)) {
      const v = reelText(k, lang, { handle: 'x', date: 'd', reason: 'r', n: 1, ago: 'a' }, 1)
      assert.ok(v.length > 0, `${lang}.${k} empty`)
      assert.ok(!v.includes('{'), `${lang}.${k} unfilled placeholder: ${v}`)
    }
  }
  assert.equal(reelText('nope', 'ar'), '')
})

/* ---------------- §3.2 names ---------------- */

const u = (...c) => String.fromCodePoint(...c)
const ZWNJ = u(0x200C), ZWJ = u(0x200D)

test('names: bidi overrides, isolates, marks and controls are removed', () => {
  assert.equal(sanitizeName('Sara' + u(0x202E) + 'gnp.exe'), 'Saragnp.exe')
  assert.equal(sanitizeName(u(0x2066) + 'Omar' + u(0x2069, 0x200F)), 'Omar')
  assert.equal(sanitizeName('a' + u(0x00) + 'b' + u(0x07) + 'c'), 'abc')
  assert.equal(sanitizeName('  lots   of\t spaces  '), 'lots of spaces')
  assert.equal(sanitizeName('a' + u(0x2028) + 'b' + u(0x00A0) + 'c'), 'a b c')
})

test('names: zero-width tricks go, the Kurdish/Persian ZWNJ and emoji ZWJ stay', () => {
  assert.equal(sanitizeName('Ad' + u(0x200B) + 'min'), 'Admin')
  const kurdish = 'می' + ZWNJ + 'خوام'
  assert.equal(sanitizeName(kurdish), kurdish)                                        // ZWNJ kept
  const coder = 'dev ' + u(0x1F469) + ZWJ + u(0x1F4BB)
  assert.equal(sanitizeName(coder), coder)                                            // emoji ZWJ kept
  assert.equal(sanitizeName('Ali' + ZWJ + 'Hassan'), 'AliHassan')                    // lone ZWJ removed
})

test('names: invisible-only names are empty', () => {
  assert.equal(sanitizeName(u(0x200B, 0x2060, 0xFEFF)), '')
  assert.equal(sanitizeName(u(0x3164, 0x3164)), '')
  assert.equal(sanitizeName(ZWNJ), '')
  assert.equal(sanitizeName(null), '')
})

test('names: check marks can never pose as the verified badge', () => {
  assert.equal(displayNameOf('Sara ' + u(0x2714)), 'Sara')
  assert.equal(displayNameOf('Sara ' + u(0x2705)), 'Sara')
  assert.equal(displayNameOf('Sara ' + u(0x2611, 0xFE0F) + ' official'), 'Sara official')
  assert.equal(displayNameOf(u(0x2713, 0x2713, 0x2713)), '')
})

test('names: truncation counts graphemes, never cuts a character in half', () => {
  assert.equal(graphemeLength('ڕێبوار'), 6)
  const coder = u(0x1F469) + ZWJ + u(0x1F4BB)
  assert.equal(truncateGraphemes(coder + coder + coder, 2), coder + '…')
  assert.equal(graphemeLength(u(0x1F1EE, 0x1F1F6, 0x1F1EE, 0x1F1F6)), 2)
  const eAcute = 'e' + u(0x0301)
  assert.equal(truncateGraphemes(eAcute + 'abc', 2), eAcute + '…')
  assert.equal(truncateGraphemes('short', 10), 'short')
  assert.equal(displayNameOf('سارا خەلیل محەمەد ئەحمەد کەریم ڕەشید', 12).endsWith('…'), true)
})

test('names: handles are cleaned, matched case-insensitively and isolated left-to-right', () => {
  assert.equal(cleanHandle('@Sara.K'), 'Sara.K')
  assert.equal(cleanHandle('sa' + u(0x202E) + 'ra'), 'sara')
  assert.equal(handleKey('@SARA.k'), 'sara.k')
  const iso = isolateHandle('sara.k')
  assert.equal(iso, u(0x2066) + '@sara.k' + u(0x2069))
  assert.equal(stripIsolates(iso), '@sara.k')
  assert.equal(isolateHandle(''), '')
})

/* ---------------- §6 shortcuts ---------------- */

const key = (k, extra = {}) => ({ key: k, code: k === ' ' ? 'Space' : '', target: { tagName: 'DIV', getAttribute: () => null }, ...extra })

test('shortcuts: the map', () => {
  assert.equal(reelShortcut(key(' ')), 'togglePlay')
  assert.equal(reelShortcut(key('k')), 'prev')            // J / K = next / previous, as everywhere in the web app
  assert.equal(reelShortcut(key('K')), 'prev')
  assert.equal(reelShortcut(key('ArrowDown')), 'next')
  assert.equal(reelShortcut(key('j')), 'next')
  assert.equal(reelShortcut(key('PageDown')), 'next')
  assert.equal(reelShortcut(key('ArrowUp')), 'prev')
  assert.equal(reelShortcut(key('PageUp')), 'prev')
  assert.equal(reelShortcut(key('m')), 'mute')
  assert.equal(reelShortcut(key('l')), 'like')
  assert.equal(reelShortcut(key('c')), 'comments')
  assert.equal(reelShortcut(key('ArrowRight')), 'seekForward')
  assert.equal(reelShortcut(key('ArrowLeft')), 'seekBack')
  assert.equal(reelShortcut(key('Escape')), 'close')
  assert.equal(reelShortcut(key('x')), null)
})

test('shortcuts: never while typing, never with modifiers, Space keeps native button activation', () => {
  const input = { tagName: 'INPUT', getAttribute: () => null }
  const editable = { tagName: 'DIV', isContentEditable: true, getAttribute: () => null }
  const textbox = { tagName: 'DIV', getAttribute: (a) => (a === 'role' ? 'textbox' : null) }
  const button = { tagName: 'BUTTON', getAttribute: () => null }
  assert.equal(reelShortcut(key('l', { target: input })), null)
  assert.equal(reelShortcut(key('m', { target: editable })), null)
  assert.equal(reelShortcut(key('c', { target: textbox })), null)
  assert.equal(reelShortcut(key('Escape', { target: input })), 'close')       // Esc always works
  assert.equal(reelShortcut(key('l', { metaKey: true })), null)
  assert.equal(reelShortcut(key('k', { ctrlKey: true })), null)
  assert.equal(reelShortcut(key(' ', { target: button })), null)
  assert.equal(reelShortcut(key('l', { target: button })), 'like')
  assert.equal(reelShortcut({ ...key('l'), defaultPrevented: true }), null)
  assert.ok(isTypingTarget(input) && !isTypingTarget(button))
})

/* ---------------- §5.3 toggle queue ---------------- */

const wait = (ms) => new Promise(r => setTimeout(r, ms))

test('queue: rapid taps send only the final state; toggling back sends nothing', async () => {
  const sent = [], results = []
  const q = createToggleQueue({ delay: 15, send: async (k, id, v, idem) => { sent.push([k, id, v, !!idem]); return { count: 5 } }, onResult: r => results.push(r), isOnline: () => true, storage: null })
  q.set('like', 'r1', true, false); q.set('like', 'r1', false); q.set('like', 'r1', true)
  await wait(40)
  assert.deepEqual(sent, [['like', 'r1', true, true]])
  assert.equal(results.at(-1).ok, true)
  assert.equal(results.at(-1).value, true)
  q.set('like', 'r2', true, false); q.set('like', 'r2', false)
  await wait(40)
  assert.equal(sent.length, 1)                       // back to the confirmed state → nothing sent
  assert.equal(results.at(-1).noop, true)
})

test('queue: a refusal rolls back to the confirmed state', async () => {
  const results = []
  const q = createToggleQueue({ delay: 5, send: async () => { const e = new Error('no'); e.status = 429; throw e }, onResult: r => results.push(r), isOnline: () => true, storage: null })
  q.set('save', 'r1', true, false)
  await wait(30)
  assert.equal(results.at(-1).ok, false)
  assert.equal(results.at(-1).value, false)
})

test('queue: offline changes are kept, persisted and sent when back online', async () => {
  let online = false
  const store = new Map()
  const storage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) }
  const sent = [], results = []
  const q = createToggleQueue({ delay: 5, send: async (k, id, v) => { sent.push(v); return {} }, onResult: r => results.push(r), isOnline: () => online, storage, storageKey: 'q' })
  q.set('like', 'r1', true, false)
  await wait(20)
  assert.equal(results.at(-1).queued, true)
  assert.equal(sent.length, 0)
  assert.ok(store.get('q'))
  // a reload: a fresh queue restores the pending change and sends it once online
  online = true
  const q2 = createToggleQueue({ delay: 5, send: async (k, id, v) => { sent.push(v); return {} }, onResult: r => results.push(r), isOnline: () => online, storage, storageKey: 'q' })
  q2.restore()
  await wait(20)
  assert.deepEqual(sent, [true])
  assert.equal(store.has('q'), false)
})

test('queue: a network failure (no status) queues instead of rolling back', async () => {
  const results = []
  const q = createToggleQueue({ delay: 5, send: async () => { throw new TypeError('Failed to fetch') }, onResult: r => results.push(r), isOnline: () => true, storage: null })
  q.set('like', 'r1', true, false)
  await wait(20)
  assert.equal(results.at(-1).queued, true)
  assert.equal(results.at(-1).value, true)
  assert.ok(isNetworkFailure(new TypeError('x')))
  assert.ok(!isNetworkFailure({ status: 500 }))
})

/* ---------------- §4.4 server clock ---------------- */

test('server clock: the first Date header fixes the offset, later ones are ignored', () => {
  resetServerClock()
  const local = Date.parse('2026-12-20T12:00:00Z')
  assert.equal(noteServerDate('Sun, 20 Dec 2026 12:05:00 GMT', local), true)
  assert.equal(serverOffsetMs(), 5 * MIN)
  assert.equal(noteServerDate('Sun, 20 Dec 2026 13:00:00 GMT', local), false)
  assert.equal(serverOffsetMs(), 5 * MIN)
  assert.ok(Math.abs(serverNow() - (Date.now() + 5 * MIN)) < 50)
  resetServerClock()
  assert.equal(noteServerDate('garbage'), false)
  assert.equal(noteServerTime('2026-12-20T12:00:00Z', local + MIN), true)
  assert.equal(serverOffsetMs(), -MIN)
  resetServerClock()
})

/* ---------------- view helpers + contract mapping (REELS_VIEWER.md §1) ---------------- */
import { followPill, creatorLabel, creatorA11y, splitTemplate, followStateOf, reelPermissions, likesVisible } from '../src/lib/reelView.js'
import { enrichReelWith } from '../src/lib/reelItem.js'

test('follow pill states (§5.4)', () => {
  assert.equal(followPill('NONE'), 'follow')
  assert.equal(followPill('FOLLOWS_YOU'), 'followBack')
  assert.equal(followPill('REQUESTED'), 'requested')
  assert.equal(followPill('FOLLOWING'), null)
  assert.equal(followPill('MUTUAL'), null)                 // friends: pill hidden, More says Friends
  assert.equal(followPill('SELF'), null)
  assert.equal(followPill('NONE', { isSelf: true }), null) // own reel: no pill
  assert.equal(followPill('FOLLOWING', { justFollowed: true }), 'done')
  assert.equal(followStateOf({ followState: 'MUTUAL' }), 'MUTUAL')
  assert.equal(followStateOf({}, { legacyFollowing: true }), 'FOLLOWING')
  assert.equal(followStateOf({}, { isSelf: true }), 'SELF')
  assert.equal(followStateOf(null), 'NONE')
})

test('creator label: handle isolated LTR, display name only as a fallback, spoken label combined', () => {
  const reel = { _author: { handle: 'sara.k', full: 'سارا ✔', verified: true }, publishedAt: iso(NOW - 3 * DAY) }
  assert.deepEqual(creatorLabel(reel), { handle: 'sara.k', name: 'سارا' })
  assert.equal(stripIsolates(creatorA11y(reel, { lang: 'en', now: NOW })), 'Reel by @sara.k, verified account, published 3 days ago')
  const noHandle = { _author: { handle: 'member', full: 'Omar' } }
  assert.equal(creatorLabel(noHandle).handle, '')
  assert.equal(stripIsolates(creatorA11y(noHandle, { lang: 'en', now: NOW })), 'Reel by Omar')
  const processing = { ...reel, ownerStatus: { state: 'PROCESSING' } }
  assert.ok(!creatorA11y(processing, { lang: 'en', now: NOW }).includes('published'))
})

test('templates split around a placeholder in any word order', () => {
  assert.deepEqual(splitTemplate('Reposted by %%H%%', '%%H%%'), ['Reposted by ', null])
  assert.deepEqual(splitTemplate('%%H%% دووبارە بڵاوی کردەوە', '%%H%%'), [null, ' دووبارە بڵاوی کردەوە'])
  assert.deepEqual(splitTemplate('no token', '%%H%%'), ['no token'])
})

test('permissions and hidden like counts', () => {
  assert.deepEqual(reelPermissions(null), { comments: true, share: true, repost: true, download: false, remix: false })
  assert.equal(reelPermissions({ permissions: { comments: false } }).comments, false)
  assert.equal(likesVisible({ countsVisible: { likes: false } }, false), false)
  assert.equal(likesVisible({ countsVisible: { likes: false } }, true), true)   // the creator always sees theirs
  assert.equal(likesVisible({}, false), true)
})

test('contract mapping: every new field lands on the row; an old backend changes nothing', () => {
  const base = { id: 'r1', author: 'a0', _author: { handle: 'member' }, body: 'old', likes: 1, liked: false, media: [{ type: 'VIDEO', url: 'old.mp4', poster: 'p.jpg' }] }
  assert.deepEqual(enrichReelWith(base, { reelId: 'r1' }), base)
  let seen = null
  const row = enrichReelWith(base, {
    id: 'r1',
    author: { id: 'a9', handle: 'sara.k', displayName: 'Sara', avatarUrl: '/a.jpg', verified: true, hasActiveStory: true, followState: 'FOLLOWS_YOU' },
    publishedAt: '2026-12-17T18:41:00Z', editedAt: null, caption: 'new caption', tags: ['x'], mentions: [{ id: 'm', handle: 'omar' }],
    sound: { id: 's', title: 'Original sound', authorHandle: 'sara.k', hasAudio: false },
    media: { hlsUrl: '/m.m3u8', mp4Url: '/m.mp4', posterUrl: '/p.jpg', durationSec: 21, width: 1080, height: 1920, captionTracks: [{ language: 'CKB', label: 'Sorani', url: '/c.vtt' }, { language: 'en' }] },
    counts: { likes: 12400, comments: 340, shares: 58, saves: 1200, reposts: 3 },
    countsVisible: { likes: false }, viewer: { liked: true, saved: true, reposted: false, following: false },
    permissions: { comments: false, repost: true }, social: { label: 'FRIEND_LIKED', count: 2 },
    featuredComment: { commentId: 'c', handle: 'omar', text: 'hi' }, repostedBy: { id: 'f', handle: 'friend' },
    ownerStatus: { state: 'UNDER_REVIEW' }, serverTime: '2026-12-20T12:00:00Z',
  }, { toUrl: (u) => 'https://cdn' + u, author: (x) => ({ id: x.id, handle: x.username, full: x.fullName, verified: x.verified }), onServerTime: (t) => { seen = t } })
  assert.equal(row.author, 'a9')
  assert.equal(row._author.handle, 'sara.k')
  assert.equal(row._author.verified, true)
  assert.equal(row._author.hasActiveStory, true)
  assert.equal(row.followState, 'FOLLOWS_YOU')
  assert.equal(row.publishedAt, '2026-12-17T18:41:00Z')
  assert.equal(row.body, 'new caption')
  assert.equal(row.media[0].url, 'https://cdn/m.m3u8')
  assert.equal(row.media[0].mp4, 'https://cdn/m.mp4')
  assert.equal(row.durationMs, 21000)
  assert.deepEqual(row.captionTracks, [{ language: 'ckb', label: 'Sorani', url: 'https://cdn/c.vtt' }])
  assert.equal(row.likes, 12400); assert.equal(row.saves, 1200); assert.equal(row.reposts, 3)
  assert.equal(row.liked, true); assert.equal(row.saved, true)
  assert.equal(row.permissions.comments, false)
  assert.equal(row.countsVisible.likes, false)
  assert.equal(row.sound.hasAudio, false)
  assert.equal(row.featuredComment.handle, 'omar')
  assert.equal(row.repostedBy.handle, 'friend')
  assert.equal(row.ownerStatus.state, 'UNDER_REVIEW')
  assert.equal(seen, '2026-12-20T12:00:00Z')
  // an unknown follow state is ignored rather than trusted
  assert.equal(enrichReelWith(base, { author: { id: 'x', followState: 'WHATEVER' } }).followState, undefined)
})

import { reelIdFromText } from '../src/lib/reelView.js'
import { reelErrorText } from '../src/lib/reelFormat.js'

test('chat reel cards: reel links are found in message text', () => {
  const id = '6f1c2b1e-0a1b-4c2d-8e3f-123456789abc'
  assert.equal(reelIdFromText(`look https://nibras.app/reels/${id}`), id)
  assert.equal(reelIdFromText(`note\nhttps://api.nibras.app/r/reel/${id.toUpperCase()}`), id)
  assert.equal(reelIdFromText('https://nibras.app/reels/not-a-uuid'), null)
  assert.equal(reelIdFromText(`https://nibras.app/reels/${id}-extra`), null)
  assert.equal(reelIdFromText(null), null)
})

test('error codes read in the reader\'s language (REELS_VIEWER.md §5)', () => {
  assert.equal(reelErrorText({ code: 'PIN_LIMIT' }, 'en'), 'You can pin up to 3 reels.')
  assert.equal(reelErrorText({ code: 'REPOST_OWN' }, 'ar'), 'لا يمكنك إعادة نشر مقطعك.')
  assert.equal(reelErrorText({ code: 'COMMENT_EMPTY' }, 'en'), 'Comments can be up to 500 characters.')   // alias
  assert.equal(reelErrorText({ code: 'NOT_COMMENT_AUTHOR' }, 'kmr'), 'Tenê afirîner dikare vê bike.')
  assert.equal(reelErrorText({ code: 'SOMETHING_NEW' }, 'en', 'fallback'), 'fallback')
  assert.equal(reelErrorText(null, 'en', 'fb'), 'fb')
})
