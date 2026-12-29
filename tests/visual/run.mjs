#!/usr/bin/env node
/* =========================================================
   Visual integrity runner (docs/ui-audit/REPORT.md).
   node tests/visual/run.mjs --base http://localhost:5180 --tier 1 --out <dir>
     [--routes home,chat] [--viewports phone-320,desktop-1440] [--themes light,dark] [--langs en,ckb]
     [--focus] [--assert] [--compare <beforeDir>]
   Writes <out>/<route>/<viewport>-<theme>-<lang>.png + .json and <out>/summary.json.
   Test-only: nothing here is imported by src/.
   ========================================================= */
import { mkdirSync, writeFileSync, existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { launchChrome, openPage, evaluate, goto, sleep } from './cdp.mjs'
import { preludeSource, diagnosticsSource, focusProbeSource } from './checks.mjs'
import { diffPng } from './png.mjs'
import { VIEWPORTS, GROUP_REPRESENTATIVES, TIER2_VIEWPORTS, TIER3_VIEWPORTS, THEMES, LANGS } from './matrix.mjs'

const argv = process.argv.slice(2)
const arg = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : true) : d }
const list = (v) => (typeof v === 'string' ? v.split(',').filter(Boolean) : null)

const BASE = arg('base', process.env.VISUAL_BASE || 'http://localhost:5180')
const OUT = arg('out', '/tmp/visual-out')
const TIER = Number(arg('tier', 1))
const routesMod = await import(arg('routes-file', './routes.mjs'))
const storageFor = routesMod.storageFor || ((lang, route) => ({}))
let routes = routesMod.ROUTES.filter(r => r.tier <= TIER)
if (list(arg('routes'))) routes = routesMod.ROUTES.filter(r => list(arg('routes')).includes(r.id))
const themes = list(arg('themes')) || THEMES
const langs = list(arg('langs')) || (TIER === 1 ? ['en', 'ckb', 'ar', 'kmr'] : ['en', 'ckb'])
const vpFor = (r) => list(arg('viewports')) || (r.tier === 1 ? GROUP_REPRESENTATIVES : r.tier === 2 ? TIER2_VIEWPORTS : TIER3_VIEWPORTS)
const doFocus = !!arg('focus', false)
const zoom = Number(arg('zoom', 1))          // 2 = 200 % zoom, 4 = 400 % (CSS px viewport shrinks accordingly)
const textScale = Number(arg('text-scale', 1)) // larger default font size
const forced = !!arg('forced-colors', false)

mkdirSync(OUT, { recursive: true })
const browser = await launchChrome({ port: Number(arg('port', 9301)), userDataDir: arg('profile', '/tmp/visual-chrome-' + process.pid) })
const summary = []
try {
  for (const r of routes) for (const vpId of vpFor(r)) for (const theme of themes) for (const lang of langs) {
    const vp = VIEWPORTS[vpId]
    const page = await openPage(browser)
    const problems = []
    const origin = new URL(BASE).origin
    page.on('Runtime.exceptionThrown', (p) => problems.push('pageerror: ' + (p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || '').split('\n')[0]))
    page.on('Runtime.consoleAPICalled', (p) => { if (p.type === 'error') problems.push('console: ' + (p.args || []).map(a => a.value ?? a.description ?? '').join(' ').slice(0, 200)) })
    page.on('Log.entryAdded', (p) => { if (p.entry.level === 'error' && (!p.entry.url || p.entry.url.startsWith(origin))) problems.push('log: ' + p.entry.text.slice(0, 200) + ' ' + (p.entry.url || '')) })
    const reqUrls = new Map()
    page.on('Network.requestWillBeSent', (p) => reqUrls.set(p.requestId, p.request.url))
    page.on('Network.loadingFailed', (p) => { const u = reqUrls.get(p.requestId) || ''; if (u.startsWith(origin) && !p.canceled) problems.push('requestfailed: ' + u + ' ' + p.errorText) })
    page.on('Network.responseReceived', (p) => { if (p.response.status >= 400 && p.response.url.startsWith(origin)) problems.push(p.response.status + ' ' + p.response.url) })

    await page.send('Emulation.setDeviceMetricsOverride', { width: Math.round(vp.w / zoom), height: Math.round(vp.h / zoom), deviceScaleFactor: vp.dpr * zoom, mobile: vp.mobile })
    await page.send('Emulation.setTouchEmulationEnabled', vp.mobile ? { enabled: true, maxTouchPoints: 5 } : { enabled: false })
    await page.send('Emulation.setEmulatedMedia', { features: [
      { name: 'prefers-color-scheme', value: theme }, { name: 'prefers-reduced-motion', value: 'reduce' },
      { name: 'forced-colors', value: forced ? 'active' : 'none' }] })
    if (textScale !== 1) await page.send('Page.setFontSizes', { fontSizes: { standard: Math.round(16 * textScale), fixed: Math.round(13 * textScale) } }).catch(() => {})
    const storage = { ...storageFor(lang, r, theme) }
    const mask = ['[data-visual-mask]', ...(r.mask || []), ...(routesMod.GLOBAL_MASK || [])]
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: preludeSource({ storage, maskSelectors: mask }) })

    const t0 = Date.now()
    await goto(page, BASE + r.path)
    try { await evaluate(page, 'document.fonts.ready.then(() => true)') } catch { /* page may navigate */ }
    for (const a of r.actions || []) {
      if (a.click) await evaluate(page, `(() => { const e = document.querySelector(${JSON.stringify(a.click)}); if (e) { e.click(); return true } return false })()`)
      if (a.focus) await evaluate(page, `(() => { const e = document.querySelector(${JSON.stringify(a.focus)}); if (e) { e.focus(); return true } return false })()`)
      if (a.type) await page.send('Input.insertText', { text: a.type })
      if (a.key) await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: a.key }).then(() => page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: a.key }))
      await sleep(a.wait || 400)
    }
    // Pre-scroll through the captured depth so lazily rendered content exists, then return to the top.
    const depth = Number(arg('depth', 3))
    const capH = await evaluate(page, `(async () => { const H = Math.min(document.documentElement.scrollHeight, innerHeight * ${depth}); for (let y = 0; y < H; y += Math.round(innerHeight * 0.8)) { scrollTo(0, y); await new Promise(r => setTimeout(r, 120)) } scrollTo(0, 0); await new Promise(r => setTimeout(r, 200)); return Math.min(document.documentElement.scrollHeight, innerHeight * ${depth}) })()`).catch(() => vp.h)
    await sleep(Number(arg('settle', 700)))
    let diag
    try { diag = await evaluate(page, diagnosticsSource({})) } catch (e) { diag = { error: String(e.message || e) } }

    // real rendered fonts for tagged samples (spec §4.4 / §5.6)
    try {
      const { root } = await page.send('DOM.getDocument', { depth: 0 })
      const { nodeIds } = await page.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector: '[data-vt-font]' })
      const fontsUsed = []
      for (const nodeId of nodeIds.slice(0, 12)) {
        const attrs = (await page.send('DOM.getAttributes', { nodeId })).attributes
        const tag = attrs[attrs.indexOf('data-vt-font') + 1]
        const { fonts } = await page.send('CSS.getPlatformFontsForNode', { nodeId })
        const [kind, declared, weight] = tag.split('|')
        fontsUsed.push({ kind, declared, weight, rendered: fonts.map(f => `${f.familyName}${f.isCustomFont ? '' : ' (system)'}×${f.glyphCount}`) })
      }
      if (diag && !diag.error) diag.fontsUsed = fontsUsed
    } catch (e) { if (diag && !diag.error) diag.fontsUsed = { error: String(e.message || e) } }

    let focus = null
    if (doFocus) {
      focus = []
      for (let i = 0; i < 30; i++) {
        await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 })
        await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 })
        await sleep(60)
        const f = await evaluate(page, focusProbeSource()).catch(() => null)
        if (f) focus.push(f)
      }
    }

    const shot = await page.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, fromSurface: true,
      clip: { x: 0, y: 0, width: Math.round(vp.w / zoom), height: Math.max(1, Math.round(capH || vp.h / zoom)), scale: 1 } }).catch(async () => page.send('Page.captureScreenshot', { format: 'png' }))
    const dir = join(OUT, r.id); mkdirSync(dir, { recursive: true })
    const base = `${vpId}${zoom !== 1 ? '-z' + zoom * 100 : ''}${textScale !== 1 ? '-t' + textScale * 100 : ''}${forced ? '-forced' : ''}-${theme}-${lang}`
    writeFileSync(join(dir, base + '.png'), Buffer.from(shot.data, 'base64'))
    const allow = routesMod.EXPECTED_MOCK_404 || []
    const expectedHit = (p) => allow.some(rx => rx.test(p))
    // a 404 to an allow-listed path also produces a browser "Failed to load resource" log line and an [api] console line
    const kept = [...new Set(problems)].filter(p => !expectedHit(p))
    const expected = [...new Set(problems)].filter(p => expectedHit(p))
    const rec = { route: r.id, path: r.path, viewport: vpId, theme, lang, expectDir: LANGS[lang], ms: Date.now() - t0, problems: kept, expectedMock404: expected, focus, ...diag }
    writeFileSync(join(dir, base + '.json'), JSON.stringify(rec, null, 1))
    summary.push({ key: `${r.id}/${base}`, clsGate: r.clsGate !== false, hScroll: rec.hScroll, overflow: rec.overflowOffenders?.length || 0, cls: rec.cls, undefinedVars: (rec.undefinedVars || []).filter(v => !(routesMod.RUNTIME_VARS || []).includes(v)).length, fallbackArabic: Array.isArray(rec.fontsUsed) ? rec.fontsUsed.filter(f => f.kind === 'arabic' && f.rendered.some(x => x.includes('(system)'))).length : 0, problems: rec.problems.length, lowContrast: rec.lowContrast?.length || 0, arabic: rec.arabicTypography?.length || 0, yellow: rec.yellow?.length || 0, unnamed: rec.unnamed?.length || 0, smallTargets: rec.smallTargets?.length || 0, covered: rec.coveredControls?.length || 0, clippedFixed: rec.clippedFixed?.length || 0, offCanvasFocusable: rec.offCanvasFocusable?.length || 0, dirOk: rec.dir === LANGS[lang], focusNoRing: focus ? focus.filter(f => !f.ring).length : null, focusObscured: focus ? focus.filter(f => f.obscured).length : null, error: rec.error || null })
    process.stdout.write(`${r.id} ${base} hscroll=${rec.hScroll} cls=${rec.cls} probs=${rec.problems.length}\n`)
    await page.close()
  }
} finally {
  await browser.close()
}
writeFileSync(join(OUT, 'summary.json'), JSON.stringify(summary, null, 1))

/* --compare <beforeDir>: pixel diff every PNG present in both. */
const cmp = arg('compare')
if (cmp) {
  const diffs = []
  for (const r of readdirSync(OUT, { withFileTypes: true }).filter(d => d.isDirectory())) for (const f of readdirSync(join(OUT, r.name)).filter(f => f.endsWith('.png') && !f.endsWith('.diff.png'))) {
    const before = join(cmp, r.name, f); if (!existsSync(before)) continue
    const d = diffPng(readFileSync(before), readFileSync(join(OUT, r.name, f)))
    if (d.changed) writeFileSync(join(OUT, r.name, f.replace('.png', '.diff.png')), d.image)
    diffs.push({ key: `${r.name}/${f}`, ratio: +d.ratio.toFixed(5), sizeChanged: d.sizeChanged })
  }
  writeFileSync(join(OUT, 'diff.json'), JSON.stringify(diffs, null, 1))
}

/* --assert: regression gate (spec §6.2) — exit 1 on any failure. */
if (arg('assert')) {
  /* The gate = the regression conditions this audit fixed (docs/ui-audit/REPORT.md §12). Report-only
     signals (coveredControls, arabicTypography, smallTargets) stay in the JSON for review: they include
     designed overlays and content-side cases that need a human verdict. */
  const fails = summary.filter(s => s.hScroll || s.clippedFixed || s.undefinedVars || s.problems || s.yellow || s.unnamed || s.lowContrast || s.fallbackArabic || !s.dirOk || (s.clsGate && s.cls > 0.1) || s.error)
  if (fails.length) { console.error('VISUAL ASSERT FAILED\n' + fails.map(f => JSON.stringify(f)).join('\n')); process.exit(1) }
  console.log(`visual assert ok (${summary.length} cases)`)
}
