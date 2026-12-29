/* QuestionCard design + hover-rule checks (test-only; needs the dev server in MOCK mode):
     VITE_USE_MOCK=true npx vite --port 5180 &
     node tests/visual/qna-card.mjs --base http://localhost:5180 [--shots <dir>]
   Chrome over CDP, no dependencies, mock data only.
   Asserts (per language × width × theme where it makes sense):
     hover  touch emulation (hover:none, pointer:coarse): moving over / pressing a card changes NOTHING computed
            (border colour, shadow, cover transform, title underline, CTA background); mouse emulation: the border colour, the
            shadow and the cover zoom DO change.
     boxes  cover is 16:9; no-cover head is the same size as a cover (equal weight); all cards in a row have the same height and the
            footer sits at the same distance from the card bottom; the Answer button is ≥ 44 px tall on touch; title ≤ 3 lines,
            excerpt ≤ 2 lines; no sideways scroll; no yellow/green primary button.
     skel   the skeleton card has the same cover/head box as the real card.
   Screenshots (--shots): list-<lang>-<width>-<theme>.png and card-<…>.png. */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launchChrome, openPage, evaluate, goto, sleep } from './cdp.mjs'

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d }
const BASE = arg('base', 'http://localhost:5180')
const PORT = Number(arg('port', 9311))
const SHOTS = arg('shots', '')
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
let failed = 0
const ok = (name, cond, extra = '') => { if (!cond) failed++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  — ' + extra : ''}`) }

const prelude = (lang, theme) => `
  localStorage.setItem('ika_mock','on'); localStorage.setItem('ika_lang','${lang}'); localStorage.setItem('ika_mock_lang','${lang === 'ckb' ? 'ku' : lang}');
  localStorage.setItem('ika_token','mock-token'); localStorage.setItem('ika_user', JSON.stringify({id:'u-amina',userId:'u-amina',username:'amina.tahir'}));
  localStorage.setItem('ika_theme','${theme}'); localStorage.setItem('theme','${theme}');`

const SNAP = `(el => { const cs = getComputedStyle(el); const img = el.querySelector('.qc-cover-img'); const a = el.querySelector('.qc-title a'); const cta = el.querySelector('.qc-cta')
  return { border: cs.borderTopColor, shadow: cs.boxShadow, img: img ? getComputedStyle(img).transform : 'none', deco: a ? getComputedStyle(a).textDecorationLine : '', cta: cta ? getComputedStyle(cta).backgroundColor : '', tf: cs.transform } })`

async function session({ lang, width, height, theme, touch }) {
  const browser = await launchChrome({ port: PORT, userDataDir: `/tmp/nibras-qna-card-${lang}-${width}-${theme}-${touch ? 't' : 'm'}-${process.pid}` })
  const page = await openPage(browser)
  const errors = []
  page.on('Runtime.exceptionThrown', e => errors.push(e.exceptionDetails?.exception?.description || e.exceptionDetails?.text))
  await page.send('Page.addScriptToEvaluateOnNewDocument', { source: prelude(lang, theme) })
  await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: !!touch })
  if (touch) {
    await page.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
    await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'hover', value: 'none' }, { name: 'pointer', value: 'coarse' }, { name: 'any-hover', value: 'none' }, { name: 'any-pointer', value: 'coarse' }] })
  } else {
    await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'hover', value: 'hover' }, { name: 'pointer', value: 'fine' }, { name: 'any-hover', value: 'hover' }, { name: 'any-pointer', value: 'fine' }] })
  }
  return { browser, page, errors }
}
const shot = async (page, name, clip) => {
  if (!SHOTS) return
  const s = await page.send('Page.captureScreenshot', { format: 'png', ...(clip ? { clip: { ...clip, scale: 1 } } : {}) })
  writeFileSync(join(SHOTS, name + '.png'), Buffer.from(s.data, 'base64'))
}
const center = (page, sel) => evaluate(page, `(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; e.scrollIntoView({block:'center'}); const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height, left: r.left, top: r.top } })()`)

const MATRIX = [
  { lang: 'en', width: 390, height: 844, theme: 'light', touch: true },
  { lang: 'en', width: 390, height: 844, theme: 'dark', touch: true },
  { lang: 'ckb', width: 390, height: 844, theme: 'light', touch: true },
  { lang: 'en', width: 320, height: 640, theme: 'light', touch: true },
  { lang: 'en', width: 1280, height: 900, theme: 'light', touch: false },
  { lang: 'en', width: 1280, height: 900, theme: 'dark', touch: false },
  { lang: 'ckb', width: 1280, height: 900, theme: 'light', touch: false },
  { lang: 'en', width: 1600, height: 900, theme: 'light', touch: false, grid: true },
]

for (const m of MATRIX) {
  const { browser, page, errors } = await session(m)
  const tag = `${m.lang}@${m.width}/${m.theme}/${m.touch ? 'touch' : 'mouse'}${m.grid ? '/grid' : ''}`
  try {
    if (m.grid) await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.setItem('ika_view_qna','grid'); localStorage.setItem('ika_view_mode_qna','grid')` })
    await goto(page, `${BASE}/qna`, { idleMs: 900 })
    await sleep(500)
    if (m.theme === 'dark') { await evaluate(page, `document.documentElement.setAttribute('data-theme','dark')`); await sleep(200) }
    if (m.grid) {
      await evaluate(page, `(() => { const b = [...document.querySelectorAll('button')].find(b => /grid/i.test(b.getAttribute('aria-label') || '')); b && b.click() })()`); await sleep(400)
    }
    const n = await evaluate(page, 'document.querySelectorAll(".qc:not(.qc-skel)").length')
    ok(`${tag} cards render`, n >= 3, `${n}`)

    // —— boxes ——
    const geo = await evaluate(page, `(() => {
      const cards = [...document.querySelectorAll('.qc:not(.qc-skel):not(.qc-compact)')]
      const cov = document.querySelector('.qc .qc-cover:not(.skel):not(.small)'), head = document.querySelector('.qc .qc-head:not(.skel)')
      const rc = cov && cov.getBoundingClientRect(), rh = head && head.getBoundingClientRect()
      const lines = (el) => el ? Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)) : 0
      // rows: group by top
      const rows = {}; cards.forEach(c => { const r = c.getBoundingClientRect(); (rows[Math.round(r.top + scrollY)] ||= []).push({ h: Math.round(r.height), foot: Math.round(r.bottom - c.querySelector('.qc-foot').getBoundingClientRect().bottom) }) })
      const uneven = Object.values(rows).filter(r => r.length > 1 && (new Set(r.map(x => x.h)).size > 1 || new Set(r.map(x => x.foot)).size > 1)).length
      const cols = new Set(cards.map(c => Math.round(c.getBoundingClientRect().left))).size
      const cta = document.querySelector('.qc-cta'); const bg = cta && getComputedStyle(cta).backgroundColor
      return { ratio: rc ? rc.width / rc.height : 0, wC: rc && rc.width, hC: rc && rc.height, wH: rh && rh.width, hH: rh && rh.height,
        maxTitle: Math.max(...cards.map(c => lines(c.querySelector('.qc-title')))), maxText: Math.max(0, ...cards.map(c => lines(c.querySelector('.qc-text')))),
        uneven, cols, ctaH: cta ? cta.getBoundingClientRect().height : 0, bg, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        ctaColor: cta && getComputedStyle(cta).color }
    })()`)
    ok(`${tag} cover is 16:9`, Math.abs(geo.ratio - 16 / 9) < 0.03, geo.ratio.toFixed(3))
    ok(`${tag} no-cover head has the cover's box`, geo.wH && Math.abs(geo.wH - geo.wC) < 1.5 && Math.abs(geo.hH - geo.hC) < 1.5, `cover ${Math.round(geo.wC)}×${Math.round(geo.hC)} head ${Math.round(geo.wH)}×${Math.round(geo.hH)}`)
    ok(`${tag} title ≤ 3 lines, excerpt ≤ 2 lines`, geo.maxTitle <= 3 && geo.maxText <= 2, `${geo.maxTitle}/${geo.maxText}`)
    ok(`${tag} rows are equal height with the footer pinned`, geo.uneven === 0, `${geo.uneven} uneven rows`)
    ok(`${tag} no sideways scroll`, geo.overflow <= 1, `${geo.overflow}px`)
    ok(`${tag} Answer button is Oxford blue on white text`, /rgb\(0, 33, 71\)|rgb\(31, 78, 126\)/.test(geo.bg) && geo.ctaColor === 'rgb(255, 255, 255)', `${geo.bg} / ${geo.ctaColor}`)
    if (m.touch) ok(`${tag} Answer button ≥ 44px tall on touch`, geo.ctaH >= 43.5, `${geo.ctaH}px`)
    if (m.grid) ok(`${tag} grid shows 2–3 columns`, geo.cols >= 2 && geo.cols <= 3, `${geo.cols} columns`)
    await shot(page, `list-${tag.replace(/[@/]/g, '-')}`)

    // —— hover rule ——
    const sel = '.qc.has-cover:not(.qc-skel)'
    await center(page, sel); await sleep(900)          // smooth scrolling may be on: let it settle, then measure
    const c = await center(page, sel)
    await sleep(300)
    if (c) {
      await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 2, y: 2 })
      await sleep(250)
      const before = await evaluate(page, `(${SNAP})(document.querySelector('${sel}'))`)
      if (m.touch) {
        await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: c.x, y: c.y + 20 })   // :hover first (touch suppresses mouse events)
        await sleep(300)
        const hoverOnly = await evaluate(page, `(${SNAP})(document.querySelector('${sel}'))`)
        await page.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: c.x, y: c.y + 20 }] })
        await sleep(300)
        const pressed = await evaluate(page, `(${SNAP})(document.querySelector('${sel}'))`)
        const during = JSON.stringify(hoverOnly) === JSON.stringify(before) ? pressed : hoverOnly
        ok(`${tag} touch press/hover changes nothing`, JSON.stringify(before) === JSON.stringify(during), JSON.stringify(before) === JSON.stringify(during) ? '' : JSON.stringify({ before, during }))
        await page.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] })
      } else {
        await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: c.x, y: c.y + 20 })
        await sleep(700)
        const after = await evaluate(page, `(${SNAP})(document.querySelector('${sel}'))`)
        ok(`${tag} mouse hover raises the card (border, shadow, cover zoom)`, after.border !== before.border && after.shadow !== before.shadow && after.img !== before.img, JSON.stringify({ b: before.border, a: after.border, i: after.img }))
        await shot(page, `hover-${tag.replace(/[@/]/g, '-')}`)
      }
    } else ok(`${tag} found a cover card`, false)

    // card close-up (first cover card and first no-cover card)
    for (const [k, sel2] of [['cover', '.qc.has-cover:not(.qc-skel)'], ['nocover', '.qc.no-cover:not(.qc-skel)']]) {
      await evaluate(page, `(() => { const e = document.querySelector('${sel2}'); if (e) e.scrollIntoView({ block: 'center', behavior: 'instant' }) })()`)
      await sleep(500)
      await shot(page, `card-${k}-${tag.replace(/[@/]/g, '-')}`)
    }
    ok(`${tag} no page errors`, errors.length === 0, errors.join(' | ').slice(0, 200))
  } finally { await browser.close() }
}

// the SHARED `.qna-card` shell (Feed question card, Explore hits, tag rows): same hover rule as `.qc` — on touch a press/hover
// changes nothing computed (border, shadow, transform, title colour, the ::before hairline); with a mouse it may.
const SNAP2 = `(el => { const cs = getComputedStyle(el), h3 = el.querySelector('h3, .x-hit-title, .qna-title'), bf = getComputedStyle(el, '::before')
  return { border: cs.borderTopColor, shadow: cs.boxShadow, tf: cs.transform, h3: h3 ? getComputedStyle(h3).color : '', before: bf.opacity } })`
for (const theme of ['light', 'dark']) {
  for (const route of ['/', '/explore?q=question', '/tag/hadith']) {
    const m = { lang: 'en', width: 390, height: 844, theme, touch: true }
    const { browser, page, errors } = await session(m)
    const tag = `qna-card ${route} ${theme}/touch`
    try {
      await goto(page, `${BASE}${route}`, { idleMs: 900 })
      await sleep(900)
      if (theme === 'dark') { await evaluate(page, `document.documentElement.setAttribute('data-theme','dark')`); await sleep(200) }
      const sel = '.qna-card:not(.x-skel):not(.x-hit-person):not(.x-hit-sound)'
      let c2 = null
      for (let i = 0; i < 4; i++) { c2 = await center(page, sel); await sleep(700) }   // smooth scroll + lazy content above may still be moving the card
      c2 = await center(page, sel); await sleep(300)
      if (!c2) { ok(`${tag} found a .qna-card`, false); continue }
      await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 2, y: 2 }); await sleep(250)
      const before = await evaluate(page, `(${SNAP2})(document.querySelector('${sel}'))`)
      // the :hover state itself (a touch screen leaves the last tapped element "hovered"): move the pointer onto the card FIRST —
      // an active touch sequence suppresses the mouse events — then press as well; neither may change anything computed.
      await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: c2.x, y: c2.y })
      await sleep(350)
      const hovered = await evaluate(page, `document.querySelector('${sel}').matches(':hover')`)
      const hoverOnly = await evaluate(page, `(${SNAP2})(document.querySelector('${sel}'))`)
      await page.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: c2.x, y: c2.y }] })
      await sleep(350)
      const pressed = await evaluate(page, `(${SNAP2})(document.querySelector('${sel}'))`)
      await page.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] })
      const during = JSON.stringify(hoverOnly) === JSON.stringify(before) ? pressed : hoverOnly
      ok(`${tag} the card really is in :hover state during the check`, hovered === true)
      const same = JSON.stringify(before) === JSON.stringify(during)
      ok(`${tag} press/hover changes nothing`, same, same ? '' : JSON.stringify({ before, during }))
      ok(`${tag} no page errors`, errors.length === 0, errors.join(' | ').slice(0, 200))
    } finally { await browser.close() }
  }
}

// skeleton geometry equals the real card's media box
{
  const { browser, page } = await session({ lang: 'en', width: 390, height: 844, theme: 'light', touch: true })
  try {
    await goto(page, `${BASE}/qna`, { idleMs: 0 })
    const sk = await evaluate(page, `(async () => { for (let i = 0; i < 40; i++) { const e = document.querySelector('.qc-skel .qc-cover'); if (e) { const r = e.getBoundingClientRect(); return { w: r.width, h: r.height } } await new Promise(r => setTimeout(r, 25)) } return null })()`)
    await sleep(1500)
    const real = await evaluate(page, `(() => { const e = document.querySelector('.qc:not(.qc-skel) .qc-cover'); const r = e && e.getBoundingClientRect(); return r && { w: r.width, h: r.height } })()`)
    if (sk && real) ok('skeleton cover box equals the real cover box', Math.abs(sk.w - real.w) < 1.5 && Math.abs(sk.h - real.h) < 1.5, `${JSON.stringify(sk)} vs ${JSON.stringify(real)}`)
    else console.log('SKIP  skeleton window not caught (mock answered too fast)', JSON.stringify({ sk, real }))
  } finally { await browser.close() }
}
console.log(failed ? `\n${failed} FAILED` : '\nall passed')
process.exit(failed ? 1 : 0)
