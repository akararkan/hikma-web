// Guest mode wiring (read from source, like tests/signupFlow.test.js), privacy (nothing logged, counters never sent) and the square rule.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, dirname, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (f) => readFileSync(join(ROOT, f), 'utf8')
const walk = (dir) => readdirSync(join(ROOT, dir)).flatMap(n => {
  const rel = join(dir, n)
  return statSync(join(ROOT, rel)).isDirectory() ? walk(rel) : [rel]
})

const GUEST_FILES = [
  ...walk('src/components/guest'), ...walk('src/pages/guest'), ...walk('src/lib/guest').filter(f => !/guest\.js$|golden\.json$/u.test(f)),
  'src/lib/guestStrings.js', 'src/api/publicApi.js', 'src/api/publicAdapters.js',
].filter(f => /\.(jsx?|mjs)$/u.test(f))

test('App.jsx registers the public routes, the aliases and the account-only gate', () => {
  const app = read('src/App.jsx')
  for (const p of ['index element={<Landing/>}', 'path="home"', 'path="explore"', 'path="search"', 'path="tags/:tag"', 'path="tag/:tag"', 'path="reels"', 'path="reels/:id"', 'path="posts/:id"', 'path="u/:id"', 'path="about"', 'path="terms"', 'path="privacy"', 'path="help"', 'path="shop"', 'path="shop/:id"', 'path="store/:id"', 'path="unavailable"', 'path="chats"', 'path="chats/:id"', 'path="me"', 'path="/p/:idOrToken"', 'path="/r/:token"']) assert.ok(app.includes(p), p)
  assert.match(app, /<Route element=\{<AccountOnly\/>\}>/u)
  assert.match(app, /<Route element=\{<ShellEntry\/>\}>/u)
  assert.match(app, /function AccountOnly\(\)[\s\S]*GatePage/u)
})

test('every account-only screen sits under AccountOnly, and every public one outside it', () => {
  const app = read('src/App.jsx')
  const at = app.indexOf('<Route element={<AccountOnly/>}>')
  const end = app.indexOf('</Route>\n            </Route>', at)
  const inside = app.slice(at, end)
  for (const p of ['path="chat"', 'path="chat/:id"', 'path="create/*"', 'path="notifications"', 'path="settings"', 'path="saved"', 'path="profile"', 'path="qna"', 'path="research"', 'path="admin/moderation"', 'path="stories/:authorId"', 'path="activity"']) assert.ok(inside.includes(p), `${p} is account-only`)
  for (const p of ['path="reels"', 'path="posts/:id"', 'path="explore"', 'path="tags/:tag"', 'path="u/:id"']) assert.ok(!inside.includes(p), `${p} is public`)
})

test('the kill switch off leaves today\'s behaviour: RequireAuth, ChatProvider and Layout, and the sign-in redirect', () => {
  const app = read('src/App.jsx')
  assert.match(app, /signedIn \|\| mode === false\)[\s\S]*<RequireAuth><ChatProvider><Layout\/><\/ChatProvider><\/RequireAuth>/u)
  assert.match(app, /mode === null\) return <BootScreen\/>/u)
  const g = read('src/lib/guest/guestMode.js')
  assert.match(g, /1500/u)
  assert.match(g, /guestMode/u)
})

test('sign-up, login and policy routes are still public, outside the shell', () => {
  const app = read('src/App.jsx')
  assert.ok(app.indexOf('path="/login"') < app.indexOf('<Route element={<ShellEntry/>}>'))
  assert.ok(app.indexOf('path="/signup"') < app.indexOf('<Route element={<ShellEntry/>}>'))
  assert.ok(app.includes('path="/policies/:key"'))
})

test('replay is hooked in both post-login navigations and at the END of the personalise steps only', () => {
  const auth = read('src/pages/AuthPage.jsx')
  assert.equal((auth.match(/destinationAfterAuth\(afterLogin\)/gu) || []).length, 2)
  const leave = read('src/components/nibras/onboarding/leaveStep.js')
  assert.match(leave, /next\.step === 'done'[\s\S]*destinationAfterAuth/u)
  assert.match(leave, /export async function leaveAll[\s\S]*destinationAfterAuth/u)
  const flow = read('src/lib/signupFlow.js')
  assert.ok(!/destinationAfterAuth|runReplay/u.test(flow), 'never mid steps 1-6')
})

test('choke points are gated: share, report, create hub, compose, follow, tag follow, reels and post cards', () => {
  assert.match(read('src/components/ReportDialog.jsx'), /!session\.isAuthed\(\)[\s\S]*requireAccount\('report'/u)
  assert.match(read('src/lib/create/openCreate.js'), /requireAccount\('create'/u)
  assert.match(read('src/lib/openCompose.js'), /requireAccount\('create'/u)
  assert.match(read('src/components/useFollowState.js'), /requireAccount\('follow'/u)
  assert.match(read('src/pages/TagPage.jsx'), /requireAccount\('follow', \{ kind: 'tag'/u)
  assert.ok(!/navigate\('\/login'\)/u.test(read('src/pages/TagPage.jsx')), 'no /login redirect left in TagPage')
  const card = read('src/components/PostCard.jsx')
  for (const a of ["gate('like'", "gate('save'", "'mute'", "'report'"]) assert.ok(card.includes(a), a)
  const reels = read('src/components/Reels.jsx')
  for (const a of ["gate('like'", "gate('save'", "gate('report'", "gate('follow'", "gate('comment_like'", "gate('block'", "gate('create'", "'mute'"]) assert.ok(reels.includes(a), a)
  assert.match(read('src/components/guest/GuestShare.jsx'), /requireAccount\('share_to_chat'/u)
})

test('a visitor sends no telemetry: views, watch time, reel events and viewer events are all behind the guest flag', () => {
  const reels = read('src/components/Reels.jsx')
  assert.match(reels, /reel && !guest\) api\.posts\.recordView/u)
  assert.match(reels, /reel && !guest\) \{[\s\S]*api\.reels\.recordWatch/u)
  assert.match(reels, /silenceReelEvents\(guest\)/u)
  const ev = read('src/lib/reelEvents.js')
  assert.match(ev, /if \(silent \|\| !enabled \|\| !reelId\) return/u)
  assert.match(ev, /if \(silent \|\| !reelId \|\| !VIEWER_TYPES\.has\(type\)\) return/u)
  const card = read('src/components/PostCard.jsx')
  assert.match(card, /if \(!observeView \|\| guest\) return/u)
})

test('hidden for a visitor: repost, not-interested, download, remix, QR, collection, translate, Following tab', () => {
  const reels = read('src/components/Reels.jsx')
  assert.match(reels, /GUEST_HIDDEN = \['notInterested', 'translate', 'saveToCollection', 'qr', 'download', 'remix'/u)
  assert.match(reels, /repost: false, download: false, remix: false/u)
  assert.match(reels, /guest && key === 'FOLLOWING'/u)
  assert.match(read('src/components/PostCard.jsx'), /\{!guest && \(\s*<button className="pca" data-action="repost"/u)
})

test('PRIVACY: no console, no logger, no ids in guest sources', () => {
  for (const f of GUEST_FILES) {
    const src = read(f)
    assert.ok(!/\bconsole\.(log|info|warn|error|debug|trace)\b/u.test(src), `${f}: console`)
    assert.ok(!/\b(logger|logApiError|Sentry|analytics|track)\s*[.(]/u.test(src), `${f}: logger`)
  }
})

test('PRIVACY: the counters, watch events and intent are never put in a request', () => {
  const api = read('src/api/publicApi.js')
  assert.ok(!/body\s*:/u.test(api), 'GET only, no body')
  assert.ok(!/method:\s*'(POST|PUT|PATCH|DELETE)'/u.test(api))
  assert.ok(!/guestStore\.(nudge|readWatch|topics|readIntent|takeIntent)/u.test(api))
  assert.ok(!/fetch\(/u.test(read('src/lib/guest/guestStore.js')))
  const mode = read('src/lib/guest/guestMode.js')
  assert.ok(!/X-Guest-Id|guestId/u.test(mode), 'the kill-switch call carries no guest id')
})

test('SQUARE: guest surfaces use only the square tokens (rounded-card, rounded-dialog) plus full / pill for avatars, buttons and chips', () => {
  const allowed = /^rounded-(card|dialog|full|pill|none|t-dialog)$/u
  const bad = []
  for (const f of GUEST_FILES.filter(f => /\.jsx$/u.test(f))) {
    for (const m of read(f).matchAll(/\brounded(?:-[a-z]+)?(?:-[a-z0-9]+)?\b/gu)) {
      if (m[0] === 'rounded' || !allowed.test(m[0])) bad.push(`${relative(ROOT, join(ROOT, f))}: ${m[0]}`)
    }
  }
  assert.deepEqual(bad, [])
})

test('SQUARE: no yellow in guest surfaces', () => {
  for (const f of GUEST_FILES.filter(f => /\.jsx$/u.test(f))) assert.ok(!/\b(?:bg|text|border|ring|fill|stroke)-(?:yellow|amber|gold)/u.test(read(f)), f)
})

test('LOGICAL classes only in guest surfaces (no ml-/mr-/pl-/pr-/text-left/text-right/left-/right-)', () => {
  for (const f of GUEST_FILES.filter(f => /\.jsx$/u.test(f))) {
    const src = read(f)
    assert.ok(!/(?:^|[\s"'`])(?:ml|mr|pl|pr)-\d/u.test(src), `${f}: physical margin/padding`)
    assert.ok(!/(?:^|[\s"'`])(?:text-left|text-right|left-\d|right-\d|border-l\b|border-r\b)/u.test(src), `${f}: physical side`)
  }
})
