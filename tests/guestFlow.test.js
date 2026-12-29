// Web paths <-> canonical routes, the expired-session action, replay after sign-up / login, "Use what I watched", ?focus=, share links.
import test from 'node:test'
import assert from 'node:assert/strict'

const mem = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) } }
globalThis.localStorage = mem()
globalThis.sessionStorage = mem()

const P = await import('../src/lib/guest/paths.js')
const X = await import('../src/lib/guest/expiredAction.js')
const R = await import('../src/lib/guest/replay.js')
const W = await import('../src/lib/guest/watchedTopics.js')
const F = await import('../src/lib/guest/useFocusParam.js')
const S = await import('../src/lib/guest/shareUrl.js')
const { createGuestStore } = await import('../src/lib/guest/guestStore.js')

test('web addresses become the rules\' canonical addresses', () => {
  assert.equal(P.canonicalOf('/'), '/home')
  assert.equal(P.canonicalOf('/posts/abc'), '/p/abc')
  assert.equal(P.canonicalOf('/tag/fiqh'), '/tags/fiqh')
  assert.equal(P.canonicalOf('/chat'), '/chats')
  assert.equal(P.canonicalOf('/chat/xyz'), '/chats/xyz')
  assert.equal(P.canonicalOf('/profile'), '/me')
  assert.equal(P.canonicalOf('/reels/r1', '?focus=comment'), '/reels/r1?focus=comment')
  assert.equal(P.returnToFor('/reels/r1', '?focus=evil&x=1'), '/reels/r1')
})

test('return paths are always rules-approved; foreign or odd ones become the safe default', () => {
  assert.equal(P.returnToFor('/reels/r1', ''), '/reels/r1')
  assert.equal(P.returnToFor('//evil.example', ''), P.SAFE_DEFAULT)
  assert.equal(P.returnToFor('/reels/..%2f..', ''), P.SAFE_DEFAULT)
  assert.equal(P.returnToFor('/admin/search', ''), P.SAFE_DEFAULT)
})

test('guest screens: reels, posts, tags, explore are open; chat, settings, create are not', () => {
  for (const p of ['/reels', '/reels/r1', '/posts/abc', '/tags/fiqh', '/explore', '/search']) assert.equal(P.isGuestScreen(p), true, p)
  for (const p of ['/chat', '/settings', '/create', '/profile']) assert.equal(P.isGuestScreen(p), false, p)
})

test('an expired session remembers only the 16-action requests, and reads once', () => {
  assert.deepEqual(X.actionForRequest('POST', '/api/v1/users/u1/follow'), { action: 'follow', target: { kind: 'profile', id: 'u1' } })
  assert.deepEqual(X.actionForRequest('PUT', '/api/v1/reels/r1/like?x=1'), { action: 'like', target: { kind: 'reel', id: 'r1' } })
  assert.deepEqual(X.actionForRequest('POST', '/api/v1/posts/p1/comments'), { action: 'comment', target: { kind: 'post', id: 'p1' } })
  assert.equal(X.actionForRequest('GET', '/api/v1/users/u1/follow'), null)
  assert.equal(X.actionForRequest('POST', '/api/v1/settings/privacy'), null)
  assert.equal(X.actionForRequest('POST', '/api/v1/reports'), null)
  X.noteFailedRequest('POST', '/api/v1/users/u1/follow')
  assert.equal(X.peekExpired().action, 'follow')
  assert.equal(X.takeExpired().action, 'follow')
  assert.equal(X.takeExpired(), null)
})

function replayEnv() {
  const t = Date.UTC(2026, 11, 29, 12)
  const store = createGuestStore({ local: mem(), session: mem(), now: () => t, random: () => new Uint8Array(16) })
  const log = []
  const deps = {
    like: async (k, id) => log.push(['like', k, id]), unlike: async (k, id) => log.push(['unlike', k, id]),
    save: async (k, id) => log.push(['save', k, id]), unsave: async (k, id) => log.push(['unsave', k, id]),
    follow: async (id) => log.push(['follow', id]), unfollow: async (id) => log.push(['unfollow', id]),
    followTag: async (k) => log.push(['followTag', k]), unfollowTag: async (k) => log.push(['unfollowTag', k]),
    commentLiked: async () => false, toggleCommentLike: async (p, c) => log.push(['commentLike', p, c]),
  }
  const out = { nav: [], said: [], undo: [] }
  const args = { navigate: (p) => out.nav.push(p), deps, store, say: (m, tone) => out.said.push([m, tone]), undoable: (m, fn) => out.undo.push([m, fn]) }
  return { store, log, out, args }
}

test('replay: a held like is performed once, with Undo, and the person goes back to the reel', async () => {
  const e = replayEnv()
  e.store.holdIntent('like', { kind: 'reel', id: 'r1' }, '/reels/r1'); e.store.persistIntent()
  const to = await R.runReplay(e.args)
  assert.equal(to, '/reels/r1')
  assert.deepEqual(e.log, [['like', 'reel', 'r1']])
  assert.equal(e.out.undo.length, 1)
  await e.out.undo[0][1]()
  assert.deepEqual(e.log[1], ['unlike', 'reel', 'r1'])
  assert.equal(await R.runReplay(e.args), null, 'one time only')
  assert.equal(e.log.length, 2)
})

test('replay: follow, save and a tag follow are performed; a comment reopens the screen with ?focus=comment and performs nothing', async () => {
  let e = replayEnv()
  e.store.holdIntent('follow', { kind: 'profile', id: 'u1' }, '/u/amina'); e.store.persistIntent()
  assert.equal(await R.runReplay(e.args), '/u/amina')
  assert.deepEqual(e.log, [['follow', 'u1']])
  e = replayEnv()
  e.store.holdIntent('save', { kind: 'reel', id: 'r1' }, '/reels/r1'); e.store.persistIntent()
  await R.runReplay(e.args)
  assert.deepEqual(e.log, [['save', 'reel', 'r1']])
  e = replayEnv()
  e.store.holdIntent('follow', { kind: 'tag', id: 'tag' }, '/tags/fiqh'); e.store.persistIntent()
  await R.runReplay(e.args)
  assert.deepEqual(e.log, [['followTag', 'fiqh']])
  e = replayEnv()
  e.store.holdIntent('comment', { kind: 'reel', id: 'r1' }, '/reels/r1'); e.store.persistIntent()
  assert.equal(await R.runReplay(e.args), '/reels/r1?focus=comment')
  assert.deepEqual(e.log, [])
})

test('replay: a failed action says so quietly and never throws; nothing held and a saved return path goes back there', async () => {
  const e = replayEnv()
  e.args.deps.like = async () => { throw new Error('boom') }
  e.store.holdIntent('like', { kind: 'post', id: 'p1' }, '/p/p1'); e.store.persistIntent()
  await assert.doesNotReject(() => R.runReplay(e.args))
  assert.equal(e.out.said.length, 1)
  const f = replayEnv()
  f.store.saveReturn('/chats')
  assert.equal(await R.runReplay(f.args), '/chats')
})

test('replay: a comment like reads the state first, so a repeat can never switch it off', async () => {
  const e = replayEnv()
  e.args.deps.commentLiked = async () => true
  e.store.holdIntent('comment_like', { kind: 'comment', id: 'c1' }, '/p/p1'); e.store.persistIntent()
  await R.runReplay(e.args)
  assert.deepEqual(e.log, [])
})

test('"Use what I watched": at most 8, matched by id or label, no duplicates, unknown ignored', () => {
  const offered = Array.from({ length: 24 }, (_, i) => `t${i}`)
  const label = (id) => `Label ${id}`
  const watched = ['t1', 'T2', 'label t3', '#t4', 'nothing', 't1', 't5', 't6', 't7', 't8', 't9', 't10', 't11']
  const got = W.pickWatchedTopics(watched, offered, label)
  assert.deepEqual(got.slice(0, 5), ['t1', 't2', 't3', 't4', 't5'])
  assert.equal(got.length, W.WATCHED_MAX)
  assert.deepEqual(W.pickWatchedTopics(null, offered), [])
})

test('?focus= accepts only the values the rules know', () => {
  assert.equal(F.focusOf('?focus=comment'), 'comment')
  assert.equal(F.focusOf('?a=1&focus=share'), 'share')
  assert.equal(F.focusOf('?focus=evil'), null)
  assert.equal(F.focusOf(''), null)
})

test('share links: a reel opens on its own page, a post on /posts, an explicit url wins', () => {
  assert.equal(S.shareUrlFor({ kind: 'post', contentType: 'REEL', id: 'r1' }, 'https://n.example'), 'https://n.example/reels/r1')
  assert.equal(S.shareUrlFor({ kind: 'post', id: 'p1' }, 'https://n.example'), 'https://n.example/posts/p1')
  assert.equal(S.shareUrlFor({ url: 'https://x.example/a', id: 'p1' }, 'https://n.example'), 'https://x.example/a')
})
