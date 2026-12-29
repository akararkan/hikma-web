// Edit / delete own posts (docs/post-actions): owner rules per surface, menu order, the delete -> Undo flow, the edit model,
// the wire (If-Match, error mapping), strings, no yellow, no text in logs, SSR 404 not cached. No DOM, no network.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'

const mem = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) } }
globalThis.localStorage = mem()
globalThis.sessionStorage = mem()
localStorage.setItem('ika_mock', 'off')

const { canOwnerAct, postMenuPlan, commentMenuPlan, storyOwnerPlan, showGridMenu, reelOwnerFirst } = await import('../src/lib/postActions/policy.js')
const { applyDeleted, applyRestored } = await import('../src/lib/postActions/bus.js')
const { createDeleteFlow, UNDO_MS } = await import('../src/lib/postActions/deleteFlow.js')
const em = await import('../src/lib/postActions/editModel.js')
const { POST_ACTION_STRINGS, postActionText, daysLeftText } = await import('../src/lib/postActionStrings.js')
const { buildMoreMenu, idsOf } = await import('../src/lib/reelMenu.js')
const { isVersionConflict, isConflict, isFieldNotEditable, isCoverInvalid, isNotOwner, isOffline } = await import('../src/api/errors.js')
const { ApiError, http } = await import('../src/api/http.js')
const { posts } = await import('../src/api/posts.js')
const { postFromResponse, postFromFeedItem, commentFrom, editMeta, deletedItemFrom } = await import('../src/api/adapters.js')
const { daysLeft, editedTimeText } = await import('../src/lib/postActions/format.js')
const { holdBusy, isBusy, resetBusy } = await import('../src/lib/update/busy.js')
const { askAlert, settleAlert, getAlert, alertQueueLength } = await import('../src/lib/postActions/alerts.js')
const { handleRequest, CACHE_NOT_FOUND } = await import('../ssr/handle.js')

const src = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8')
const me = { id: 'u-me' }
const mine = { id: 'p1', author: 'u-me', status: 'PUBLISHED' }
const theirs = { id: 'p2', author: 'u-other', status: 'PUBLISHED' }

/* ---------- who sees the owner actions (every surface asks canOwnerAct) ---------- */
test('visibility matrix: only the signed-in author; never a guest, a stranger, or a post moderators removed', () => {
  assert.equal(canOwnerAct(me, mine), true)
  assert.equal(canOwnerAct(me, theirs), false)
  assert.equal(canOwnerAct(null, mine), false)                      // guest
  assert.equal(canOwnerAct(undefined, mine), false)
  assert.equal(canOwnerAct({}, mine), false)                        // no id
  assert.equal(canOwnerAct(me, { ...mine, status: 'REMOVED' }), false)
  assert.equal(canOwnerAct(me, { ...mine, status: 'DELETED' }), false)
  assert.equal(canOwnerAct(me, { ...mine, canEdit: false }), false) // the server's word wins
  assert.equal(canOwnerAct(me, { id: 'x', canEdit: true }), true)
  assert.equal(canOwnerAct({ id: 'admin', role: 'ADMIN' }, mine), false)   // admins moderate, they never edit
})

test('per surface: feed card, post page, profile list, Saved, reels, grid, comments, story: owner vs others vs guest', () => {
  // feed / post page / profile list / Saved: the one post menu
  const ownerIds = postMenuPlan({ owner: true }).map(r => r.id)
  assert.ok(ownerIds.includes('edit') && ownerIds.includes('delete'))
  assert.ok(!ownerIds.includes('report') && !ownerIds.includes('mute'), 'the owner sees no Report / Mute on their own post (Saved included)')
  const otherIds = postMenuPlan({ owner: false, canMute: true }).map(r => r.id)
  assert.ok(!otherIds.includes('edit') && !otherIds.includes('delete'))
  assert.ok(otherIds.includes('report') && otherIds.includes('mute'))
  const guestIds = postMenuPlan({ guest: true, canMute: true }).map(r => r.id)
  assert.deepEqual(guestIds, ['copyLink', 'mute', 'report'])
  // profile grid tile: ⋯ only for the author
  assert.equal(showGridMenu(me, mine), true); assert.equal(showGridMenu(me, theirs), false); assert.equal(showGridMenu(null, mine), false)
  // comments / replies
  assert.deepEqual(commentMenuPlan({ owner: true }).map(r => r.id), ['edit', 'copy', 'separator', 'delete'])
  assert.deepEqual(commentMenuPlan({ owner: false }).map(r => r.id), ['copy', 'report'])
  assert.deepEqual(commentMenuPlan({ owner: false, canReport: false }).map(r => r.id), ['copy'])
  // story: Delete only
  assert.deepEqual(storyOwnerPlan({ owner: true }).map(r => r.id), ['delete'])
  assert.deepEqual(storyOwnerPlan({ owner: false }), [])
})

test('reels viewer creator menu: Edit first, Delete last behind a separator; other people never see either', () => {
  const noop = () => {}
  const a = { copyLink: noop, setSpeed: noop, setQuality: noop, setAutoScroll: noop, saveToCollection: noop, qr: noop, details: noop, insights: noop, edit: noop, changeCover: noop,
    setCommentsMode: noop, toggleLikeCounts: noop, toggleAllow: noop, togglePin: noop, toggleArchive: noop, remove: noop, report: noop, block: noop, muteCreator: noop }
  const T = (k) => k
  const base = { reel: { id: 'r', body: 'x', permissions: {}, countsVisible: {} }, s: { speed: 1, quality: 'auto', autoScroll: false, commentsMode: 'EVERYONE' }, a, T, speeds: [1], fmtSpeed: String, perms: {} }
  const own = buildMoreMenu({ ...base, isSelf: true })
  assert.equal(own[0].id, 'edit'); assert.equal(own.at(-1).id, 'remove')
  assert.equal(own.at(-1).separatorBefore, true); assert.equal(own.at(-1).danger, true)
  const other = idsOf(buildMoreMenu({ ...base, isSelf: false }))
  assert.ok(!other.includes('edit') && !other.includes('remove'))
  assert.deepEqual(reelOwnerFirst(['copyLink', 'remove', 'edit', 'pin']), ['edit', 'copyLink', 'pin', 'remove'])
})

test('menu order: Edit first, the normal rows, a separator, Delete last and destructive', () => {
  const plan = postMenuPlan({ owner: true, canMute: true })
  assert.equal(plan[0].id, 'edit')
  assert.equal(plan.at(-1).id, 'delete'); assert.equal(plan.at(-1).danger, true)
  assert.equal(plan.at(-2).id, 'separator')
  assert.deepEqual(plan.map(r => r.id), ['edit', 'copyLink', 'repost', 'separator', 'delete'])
  assert.equal(plan.filter(r => r.id === 'delete').length, 1)
  const feed = postMenuPlan({ owner: false, feedOn: true, canMute: true }).map(r => r.id)
  assert.equal(feed.at(-1), 'report')
})

test('one owner rule: the surfaces use the shared module and keep no copy of the old delete', () => {
  const card = src('src/components/PostCard.jsx')
  assert.match(card, /usePostOwnerActions\(post\)/); assert.match(card, /postMenuPlan\(/)
  assert.doesNotMatch(card, /Edit post|Delete post/)
  for (const f of ['src/pages/FeedPage.jsx', 'src/pages/ProfilePage.jsx', 'src/pages/PostPage.jsx']) {
    const t = src(f)
    assert.doesNotMatch(t, /api\.posts\.remove\(/, `${f} must not keep its own delete`)
    assert.doesNotMatch(t, /Delete this post\?/, f)
  }
  assert.match(src('src/pages/FeedPage.jsx'), /useListSync\(setPosts\)/)
  assert.match(src('src/pages/ProfilePage.jsx'), /useListSync\(setPosts\)/)
  assert.match(src('src/pages/SavedPage.jsx'), /useListSync\(setPosts/)
  assert.match(src('src/components/ProfilePosts.jsx'), /<GridTileMenu post=\{p\}\/>/)
  assert.match(src('src/pages/PostPage.jsx'), /<CommentMenu /)
  assert.match(src('src/components/Reels.jsx'), /deletePost\(reel\)/)
  assert.match(src('src/components/story/StoryPlayer.jsx'), /post\.deleteStoryBody/)
  assert.match(src('src/components/Layout.jsx'), /<PostActionsHost\/>/)
  assert.match(src('src/App.jsx'), /activity\/deleted/)
  // the grid menu sits NEXT TO the tile's button, never inside it, and shows on hover and keyboard focus
  const grid = src('src/components/postActions/GridTileMenu.jsx')
  assert.match(grid, /focus-within:opacity-100/); assert.match(grid, /group-hover\/tile:opacity-100/)
})

/* ---------- list maths: the post comes back in the same place ---------- */
test('delete then undo puts the row back in the same place; Undo twice, or a post the list never held, changes nothing', () => {
  const list = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }]
  const stash = new Map()
  const after = applyDeleted(list, 'c', stash)
  assert.deepEqual(after.map(x => x.id), ['a', 'b', 'd'])
  const back = applyRestored(after, 'c', stash)
  assert.deepEqual(back.map(x => x.id), ['a', 'b', 'c', 'd'])
  assert.equal(applyRestored(back, 'c', stash), back, 'a second Undo is harmless')
  assert.equal(applyRestored(after, 'zzz', stash), after)
  // the list changed meanwhile (a new post on top): still after its old neighbour
  const s2 = new Map()
  const a2 = applyDeleted(list, 'c', s2)
  const grown = [{ id: 'n' }, ...a2]
  assert.deepEqual(applyRestored(grown, 'c', s2).map(x => x.id), ['n', 'a', 'b', 'c', 'd'])
  // first and last
  const s3 = new Map(); const first = applyDeleted(list, 'a', s3)
  assert.deepEqual(applyRestored(first, 'a', s3).map(x => x.id), ['a', 'b', 'c', 'd'])
  const s4 = new Map(); const last = applyDeleted(list, 'd', s4)
  assert.deepEqual(applyRestored(last, 'd', s4).map(x => x.id), ['a', 'b', 'c', 'd'])
  // nested rows ({kind, post}) through idOf
  const rows = [{ post: { id: 'x' } }, { post: { id: 'y' } }]
  const s5 = new Map(); const r1 = applyDeleted(rows, 'x', s5, r => r.post.id)
  assert.deepEqual(applyRestored(r1, 'x', s5, r => r.post.id), rows)
})

/* ---------- the shared delete flow ---------- */
function harness(over = {}) {
  const calls = { remove: [], restore: [], deleted: [], restored: [], undo: [], ok: [], err: [], confirm: [], busy: 0, release: 0 }
  const deps = {
    remove: async (id) => { calls.remove.push(id); if (over.removeError) throw over.removeError },
    restore: async (id) => { calls.restore.push(id); if (over.restoreError) throw over.restoreError; return over.restoreResult ?? null },
    confirm: async (o) => { calls.confirm.push(o); return over.confirm ?? true },
    emit: { deleted: (d) => calls.deleted.push(d), restored: (d) => calls.restored.push(d) },
    toast: { undo: (o) => calls.undo.push(o), ok: (t) => calls.ok.push(t), err: (t) => calls.err.push(t) },
    text: postActionText,
    isNotFound: (e) => e?.status === 404,
    isOffline: (e) => e?.status == null,
    online: () => over.online ?? true,
    busy: () => { calls.busy++; return () => { calls.release++ } },
  }
  return { calls, flow: createDeleteFlow(deps) }
}
const post = { id: 'p1', author: 'u-me' }

test('delete: confirm words, the post leaves at once, ONE toast "Post deleted" with Undo for 10 s', async () => {
  const { calls, flow } = harness()
  const res = await flow.run(post)
  assert.equal(res.status, 'deleted')
  assert.equal(calls.confirm[0].title, 'Delete this post?')
  assert.equal(calls.confirm[0].message, 'It moves to Recently deleted for 30 days. After that it is gone for good.')
  assert.equal(calls.confirm[0].danger, true); assert.equal(calls.confirm[0].confirmLabel, 'Delete'); assert.equal(calls.confirm[0].cancelLabel, 'Cancel')
  assert.deepEqual(calls.deleted, [{ id: 'p1', post, own: true }])
  assert.deepEqual(calls.remove, ['p1'])
  assert.equal(calls.undo.length, 1, 'one toast')
  assert.equal(calls.undo[0].message, 'Post deleted'); assert.equal(calls.undo[0].undoLabel, 'Undo'); assert.equal(calls.undo[0].duration, 10000); assert.equal(UNDO_MS, 10000)
  assert.deepEqual(calls.ok, []); assert.deepEqual(calls.err, [])
  assert.equal(calls.busy, 1); assert.equal(calls.release, 1, 'the update prompt is told it is busy during the request, then released')
})

test('Undo calls restore and returns the post in place; Undo twice is one request', async () => {
  const { calls, flow } = harness({ restoreResult: { id: 'p1', body: 'server copy' } })
  await flow.run(post)
  const [a, b] = await Promise.all([calls.undo[0].onUndo(), calls.undo[0].onUndo()])
  assert.deepEqual(calls.restore, ['p1'])
  assert.equal([a, b].filter(r => r.status === 'restored').length, 1); assert.equal([a, b].filter(r => r.status === 'busy').length, 1)
  assert.equal(calls.restored.length, 1); assert.equal(calls.restored[0].id, 'p1'); assert.equal(calls.restored[0].post.body, 'server copy')
  assert.deepEqual(calls.ok, ['Post restored'])
})

test('double click: a second delete while the first is running does nothing (one request, one toast)', async () => {
  const { calls, flow } = harness()
  const [a, b] = await Promise.all([flow.run(post), flow.run(post)])
  assert.deepEqual([a.status, b.status].sort(), ['busy', 'deleted'])
  assert.equal(calls.remove.length, 1); assert.equal(calls.undo.length, 1); assert.equal(calls.confirm.length, 1)
  assert.equal(flow.isRunning('p1'), false, 'the guard is released afterwards')
  assert.equal((await flow.run(post)).status, 'deleted')
})

test('cancel: nothing is sent and nothing leaves', async () => {
  const { calls, flow } = harness({ confirm: false })
  assert.equal((await flow.run(post)).status, 'cancelled')
  assert.deepEqual(calls.remove, []); assert.deepEqual(calls.deleted, []); assert.deepEqual(calls.undo, [])
})

test('failure keeps the post: it is put back in place and the calm sentence is shown; no Undo toast', async () => {
  const { calls, flow } = harness({ removeError: new ApiError(500, 'INTERNAL', 'boom') })
  const res = await flow.run(post)
  assert.equal(res.status, 'failed')
  assert.equal(calls.deleted.length, 1); assert.equal(calls.restored.length, 1); assert.equal(calls.restored[0].id, 'p1')
  assert.deepEqual(calls.err, ['We couldn\u2019t delete this. Try again.'])
  assert.deepEqual(calls.undo, [])
  assert.equal(calls.release, 1)
})

test('offline: said at once, nothing is sent, nothing leaves; a network failure mid-way restores the post', async () => {
  const off = harness({ online: false })
  assert.equal((await off.flow.run(post)).status, 'offline')
  assert.deepEqual(off.calls.err, ['No connection. Try again.']); assert.deepEqual(off.calls.remove, []); assert.deepEqual(off.calls.deleted, [])
  const net = harness({ removeError: Object.assign(new TypeError('Failed to fetch'), {}) })
  assert.equal((await net.flow.run(post)).status, 'offline')
  assert.equal(net.calls.restored.length, 1)
})

test('a post the server no longer knows (404) counts as already deleted', async () => {
  const { calls, flow } = harness({ removeError: new ApiError(404, 'POST_NOT_FOUND', 'x') })
  assert.equal((await flow.run(post)).status, 'deleted')
  assert.equal(calls.undo.length, 1); assert.deepEqual(calls.err, [])
})

test('a failed restore says so and keeps the post in Recently deleted', async () => {
  const { calls, flow } = harness({ restoreError: new ApiError(500, 'X', 'x') })
  await flow.run(post)
  assert.equal((await calls.undo[0].onUndo()).status, 'failed')
  assert.deepEqual(calls.err, ['We couldn\u2019t restore this. Try again from Recently deleted.']); assert.deepEqual(calls.restored, [])
})

/* ---------- the alert queue (one AlertDialog; Cancel is the answer for Escape / outside) ---------- */
test('askAlert: one at a time, true for the action, false for Cancel / Escape', async () => {
  const p1 = askAlert({ title: 'one' }); const p2 = askAlert({ title: 'two' })
  assert.equal(getAlert().opts.title, 'one'); assert.equal(alertQueueLength(), 2)
  settleAlert(false); assert.equal(await p1, false)
  assert.equal(getAlert().opts.title, 'two')
  settleAlert(true); assert.equal(await p2, true)
  assert.equal(getAlert(), null)
})

/* ---------- the edit model ---------- */
const imgs = (n) => Array.from({ length: n }, (_, i) => ({ type: 'IMAGE', url: `u${i}`, assetId: `a${i}` }))
const textPost = { id: 't', type: 'TEXT', body: 'hello #nibras @amina', visibility: 'PUBLIC', media: [], version: 4 }
const photoPost = { id: 'i', type: 'EMBEDDED', body: 'cap', visibility: 'PUBLIC', location: 'Hewler', media: imgs(3), layout: { mode: 'GRID', arrangement: 'ROWS' }, version: 2 }
const videoPost = { id: 'v', type: 'EMBEDDED', body: 'cap', visibility: 'FOLLOWERS', media: [{ type: 'VIDEO', url: 'v.mp4', assetId: 'v1' }] }
const reelPost = { id: 'r', type: 'REEL', body: 'reel cap', visibility: 'PUBLIC', media: [{ type: 'VIDEO', url: 'r.mp4', assetId: 'r1' }] }
const voicePost = { id: 'vo', type: 'VOICE_POST', body: 'note', visibility: 'PUBLIC', media: [] }
const repost = { id: 'rp', type: 'REPOST', body: 'my note', visibility: 'PUBLIC', media: [] }

test('per-type field whitelist (BRIEF 5.1)', () => {
  assert.equal(em.editKind(textPost), 'TEXT'); assert.equal(em.editKind(photoPost), 'IMAGES'); assert.equal(em.editKind(videoPost), 'VIDEO')
  assert.equal(em.editKind(reelPost), 'REEL'); assert.equal(em.editKind(voicePost), 'VOICE'); assert.equal(em.editKind(repost), 'VOICE')
  assert.deepEqual(em.fieldsFor(textPost), ['text', 'visibility', 'commentsOff'])
  assert.ok(em.fieldsFor(photoPost).includes('layout') && em.fieldsFor(photoPost).includes('removeMedia') && em.fieldsFor(photoPost).includes('location'))
  assert.ok(em.fieldsFor(videoPost).includes('cover') && !em.fieldsFor(videoPost).includes('layout') && !em.fieldsFor(videoPost).includes('removeMedia'))
  assert.ok(em.fieldsFor(reelPost).includes('cover') && !em.fieldsFor(reelPost).includes('location'))
  for (const p of [voicePost, repost]) { assert.ok(!em.fieldsFor(p).includes('cover') && !em.fieldsFor(p).includes('layout') && !em.fieldsFor(p).includes('location')) }
  for (const p of [textPost, photoPost, videoPost, reelPost, voicePost, repost]) {
    for (const never of ['media', 'mediaUrls', 'audio', 'replace', 'trim', 'reorder']) assert.ok(!em.fieldsFor(p).includes(never))
  }
  assert.equal(em.canEditField(textPost, 'cover'), false)
  // a single-photo post has no layout or removal to offer
  const one = { ...photoPost, media: imgs(1) }
  assert.deepEqual(em.layoutChoices(one, em.draftFromPost(one)), [])
  assert.equal(em.canRemoveImage(one, em.draftFromPost(one)), false)
})

test('Save stays off until something changed, and off again when the change is undone', () => {
  const start = em.draftFromPost(photoPost)
  assert.equal(em.isDirty(photoPost, start, { ...start }), false)
  assert.equal(em.isDirty(photoPost, start, { ...start, text: 'cap!' }), true)
  assert.equal(em.isDirty(photoPost, start, { ...start, text: 'cap!' }) && em.isDirty(photoPost, start, { ...start, text: 'cap' }), false)
  assert.equal(em.isDirty(photoPost, start, { ...start, text: '  cap  ' }), false, 'whitespace around the text is not a change')
  assert.equal(em.isDirty(photoPost, start, { ...start, commentsOff: true }), true)
  assert.equal(em.isDirty(photoPost, start, { ...start, visibility: 'ONLY_ME' }), true)
  assert.equal(em.isDirty(photoPost, start, { ...start, tags: ['x'], mentions: ['bob'] }), false, 'tags and mentions are not fields: they follow the caption')
  assert.equal(em.isDirty(photoPost, start, { ...start, location: 'Erbil' }), true)
  assert.equal(em.isDirty(photoPost, start, { ...start, coverUrl: 'c.jpg' }), false, 'a cover is not a photo post field')
  const v = em.draftFromPost(videoPost)
  assert.equal(em.isDirty(videoPost, v, { ...v, coverUrl: 'c.jpg' }), true)
  // a field this kind may not change never counts (a crafted draft)
  assert.equal(em.isDirty(textPost, em.draftFromPost(textPost), { ...em.draftFromPost(textPost), location: 'Erbil' }), false)
})

test('the patch holds ONLY the changed, allowed fields; the media list and any user id are never sent', () => {
  const s = em.draftFromPost(photoPost)
  assert.deepEqual(em.buildPatch(photoPost, s, { ...s, text: 'new caption', commentsOff: true }), { textContent: 'new caption', commentsOff: true })
  assert.deepEqual(em.buildPatch(photoPost, s, { ...s, visibility: 'FOLLOWERS' }), { visibility: 'FOLLOWERS_ONLY' })
  const sent = em.buildPatch(photoPost, s, { ...s, text: 'x', tags: ['a'], mentions: ['b'], location: ' Erbil ', layoutKey: 'SLIDES', removedMedia: 'a1' })
  assert.deepEqual(Object.keys(sent).sort(), ['layout', 'locationName', 'removeMediaId', 'textContent'])
  assert.ok(!('tags' in sent) && !('mentions' in sent), 'the server derives both from the caption and refuses them')
  assert.equal(sent.locationName, 'Erbil'); assert.equal(sent.removeMediaId, 'a1')
  assert.equal(sent.layout.mode, 'CAROUSEL')
  for (const k of ['mediaUrls', 'mediaTypes', 'media', 'userId', 'authorId', 'images']) assert.ok(!(k in sent))
  const rs = em.draftFromPost(reelPost)
  assert.deepEqual(em.buildPatch(reelPost, rs, { ...rs, text: 'r2', coverUrl: 'c.jpg' }), { caption: 'r2', coverUrl: 'c.jpg' })
  assert.deepEqual(em.buildPatch(textPost, em.draftFromPost(textPost), em.draftFromPost(textPost)), {})
})

test('contract: wire names match PostEditPolicy (location is the NAME or null, never a bare string under `location`)', () => {
  assert.equal(em.WIRE.location, 'locationName')
  const s = em.draftFromPost(photoPost)
  assert.equal(em.buildPatch(photoPost, s, { ...s, location: '  ' }).locationName, null, 'cleared = null')
  assert.deepEqual([em.WIRE.visibility, em.WIRE.commentsOff, em.WIRE.removeMedia, em.WIRE.cover, em.WIRE.layout], ['visibility', 'commentsOff', 'removeMediaId', 'coverUrl', 'layout'])
})

test('remove one image: never the last, and a text post can never become empty', () => {
  const d = em.draftFromPost(photoPost)
  assert.equal(em.canRemoveImage(photoPost, d), true)
  const two = { ...photoPost, media: imgs(2) }
  const d2 = { ...em.draftFromPost(two) }
  assert.equal(em.canRemoveImage(two, d2), true)
  const after = { ...d2, removedMedia: 'a0' }
  assert.equal(em.mediaCount(two, after), 1); assert.equal(em.canRemoveImage(two, after), false, 'the last one stays')
  assert.equal(em.validate(textPost, { ...em.draftFromPost(textPost), text: '   ' }), 'post.emptyText')
  assert.equal(em.validate(photoPost, { ...em.draftFromPost(photoPost), text: '' }), null, 'a media post may have an empty caption')
  assert.equal(postActionText('post.cantRemoveLast'), 'A post needs at least one photo. Delete the post instead.')
})

test('tags and mentions are never sent, never a field, never a control (they follow the caption)', () => {
  for (const p of [textPost, photoPost, videoPost, reelPost, voicePost, repost]) {
    assert.ok(!em.fieldsFor(p).includes('tags') && !em.fieldsFor(p).includes('mentions'))
    const d = em.draftFromPost(p)
    assert.ok(!('tags' in d) && !('mentions' in d))
    for (const body of [em.buildPatch(p, d, { ...d, text: d.text + ' #new @bob', tags: ['x'], mentions: ['y'] })]) assert.ok(!('tags' in body) && !('mentions' in body))
  }
  assert.ok(!('tags' in em.WIRE) && !('mentions' in em.WIRE))
  const dlg = src('src/components/postActions/EditPostDialog.jsx')
  assert.doesNotMatch(dlg, /TagInput|has\('tags'\)|has\('mentions'\)|mentions:/)
  assert.equal(postActionText('post.captionHint'), 'Hashtags and @mentions come from the words you write here.')
  assert.deepEqual(em.hashtagsOf('a #One two #two #ONE'), ['one', 'two'])          // the helpers stay for reading, not for sending
})

test('cover: only a URL the server returned for an uploaded picture is sent, untouched; COVER_INVALID is told in words', () => {
  for (const ok of ['/api/v1/media/images/abc123/full.webp', '/api/v1/media/media/9f/cover.jpg', 'https://cdn.nibras.example/api/v1/media/images/abc/full.jpg']) assert.equal(em.coverUrlOk(ok), true, ok)
  for (const bad of ['', null, 'https://evil.example/x.jpg', '/api/v1/media/images/abc/full.jpg?x=1', '/api/v1/media/images/abc/full.jpg#f', '/api/v1/media/images/../x/y.jpg', '//evil.example/api/v1/media/images/a/b.jpg', 'https://u:p@cdn.example/api/v1/media/images/a/b.jpg', '/api/v1/media/videos/a/b.mp4', 'data:image/png;base64,AAAA', 'blob:http://x/1']) assert.equal(em.coverUrlOk(bad), false, String(bad))
  const d = em.draftFromPost(videoPost)
  assert.equal(em.validate(videoPost, { ...d, coverUrl: 'https://evil.example/x.jpg' }), 'post.coverInvalid')
  assert.equal(em.validate(videoPost, { ...d, coverUrl: '/api/v1/media/images/a/b.jpg' }), null)
  assert.equal(em.buildPatch(videoPost, d, { ...d, coverUrl: '/api/v1/media/images/a/b.jpg' }).coverUrl, '/api/v1/media/images/a/b.jpg', 'sent exactly as returned')
  assert.equal(isCoverInvalid(new ApiError(400, 'COVER_INVALID', 'x')), true); assert.equal(isCoverInvalid(new ApiError(400, 'OTHER', 'x')), false)
  assert.equal(postActionText('post.coverInvalid'), 'This cover can\u2019t be used. Pick another.')
  const dlg = src('src/components/postActions/EditPostDialog.jsx')
  assert.match(dlg, /isCoverInvalid\(e\)/); assert.match(dlg, /res\?\.url \|\|/)       // the upload's own URL first, no rebuilt one
})

test('location: latitude -90..90, longitude -180..180, both or neither; clearing sends null', () => {
  assert.equal(em.coordsValid(null, null), true); assert.equal(em.coordsValid(36.19, 44.01), true); assert.equal(em.coordsValid(-90, 180), true)
  for (const [a, b] of [[91, 0], [-90.1, 0], [0, 180.1], [0, -181], [10, null], [null, 10]]) assert.equal(em.coordsValid(a, b), false, `${a},${b}`)
  const d = em.draftFromPost(photoPost)
  assert.equal(em.validate(photoPost, { ...d, lat: 95, lng: 10 }), 'post.badLocation')
  assert.equal(em.validate(photoPost, { ...d, lat: 36.2, lng: 44 }), null)
  assert.deepEqual(em.buildPatch(photoPost, d, { ...d, location: 'Erbil', lat: 36.2, lng: 44 }), { locationName: 'Erbil', locationLat: 36.2, locationLng: 44 })
  assert.deepEqual(em.buildPatch(photoPost, d, { ...d, location: '' }), { locationName: null, locationLat: null, locationLng: null }, 'clear = null, not an empty string')
  assert.ok(!('locationName' in em.buildPatch(textPost, em.draftFromPost(textPost), { ...em.draftFromPost(textPost), location: 'Erbil' })))
})

test('/layout and /settings: If-Match, one retry on 429 (after the cooldown), one re-read on 409, 403 stops', async () => {
  const { writeLayout } = await import('../src/lib/postActions/layoutWrite.js')
  const waits = []; const wait = async (ms) => { waits.push(ms) }
  const calls = []
  let n = 0
  const rate = { patch: async (id, b, o) => { calls.push(o); if (n++ === 0) { const e = new ApiError(429, 'RATE_LIMITED', 'x'); e.retryAfterSeconds = 3; throw e } return { id, version: 9 } }, wait }
  assert.deepEqual(await writeLayout(rate, 'p1', { layout: 1 }, 4), { id: 'p1', version: 9 })
  assert.deepEqual(waits, [3000]); assert.deepEqual(calls, [{ headers: { 'If-Match': '"4"' } }, { headers: { 'If-Match': '"4"' } }])
  const c2 = []; let m = 0
  const conflict = { patch: async (id, b, o) => { c2.push(o); if (m++ === 0) throw new ApiError(409, 'VERSION_CONFLICT', 'x'); return { id } }, get: async () => ({ version: 7 }), wait }
  await writeLayout(conflict, 'p1', {}, 4)
  assert.deepEqual(c2, [{ headers: { 'If-Match': '"4"' } }, { headers: { 'If-Match': '"7"' } }])
  const c3 = []
  await writeLayout({ patch: async (id, b, o) => { c3.push(o); return {} }, wait }, 'p1', {})
  assert.deepEqual(c3, [undefined], 'no known version: no header')
  await assert.rejects(writeLayout({ patch: async () => { throw new ApiError(403, 'CONTENT_EDIT_FORBIDDEN', 'x') }, wait }, 'p1', {}, 1), (e) => e.status === 403)
  let k = 0
  await assert.rejects(writeLayout({ patch: async () => { k++; throw new ApiError(429, 'RATE_LIMITED', 'x') }, wait }, 'p1', {}, 1), (e) => e.status === 429)
  assert.equal(k, 2, 'only ONE more try')
  assert.match(src('src/components/create/jobUi.jsx'), /writeLayout\(/)
})

test('Restore after Delete forever is 404: the Undo says "no longer available", the page drops the row', async () => {
  const { calls, flow } = harness({ restoreError: new ApiError(404, 'POST_NOT_FOUND', 'x') })
  await flow.run(post)
  assert.equal((await calls.undo[0].onUndo()).status, 'failed')
  assert.deepEqual(calls.err, ['This post is no longer available.']); assert.deepEqual(calls.restored, [])
  const page = src('src/pages/RecentlyDeletedPage.jsx')
  assert.match(page, /if \(isNotFound\(e\)\) \{ drop\(item\.id\); showToast\(t\('post\.unavailable'\), 'err'\) \}/)
})

/* ---------- the wire ---------- */
test('PATCH carries If-Match "<version>" when the version is known, and nothing when it is not', async () => {
  const seen = []
  const real = http.patch
  http.patch = async (path, body, opts) => { seen.push({ path, body, opts }); return { id: 'p1', postType: 'TEXT', version: 5, editedAt: '2026-12-30T10:00:00Z' } }
  try {
    const out = await posts.edit('p1', { textContent: 'x' }, { version: 4 })
    assert.equal(seen[0].path, '/api/v1/posts/p1'); assert.deepEqual(seen[0].opts, { headers: { 'If-Match': '"4"' } })
    assert.equal(out.version, 5); assert.equal(out.editedAt, '2026-12-30T10:00:00Z')
    await posts.edit('p1', { textContent: 'x' })
    assert.equal(seen[1].opts, undefined, 'an old server / unknown version: no header')
    await posts.edit('p1', { textContent: 'x' }, { version: 0 })
    assert.deepEqual(seen[2].opts, { headers: { 'If-Match': '"0"' } })
  } finally { http.patch = real }
})

test('restore, Recently deleted list and delete forever use the /api/v1 routes of the contract', async () => {
  const calls = []
  const r = { get: http.get, post: http.post, del: http.del }
  http.post = async (p) => { calls.push(['POST', p]); return { id: 'p1', postType: 'TEXT', textContent: 'back' } }
  http.get = async (p, q) => { calls.push(['GET', p, q]); return { items: [{ id: 'p9', type: 'reel', thumbnailUrl: null, deletedAt: '2026-12-29T00:00:00Z', purgeAfter: '2027-01-28T00:00:00Z' }], nextCursor: 'c2' } }
  http.del = async (p) => { calls.push(['DELETE', p]); return null }
  try {
    assert.equal((await posts.restore('p1')).body, 'back')
    const page = await posts.deletedList({ cursor: 'c1', limit: 20 })
    assert.deepEqual(page.items[0], { id: 'p9', type: 'REEL', thumbnail: null, deletedAt: '2026-12-29T00:00:00Z', purgeAfter: '2027-01-28T00:00:00Z' })
    assert.equal(page.nextCursor, 'c2')
    await posts.purgeDeleted('p9')
    assert.deepEqual(calls.map(c => c.slice(0, 2)), [['POST', '/api/v1/posts/p1/restore'], ['GET', '/api/v1/me/posts/deleted'], ['DELETE', '/api/v1/me/posts/deleted/p9']])
    assert.deepEqual(calls[1][2], { cursor: 'c1', limit: 20 })
    assert.equal(deletedItemFrom({}), null)
  } finally { Object.assign(http, r) }
})

test('error mapping: 409 / 412 are a version conflict; FIELD_NOT_EDITABLE, not owner and offline are told apart', () => {
  assert.equal(isVersionConflict(new ApiError(409, 'VERSION_CONFLICT', 'x')), true)
  assert.equal(isVersionConflict(new ApiError(409, 'version_conflict', 'x')), true)
  assert.equal(isVersionConflict(new ApiError(412, 'PRECONDITION_FAILED', 'x')), true)
  assert.equal(isVersionConflict(new ApiError(412, undefined, 'x')), true)
  assert.equal(isVersionConflict(new ApiError(409, undefined, 'x')), true)
  assert.equal(isVersionConflict(new ApiError(409, 'USER_DUPLICATE', 'x')), false, 'a uniqueness 409 is not a stale post')
  assert.equal(isVersionConflict(new ApiError(400, 'FIELD_NOT_EDITABLE', 'x')), false)
  assert.equal(isConflict(new ApiError(409, 'VERSION_CONFLICT', 'x')), true); assert.equal(isConflict(new ApiError(409, 'OPTIMISTIC_LOCK_CONFLICT', 'x')), true)
  assert.equal(isFieldNotEditable(new ApiError(400, 'FIELD_NOT_EDITABLE', 'x')), true); assert.equal(isFieldNotEditable(new ApiError(400, 'OTHER', 'x')), false)
  assert.equal(isNotOwner(new ApiError(403, 'CONTENT_EDIT_FORBIDDEN', 'x')), true); assert.equal(isNotOwner(new ApiError(403, 'STEP_UP_REQUIRED', 'x')), false)
  assert.equal(isOffline(new ApiError(0, 'NETWORK', 'x')), true); assert.equal(isOffline(new TypeError('Failed to fetch')), true); assert.equal(isOffline(new ApiError(500, 'X', 'x')), false)
  assert.deepEqual(em.refusedFields({ details: { fields: ['mediaUrls'] } }), ['mediaUrls'])
  assert.deepEqual(em.refusedFields(new ApiError(400, 'FIELD_NOT_EDITABLE', 'x')), [])
})

test('adapters carry editedAt, version and canEdit when the server sends them, and change nothing when it does not', () => {
  const full = postFromResponse({ id: 'p', postType: 'TEXT', textContent: 'a', editedAt: '2026-12-30T10:00:00Z', version: 7, canEdit: true, commentsOff: true, tags: ['x'], mentions: [{ username: 'amina' }] })
  assert.equal(full.editedAt, '2026-12-30T10:00:00Z'); assert.equal(full.version, 7); assert.equal(full.canEdit, true); assert.equal(full.commentsOff, true)
  assert.deepEqual(full.tags, ['x']); assert.deepEqual(full.mentions, ['amina'])   // read-only facts of the post
  const old = postFromResponse({ id: 'p', postType: 'TEXT', textContent: 'a' })
  for (const k of ['editedAt', 'version', 'canEdit', 'tags', 'mentions', 'unavailable']) assert.ok(!(k in old), `${k} must be absent on an old server`)
  assert.equal(postFromResponse({ id: 'p', postType: 'TEXT', capabilities: { canEdit: false } }).canEdit, false)
  assert.equal(postFromResponse({ id: 'p', postType: 'TEXT', canEdit: true, capabilities: { canEdit: false } }).canEdit, true)
  assert.equal(postFromFeedItem({ id: 'f', postType: 'TEXT', textPreview: 'a', editedAt: '2026-12-30T10:00:00Z', version: 2 }).editedAt, '2026-12-30T10:00:00Z')
  assert.equal(postFromFeedItem({ id: 'f', unavailable: true }).unavailable, true, 'a saved-list tombstone')
  assert.equal(commentFrom({ id: 'c', textContent: 'x', editedAt: '2026-12-30T10:00:00Z' }).edited, true)
  assert.ok(!('edited' in commentFrom({ id: 'c', textContent: 'x' })))
  assert.deepEqual(editMeta(null), {})
})

/* ---------- Edited label, days left, strings ---------- */
test('Edited label: only with editedAt, the time is for the reader, bad input is empty', () => {
  assert.equal(editedTimeText('nope'), '')
  assert.match(editedTimeText('2026-12-30T10:41:00Z', 'en-GB'), /2026/)
  assert.equal(postActionText('post.editedAt', { time: '10:41' }), 'Edited 10:41')
  const lbl = src('src/components/postActions/EditedLabel.jsx')
  assert.match(lbl, /if \(!editedAt\) return null/); assert.match(lbl, /title=\{full\}/)
  assert.match(src('src/components/PostCard.jsx'), /post\.editedAt && .*EditedLabel/s)
})

test('days left in Recently deleted', () => {
  const now = Date.parse('2026-12-30T12:00:00Z')
  assert.equal(daysLeft('2027-01-29T12:00:00Z', now), 30); assert.equal(daysLeft('2026-12-30T13:00:00Z', now), 1)
  assert.equal(daysLeft('2026-12-01T00:00:00Z', now), 0); assert.equal(daysLeft('bad', now), null)
  assert.equal(daysLeftText(1), '1 day left'); assert.equal(daysLeftText(12), '12 days left'); assert.equal(daysLeftText(0), 'Last day')
})

test('strings: every key of BRIEF 4.5, English only, short, no raw keys on screen', () => {
  const BRIEF = {
    'post.edit': 'Edit', 'post.delete': 'Delete', 'post.editTitle': 'Edit post', 'post.save': 'Save', 'post.saving': 'Saving…', 'post.edited': 'Edited',
    'post.editedAt': 'Edited {time}', 'post.discardTitle': 'Discard your changes?', 'post.discard': 'Discard', 'post.keepEditing': 'Keep editing',
    'post.deleteTitle': 'Delete this post?', 'post.deleteBody': 'It moves to Recently deleted for 30 days. After that it is gone for good.',
    'post.deleted': 'Post deleted', 'post.undo': 'Undo', 'post.recentlyDeleted': 'Recently deleted', 'post.restore': 'Restore', 'post.deleteForever': 'Delete forever',
    'post.restored': 'Post restored', 'post.removeImage': 'Remove this photo', 'post.cantRemoveLast': 'A post needs at least one photo. Delete the post instead.',
    'post.conflict': 'This post changed on another device. Reload to edit.', 'post.offline': 'No connection. Try again.', 'post.unavailable': 'This post is no longer available.',
    'post.deletedLive': 'This post was deleted.',
  }
  for (const [k, v] of Object.entries(BRIEF)) assert.equal(POST_ACTION_STRINGS[k], v, k)
  assert.equal(POST_ACTION_STRINGS['post.deleteForeverBody'], 'This can\u2019t be undone.')
  assert.equal(POST_ACTION_STRINGS['post.editFailed'], 'We couldn\u2019t save your changes. Try again.')
  assert.equal(POST_ACTION_STRINGS['post.deleteFailed'], 'We couldn\u2019t delete this. Try again.')
  for (const [k, v] of Object.entries(POST_ACTION_STRINGS)) { assert.ok(k.startsWith('post.')); assert.ok(typeof v === 'string' && v.length > 0 && v.length <= 110, k); assert.doesNotMatch(v, /[\u0600-\u06FF]/, `${k}: English only`) }
  assert.equal(postActionText('post.nope'), '')
  // the sentences the user sees at the failure points are the ones of the brief (no literal copies left in the code)
  assert.doesNotMatch(src('src/components/postActions/EditPostDialog.jsx'), /changed on another device|No connection/)
})

/* ---------- no yellow, no text in logs, busy, keyboard ---------- */
const walk = (d) => readdirSync(new URL('../' + d, import.meta.url), { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(`${d}/${e.name}`) : [`${d}/${e.name}`]))
const NEW_FILES = [...walk('src/lib/postActions'), ...walk('src/components/postActions'), 'src/lib/postActionStrings.js', 'src/pages/RecentlyDeletedPage.jsx']

test('no yellow anywhere in the new code (brand navy, destructive red for Delete)', () => {
  for (const f of NEW_FILES) assert.doesNotMatch(src(f), /yellow|amber|gold|#f[a-f0-9]{5}\b|warn(?:ing)?-/i, f)
  const host = src('src/components/postActions/PostActionsHost.jsx')
  assert.match(host, /variant=\{o\.danger \? 'destructive' : 'default'\}/)
  assert.match(src('src/components/postActions/GridTileMenu.jsx'), /danger/)
})

test('no text in logs: the new code never writes to the console and never sends a caption to a toast or an event', () => {
  for (const f of NEW_FILES) assert.doesNotMatch(src(f), /console\.(log|warn|error|info|debug)/, f)
  const flow = src('src/lib/postActions/deleteFlow.js')
  assert.doesNotMatch(flow.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, ''), /\.body|textContent|caption/)       // the flow never touches the words of a post
  const bus = src('src/lib/postActions/bus.js')
  assert.doesNotMatch(bus.replace(/\/\*[\s\S]*?\*\//g, ''), /textContent|caption/)
})

test('the update prompt is held busy while an edit or a delete is in flight', async () => {
  resetBusy()
  assert.equal(isBusy({ querySelectorAll: () => [] }), false)
  const { calls, flow } = harness()
  let during = null
  const slow = createDeleteFlow({ ...{
    remove: async () => { during = isBusy({ querySelectorAll: () => [] }) }, restore: async () => null, confirm: async () => true,
    emit: { deleted() {}, restored() {} }, toast: { undo() {}, ok() {}, err() {} }, text: postActionText, busy: () => holdBusy('post-delete'),
  } })
  await slow.run(post)
  assert.equal(during, true); assert.equal(isBusy({ querySelectorAll: () => [] }), false, 'released afterwards')
  assert.ok(calls && flow)
  const dlg = src('src/components/postActions/EditPostDialog.jsx')
  assert.match(dlg, /useBusy\('post-edit', busy \|\| dirty\)/)
  assert.match(src('src/pages/RecentlyDeletedPage.jsx'), /useBusy\('post-restore'/)
  assert.match(src('src/lib/postActions/runtime.js'), /holdBusy\('post-delete'\)/)
})

test('keyboard and focus (AC12): Cancel is the focused answer of every alert; Escape and a click outside mean Cancel; Edit leaves through one door', () => {
  const host = src('src/components/postActions/PostActionsHost.jsx')
  assert.match(host, /AlertDialogCancel/); assert.match(host, /if \(!open\) done\(false\)/)       // Escape, scrim and Cancel all answer false
  const dlg = src('src/components/postActions/EditPostDialog.jsx')
  assert.match(dlg, /onOpenChange=\{\(open\) => \{ if \(!open\) requestClose\(\) \}\}/)          // Escape / scrim / the X: one requestClose
  assert.match(dlg, /cancelLabel: t\('post\.keepEditing'\)/)                                       // the discard prompt starts on Keep editing
  assert.match(dlg, /disabled=\{!canSave\}/)
  assert.match(dlg, /role="alert"/); assert.match(dlg, /aria-busy/)
  assert.match(dlg, /If-Match|post\.version/)
  // the Undo toast has its own Sonner toaster (the update prompt's single-toast host never hides it)
  assert.match(src('src/lib/postActions/runtime.js'), /toasterId: TOASTER_ID/); assert.match(host, /<Toaster id=\{TOASTER_ID\}/)
})

test('the edit dialog reuses the moderation helpers and the conflict path', () => {
  const dlg = src('src/components/postActions/EditPostDialog.jsx')
  assert.match(dlg, /moderatedSubmit\(\{ surface: 'caption'/); assert.match(dlg, /writeToast\(saved/)
  assert.match(dlg, /isVersionConflict\(e\)/); assert.match(dlg, /t\('post\.conflict'\)/); assert.match(dlg, /t\('post\.reload'\)/)
  assert.match(dlg, /isFieldNotEditable\(e\)/); assert.match(dlg, /t\('post\.offline'\)/)
  assert.match(dlg, /navigator\.onLine === false/)
})

/* ---------- the web page for a deleted post ---------- */
test('SSR: a deleted post is a 404 + noindex that is never cached (so Undo cannot be shadowed by the edge)', async () => {
  const fetchImpl = async () => ({ status: 404, text: async () => '' })
  const out = await handleRequest({ path: '/posts/0b7a3a34-1d3f-4c79-8a55-3c1f3e5a9b01', headers: {}, env: { PUBLIC_API_BASE: 'http://x' }, fetchImpl, loadTemplate: async () => null })
  assert.equal(out.status, 404); assert.equal(out.headers['Cache-Control'], 'no-store'); assert.equal(CACHE_NOT_FOUND, 'no-store')
  assert.equal(out.headers['X-Robots-Tag'], 'noindex')
  assert.ok(!out.body.includes('0b7a3a34'), 'the page never names the post')
  assert.match(src('ssr/handle.js'), /~6 minutes/)           // the stale window of an already-cached page is written down
})
