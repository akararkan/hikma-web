// Text moderation v2, web side: the advisory check (fail-open, 700 ms budget, nudge once), moderatedSubmit, block mapping, held / limited
// detection, quiet 429, SSE message.updated, guest withholding, name fields, the appeal client. No DOM, no network.
import test, { beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const mem = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) } }
globalThis.localStorage = mem()
globalThis.sessionStorage = mem()
localStorage.setItem('ika_mock', 'off')

const { checkText, preflight, moderatedSubmit, wasNudged, resetNudgeMemory, CHECK_BUDGET_MS, CHECKABLE_SURFACES, careConfig, resetCareFlag } = await import('../src/lib/textmod/check.js')
const { askNudge, registerTextmodHost, resetTextmodHosts, nudgeIsOpen } = await import('../src/lib/textmod/hosts.js')
const { blockError, checkFields, nudgeFields, fieldOfBlock } = await import('../src/lib/textmod/identity.js')
const { isBlocked, blockInfo, canAppeal, legacyAppealLink, moderationText, isHeldResult, isLimitedItem, isNameBlock } = await import('../src/lib/moderation.js')
const { ApiError, http } = await import('../src/api/http.js')
const { modFlags } = await import('../src/api/adapters.js')
const { hiddenFromGuests } = await import('../src/api/publicAdapters.js')
const { postDto, commentDto, profileDto } = await import('../ssr/dto.js')
const { isWithheld } = await import('../src/lib/textmod/withheld.js')
const { errorInfo } = await import('../src/lib/signupFlow.js')
const { signupErrorText } = await import('../src/lib/signupStrings.js')
const { decisionPage, decisionTitle, canAskReview, appealAnswer } = await import('../src/lib/textmod/decisions.js')
const { msgFrom } = await import('../src/api/chat.js')
const { textmod } = await import('../src/api/textmod.js')

const src = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8')
const say = (o) => async () => o
beforeEach(() => { resetNudgeMemory(); resetTextmodHosts(); resetCareFlag() })

/* ---------- fail open ---------- */
test('checkText fails open on every kind of trouble', async () => {
  const args = { surface: 'comment', text: 'hello there' }
  const o = (call) => ({ call, authed: true })
  assert.equal((await checkText(args, o(async () => { throw new Error('boom') }))).action, 'allow')
  assert.equal((await checkText(args, o(async () => { throw new ApiError(500, 'X', 'x') }))).action, 'allow')
  assert.equal((await checkText(args, o(async () => { throw new ApiError(404, 'NOT_FOUND', 'x') }))).action, 'allow')   // an older server
  assert.equal((await checkText(args, o(say(null)))).action, 'allow')
  assert.equal((await checkText(args, o(say('nope')))).action, 'allow')
  assert.equal((await checkText(args, o(say({ action: 'something-new' })))).action, 'allow')
  assert.equal((await checkText(args, { call: say({ action: 'block' }), authed: false })).action, 'allow')               // signed out: no call at all
})

test('checkText never asks for chat, search, an unknown surface or empty text', async () => {
  let n = 0
  const call = async () => { n++; return { action: 'block' } }
  for (const surface of ['chat', 'search', 'nope', undefined]) assert.equal((await checkText({ surface, text: 'hello' }, { call, authed: true })).action, 'allow')
  assert.equal((await checkText({ surface: 'comment', text: '   ' }, { call, authed: true })).action, 'allow')
  assert.equal((await checkText({ surface: 'comment', text: 12 }, { call, authed: true })).action, 'allow')
  assert.equal(n, 0)
  assert.deepEqual(CHECKABLE_SURFACES.filter(s => s === 'chat' || s === 'search'), [])
})

test('checkText keeps to the 700 ms budget: a slow server means allow', async () => {
  assert.equal(CHECK_BUDGET_MS, 700)
  const t0 = Date.now()
  const slow = () => new Promise(() => {})                      // never answers
  const res = await checkText({ surface: 'comment', text: 'hello there' }, { call: slow, authed: true, budgetMs: 60 })
  assert.equal(res.action, 'allow')
  assert.ok(Date.now() - t0 < 400)
})

test('checkText maps the answer; escalate is returned as block; unknown fields are not kept', async () => {
  const ok = await checkText({ surface: 'comment', text: 'hello' }, { authed: true, call: say({ action: 'nudge', decisionId: 7, messageKey: 'mod.nudgeTitle', supportCard: true, appealable: false, score: 0.9, reason: 'x' }) })
  assert.deepEqual(ok, { action: 'nudge', decisionId: '7', messageKey: 'mod.nudgeTitle', supportCard: true, appealable: false, checked: true })
  const esc = await checkText({ surface: 'comment', text: 'hello' }, { authed: true, call: say({ action: 'escalate', decisionId: 'd', appealable: false }) })
  assert.equal(esc.action, 'block')
  assert.equal(esc.appealable, false)
})

/* ---------- nudge once ---------- */
test('nudge shows once per text and the second Post anyway of the same text goes straight through', async () => {
  let asked = 0
  const ask = async () => { asked++; return 'anyway' }
  const check = say({ action: 'nudge', decisionId: 'd1', messageKey: null, supportCard: false, appealable: false, checked: true })
  const a = await preflight({ surface: 'comment', text: 'a hurtful draft', check, ask })
  assert.equal(a.status, 'go'); assert.equal(asked, 1)
  assert.equal(wasNudged('comment', 'a hurtful draft'), true)
  const b = await preflight({ surface: 'comment', text: '  a hurtful   draft ', check, ask })
  assert.equal(b.status, 'go'); assert.equal(asked, 1)
  const c = await preflight({ surface: 'comment', text: 'another one', check, ask })
  assert.equal(asked, 2); assert.equal(c.status, 'go')
  assert.equal(wasNudged('reply', 'a hurtful draft'), false)       // another surface is another question
})

test('Edit stops the write and does not remember the text', async () => {
  let wrote = 0
  const out = await moderatedSubmit({ surface: 'comment', text: 'draft', write: async () => { wrote++ }, check: say({ action: 'nudge' }), ask: async () => 'edit' })
  assert.equal(out.status, 'edit'); assert.equal(wrote, 0)
  assert.equal(wasNudged('comment', 'draft'), false)
})

test('nudge:false skips the check entirely (an edit that changed nothing)', async () => {
  let n = 0
  const out = await moderatedSubmit({ surface: 'comment', text: 'x', nudge: false, write: async () => 'v', check: async () => { n++; return { action: 'nudge' } } })
  assert.equal(out.status, 'ok'); assert.equal(n, 0)
})

test('the nudge host: no host means post anyway; a second ask while one is open means edit', async () => {
  assert.equal(await askNudge({}), 'anyway')
  let release
  registerTextmodHost('nudge', () => new Promise(r => { release = r }))
  const first = askNudge({})
  assert.equal(nudgeIsOpen(), true)
  assert.equal(await askNudge({}), 'edit')
  release('anyway'); assert.equal(await first, 'anyway')
  assert.equal(nudgeIsOpen(), false)
})

/* ---------- moderatedSubmit: held, limited, errors ---------- */
test('moderatedSubmit detects held and limited answers and lets a block propagate', async () => {
  const allow = say({ action: 'allow' })
  const held = await moderatedSubmit({ surface: 'comment', text: 'x', check: allow, write: async () => ({ id: 1, held: true, decisionId: 'd', messageKey: 'mod.hold' }) })
  assert.equal(held.held, true); assert.equal(held.limited, false)
  const pending = await moderatedSubmit({ surface: 'comment', text: 'x', check: allow, write: async () => ({ id: 1, moderationStatus: 'PENDING_REVIEW' }) })
  assert.equal(pending.held, true)
  const lim = await moderatedSubmit({ surface: 'comment', text: 'x', check: allow, write: async () => ({ id: 1, limited: true, limitedNote: true }) })
  assert.equal(lim.limited, true); assert.equal(lim.held, false)
  const plain = await moderatedSubmit({ surface: 'comment', text: 'x', check: allow, write: async () => ({ id: 1 }) })
  assert.deepEqual([plain.held, plain.limited], [false, false])
  const blocked = new ApiError(400, 'CONTENT_REJECTED', 'no', { messageKey: 'mod.block' })
  await assert.rejects(moderatedSubmit({ surface: 'comment', text: 'x', check: allow, write: async () => { throw blocked } }), e => e === blocked)
})

test('the care card shows only when the decision asks AND the config flag is on', async () => {
  let shown = 0
  const check = say({ action: 'allow', supportCard: true })
  await moderatedSubmit({ surface: 'comment', text: 'x', check, write: async () => 1, care: () => { shown++ }, careOn: async () => false })
  await new Promise(r => setTimeout(r, 5)); assert.equal(shown, 0)
  await moderatedSubmit({ surface: 'comment', text: 'x', check, write: async () => 1, care: () => { shown++ }, careOn: async () => true })
  await new Promise(r => setTimeout(r, 5)); assert.equal(shown, 1)
  assert.equal((await careConfig(async () => ({}))).enabled, false)                       // flag absent: OFF
  resetCareFlag()
  const on = await careConfig(async () => ({ supportCardEnabled: true, supportUrl: 'javascript:alert(1)' }))
  assert.equal(on.enabled, true); assert.equal(on.url, null)                              // an unsafe URL is dropped
  resetCareFlag()
  assert.equal((await careConfig(async () => { throw new Error('x') })).enabled, false)
})

/* ---------- block mapping at all the old call sites ---------- */
test('block mapping: messageKey picks our sentence, appeal rules follow the server', () => {
  const block = new ApiError(400, 'CONTENT_REJECTED', 'server words', { messageKey: 'mod.block', decisionId: 'd1', appealable: true })
  assert.equal(isBlocked(block), true)
  assert.equal(moderationText(block), "This text can't be posted. You can change it and try again.")
  assert.equal(canAppeal(block), true); assert.equal(legacyAppealLink(block), false)
  const name = new ApiError(400, 'CONTENT_REJECTED', 'x', { messageKey: 'mod.blockName', decisionId: null, appealable: false })
  assert.equal(moderationText(name), "This name can't be used. Please choose another.")
  assert.equal(isNameBlock(name), true); assert.equal(canAppeal(name), false); assert.equal(legacyAppealLink(name), false)
  const esc = new ApiError(400, 'CONTENT_REJECTED', 'x', { messageKey: 'mod.block', decisionId: 'd2', appealable: false })
  assert.equal(canAppeal(esc), false)                                                     // child-safety escalation: no appeal, no reason
  const old = new ApiError(400, 'CONTENT_REJECTED', 'Old server sentence', null)
  assert.equal(moderationText(old), 'Old server sentence')
  assert.equal(legacyAppealLink(old), true); assert.equal(canAppeal(old), false)
  assert.deepEqual(blockInfo(old), { messageKey: null, decisionId: null, appealable: null })
  const nested = new ApiError(400, 'CONTENT_REJECTED', 'x', { details: { messageKey: 'mod.block', decisionId: 5, appealable: true } })
  assert.deepEqual(blockInfo(nested), { messageKey: 'mod.block', decisionId: '5', appealable: true })
})

test('a refusal from the check becomes the same error the write would have thrown', () => {
  const e = blockError({ messageKey: null, decisionId: 'd9', appealable: true }, 'comment')
  assert.equal(isBlocked(e), true); assert.equal(canAppeal(e), true)
  const n = blockError({ decisionId: null }, 'username')
  assert.equal(isNameBlock(n), true)
})

test('held and limited detection', () => {
  assert.equal(isHeldResult({ held: true }), true)
  assert.equal(isHeldResult({ moderationStatus: 'PENDING_REVIEW' }), true)
  assert.equal(isHeldResult({ id: 1 }), false)
  assert.equal(isHeldResult(null), false)
  assert.equal(isLimitedItem({ limited: true }), true)
  assert.equal(isLimitedItem({ limited: true, held: true }), false)
  assert.deepEqual(modFlags({ limited: true, limitedNote: true, decisionId: 'd' }), { limited: true, limitedNote: true, decisionId: 'd' })
  assert.deepEqual(modFlags({ held: true }), { held: true })
  assert.deepEqual(modFlags({ id: 1, caption: 'x' }), {})
})

/* ---------- identity fields ---------- */
test('checkFields blocks without writing, nudges once, and names the field', async () => {
  const fields = [{ key: 'full', surface: 'display_name', text: 'A name' }, { key: 'bio', surface: 'bio', text: 'A bio' }]
  const check = async ({ surface }) => (surface === 'display_name' ? { action: 'block', decisionId: null, messageKey: 'mod.blockName', appealable: false } : { action: 'nudge' })
  const r = await checkFields(fields, { check })
  assert.deepEqual(Object.keys(r.blocked), ['full']); assert.deepEqual(r.nudge, ['bio'])
  assert.equal(isNameBlock(r.blocked.full), true)
  assert.equal(await nudgeFields(fields, ['bio'], async () => 'anyway'), 'go')
  assert.equal(wasNudged('bio', 'A bio'), true)
  assert.deepEqual((await checkFields(fields, { check })).nudge, [])
  assert.equal(await nudgeFields(fields, [], async () => 'edit'), 'go')
})

test('fieldOfBlock reads the server field, else guesses by what was saved', () => {
  const e = (p) => new ApiError(400, 'CONTENT_REJECTED', 'x', p)
  assert.equal(fieldOfBlock(e({ details: { field: 'username' } })), 'handle')
  assert.equal(fieldOfBlock(e({ details: { field: 'displayName' } })), 'full')
  assert.equal(fieldOfBlock(e({ details: { field: 'bio' } })), 'bio')
  assert.equal(fieldOfBlock(e({ messageKey: 'mod.blockName' }), { handleChanged: true, nameChanged: false }), 'handle')
  assert.equal(fieldOfBlock(e({ messageKey: 'mod.block' }), { identitySaved: true }), 'bio')
  assert.equal(fieldOfBlock(e({ messageKey: 'mod.block' }), { identitySaved: false, nameChanged: true }), 'full')
})

test('sign-up: a refused name is the name sentence on the right box, never a code', () => {
  const info = errorInfo(new ApiError(400, 'CONTENT_REJECTED', 'x', { messageKey: 'mod.blockName', details: { field: 'lname' } }))
  assert.equal(info.kind, 'field'); assert.equal(info.field, 'last')
  assert.equal(signupErrorText(info), "This name can't be used. Please choose another.")
  assert.equal(errorInfo(new ApiError(400, 'CONTENT_REJECTED', 'x', { messageKey: 'mod.blockName' })).field, 'first')
  assert.equal(errorInfo(new ApiError(400, 'text_not_allowed', 'x', null)).kind, 'field')
})

/* ---------- quiet 429 ---------- */
test('a 429 on the advisory check is quiet: no toast, no log; any other 429 still scolds', async () => {
  const realFetch = globalThis.fetch
  const toasts = []
  const onToast = (e) => toasts.push(e)
  globalThis.window = globalThis.window || globalThis
  globalThis.addEventListener?.('ika:toast', onToast)
  globalThis.fetch = async () => new Response(JSON.stringify({ errorCode: 'RATE_LIMITED', message: 'Slow down' }), { status: 429, headers: { 'Content-Type': 'application/json' } })
  const logs = []
  const realErr = console.error; const realWarn = console.warn
  console.error = (...a) => logs.push(a); console.warn = (...a) => logs.push(a)
  try {
    await assert.rejects(textmod.check({ surface: 'comment', text: 'hello' }), e => e.status === 429)
    assert.equal(logs.length, 0)
    assert.equal(toasts.length, 0)
    const out = await checkText({ surface: 'comment', text: 'hello' }, { authed: true })
    assert.equal(out.action, 'allow')                                                     // the real client, a 429: allow
  } finally { globalThis.fetch = realFetch; console.error = realErr; console.warn = realWarn; globalThis.removeEventListener?.('ika:toast', onToast) }
  const h = src('src/api/http.js')
  assert.match(h, /if \(!opts\.quiet429\) flashToast/)
  assert.match(h, /if \(!opts\.noLog\) logApiError/)
  assert.ok(http)
})

/* ---------- SSE message.updated ---------- */
test('SSE message.updated reaches the thread and the conversation list', () => {
  const chat = src('src/api/chat.js'), thread = src('src/components/chat/useThread.js'), ctx = src('src/context/ChatContext.jsx')
  assert.match(chat, /'message\.updated':\s*'onUpdated'/)
  assert.match(chat, /case 'message\.updated':\s*return \{ type, conversationId: d\.conversationId, messageId: mid\(d\.messageId\), limited: d\.limited === true \}/)
  assert.match(thread, /case 'message\.updated':[\s\S]{0,400}patchMsg\(evt\.messageId, \{ limited: evt\.limited === true \}\)/)
  assert.match(ctx, /onUpdated/)
  assert.match(ctx, /textmodText\('mod\.limitedReader'\)|textmodText\(/)
  const m = msgFrom({ id: 'm1', conversationId: 'c1', senderId: 'u1', body: 'hi', limited: true, hint: 'mod.nudgeSent', createdAt: '2026-01-01T00:00:00Z' })
  assert.equal(m.limited, true); assert.equal(m.hint, 'mod.nudgeSent')
  assert.equal(msgFrom({ id: 'm2', conversationId: 'c1', senderId: 'u1', body: 'hi', hint: 'javascript:x', createdAt: '2026-01-01T00:00:00Z' }).hint ?? null, null)
})

/* ---------- limited rendering (source-level: no DOM in node:test) ---------- */
test('limited text is hidden for readers and the words are not in the chat placeholder', () => {
  const lt = src('src/components/textmod/LimitedText.jsx')
  assert.match(lt, /mod\.limitedReader/); assert.match(lt, /mod\.show/); assert.match(lt, /mod\.appeal/)
  const cl = src('src/components/textmod/ChatLimited.jsx')
  assert.match(cl, /mod\.show/)
  assert.doesNotMatch(cl, /\{\s*(text|body|children)\s*\}/)                                // the real words never enter the placeholder's DOM
  const mb = src('src/components/chat/MessageBubble.jsx')
  assert.match(mb, /ChatLimited/); assert.match(mb, /ChatSenderNote/)
  for (const f of ['PostCard.jsx', 'reels/ReelComments.jsx', 'reels/ReelInfo.jsx']) assert.match(src('src/components/' + f), /LimitedText|ModeratedText/, f)
  for (const f of ['PostPage.jsx', 'QuestionPage.jsx', 'ResearchDetailPage.jsx', 'ProfilePage.jsx', 'UserProfilePage.jsx']) assert.match(src('src/pages/' + f), /LimitedText|ModeratedText/, f)
})

test('chat has no pre-send check and search has no check', () => {
  for (const f of ['src/components/chat', 'src/context/ChatContext.jsx']) {
    const files = f.endsWith('.jsx') ? [f] : ['MessageBubble.jsx', 'useThread.js'].map(n => f + '/' + n)
    for (const p of files) assert.doesNotMatch(src(p), /moderatedSubmit|preflight\(|checkText\(/, p)
  }
  assert.doesNotMatch(src('src/pages/SearchPage.jsx'), /textmod\/check/)
})

/* ---------- guests never see limited or held ---------- */
test('guests: limited and held items are dropped, a limited bio is blanked, in the browser adapters and the server renderer', () => {
  assert.equal(isWithheld({ limited: true }), true)
  assert.equal(isWithheld({ held: true }), true)
  assert.equal(isWithheld({ moderationStatus: 'PENDING_REVIEW' }), true)
  assert.equal(isWithheld({ visibility: 'LIMITED' }), true)
  assert.equal(isWithheld({ id: 1, caption: 'fine' }), false)
  assert.equal(hiddenFromGuests({ limited: true }), true)
  const post = { id: 'p1', caption: 'hello', media: [], tags: [] }
  assert.equal(postDto(post).caption, 'hello')
  assert.equal(postDto({ ...post, limited: true }), null)
  assert.equal(postDto({ ...post, held: true }), null)
  assert.equal(commentDto({ id: 'c1', body: 'x', limited: true }), null)
  assert.equal(commentDto({ id: 'c1', body: 'x' }).body, 'x')
  const prof = { id: '1', username: 'sara', displayName: 'Sara', bio: 'a bio', verified: false, followersCount: 1, followingCount: 1, postsCount: 1 }
  assert.equal(profileDto(prof).bio, 'a bio')
  assert.equal(profileDto({ ...prof, bioLimited: true }).bio, '')
  const pa = src('src/api/publicAdapters.js')
  for (const fn of ['postViewFrom', 'reelViewFrom', 'commentViewFrom']) assert.match(pa, new RegExp(`${fn}[\\s\\S]{0,400}hiddenFromGuests`), fn)
})

/* ---------- appeals + my decisions ---------- */
test('my decisions: rows are read defensively and an appeal can be asked only once', () => {
  const page = decisionPage({ items: [{ decisionId: 'a', surface: 'comment', action: 'limit', createdAt: '2026-12-01T00:00:00Z', appealable: true, appealStatus: null }, { surface: 'x' }, null, { decisionId: 'b', surface: 'zzz', action: 'block', appealable: true, appealStatus: 'overturned' }], nextCursor: 'c2' })
  assert.equal(page.rows.length, 2); assert.equal(page.next, 'c2')
  assert.equal(canAskReview(page.rows[0]), true); assert.equal(canAskReview(page.rows[1]), false)
  assert.equal(appealAnswer('overturned'), 'We looked again and restored it.')
  assert.equal(appealAnswer('upheld'), 'We looked again and our decision stays.')
  assert.equal(appealAnswer('open'), '')
  assert.ok(decisionTitle(page.rows[1]).length > 0)
  assert.doesNotMatch(decisionTitle(page.rows[1]), /zzz|undefined|mod\./)
  assert.deepEqual(decisionPage(null), { rows: [], next: null })
})

test('the appeal client trims the note and caps it at 500', async () => {
  const realFetch = globalThis.fetch
  let sent
  globalThis.fetch = async (url, init) => { sent = JSON.parse(init.body); return new Response(JSON.stringify({ appealId: 'a', status: 'open' }), { status: 201, headers: { 'Content-Type': 'application/json' } }) }
  try {
    await textmod.appeal({ decisionId: 'd', note: '  ' + 'x'.repeat(600) + '  ' })
    assert.equal(sent.note.length, 500); assert.equal(sent.decisionId, 'd')
    await textmod.appeal({ decisionId: 'd', note: '   ' })
    assert.equal(sent.note, undefined)
  } finally { globalThis.fetch = realFetch }
})
