// The public report form (D7): validation, address and id extraction, honeypot, hostile prefill, payload shape, 202 / 400 / 429, no storage, strings, square classes.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const writes = []
const mem = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { writes.push(k); m.set(k, String(v)) }, removeItem: k => m.delete(k) } }
globalThis.localStorage = mem()
globalThis.sessionStorage = mem()

const F = await import('../src/lib/guest/reportForm.js')
const { submitPublicReport, REPORTS_PATH } = await import('../src/lib/guest/publicReport.js')
const { GUEST_STRINGS } = await import('../src/lib/guestStrings.js')
const { REPORT_REASONS } = await import('../src/api/settings.js')
const { classify } = await import('../ssr/routes.js')
const { ROUTES } = await import('../src/lib/guest/guest.js')
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (f) => readFileSync(join(ROOT, f), 'utf8')

const good = { kind: 'post', target: 'abc123', reason: 'SPAM', details: '', email: '', website: '' }

test('reasons are the signed-in dialog reasons, same codes and labels', () => {
  assert.deepEqual(F.REASONS, REPORT_REASONS)
  assert.equal(F.REASON_CODES.length, 10)
})

test('id rules equal the shared guest rules (R_ID, R_USER)', () => {
  const src = read('src/lib/guest/guest.js')
  assert.ok(src.includes(`const R_ID = ${F.ID_RE};`))
  assert.ok(src.includes(`const R_USER = ${F.USERNAME_RE};`))
})

test('validation: target, reason, details, e-mail', () => {
  assert.equal(F.validateReport(good).ok, true)
  assert.equal(F.validateReport({ ...good, target: '' }).errors.target, 'required')
  assert.equal(F.validateReport({ ...good, target: 'a b' }).errors.target, 'invalid')
  assert.equal(F.validateReport({ ...good, target: '../x' }).errors.target, 'invalid')
  assert.equal(F.validateReport({ ...good, reason: '' }).errors.reason, 'required')
  assert.equal(F.validateReport({ ...good, reason: 'NOPE' }).errors.reason, 'required')
  assert.equal(F.validateReport({ ...good, details: 'x'.repeat(1001) }).errors.details, 'long')
  assert.equal(F.validateReport({ ...good, details: 'x'.repeat(1000) }).ok, true)
  assert.equal(F.validateReport({ ...good, email: 'nope' }).errors.email, 'invalid')
  assert.equal(F.validateReport({ ...good, email: `${'a'.repeat(250)}@b.co` }).errors.email, 'invalid')
  assert.equal(F.validateReport({ ...good, email: 'me@example.com' }).ok, true)
})

test('profile accepts a username (also with @) or an id; other kinds refuse dots', () => {
  assert.equal(F.validateReport({ ...good, kind: 'profile', target: '@ali.hasan' }).payload.targetId, 'ali.hasan')
  assert.equal(F.validateReport({ ...good, kind: 'post', target: 'ali.hasan' }).errors.target, 'invalid')
  assert.equal(F.validateReport({ ...good, kind: 'profile', target: 'ali..hasan' }).errors.target, 'invalid')
})

test('a pasted Nibras address gives kind and id from /p/, /posts/, /reels/, /u/', () => {
  assert.deepEqual(F.parseReportUrl('https://nibras.app/p/abc-1?x=1#y'), { kind: 'post', id: 'abc-1' })
  assert.deepEqual(F.parseReportUrl('https://nibras.app/posts/42'), { kind: 'post', id: '42' })
  assert.deepEqual(F.parseReportUrl('/reels/r_9'), { kind: 'reel', id: 'r_9' })
  assert.deepEqual(F.parseReportUrl('http://x.test/u/ali.hasan'), { kind: 'profile', id: 'ali.hasan' })
  assert.deepEqual(F.parseReportUrl('nibras.app/u/@ali.hasan'), { kind: 'profile', id: 'ali.hasan' })
  for (const bad of ['javascript:alert(1)', 'https://x.test/tags/fiqh', 'https://x.test/p/a/b', 'https://x.test/p/%2e%2e', 'https://x.test/p/a%2Fb', '//evil.test/p/abc', 'https://x.test/p/a b', '', null, 'https://x.test/p/' + 'a'.repeat(65)]) assert.equal(F.parseReportUrl(bad), null, String(bad))
  const v = F.validateReport({ ...good, kind: 'profile', target: 'https://nibras.app/reels/xyz' })
  assert.deepEqual([v.payload.targetKind, v.payload.targetId], ['reel', 'xyz'])
  assert.equal(F.validateReport({ ...good, target: 'https://nibras.app/tags/x' }).errors.target, 'invalid')
})

test('hostile prefill is ignored; a good one is used', () => {
  assert.deepEqual(F.parsePrefill('?kind=post&id=abc'), { kind: 'post', id: 'abc' })
  assert.deepEqual(F.parsePrefill('?kind=profile&id=ali.hasan'), { kind: 'profile', id: 'ali.hasan' })
  for (const bad of ['?kind=post&id=<script>', '?kind=product&id=abc', '?kind=post', '?id=abc', '?kind=post&id=../etc', '?kind=post&id=' + 'a'.repeat(65), '?kind=__proto__&id=a', '?kind=post&id=a.b', 'x'.repeat(400), undefined, '']) assert.deepEqual(F.parsePrefill(bad), { kind: '', id: '' }, String(bad))
  assert.equal(F.reportLinkFor({ kind: 'post', id: 'a b' }), '/help/report')
  assert.equal(F.reportLinkFor({ kind: 'product', id: 'abc' }), '/help/report')
  assert.equal(F.reportLinkFor({ kind: 'reel', id: 'r1' }), '/help/report?kind=reel&id=r1')
})

test('payload shape: exactly the wire fields, optional ones only when given, honeypot empty', () => {
  assert.deepEqual(F.validateReport(good).payload, { targetKind: 'post', targetId: 'abc123', reason: 'SPAM', website: '' })
  const full = F.validateReport({ ...good, details: '  why  ', email: ' me@example.com ' }).payload
  assert.deepEqual(full, { targetKind: 'post', targetId: 'abc123', reason: 'SPAM', details: 'why', contactEmail: 'me@example.com', website: '' })
  assert.equal(F.honeypotTripped(good), false)
  assert.equal(F.honeypotTripped({ ...good, website: 'http://spam.test' }), true)
})

test('the honeypot is in the page: hidden, no tab stop, no autocomplete, bound to an empty start value', () => {
  const src = read('src/pages/guest/ReportPage.jsx')
  assert.match(src, /name="website"/u)
  assert.match(src, /tabIndex=\{-1\}/u)
  assert.match(src, /autoComplete="off" value=\{form\.website\}/u)
  assert.match(src, /aria-hidden="true" style=\{HIDDEN\}/u)
  assert.equal(F.EMPTY_FORM.website, '')
})

const res = (status, headers = {}) => ({ status, ok: status < 300, headers: { get: (k) => headers[k] ?? null }, text: async () => '' })
const run = (r) => { const calls = []; return { calls, transport: async (url, init) => { calls.push({ url, init }); if (r instanceof Error) throw r; return r } } }

test('submit: POST JSON to the public endpoint, no credentials, no auth, no guest id', async () => {
  const { calls, transport } = run(res(202))
  const out = await submitPublicReport(F.validateReport(good).payload, { transport })
  assert.deepEqual(out, { ok: true })
  assert.match(calls[0].url, /\/api\/v1\/public\/reports$/u)
  assert.equal(REPORTS_PATH, '/api/v1/public/reports')
  const { init } = calls[0]
  assert.equal(init.method, 'POST'); assert.equal(init.credentials, 'omit')
  assert.deepEqual(JSON.parse(init.body), { targetKind: 'post', targetId: 'abc123', reason: 'SPAM', website: '' })
  const names = Object.keys(init.headers).map(h => h.toLowerCase())
  assert.ok(!names.includes('authorization') && !names.includes('cookie') && !names.includes('x-guest-id'))
})

test('answers: 202 ok, 400 invalid, 429 with Retry-After, offline, other', async () => {
  const p = F.validateReport(good).payload
  assert.deepEqual(await submitPublicReport(p, run(res(400))), { ok: false, reason: 'invalid' })
  assert.deepEqual(await submitPublicReport(p, run(res(429, { 'Retry-After': '42' }))), { ok: false, reason: 'rate', retryAfterSeconds: 42 })
  assert.equal((await submitPublicReport(p, run(res(429)))).retryAfterSeconds, 30)
  assert.equal((await submitPublicReport(p, run(res(429, { 'Retry-After': '999999' })))).retryAfterSeconds, 3600)
  assert.deepEqual(await submitPublicReport(p, run(new Error('x'))), { ok: false, reason: 'offline' })
  assert.deepEqual(await submitPublicReport(p, run(res(500))), { ok: false, reason: 'error' })
})

test('double submit: a second call while the first is in flight does nothing', async () => {
  const g = F.createSubmitGuard()
  let release; let n = 0
  const first = g.run(() => new Promise(r => { n++; release = r }))
  assert.equal(g.busy, true)
  assert.deepEqual(await g.run(async () => { n++ }), { skipped: true })
  release('done')
  assert.equal(await first, 'done')
  assert.equal(n, 1); assert.equal(g.busy, false)
  await g.run(async () => { n++ })
  assert.equal(n, 2)
})

test('no storage: nothing is written while validating and sending, and the sources never touch storage, cookies or the console', async () => {
  await submitPublicReport(F.validateReport({ ...good, details: 'private words', email: 'me@example.com' }).payload, run(res(202)))
  assert.deepEqual(writes, [])
  for (const f of ['src/pages/guest/ReportPage.jsx', 'src/lib/guest/reportForm.js', 'src/lib/guest/publicReport.js']) {
    const src = read(f)
    assert.ok(!/localStorage|sessionStorage|document\.cookie|indexedDB/u.test(src), `${f}: storage`)
    assert.ok(!/\bconsole\.|\blogger\b|Sentry/u.test(src), `${f}: logging`)
  }
})

test('page behaviour wired: success text, 429 message, prefill, honeypot short-circuit, guard', () => {
  const src = read('src/pages/guest/ReportPage.jsx')
  assert.match(src, /parsePrefill\(search\)/u)
  assert.match(src, /honeypotTripped\(form\)/u)
  assert.match(src, /useState\(createSubmitGuard\)/u)
  assert.match(src, /waitMessage\(s\)/u)
  assert.match(src, /role="status"/u)
  assert.equal(GUEST_STRINGS.en['info.report.thanks'], 'Thanks — our moderators will review it')
})

test('strings: every info.report / gate.reportAlt key used exists, no raw keys, counter text and privacy line are present', () => {
  const E = GUEST_STRINGS.en
  const used = new Set()
  for (const f of ['src/pages/guest/ReportPage.jsx', 'src/pages/guest/InfoPage.jsx', 'src/components/guest/GateHost.jsx']) {
    for (const m of read(f).matchAll(/\bt\(\s*'([a-zA-Z]+\.[a-zA-Z.]+)'/gu)) used.add(m[1])
  }
  for (const k of used) assert.ok(E[k], k)
  for (const k of F.REPORT_KINDS) assert.ok(E[`info.report.kind.${k}`], k)
  for (const k of ['targetRequired', 'targetInvalid', 'reason', 'details', 'email', 'invalid', 'offline', 'generic']) assert.ok(E[`info.report.err.${k}`], k)
  assert.ok(!('info.help.reportPlaceholder' in E))
  assert.match(E['info.report.emailHelp'], /follow up/u)
  assert.match(E['info.report.privacy'], /Nothing is saved in your browser/u)
})

test('square + logical classes + no yellow in the new surfaces', () => {
  for (const f of ['src/pages/guest/ReportPage.jsx', 'src/pages/guest/InfoPage.jsx', 'src/components/guest/GateHost.jsx']) {
    const src = read(f)
    for (const m of src.matchAll(/\brounded(?:-[a-z]+)?(?:-[a-z0-9]+)?\b/gu)) assert.match(m[0], /^rounded-(card|dialog|full|pill|none|t-dialog)$/u, `${f}: ${m[0]}`)
    assert.ok(!/\b(?:bg|text|border|ring)-(?:yellow|amber|gold)/u.test(src), f)
    assert.ok(!/(?:^|[\s"'`])(?:ml|mr|pl|pr)-\d|text-left|text-right|(?:^|[\s"'`])(?:left|right)-\d/u.test(src), `${f}: physical`)
  }
})

test('gate sheet: "Report without an account" is a link inside the report gate only, prefilled, never navigating on its own', () => {
  const src = read('src/components/guest/GateHost.jsx')
  assert.match(src, /copy === 'gate\.report' && reportTo/u)
  assert.match(src, /<Link to=\{reportTo\}[^>]*onClick=\{dismiss\}>\{t\('gate\.reportAlt'\)\}<\/Link>/u)
  assert.match(src, /r\.action === 'report' && isKind\(r\.target\?\.kind\) \? reportLinkFor\(r\.target\) : null/u)
  assert.equal((src.match(/navigate\(/gu) || []).length, 1, 'navigate() is still only called by go()')
  assert.match(src, /const go = \(to\) => \{/u)
  assert.equal(F.reportLinkFor({ kind: 'comment', id: 'c1' }), '/help/report?kind=comment&id=c1')
  assert.equal(GUEST_STRINGS.en['gate.reportAlt'], 'Report without an account')
})

test('routes: /help/report is an open info page for the rules and the renderer, with the Report content links in place', () => {
  assert.deepEqual(classify('/help/report'), { type: 'info', page: 'help/report' })
  assert.deepEqual(classify('/help/report?kind=post&id=abc'), { type: 'info', page: 'help/report' })
  assert.deepEqual(classify('/help'), { type: 'info', page: 'help' })
  assert.ok(!ROUTES.some(r => r.seg.join('/') === 'help/report'), 'the shared rules file is unchanged (generated); the web table adds the address')
  assert.match(read('src/App.jsx'), /path="help\/report" element=\{<ReportPage\/>\}/u)
  assert.match(read('vercel.json'), /"source": "\/help\/report"/u)
  const info = read('src/pages/guest/InfoPage.jsx')
  assert.match(info, /<Link to="\/help\/report">\{t\('info\.help\.reportCta'\)\}/u)
  assert.match(info, /data-info-footer/u)
  assert.ok(!/report-form-placeholder/u.test(info))
})
