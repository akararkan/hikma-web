#!/usr/bin/env node
/* =========================================================
   Memory soak (spec §13, §17.2): loops through pages with scrolling and client-side navigation for N minutes,
   forcing a garbage collection before every sample, and records JS heap, DOM nodes and event listeners.
   A steady upward trend after the first minutes is a leak.

     node tests/perf/soak.mjs --dist <dir> [--mode mock|real] [--minutes 5] [--out <dir>] [--label base]

   Test-only. Runs the desktop profile with no throttling (a leak does not need a slow CPU to show).
   ========================================================= */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launchChrome, sleep } from '../visual/cdp.mjs'
import { startServer } from './server.mjs'

const argv = process.argv.slice(2)
const arg = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : true) : d }
const DIST = arg('dist'); if (!DIST) { console.error('--dist <dir> required'); process.exit(2) }
const MODE = arg('mode', 'mock')
const MIN = Number(arg('minutes', 5))
const LABEL = arg('label', 'soak')
const OUT = arg('out', `/tmp/nibras-perf/${LABEL}`)
const PORT = Number(arg('port', 5191))
const CHROME_PORT = Number(arg('chrome-port', 9312))
const API = arg('api', 'http://localhost:8080')
const b64u = (s) => Buffer.from(s).toString('base64url')

mkdirSync(OUT, { recursive: true })
const srv = await startServer({ dir: DIST, port: PORT, apiTarget: MODE === 'real' ? API : null })
const browser = await launchChrome({ extraArgs: ['--ignore-certificate-errors', '--test-type'], port: CHROME_PORT, userDataDir: `/tmp/nibras-soak-chrome-${process.pid}` })
const { browserContextId } = await browser.send('Target.createBrowserContext', { disposeOnDetach: false })
const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank', browserContextId })
const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true })
const send = (m, p) => browser.send(m, p, sessionId)
const ev = async (expr) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.value
await Promise.all(['Page.enable', 'Runtime.enable', 'Network.enable', 'Performance.enable', 'HeapProfiler.enable'].map(m => send(m).catch(() => {})))
browser.on('Fetch.requestPaused', (p, sid) => {
  if (sid !== sessionId) return
  const u = p.request.url
  if (u.startsWith(srv.origin)) return send('Fetch.continueRequest', { requestId: p.requestId }).catch(() => {})
  const m = u.match(/^https:\/\/picsum\.photos\/(?:seed\/([^/]+)|id\/(\d+))\/(\d+)\/(\d+)/)
  if (m) return send('Fetch.continueRequest', { requestId: p.requestId, url: `${srv.origin}/__img/${m[3]}/${m[4]}/${m[1] || m[2]}` }).catch(() => {})
  if (/^https:\/\/fonts\.(googleapis|gstatic)\.com\//.test(u)) return send('Fetch.continueRequest', { requestId: p.requestId, url: `${srv.origin}/__ext/${b64u(u)}` }).catch(() => {})
  return send('Fetch.failRequest', { requestId: p.requestId, errorReason: 'BlockedByClient' }).catch(() => {})
})
await send('Fetch.enable', { patterns: [{ urlPattern: 'https://*', requestStage: 'Request' }] })
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })

let storage
if (MODE === 'real') {
  const r = await fetch(API + '/api/v1/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'yusuf_ahmed', password: process.env.DEMO_PASSWORD || '' }) })
  const s = await r.json()
  storage = { ika_lang: 'en', ika_token: s.accessToken, ika_user: JSON.stringify(s.user || {}), ...(s.refreshToken ? { ika_refresh: s.refreshToken } : {}) }
} else {
  storage = { ika_mock: 'on', ika_lang: 'en', ika_mock_lang: 'en', ika_token: 'mock-token', ika_user: JSON.stringify({ id: 'u-amina', userId: 'u-amina', username: 'amina.tahir' }) }
}
await send('Page.addScriptToEvaluateOnNewDocument', { source: `try { for (const [k, v] of Object.entries(${JSON.stringify(storage)})) if (v != null) localStorage.setItem(k, v) } catch {}` })
await send('Page.navigate', { url: srv.origin + '/' })
await sleep(6000)

const LOOP = ['/explore', '/', '/reels', '/profile', '/chat', '/search?q=nibras', '/notifications', '/']
const samples = []
async function sample(tag) {
  await send('HeapProfiler.collectGarbage').catch(() => {})
  await sleep(250)
  const m = Object.fromEntries((await send('Performance.getMetrics')).metrics.map(x => [x.name, x.value]))
  const dom = await send('Memory.getDOMCounters').catch(() => ({}))
  const row = { tMin: +((Date.now() - t0) / 60000).toFixed(2), tag, heapMB: +(m.JSHeapUsedSize / 1048576).toFixed(2), nodes: dom.nodes ?? m.Nodes, listeners: dom.jsEventListeners ?? m.JSEventListeners, docs: dom.documents ?? m.Documents }
  samples.push(row)
  process.stdout.write(`${row.tMin.toFixed(1)} min  ${tag.padEnd(22)} heap=${row.heapMB} MB  nodes=${row.nodes}  listeners=${row.listeners}\n`)
}
const t0 = Date.now()
await sample('start')
let i = 0, lastSample = Date.now()
while (Date.now() - t0 < MIN * 60000) {
  const path = LOOP[i++ % LOOP.length]
  // client-side navigation (history API + popstate) so the shell stays mounted like a real session
  await ev(`(() => { history.pushState({}, '', ${JSON.stringify(path)}); dispatchEvent(new PopStateEvent('popstate')); return true })()`)
  await sleep(2500)
  for (let k = 0; k < 6; k++) { await ev('window.scrollBy(0, innerHeight * 0.8)'); await sleep(450) }
  await ev('window.scrollTo(0, 0)')
  await sleep(400)
  if (Date.now() - lastSample > 30000) { await sample('after ' + path); lastSample = Date.now() }
}
await sample('end')
await browser.close(); await srv.close()

// trend: least-squares slope of heap over time, ignoring the first 1.5 minutes of warm-up
const body = samples.filter(s => s.tMin >= 1.5)
const slope = (key) => { if (body.length < 3) return null; const n = body.length, mx = body.reduce((a, s) => a + s.tMin, 0) / n, my = body.reduce((a, s) => a + s[key], 0) / n; const num = body.reduce((a, s) => a + (s.tMin - mx) * (s[key] - my), 0), den = body.reduce((a, s) => a + (s.tMin - mx) ** 2, 0); return den ? num / den : null }
const result = { label: LABEL, mode: MODE, minutes: MIN, samples, heapSlopeMBperMin: slope('heapMB'), nodesSlopePerMin: slope('nodes'), listenersSlopePerMin: slope('listeners') }
writeFileSync(join(OUT, 'soak.json'), JSON.stringify(result, null, 1))
console.log(`\nheap slope after warm-up: ${result.heapSlopeMBperMin?.toFixed(2)} MB/min · nodes ${result.nodesSlopePerMin?.toFixed(0)}/min · listeners ${result.listenersSlopePerMin?.toFixed(1)}/min`)
