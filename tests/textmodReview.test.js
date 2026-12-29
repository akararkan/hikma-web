// Fixes for the independent client review (nibras-backend docs/moderation/REVIEW_CLIENTS.md), web findings. No DOM, no network.
import test, { beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'

const mem = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) } }
globalThis.localStorage = mem()
globalThis.sessionStorage = mem()
localStorage.setItem('ika_mock', 'off')

const { isHeld, isHeldResult, heldPublish, moderationText, BLOCKED_FALLBACK } = await import('../src/lib/moderation.js')
const { writeToast } = await import('../src/lib/textmod/outcome.js')
const { askNudge, askAppeal, registerTextmodHost, resetTextmodHosts, nudgeIsOpen } = await import('../src/lib/textmod/hosts.js')
const { preflight, resetNudgeMemory, rememberNudged, careConfig, resetCareFlag } = await import('../src/lib/textmod/check.js')
const { checkFields } = await import('../src/lib/textmod/identity.js')
const { ApiError } = await import('../src/api/http.js')
const { msgFrom } = await import('../src/api/chat.js')
const { userFrom, questionFrom } = await import('../src/api/adapters.js')

const src = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8')
beforeEach(() => { resetNudgeMemory(); resetTextmodHosts(); resetCareFlag() })

/* ---------- H1: a held 2xx is never "posted" / "saved" ---------- */
test('held:true counts as held everywhere isHeld() is used (posts, stories, edits, reposts, the publish runner)', () => {
  assert.equal(isHeld({ held: true }), true)
  assert.equal(isHeldResult({ held: true }), true)
  assert.equal(isHeld({ id: 1 }), false)
  assert.equal(isHeld({ held: false, status: 'PUBLISHED' }), false)
  assert.equal(heldPublish({ held: true, status: 'PUBLISHED' }), true)
  assert.equal(heldPublish({ status: 'PUBLISHED' }), false)
})

test('writeToast: the held line says "checking", never posted / saved', () => {
  const held = writeToast({ id: 1, held: true }, 'Question posted')
  assert.equal(held.held, true); assert.equal(held.kind, 'warn')
  assert.match(held.text, /checking/i); assert.doesNotMatch(held.text, /posted/i)
  assert.deepEqual(writeToast({ id: 1 }, 'Profile saved'), { text: 'Profile saved', kind: 'ok', held: false })
  assert.equal(writeToast(null, 'Saved').held, false)
})

test('the adapters keep `held` so the saving site can see it', () => {
  assert.equal(questionFrom({ id: 'q1', title: 't', body: 'b', held: true, decisionId: 'd' }).held, true)
  assert.equal(userFrom({ id: 'u', username: 'a', held: true }).held, true)
  assert.equal(userFrom({ id: 'u', username: 'a' }).held, undefined)
})

/* Every site that treats a 2xx as "created" must read the held answer. The list is the grep of api.*.create/edit/update/answer calls with text. */
test('no write site was missed: each one reads the held answer (moderatedSubmit, writeToast, isHeld / isHeldResult)', () => {
  const sites = {
    'src/components/ComposeModal.jsx': /writeToast\(created/,
    'src/pages/SettingsPage.jsx': /writeToast\(/,
    'src/pages/QuestionPage.jsx': /isHeldResult\(editRes\)/,
    'src/components/PostCard.jsx': /isHeld\(created\)/,
    'src/components/ResearchComposeModal.jsx': /heldPublish\(res\)/,
    'src/pages/ResearchDetailPage.jsx': /moderatedSubmit/,
    'src/pages/PostPage.jsx': /moderatedSubmit/,
    'src/components/Reels.jsx': /isHeldResult\(saved\)/,
    'src/lib/publish/runner.js': /isHeld\(created\)/,
  }
  for (const [f, re] of Object.entries(sites)) assert.match(src(f), re, f)
  const compose = src('src/components/ComposeModal.jsx')
  assert.doesNotMatch(compose, /showToast\('Question posted'\)/)           // the old unconditional line is gone
  assert.doesNotMatch(src('src/pages/SettingsPage.jsx'), /showToast\('Profile saved'\)/)
  // and the scan itself: a file that calls one of these writes must mention a held reader
  const WRITE = /api\.(?:posts\.(?:create|createMultipart|edit|addComment|addReply|editComment)|qna\.(?:create|edit|postAnswer|postAnswerUpload|postReanswer|postReanswerUpload|editAnswer)|users\.(?:updateProfile|updateIdentity)|stories\.(?:create|createMultipart)|research\.(?:create|update|publish|addComment|addCommentUpload)|reelsViewer\.postComment)\(/
  const HELD = /moderatedSubmit|writeToast|isHeldResult|isHeld\(|heldPublish/
  const walk = (d) => readdirSync(new URL('../' + d, import.meta.url), { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(`${d}/${e.name}`) : [`${d}/${e.name}`]))
  const missed = walk('src').filter(f => /\.(jsx?)$/.test(f) && !f.startsWith('src/api/') && !f.startsWith('src/mock/') && !f.startsWith('src/lib/textmod/'))
    .filter(f => { const t = src(f); return WRITE.test(t) && !HELD.test(t) })
  assert.deepEqual(missed, [])
})

/* ---------- M2: reply double submit ---------- */
test('Q&A reply: a second tap inside the check window is ignored', () => {
  const q = src('src/pages/QuestionPage.jsx')
  assert.match(q, /const replyBusyRef = React\.useRef\(false\)/)
  assert.match(q, /if \(replyBusyRef\.current\) return\s*\n\s*replyBusyRef\.current = true\s*\n\s*try \{ await submitReplyNow\(a\) \} finally \{ replyBusyRef\.current = false \}/)
})

/* ---------- M3: the host going away never strands a composer ---------- */
test('the nudge host unmounting while open answers Edit, clears the lock, and the next host works', async () => {
  const off = registerTextmodHost('nudge', () => new Promise(() => {}))          // never answers
  const pending = askNudge({})
  assert.equal(nudgeIsOpen(), true)
  off()                                                                          // Layout remount / sign-out
  assert.equal(await pending, 'edit')
  assert.equal(nudgeIsOpen(), false)
  registerTextmodHost('nudge', async () => 'anyway')
  assert.equal(await askNudge({}), 'anyway')                                     // not stuck on a silent 'edit'
})

test('a host that throws, or an appeal host that goes away, never leaves a promise hanging', async () => {
  registerTextmodHost('nudge', () => { throw new Error('render crashed') })
  assert.equal(await askNudge({}), 'edit'); assert.equal(nudgeIsOpen(), false)
  const off = registerTextmodHost('appeal', () => new Promise(() => {}))
  const p = askAppeal({ decisionId: 'd' })
  off()
  assert.deepEqual(await p, { sent: false })
  const h = src('src/components/textmod/TextmodHost.jsx')
  assert.match(h, /registerTextmodHost\('nudge'/)                                 // its cleanup is the unregister fn: that is what settles
})

/* ---------- M6: a limited message's words do not leak through quote / reply preview ---------- */
test('chat: the quote of a limited message and the reply preview use the hidden label', () => {
  const m = msgFrom({ id: 'm1', conversationId: 'c', senderId: 'u2', body: 'x', createdAt: '2026-01-01T00:00:00Z', replyTo: { messageId: 'm0', senderId: 'u1', snippet: 'secret words', limited: true } })
  assert.equal(m.replyTo.limited, true)
  assert.equal(msgFrom({ id: 'm2', conversationId: 'c', senderId: 'u2', body: 'x', createdAt: '2026-01-01T00:00:00Z', replyTo: { messageId: 'm0', snippet: 's' } }).replyTo.limited, false)
  assert.match(src('src/components/chat/MessageBubble.jsx'), /msg\.replyTo\.limited === true && String\(msg\.replyTo\.senderId\) !== String\(myId\)\s*\n?\s*\? textmodText\('ui\.limitedMessage'\)/)
  assert.match(src('src/components/chat/Composer.jsx'), /replyTo\.limited === true && String\(replyTo\.senderId\) !== String\(user\?\.id\)\s*\n?\s*\? textmodText\('ui\.limitedMessage'\)/)
  assert.match(src('src/components/chat/MessageBubble.jsx'), /hasText && !limitedHide/)         // Copy stays hidden while limited
})

/* ---------- M7: tag chip is not asynchronous ---------- */
test('TagInput adds the chip synchronously and takes it back out only if the check blocks it', () => {
  const t = src('src/components/TagInput.jsx')
  const commit = t.slice(t.indexOf('const commit ='), t.indexOf('const remove ='))
  assert.doesNotMatch(commit, /\bawait\b/)
  assert.doesNotMatch(commit, /async/)
  assert.match(commit, /tagsRef\.current = next\s*\n\s*onChange\?\.\(next\)/)
  assert.match(commit, /d\.action !== 'block'/)
  assert.match(commit, /tagsRef\.current\.filter\(x => x !== t\)/)
})

/* ---------- L1 raw code, L2 targets, L5 care url, L12 repeat check ---------- */
test('a block with no sentence never shows a machine code', () => {
  assert.equal(moderationText(new ApiError(400, 'CONTENT_REJECTED', null, null)), BLOCKED_FALLBACK)
  assert.equal(moderationText(new ApiError(400, 'CONTENT_REJECTED', 'CONTENT_REJECTED', null)), BLOCKED_FALLBACK)
  assert.equal(moderationText(new ApiError(400, 'text_not_allowed', 'text_not_allowed', null)), BLOCKED_FALLBACK)
  assert.equal(moderationText(new ApiError(400, 'CONTENT_REJECTED', 'HTTP 400', null)), BLOCKED_FALLBACK)
  assert.equal(moderationText(new ApiError(400, 'CONTENT_REJECTED', 'Please reword this.', null)), 'Please reword this.')
})

test('touch targets are 48 px: no min-h-8 / min-h-9 button left, coarse pointers get 3rem', () => {
  for (const f of ['LimitedText', 'MyDecisionsPanel', 'AppealDialog', 'NudgeDialog', 'CareCard']) assert.doesNotMatch(src(`src/components/textmod/${f}.jsx`), /min-h-(?:8|9)\b|\bh-(?:8|9|10)\b/, f)
  const css = src('src/styles/nibras/textmod.css')
  const coarse = css.slice(css.indexOf('@media (pointer: coarse)'))
  assert.match(coarse, /\.ch-limited-show \{ min-height: 3rem/)
  assert.match(coarse, /button\.mod-alert-link \{ min-height: 3rem/)
})

test('the care link must be https or a path on this site, never //host', async () => {
  assert.equal((await careConfig(async () => ({ supportCardEnabled: true, supportUrl: '//evil.example/x' }))).url, null)
  resetCareFlag()
  assert.equal((await careConfig(async () => ({ supportCardEnabled: true, supportUrl: '/help/support' }))).url, '/help/support')
  resetCareFlag()
  assert.equal((await careConfig(async () => ({ supportCardEnabled: true, supportUrl: 'https://support.example/x' }))).url, 'https://support.example/x')
})

test('a text already nudged this session is not sent to the check again', async () => {
  let calls = 0
  const check = async () => { calls++; return { action: 'nudge', decisionId: 'd', checked: true } }
  rememberNudged('comment', 'same words'); rememberNudged('bio', 'same words')
  const out = await preflight({ surface: 'comment', text: 'same words', check, ask: async () => 'edit' })
  assert.equal(out.status, 'go'); assert.equal(calls, 0)
  const r = await checkFields([{ key: 'bio', surface: 'bio', text: 'same words' }], { check: async () => { calls++; return { action: 'block' } } })
  assert.deepEqual(r, { blocked: {}, nudge: [] }); assert.equal(calls, 0)
  await preflight({ surface: 'comment', text: 'new words', check, ask: async () => 'anyway' })
  assert.equal(calls, 1)
})
