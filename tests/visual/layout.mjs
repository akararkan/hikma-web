#!/usr/bin/env node
/* =========================================================
   Media-layout browser checks (create-flow brief §6, §11): the real MediaLayoutView / MediaViewer / layout sheet,
   rendered on generated neutral pictures in installed Chrome (CDP, no dependencies). Test-only.

     vite --port 5182 &           # development server (tests/visual/layout-lab.html is not part of the build)
     node tests/visual/layout.mjs --base http://localhost:5182 [--widths 320,390,600,1280] [--assert]

   Asserts, per width and direction: the frame box equals what resolveMediaLayout says (the composer preview and the
   feed share it); no horizontal scroll; ORIGINAL pictures are not stretched; layout shift ≤ 0.1; no first-party console
   errors; every control has an accessible name; no yellow in any computed colour; the viewer shows the TRUE shape,
   is the top layer, closes on Esc and returns focus; carousel arrows follow the reading direction; the layout sheet
   opens, its options are a radio group the keyboard can drive, and Apply returns the choices.
   ========================================================= */
import { launchChrome, openPage, evaluate, goto } from './cdp.mjs'
import { preludeSource } from './checks.mjs'

const argv = process.argv.slice(2)
const arg = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : true) : d }
const BASE = arg('base', 'http://localhost:5182')
const WIDTHS = String(arg('widths', '320,390,600,1280')).split(',').map(Number)
const ASSERT = !!arg('assert', false)
const failures = []
const ok = (cond, msg) => { if (!cond) failures.push(msg) }

const CASES_JS = `(() => {
  const lab = window.__lab, out = { cases: [], overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth, cls: window.__cls || 0, unnamed: [], yellow: [] }
  for (const c of lab.cases) {
    const sec = document.querySelector('[data-case="' + c.i + '"]'); const frame = sec && sec.querySelector('.ml-frame')
    const exp = lab.expectedFor(c.i)
    const r = frame ? frame.getBoundingClientRect() : null
    const view = sec && sec.querySelector('.ml-view')
    const imgs = [...(sec ? sec.querySelectorAll('.ml-cell img') : [])].filter(i => !i.closest('.ml-backdrop') && i.naturalWidth)
    out.cases.push({
      i: c.i, name: c.name, treatment: exp.treatment, mode: exp.mode,
      expW: exp.frameWidth, expH: exp.frameHeight, gotW: r && r.width, gotH: r && r.height, dataTreatment: view && view.getAttribute('data-treatment'),
      stretched: exp.treatment === 'ORIGINAL' && exp.mode === 'SINGLE' ? imgs.map(i => { const b = i.getBoundingClientRect(); return Math.abs(b.width / b.height - i.naturalWidth / i.naturalHeight) / (i.naturalWidth / i.naturalHeight) }).filter(d => d > 0.03).length : 0,
    })
  }
  for (const b of document.querySelectorAll('.ml-view button, .ml-view [role=tab]')) {
    const name = (b.getAttribute('aria-label') || b.textContent || '').trim(); if (!name) out.unnamed.push(b.className)
  }
  const hue = (c) => { const m = c.match(/[0-9.]+/g); if (!m || m.length < 3) return null; const [r, g, bl] = m.slice(0, 3).map(Number).map(v => v / 255); const mx = Math.max(r, g, bl), mn = Math.min(r, g, bl), d = mx - mn; if (!d) return null; let h = mx === r ? ((g - bl) / d) % 6 : mx === g ? (bl - r) / d + 2 : (r - g) / d + 4; h = (h * 60 + 360) % 360; const l = (mx + mn) / 2; const s = d / (1 - Math.abs(2 * l - 1)); return { h, s, l } }
  for (const el of document.querySelectorAll('.ml-view *')) { const cs = getComputedStyle(el); for (const p of ['color', 'backgroundColor', 'borderTopColor']) { const k = hue(cs[p]); if (k && k.h >= 40 && k.h <= 70 && k.s > 0.35 && k.l > 0.15 && k.l < 0.95) out.yellow.push(String(el.className) + ' ' + p + ' ' + cs[p]) } }
  return out
})()`

const VIEWER_JS = `(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms))
  const lab = window.__lab; const out = {}
  const idx = lab.cases.findIndex(c => c.name.startsWith('9:16 phone photo defaults to FIT'))
  const btn = document.querySelector('[data-case="' + idx + '"] .ml-hit'); btn.focus(); btn.click(); await sleep(450)
  const mv = document.querySelector('.mv'); out.open = !!mv
  const img = mv && mv.querySelector('.mv-img')
  if (img) { const b = img.getBoundingClientRect(); out.ratioErr = Math.abs(b.width / b.height - img.naturalWidth / img.naturalHeight) / (img.naturalWidth / img.naturalHeight); out.inside = b.left >= -1 && b.top >= -1 && b.right <= innerWidth + 1 && b.bottom <= innerHeight + 1 }
  const el = document.elementFromPoint(innerWidth / 2, innerHeight / 2); out.top = !!(el && el.closest('.mv'))
  out.z = mv ? getComputedStyle(mv).zIndex : null
  out.dialog = mv ? mv.getAttribute('role') + ':' + mv.getAttribute('aria-modal') : null
  out.focusIn = !!(mv && mv.contains(document.activeElement))
  if (img) { img.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: innerWidth / 2, clientY: innerHeight / 2 })); await sleep(200); out.zoomed = /scale\\((?!1[,)])/.test(img.style.transform) }
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await sleep(300)
  out.closed = !document.querySelector('.mv'); out.focusBack = document.activeElement === btn
  return out
})()`

const CAROUSEL_JS = `(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms))
  const idx = window.__lab.cases.findIndex(c => c.name.startsWith('a 9:16 video after a square'))
  const frame = document.querySelector('[data-case="' + idx + '"] .ml-frame'); frame.focus()
  const before = frame.querySelector('.ml-counter').textContent
  const rtl = document.documentElement.dir === 'rtl'
  frame.dispatchEvent(new KeyboardEvent('keydown', { key: rtl ? 'ArrowLeft' : 'ArrowRight', bubbles: true })); await sleep(600)
  const after = frame.querySelector('.ml-counter').textContent
  frame.dispatchEvent(new KeyboardEvent('keydown', { key: rtl ? 'ArrowRight' : 'ArrowLeft', bubbles: true })); await sleep(600)
  return { before, after, back: frame.querySelector('.ml-counter').textContent, region: frame.getAttribute('aria-roledescription') }
})()`

const SHEET_JS = `(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms)); const lab = window.__lab, out = {}
  const items = [{ type: 'IMAGE', url: lab.picture(1080, 1920), width: 1080, height: 1920 }, { type: 'IMAGE', url: lab.picture(1000, 1000), width: 1000, height: 1000 }, { type: 'IMAGE', url: lab.picture(4000, 1000), width: 4000, height: 1000 }]
  const done = lab.openSheet(items); await sleep(900)
  const dlg = document.querySelector('[role=dialog]'); out.dialog = !!dlg
  out.tabs = document.querySelectorAll('.ls-tab').length
  const groups = document.querySelectorAll('[role=radiogroup]'); out.radiogroups = groups.length
  const first = groups[0].querySelector('[role=radio][aria-checked=true]'); out.firstChecked = first && first.textContent.slice(0, 24); first.focus()
  first.parentElement.parentElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); await sleep(200)
  out.afterKey = [...document.querySelectorAll('[role=radiogroup]')[0].querySelectorAll('[role=radio]')].map(r => r.getAttribute('aria-checked'))
  out.items = document.querySelectorAll('.ls-item').length
  out.altFields = document.querySelectorAll('.ls-alt').length
  const apply = [...document.querySelectorAll('.ls-foot button')].find(b => b.classList.contains('is-primary')); out.hasApply = !!apply
  apply.click(); await sleep(700)
  out.result = await Promise.race([done, sleep(1500).then(() => 'timeout')])
  out.closed = !document.querySelector('[role=dialog]')
  const again = lab.openSheet(items); await sleep(800)
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await sleep(800)
  out.escResult = await Promise.race([again, sleep(1500).then(() => 'timeout')])
  return out
})()`

const browser = await launchChrome({ port: Number(arg('port', 9304)), userDataDir: '/tmp/layout-lab-chrome-' + process.pid })
const report = { widths: {}, viewer: {}, carousel: {}, sheet: null }
try {
  for (const dir of ['ltr', 'rtl']) for (const w of WIDTHS) {
    const page = await openPage(browser)
    const problems = []
    page.on('Runtime.exceptionThrown', (e) => problems.push('exception: ' + (e.exceptionDetails?.exception?.description || e.exceptionDetails?.text)))
    page.on('Runtime.consoleAPICalled', (e) => { if (e.type === 'error') problems.push('console: ' + (e.args || []).map(a => a.value || a.description).join(' ')) })
    page.on('Network.responseReceived', (e) => { if (e.response.status >= 400 && e.response.url.startsWith(BASE) && !/favicon\.ico/.test(e.response.url)) problems.push(e.response.status + ' ' + e.response.url) })
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: preludeSource({ disableAnimations: true }) })
    await page.send('Emulation.setDeviceMetricsOverride', { width: w, height: 900, deviceScaleFactor: 1, mobile: w < 700 })
    await goto(page, `${BASE}/tests/visual/layout-lab.html?w=${w}&dir=${dir}${dir === 'rtl' ? '&lang=ar' : ''}`)
    await evaluate(page, 'document.fonts.ready.then(() => new Promise(r => setTimeout(r, 500)))')

    const res = await evaluate(page, CASES_JS)
    report.widths[`${dir}-${w}`] = { cases: res.cases.length, overflow: res.overflow, cls: +res.cls.toFixed(4), problems: problems.length, unnamed: res.unnamed.length, yellow: res.yellow.length }
    ok(!res.overflow, `${dir}@${w}: horizontal scroll`)
    ok(res.cls <= 0.1, `${dir}@${w}: layout shift ${res.cls.toFixed(3)} > 0.1`)
    ok(problems.length === 0, `${dir}@${w}: console/network problems: ${problems.slice(0, 3).join(' | ')}`)
    ok(res.unnamed.length === 0, `${dir}@${w}: unnamed controls: ${res.unnamed.join(',')}`)
    ok(res.yellow.length === 0, `${dir}@${w}: yellow found: ${res.yellow.slice(0, 2).join(' | ')}`)
    for (const c of res.cases) {
      if (c.expW == null || c.name === 'no items') continue
      ok(c.gotW != null, `${dir}@${w}: no frame for "${c.name}"`)
      if (c.gotW == null) continue
      ok(Math.abs(c.gotW - c.expW) <= 1.5 && Math.abs(c.gotH - c.expH) <= 1.5, `${dir}@${w}: "${c.name}" frame ${c.gotW.toFixed(1)}×${c.gotH.toFixed(1)} ≠ expected ${c.expW.toFixed(1)}×${c.expH.toFixed(1)}`)
      ok(c.dataTreatment === c.treatment, `${dir}@${w}: "${c.name}" treatment ${c.dataTreatment} ≠ ${c.treatment}`)
      ok(c.stretched === 0, `${dir}@${w}: "${c.name}" has a stretched picture`)
    }

    if (w === 390 || w === 1280) {
      const v = await evaluate(page, VIEWER_JS)
      report.viewer[`${dir}-${w}`] = v
      ok(v.open, `${dir}@${w}: viewer did not open`)
      ok(v.ratioErr < 0.02, `${dir}@${w}: viewer picture is not in its true shape (${v.ratioErr})`)
      ok(v.inside, `${dir}@${w}: viewer picture is outside the viewport`)
      ok(v.top, `${dir}@${w}: viewer is not the top layer`)
      ok(v.dialog === 'dialog:true', `${dir}@${w}: viewer is not a modal dialog`)
      ok(v.focusIn, `${dir}@${w}: focus did not move into the viewer`)
      ok(v.zoomed, `${dir}@${w}: double-click did not zoom`)
      ok(v.closed, `${dir}@${w}: Esc did not close the viewer`)
      ok(v.focusBack, `${dir}@${w}: focus did not return to the opener`)

      const k = await evaluate(page, CAROUSEL_JS)
      report.carousel[`${dir}-${w}`] = k
      ok(/1/.test(k.before) && /2/.test(k.after) && /1/.test(k.back), `${dir}@${w}: carousel arrows do not follow the reading direction (${JSON.stringify(k)})`)
      ok(k.region === 'carousel', `${dir}@${w}: carousel has no aria-roledescription`)
    }
    await page.close()
  }

  /* the layout sheet (three items: 9:16, 1:1, 4:1) */
  {
    const page = await openPage(browser)
    const problems = []
    page.on('Runtime.exceptionThrown', (e) => problems.push('exception: ' + (e.exceptionDetails?.exception?.description || e.exceptionDetails?.text)))
    await page.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
    await goto(page, `${BASE}/tests/visual/layout-lab.html?w=390&only=__none__`)
    const s = await evaluate(page, SHEET_JS)
    report.sheet = s
    ok(s.dialog, 'sheet: no dialog')
    ok(s.tabs === 3, `sheet: expected 3 preview tabs, got ${s.tabs}`)
    ok(s.radiogroups >= 2, `sheet: expected mode + frame radio groups, got ${s.radiogroups}`)
    ok(s.afterKey.filter(x => x === 'true').length === 1 && s.afterKey[1] === 'true', `sheet: the arrow key did not move the selection (${JSON.stringify(s.afterKey)})`)
    ok(s.items === 3 && s.altFields === 3, `sheet: per-item rows ${s.items}/${s.altFields}`)
    ok(s.result && s.result !== 'timeout' && Array.isArray(s.result.items) && s.result.items.length === 3 && s.result.mode === 'GRID', `sheet: Apply did not return the choices (${JSON.stringify(s.result)})`)
    ok(s.closed, 'sheet: did not close after Apply')
    ok(s.escResult === null, `sheet: Escape should resolve null (${JSON.stringify(s.escResult)})`)
    ok(problems.length === 0, 'sheet: page errors ' + problems.slice(0, 2).join(' | '))
    await page.close()
  }
} finally { await browser.close() }

console.log(JSON.stringify(report, null, 1))
if (failures.length) { console.log('\nFAILURES (' + failures.length + '):\n - ' + failures.slice(0, 60).join('\n - ')); if (ASSERT) process.exit(1) } else console.log('\nall media-layout browser checks passed')
