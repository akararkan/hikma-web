#!/usr/bin/env node
/* =========================================================
   Web performance measurement (test-only; no dependencies).
   Spec: Nibras_React_Performance_Optimization_Android_First_Prompt.md §2.3, §3, §14, §17.

     node tests/perf/measure.mjs --dist <built dist dir> --label base [--mode mock|real]
        [--profiles mobile,desktop] [--routes home,explore,...] [--runs 5] [--out <dir>] [--lang en]

   Per (profile × route × run) it launches a CLEAN browser context (cold cache, cold storage),
   applies the profile's emulation, loads the page from a static server that behaves like the production host
   (gzip, immutable asset caching, SPA fallback), and records:
     FCP, LCP (+element), CLS (session-window max and plain sum), TBT (long tasks between FCP and interaction),
     INP-ish (max Event-Timing duration over scripted interactions), content-ready time,
     transfer bytes by type, request count, JS heap and main-thread busy time (Performance.getMetrics).
   Reports median and 90th percentile (never the average). Third parties are replayed locally
   so runs are repeatable (see server.mjs). THIS IS CHROME ON A DESKTOP MAC WITH EMULATED CPU/NETWORK, not a real low-end phone.
   ========================================================= */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launchChrome, sleep } from '../visual/cdp.mjs'
import { startServer } from './server.mjs'

const argv = process.argv.slice(2)
const arg = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : true) : d }
const list = (v) => (typeof v === 'string' ? v.split(',').filter(Boolean) : null)

const DIST = arg('dist'); if (!DIST) { console.error('--dist <dir> is required'); process.exit(2) }
const LABEL = arg('label', 'run')
const MODE = arg('mode', 'mock')
const RUNS = Number(arg('runs', 5))
const LANG = arg('lang', 'en')
const OUT = arg('out', `/tmp/nibras-perf/${LABEL}`)
const PORT = Number(arg('port', 5190))
const CHROME_PORT = Number(arg('chrome-port', 9311))
const API = arg('api', 'http://localhost:8080')
const WATERFALL = !!arg('waterfall', false)

/* Moto G Power-class stand-in: narrow viewport, 4x CPU slowdown, "Slow 4G" (Lighthouse: 1.6 Mbit/s down with 0.9 factor, 750 kbit/s up, 150 ms RTT). */
export const PROFILES = {
  mobile: { w: 360, h: 800, dpr: 2.625, mobile: true, cpu: 4, net: { latency: 150, downloadThroughput: Math.round(1.6 * 1024 * 1024 / 8 * 0.9), uploadThroughput: Math.round(750 * 1024 / 8) } },
  desktop: { w: 1440, h: 900, dpr: 1, mobile: false, cpu: 1, net: null },
}
export const ROUTES = {
  home: { path: '/', ready: 'article', act: [{ type: 'search', text: 'nib' }, { click: 'a[href="/explore"]' }] },
  explore: { path: '/explore', ready: '[class*="xp-"] a[href], main a[href] img', act: [{ type: 'search', text: 'nib' }, { click: 'a[href="/"]' }] },
  reels: { path: '/reels', ready: 'video, [class*="rv-"] img', act: [{ key: 'ArrowDown' }, { key: 'ArrowDown' }] },
  profile: { path: '/profile', ready: '.prof-head', act: [{ click: 'a[href="/explore"]' }] },
  search: { path: '/search?q=nibras', ready: 'main article, main [class*="sr-"], main a[href]', act: [{ click: 'a[href="/"]' }] },
  post: { path: '/posts/p-9', ready: 'article', act: [{ click: 'a[href="/explore"]' }] },
  story: { path: '/stories/u-amina', ready: 'video, img', act: [{ key: 'ArrowRight' }] },
  chat: { path: '/chat', ready: 'main [class*="ch-"], main [class*="cv-"]', act: [{ click: 'a[href="/explore"]' }] },
}

const perfLcp = (raw) => { try { return JSON.parse(raw).lcp } catch { return null } }
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor((s.length - 1) / 2) + (s.length % 2 === 0 ? 0 : 0)] : null }
const p90 = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.ceil(s.length * 0.9) - 1)] : null }
const MOCK_LANG = { en: 'en', ar: 'ar', ckb: 'ku', kmr: 'ku' }
const b64u = (s) => Buffer.from(s).toString('base64url')

const PRELUDE = (storage) => `(() => {
  try { for (const [k, v] of Object.entries(${JSON.stringify(storage)})) if (v != null) localStorage.setItem(k, v) } catch {}
  const P = window.__perf = { lcp: null, fcp: null, shifts: [], longtasks: [], events: [], ready: null, readySel: null };
  const obs = (type, fn, opts = {}) => { try { new PerformanceObserver(l => l.getEntries().forEach(fn)).observe({ type, buffered: true, ...opts }) } catch {} };
  obs('largest-contentful-paint', e => { P.lcp = { t: e.startTime, size: e.size, tag: e.element && e.element.tagName, url: e.url || '', cls: e.element && String(e.element.className || '').slice(0, 40) } });
  obs('paint', e => { if (e.name === 'first-contentful-paint') P.fcp = e.startTime });
  obs('layout-shift', e => { if (!e.hadRecentInput) P.shifts.push({ t: e.startTime, v: e.value }) });
  obs('longtask', e => P.longtasks.push({ t: e.startTime, d: e.duration }));
  obs('event', e => P.events.push({ n: e.name, t: e.startTime, d: e.duration, id: e.interactionId || 0, delay: e.processingStart - e.startTime, proc: e.processingEnd - e.processingStart }), { durationThreshold: 16 });
  window.__readySel = null;
  const poll = () => { if (P.ready == null && window.__readySel) { const el = document.querySelector(window.__readySel); if (el) { P.ready = performance.now(); P.readySel = window.__readySel; return } } requestAnimationFrame(poll) };
  requestAnimationFrame(poll);
})()`

async function newContextPage(browser) {
  const { browserContextId } = await browser.send('Target.createBrowserContext', { disposeOnDetach: false })
  const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank', browserContextId })
  const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true })
  const page = {
    targetId, sessionId, browserContextId,
    send: (m, p) => browser.send(m, p, sessionId),
    on: (m, fn) => browser.on(m, (params, sid) => { if (sid === sessionId) fn(params) }),
    close: async () => { await browser.send('Target.closeTarget', { targetId }).catch(() => {}); await browser.send('Target.disposeBrowserContext', { browserContextId }).catch(() => {}) },
  }
  await Promise.all(['Page.enable', 'Runtime.enable', 'Network.enable', 'Performance.enable'].map(m => page.send(m).catch(() => {})))
  return page
}
const evalIn = async (page, expr) => (await page.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.value

async function waitForBackend(api, ms = 120000) {
  const t0 = Date.now()
  while (Date.now() - t0 < ms) {
    try { const r = await fetch(api + '/actuator/health/readiness'); if (r.ok) { await sleep(3000); const r2 = await fetch(api + '/actuator/health/readiness'); if (r2.ok) return } } catch { /* restarting */ }
    await sleep(2000)
  }
  throw new Error('backend ' + api + ' did not become ready within ' + ms / 1000 + ' s')
}

async function realSession(api) {
  await waitForBackend(api)
  const res = await fetch(api + '/api/v1/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'yusuf_ahmed', password: process.env.DEMO_PASSWORD || '' }) })
  if (!res.ok) throw new Error('real-mode login failed: HTTP ' + res.status)
  const session = await res.json()
  session.token = session.accessToken
  // real ids for the detail routes (demo data; nothing is written)
  const get = async (p) => { try { const r = await fetch(api + p, { headers: { Authorization: 'Bearer ' + session.accessToken } }); return r.ok ? r.json() : null } catch { return null } }
  const feed = await get('/api/v1/posts/feed/home?limit=5')
  const first = (feed?.items || feed?.content || feed?.posts || (Array.isArray(feed) ? feed : []))[0]
  if (first?.id) ROUTES.post.path = '/posts/' + first.id
  const tray = await get('/api/v1/stories/tray')
  const entry = (tray?.authors || tray?.items || (Array.isArray(tray) ? tray : [])).find(a => a.authorId && a.authorId !== session.user?.id) || null
  if (entry?.authorId) ROUTES.story.path = '/stories/' + entry.authorId
  return session
}

async function one({ browser, origin, profileId, routeId, session }) {
  const P = PROFILES[profileId], R = ROUTES[routeId]
  const page = await newContextPage(browser)
  const problems = []
  page.on('Runtime.exceptionThrown', (p) => problems.push('pageerror: ' + (p.exceptionDetails?.exception?.description || '').split('\n')[0]))
  const bytes = { js: 0, css: 0, img: 0, font: 0, doc: 0, api: 0, media: 0, other: 0 }
  let requests = 0
  const types = new Map(), urls = new Map(), tl = new Map()
  let mockBytes = 0
  page.on('Network.responseReceived', (p) => types.set(p.requestId, p.type))
  page.on('Network.requestWillBeSent', (p) => { requests++; urls.set(p.requestId, p.request.url); if (!tl.has(p.requestId)) tl.set(p.requestId, { url: p.request.url, t0: p.timestamp, init: p.initiator?.type, prio: p.request.initialPriority }) })
  page.on('Network.loadingFinished', (p) => {
    const e = tl.get(p.requestId); if (e) { e.t1 = p.timestamp; e.kb = (p.encodedDataLength || 0) / 1024; e.type = types.get(p.requestId) }
    const t = types.get(p.requestId) || 'Other'
    // mock mode only: the fixture + its fake-API handlers are test scaffolding, not app cost — counted apart
    if (/\/assets\/(data|handlers|mock)-[^/]+\.js$/.test(urls.get(p.requestId) || '')) { mockBytes += p.encodedDataLength || 0; return }
    const k = t === 'Script' ? 'js' : t === 'Stylesheet' ? 'css' : t === 'Image' ? 'img' : t === 'Font' ? 'font' : t === 'Document' ? 'doc' : (t === 'XHR' || t === 'Fetch') ? 'api' : t === 'Media' ? 'media' : 'other'
    bytes[k] += p.encodedDataLength || 0
  })

  // third parties: deterministic local replays; mock-only hosts fail fast (they are fixture links, not app cost)
  await page.send('Fetch.enable', { patterns: [{ urlPattern: 'https://*', requestStage: 'Request' }] })
  page.on('Fetch.requestPaused', (p) => {
    const u = p.request.url
    if (u.startsWith(origin)) return page.send('Fetch.continueRequest', { requestId: p.requestId }).catch(() => {})
    const m = u.match(/^https:\/\/picsum\.photos\/(?:seed\/([^/]+)|id\/(\d+))\/(\d+)\/(\d+)/)
    if (m) return page.send('Fetch.continueRequest', { requestId: p.requestId, url: `${origin}/__img/${m[3]}/${m[4]}/${m[1] || m[2]}` }).catch(() => {})
    if (/^https:\/\/fonts\.(googleapis|gstatic)\.com\//.test(u)) return page.send('Fetch.continueRequest', { requestId: p.requestId, url: `${origin}/__ext/${b64u(u)}` }).catch(() => {})
    return page.send('Fetch.failRequest', { requestId: p.requestId, errorReason: 'BlockedByClient' }).catch(() => {})
  })

  await page.send('Emulation.setDeviceMetricsOverride', { width: P.w, height: P.h, deviceScaleFactor: P.dpr, mobile: P.mobile })
  await page.send('Emulation.setTouchEmulationEnabled', P.mobile ? { enabled: true, maxTouchPoints: 5 } : { enabled: false })
  await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] })
  await page.send('Emulation.setCPUThrottlingRate', { rate: P.cpu })
  if (P.net) await page.send('Network.emulateNetworkConditions', { offline: false, ...P.net })

  const storage = MODE === 'real'
    ? { ika_lang: LANG, ika_token: session.token || session.accessToken, ika_user: JSON.stringify(session.user || {}), ...(session.refreshToken ? { ika_refresh: session.refreshToken } : {}) }
    : { ika_mock: 'on', ika_lang: LANG, ika_mock_lang: MOCK_LANG[LANG] || 'en', ika_token: 'mock-token', ika_user: JSON.stringify({ id: 'u-amina', userId: 'u-amina', username: 'amina.tahir' }) }
  await page.send('Page.addScriptToEvaluateOnNewDocument', { source: PRELUDE(storage) + `;window.__readySel = ${JSON.stringify(R.ready)}` })

  const t0 = Date.now()
  let loadFired = false
  page.on('Page.loadEventFired', () => { loadFired = true })
  await page.send('Page.navigate', { url: origin + R.path })
  // wait for load, then for the network to go quiet (or content ready + 3 s), whichever first, max 60 s
  let last = Date.now(), inflight = 0
  page.on('Network.requestWillBeSent', () => { inflight++; last = Date.now() })
  page.on('Network.loadingFinished', () => { inflight = Math.max(0, inflight - 1); last = Date.now() })
  page.on('Network.loadingFailed', () => { inflight = Math.max(0, inflight - 1); last = Date.now() })
  while (Date.now() - t0 < 60000) {
    await sleep(150)
    if (loadFired && inflight <= 0 && Date.now() - last > 1500) break
    if (loadFired && Date.now() - last > 6000) break
  }
  await sleep(1200) // let late paints / shifts land
  await evalIn(page, 'document.fonts && document.fonts.ready.then(() => true)').catch(() => {})
  const tInteract = await evalIn(page, 'performance.now()')
  const loadMetrics = Object.fromEntries((await page.send('Performance.getMetrics')).metrics.map(m => [m.name, m.value]))
  const loadBytes = { ...bytes }, loadRequests = requests

  // scripted interactions → INP-ish (real input events through the browser, not element.click())
  const center = async (sel) => evalIn(page, `(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const r = e.getBoundingClientRect(); return r.width && r.height ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null })()`)
  for (const a of R.act || []) {
    try {
      if (a.click) {
        const c = await center(a.click)
        if (c) { await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: c.x, y: c.y, button: 'left', clickCount: 1 }); await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: c.x, y: c.y, button: 'left', clickCount: 1 }) }
      } else if (a.type === 'search') {
        await evalIn(page, `(() => { const e = document.querySelector('.tb-search input, input[type="search"]'); if (e) e.focus(); return !!e })()`)
        for (const ch of a.text) { await page.send('Input.dispatchKeyEvent', { type: 'keyDown', text: ch, key: ch }); await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: ch }); await sleep(90) }
      } else if (a.key) {
        await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: a.key, code: a.key }); await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: a.key, code: a.key })
      }
    } catch { /* an interaction that cannot run is skipped, not faked */ }
    await sleep(900)
  }
  await sleep(500)
  const raw = await evalIn(page, 'JSON.stringify(window.__perf)')
  const perf = JSON.parse(raw || '{}')
  const endMetrics = Object.fromEntries((await page.send('Performance.getMetrics')).metrics.map(m => [m.name, m.value]))
  if (WATERFALL) {
    const base = Math.min(...[...tl.values()].map(e => e.t0))
    const rowsW = [...tl.values()].filter(e => e.t1).map(e => ({ start: Math.round((e.t0 - base) * 1000), end: Math.round((e.t1 - base) * 1000), kb: +e.kb.toFixed(1), type: e.type, init: e.init, url: e.url.replace(origin, '').slice(0, 110) })).sort((a, b) => a.start - b.start)
    writeFileSync(join(OUT, `waterfall-${profileId}-${routeId}.json`), JSON.stringify({ lcp: perfLcp(raw), rows: rowsW }, null, 1))
  }
  await page.close()

  const pre = (x) => x.t < tInteract
  const fcp = perf.fcp ?? null
  const tbt = (perf.longtasks || []).filter(l => pre(l) && (fcp == null || l.t >= fcp - 1)).reduce((s, l) => s + Math.max(0, l.d - 50), 0)
  const shifts = (perf.shifts || []).filter(pre)
  // CLS = worst session window (gap < 1 s, window ≤ 5 s), as in Web Vitals
  let cls = 0, win = 0, winStart = 0, winLast = 0
  for (const s of shifts) { if (win && (s.t - winLast > 1000 || s.t - winStart > 5000)) { cls = Math.max(cls, win); win = 0 } if (!win) winStart = s.t; win += s.v; winLast = s.t }
  cls = Math.max(cls, win)
  const byId = new Map()
  for (const e of (perf.events || []).filter(e => e.t >= tInteract && e.id)) byId.set(e.id, Math.max(byId.get(e.id) || 0, e.d))
  const inp = byId.size ? Math.max(...byId.values()) : null
  return {
    profile: profileId, route: routeId, ms: Date.now() - t0,
    fcp, lcp: perf.lcp?.t ?? null, lcpEl: perf.lcp ? `${perf.lcp.tag}${perf.lcp.cls ? '.' + perf.lcp.cls : ''}` : null,
    ready: perf.ready, readySel: perf.readySel,
    cls, clsSum: shifts.reduce((s, x) => s + x.v, 0), tbt, longTasks: (perf.longtasks || []).filter(pre).length, inp, interactions: byId.size,
    mockKB: mockBytes / 1024, bytes: loadBytes, totalKB: Object.values(loadBytes).reduce((a, b) => a + b, 0) / 1024, requests: loadRequests,
    heapMB: (loadMetrics.JSHeapUsedSize || 0) / 1048576, domNodes: loadMetrics.Nodes, taskSec: loadMetrics.TaskDuration, scriptSec: loadMetrics.ScriptDuration, layoutSec: loadMetrics.LayoutDuration,
    endHeapMB: (endMetrics.JSHeapUsedSize || 0) / 1048576,
    problems: [...new Set(problems)].slice(0, 5),
  }
}

const profiles = list(arg('profiles')) || ['mobile', 'desktop']
const routeIds = list(arg('routes')) || Object.keys(ROUTES)
mkdirSync(OUT, { recursive: true })
const srv = await startServer({ dir: DIST, port: PORT, apiTarget: MODE === 'real' ? API : null })
const browser = await launchChrome({ extraArgs: ['--ignore-certificate-errors', '--test-type'], port: CHROME_PORT, userDataDir: `/tmp/nibras-perf-chrome-${process.pid}` })
const session = MODE === 'real' ? await realSession(API) : null
const rows = []
try {
  for (const profileId of profiles) for (const routeId of routeIds) {
    for (let i = 0; i < RUNS; i++) {
      let r
      try { r = await one({ browser, origin: srv.origin, profileId, routeId, session }) } catch (e) { r = { profile: profileId, route: routeId, error: String(e.message || e) } }
      rows.push(r)
      process.stdout.write(`${profileId} ${routeId} #${i + 1} ${r.error ? 'ERROR ' + r.error : `fcp=${Math.round(r.fcp)} lcp=${Math.round(r.lcp)} cls=${r.cls.toFixed(3)} tbt=${Math.round(r.tbt)} inp=${r.inp == null ? '-' : Math.round(r.inp)} ${Math.round(r.totalKB)}KB req=${r.requests} heap=${r.heapMB.toFixed(1)}MB`}\n`)
    }
  }
} finally { await browser.close(); await srv.close() }

const agg = []
for (const profileId of profiles) for (const routeId of routeIds) {
  const g = rows.filter(r => r.profile === profileId && r.route === routeId && !r.error)
  const col = (f) => g.map(f).filter(v => v != null && !Number.isNaN(v))
  const m = (f) => ({ med: median(col(f)), p90: p90(col(f)) })
  agg.push({ profile: profileId, route: routeId, n: g.length, fcp: m(r => r.fcp), lcp: m(r => r.lcp), ready: m(r => r.ready), cls: m(r => r.cls), tbt: m(r => r.tbt), inp: m(r => r.inp), kb: m(r => r.totalKB), jsKB: m(r => r.bytes.js / 1024), cssKB: m(r => r.bytes.css / 1024), imgKB: m(r => r.bytes.img / 1024), requests: m(r => r.requests), heap: m(r => r.heapMB), nodes: m(r => r.domNodes), lcpEl: g[0]?.lcpEl })
}
writeFileSync(join(OUT, 'runs.json'), JSON.stringify(rows, null, 1))
writeFileSync(join(OUT, 'summary.json'), JSON.stringify({ label: LABEL, mode: MODE, lang: LANG, runs: RUNS, agg }, null, 1))
const f = (v, d = 0) => v == null ? '-' : Number(v).toFixed(d)
const md = ['| profile | route | n | FCP ms | LCP ms | ready ms | CLS | TBT ms | INP-ish ms | KB | JS KB | CSS KB | img KB | req | heap MB |', '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|']
for (const a of agg) md.push(`| ${a.profile} | ${a.route} | ${a.n} | ${f(a.fcp.med)} / ${f(a.fcp.p90)} | ${f(a.lcp.med)} / ${f(a.lcp.p90)} | ${f(a.ready.med)} / ${f(a.ready.p90)} | ${f(a.cls.med, 3)} / ${f(a.cls.p90, 3)} | ${f(a.tbt.med)} / ${f(a.tbt.p90)} | ${f(a.inp.med)} / ${f(a.inp.p90)} | ${f(a.kb.med)} | ${f(a.jsKB.med)} | ${f(a.cssKB.med)} | ${f(a.imgKB.med)} | ${f(a.requests.med)} | ${f(a.heap.med, 1)} |`)
writeFileSync(join(OUT, 'summary.md'), md.join('\n') + '\n')
console.log('\n' + md.join('\n'))
