#!/usr/bin/env node
/* =========================================================
   Post-card text overflow matrix (web-port brief §7.8) — the real PostCard,
   in installed Chrome over CDP, no dependencies. Test-only.

     vite --port 5182 &        # development server (the lab page is not part of the build)
     node tests/visual/post-card-overflow.mjs --base http://localhost:5182 [--assert]
       [--widths 320,360,390,768,1024,1440] [--dirs ltr,rtl] [--roots 16,24] [--stress 0,1] [--shells feed,center]
       [--out <dir>]            # writes summary.json (+ PNGs with --shots)
       [--shots]                # full-page screenshots for the review set
       [--only <fixture id>]

   For every width × direction × root font size × header stress × shell, and
   for every fixture card both COLLAPSED and EXPANDED, it asserts:

     1  the page does not scroll sideways
     2  the card does not scroll sideways (nothing hidden behind its clip)
     3  every element inside the card sits inside the card's box (±1 px)
     4  a clamped body shows at most the configured number of lines — and no
        sliver of the next line
     5  expanding shows all of the text and still passes 1–3
     6  "See more" is offered exactly when the collapsed text is cut
     7  each paragraph hugs the start edge of ITS OWN direction
     8  no text is cut sideways without an ellipsis
     9  no yellow in any computed colour (brand rule)

   Exit code 1 with --assert when anything fails.
   ========================================================= */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launchChrome, openPage, evaluate, goto, sleep } from './cdp.mjs'

const argv = process.argv.slice(2)
const arg = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : true) : d }
const nums = (v) => String(v).split(',').filter(Boolean).map(Number)
const strs = (v) => String(v).split(',').filter(Boolean)

const BASE = arg('base', process.env.VISUAL_BASE || 'http://localhost:5182')
const WIDTHS = nums(arg('widths', '320,360,390,768,1024,1440'))
const DIRS = strs(arg('dirs', 'ltr,rtl'))
const ROOTS = nums(arg('roots', '16,24'))
const STRESS = nums(arg('stress', '0,1'))
const SHELLS = strs(arg('shells', 'feed,center'))
const ONLY = arg('only', '')
const OUT = arg('out', '')
const SHOTS = !!arg('shots', false)
const ASSERT = !!arg('assert', false)
const HEIGHTS = { 320: 568, 360: 640, 390: 844, 768: 1024, 1024: 1366, 1440: 900 }

/* ---- the in-page measurement ------------------------------------------------
   One object per card. Rectangles are read with getBoundingClientRect / Range,
   so what is measured is what is painted. */
const MEASURE_JS = `(() => {
  const label = (el) => (typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\\s+/).join('.') : el.tagName.toLowerCase())
  const isRtlChar = (ch) => /[\\u0590-\\u08FF\\uFB1D-\\uFDFF\\uFE70-\\uFEFC]/.test(ch)
  const isLtrChar = (ch) => /[A-Za-z\\u00C0-\\u024F\\u0370-\\u03FF\\u0400-\\u04FF]/.test(ch)
  const firstStrong = (s) => { for (const ch of s) { if (isRtlChar(ch)) return 'rtl'; if (isLtrChar(ch)) return 'ltr' } return null }
  const hsl = (c) => { const m = c.match(/[0-9.]+/g); if (!m || m.length < 3) return null; if (m.length > 3 && Number(m[3]) === 0) return null
    const [r, g, b] = m.slice(0, 3).map(Number).map(v => v / 255); const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; if (!d) return null
    let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h = (h * 60 + 360) % 360
    const l = (mx + mn) / 2; return { h, s: d / (1 - Math.abs(2 * l - 1)), l } }

  /* Line boxes of a DOM range, grouped by their top edge. */
  const linesOf = (range) => {
    const rows = []
    for (const r of range.getClientRects()) {
      if (r.width < 0.5 || r.height < 0.5) continue
      /* Fragments of one line share a vertical centre even when their fonts differ in height. */
      const mid = (r.top + r.bottom) / 2
      let row = rows.find(x => Math.abs(x.mid - mid) < Math.max(4, r.height * 0.3))
      if (!row) { row = { mid, top: r.top, bottom: r.bottom, left: r.left, right: r.right }; rows.push(row) }
      row.top = Math.min(row.top, r.top); row.bottom = Math.max(row.bottom, r.bottom)
      row.left = Math.min(row.left, r.left); row.right = Math.max(row.right, r.right)
    }
    return rows.sort((a, b) => a.top - b.top)
  }

  const out = { innerWidth, pageOverflow: document.documentElement.scrollWidth - innerWidth, cards: [] }
  for (const sec of document.querySelectorAll('[data-case]')) {
    const card = sec.querySelector('.post-card'); if (!card) { out.cards.push({ id: sec.dataset.case, missing: true }); continue }
    const c = card.getBoundingClientRect()
    const escaping = new Set(), clipped = new Set(), yellow = new Set()
    for (const el of card.querySelectorAll('*')) {
      const r = el.getBoundingClientRect()
      if (r.width === 0 && r.height === 0) continue
      const cs = getComputedStyle(el)
      /* A screen-reader-only label is clipped to a 1px box on purpose: it is not painted, so it cannot overflow. */
      if (cs.position === 'absolute' && r.width <= 1.5 && r.height <= 1.5) continue
      /* What matters is what is PAINTED. A name cut by its own ellipsis box has a layout rectangle longer than that
         box, but none of the excess is drawn — so the rectangle is first cut down by every clipping ancestor BETWEEN
         the element and the card. The card's own clip is deliberately not applied: the card must not be what hides
         an overflow. */
      let left = r.left, right = r.right
      for (let a = el.parentElement; a && a !== card; a = a.parentElement) {
        if (!/hidden|clip|auto|scroll/.test(getComputedStyle(a).overflowX)) continue
        const ar = a.getBoundingClientRect(); left = Math.max(left, ar.left); right = Math.min(right, ar.right)
      }
      if (right > left && (left < c.left - 1 || right > c.right + 1)) escaping.add(label(el))
      /* Sideways clipping is only acceptable on a one-line label that says so with an ellipsis. */
      if (el.scrollWidth > el.clientWidth + 1 && /hidden|clip/.test(cs.overflowX) && el.clientWidth > 0) {
        const ok = cs.textOverflow === 'ellipsis' && cs.whiteSpace === 'nowrap'
        if (!ok && (el.textContent || '').trim()) clipped.add(label(el))
      }
      for (const p of ['color', 'backgroundColor', 'borderTopColor']) {
        const k = hsl(cs[p]); if (k && k.h >= 40 && k.h <= 70 && k.s >= 0.35 && k.l >= 0.2 && k.l <= 0.92) yellow.add(label(el) + ' ' + p + ' ' + cs[p])
      }
    }

    /* The card's own text box (the first one; a quoted original has its own further down). Before the fix the text
       box was .pc-body itself, which is what the second selector is for. */
    const body = card.querySelector('[data-post-text]') || card.querySelector('.pc-body')
    const more = card.querySelector('[data-post-text-toggle]') || card.querySelector('.pc-more')
    let text = null
    if (body) {
      const cs = getComputedStyle(body), b = body.getBoundingClientRect()
      const padT = parseFloat(cs.paddingTop) || 0, padB = parseFloat(cs.paddingBottom) || 0
      const padL = parseFloat(cs.paddingLeft) || 0, padR = parseFloat(cs.paddingRight) || 0
      const content = { left: b.left + padL, right: b.right - padR, top: b.top + padT, bottom: b.bottom - padB }
      const clampRaw = cs.webkitLineClamp || cs.getPropertyValue('-webkit-line-clamp') || cs.getPropertyValue('line-clamp')
      const clamp = /^\\d+$/.test(clampRaw) ? Number(clampRaw) : 0
      const whole = document.createRange(); whole.selectNodeContents(body)
      const rows = linesOf(whole)
      /* A line counts as SHOWN when any real part of it is inside the box the reader can see (the padding box). */
      const shown = rows.filter(l => l.top < b.bottom - 1 && l.bottom > b.top + 1)
      const full = rows.filter(l => l.bottom <= content.bottom + 1.5)
      const sliver = shown.length - full.length
      const cut = body.scrollHeight > body.clientHeight + 1

      /* Per-paragraph direction: a paragraph is the text between hard line breaks. */
      const nodes = []; const tw = document.createTreeWalker(body, NodeFilter.SHOW_TEXT); let at = 0
      for (let n = tw.nextNode(); n; n = tw.nextNode()) { nodes.push({ n, start: at, end: at + n.data.length }); at += n.data.length }
      const flat = nodes.map(x => x.n.data).join('')
      const locate = (off) => { for (const x of nodes) if (off <= x.end) return [x.n, Math.max(0, off - x.start)]; const l = nodes[nodes.length - 1]; return [l.n, l.n.data.length] }
      const misaligned = []
      let pos = 0
      for (const para of flat.split('\\n')) {
        const start = pos, end = pos + para.length; pos = end + 1
        const dir = firstStrong(para); if (!dir || !para.trim()) continue
        const r = document.createRange(); r.setStart(...locate(start)); r.setEnd(...locate(end))
        const pl = linesOf(r); if (!pl.length) continue
        const last = pl[pl.length - 1]
        const cw = content.right - content.left
        if (last.right - last.left >= cw - 8) continue            // a full line says nothing about alignment
        const gapStart = dir === 'rtl' ? content.right - last.right : last.left - content.left
        if (Math.abs(gapStart) > 2.5) misaligned.push(dir + ' paragraph ' + Math.round(gapStart) + 'px from its start edge: "' + para.slice(0, 18) + '…"')
      }
      text = {
        clamp, cut, lines: rows.length, shown: shown.length, full: full.length, sliver,
        hasMore: !!more, moreLabel: more ? (more.textContent || '').trim() : '', expandedAttr: more ? more.getAttribute('aria-expanded') : null,
        lineH: parseFloat(cs.lineHeight), fontSize: parseFloat(cs.fontSize), direction: cs.direction, textAlign: cs.textAlign,
        overflowWrap: cs.overflowWrap, misaligned,
      }
    }
    out.cards.push({
      id: sec.dataset.case, width: Math.round(c.width * 10) / 10,
      cardOverflow: card.scrollWidth - card.clientWidth,
      escaping: [...escaping], clipped: [...clipped], yellow: [...yellow], text,
    })
  }
  return out
})()`

const TOGGLE_ALL_JS = (want) => `(async () => {
  for (const b of document.querySelectorAll('[data-case] [data-post-text-toggle], [data-case] .pc-more')) {
    if (b.getAttribute('aria-expanded') !== '${want}') b.click()
  }
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
  return true
})()`

const failures = []
const fail = (ctx, id, check, detail) => failures.push({ ...ctx, card: id, check, detail })

function judge(ctx, m, phase) {
  if (m.pageOverflow > 0) fail(ctx, '(page)', '1 page scrolls sideways', `${phase}: +${m.pageOverflow}px`)
  for (const k of m.cards) {
    if (k.missing) { fail(ctx, k.id, '0 card did not render', phase); continue }
    if (k.cardOverflow > 0) fail(ctx, k.id, '2 card scrolls sideways', `${phase}: +${k.cardOverflow}px hidden`)
    if (k.escaping.length) fail(ctx, k.id, '3 element outside the card', `${phase}: ${k.escaping.slice(0, 6).join(' ')}`)
    if (k.clipped.length) fail(ctx, k.id, '8 text cut sideways, no ellipsis', `${phase}: ${k.clipped.slice(0, 6).join(' ')}`)
    if (k.yellow.length) fail(ctx, k.id, '9 yellow', `${phase}: ${k.yellow.slice(0, 3).join(' | ')}`)
    const t = k.text; if (!t) continue
    if (t.misaligned.length) fail(ctx, k.id, '7 paragraph on the wrong edge', `${phase}: ${t.misaligned[0]}`)
    if (phase === 'collapsed') {
      if (t.clamp && t.cut && t.shown > t.clamp) fail(ctx, k.id, '4 more lines shown than the clamp', `${t.shown} shown (${t.sliver} as a sliver), clamp ${t.clamp}`)
      if (t.cut && !t.hasMore) fail(ctx, k.id, '6 text is cut but there is no "See more"', `${t.lines} lines, ${t.full} fit`)
      if (!t.cut && t.hasMore) fail(ctx, k.id, '6 "See more" offered but nothing is hidden', `${t.lines} lines all visible`)
    } else {
      if (t.cut) fail(ctx, k.id, '5 expanded text is still cut', `${t.lines} lines, ${t.full} fit`)
    }
  }
}

if (OUT) mkdirSync(OUT, { recursive: true })
const browser = await launchChrome({ port: Number(arg('port', 9317)), userDataDir: arg('profile', '/tmp/post-card-chrome-' + process.pid) })
const consoleProblems = new Set()
const runs = []
let checked = 0
try {
  for (const shell of SHELLS) for (const dir of DIRS) for (const root of ROOTS) for (const stress of STRESS) {
    const page = await openPage(browser)
    const origin = new URL(BASE).origin
    page.on('Runtime.exceptionThrown', (p) => consoleProblems.add('pageerror: ' + (p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || '').split('\n')[0]))
    page.on('Log.entryAdded', (p) => { if (p.entry.level === 'error' && (p.entry.url || '').startsWith(origin)) consoleProblems.add('log: ' + p.entry.text.slice(0, 160) + ' ' + p.entry.url) })
    await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
    let loaded = false
    for (const w of WIDTHS) {
      const mobile = w <= 1024
      await page.send('Emulation.setDeviceMetricsOverride', { width: w, height: HEIGHTS[w] || 900, deviceScaleFactor: mobile ? 2 : 1, mobile })
      await page.send('Emulation.setTouchEmulationEnabled', mobile ? { enabled: true, maxTouchPoints: 5 } : { enabled: false })
      if (!loaded) {
        const q = new URLSearchParams({ dir, root: String(root), shell, stress: String(stress), ...(ONLY ? { only: ONLY } : {}) })
        await goto(page, `${BASE}/tests/visual/post-card-lab.html?${q}`)
        for (let i = 0; i < 100 && !(await evaluate(page, 'window.__lab && window.__lab.ready').catch(() => false)); i++) await sleep(100)
        /* The comment thread opens on a click and reads its (local) rows a tick later. */
        await evaluate(page, `(async () => { for (const s of document.querySelectorAll('[data-open-comments]')) { const b = s.querySelector('.pc-actions > button.pca, [data-action=\\"comment\\"]'); if (b) b.click() } await new Promise(r => setTimeout(r, 250)); return true })()`)
        loaded = true
      }
      await evaluate(page, TOGGLE_ALL_JS('false'))
      await sleep(60)
      const ctx = { shell, dir, root, stress, width: w }
      const collapsed = await evaluate(page, MEASURE_JS)
      judge(ctx, collapsed, 'collapsed')
      if (SHOTS && OUT && root === 16 && shell === 'feed' && (stress === 0 || w === 320 || w === 1440)) {
        /* The feed skips painting cards that are far off screen (content-visibility:auto), so a "beyond the viewport"
           capture shows them blank. For the picture only, the viewport is made as tall as the page; the measurements
           above and below are taken at the normal height, with the skipping in force, as a reader has it. */
        const scale = mobile ? 2 : 1
        const full = await evaluate(page, 'Math.ceil(document.documentElement.scrollHeight)')
        const tall = Math.min(full, Math.floor(16000 / scale))
        await page.send('Emulation.setDeviceMetricsOverride', { width: w, height: tall, deviceScaleFactor: scale, mobile })
        await sleep(250)
        const { data } = await page.send('Page.captureScreenshot', { format: 'png' })
        writeFileSync(join(OUT, `${shell}-${w}-${dir}-root${root}-stress${stress}.png`), Buffer.from(data, 'base64'))
        await page.send('Emulation.setDeviceMetricsOverride', { width: w, height: HEIGHTS[w] || 900, deviceScaleFactor: scale, mobile })
        await sleep(120)
      }
      await evaluate(page, TOGGLE_ALL_JS('true'))
      await sleep(60)
      const expanded = await evaluate(page, MEASURE_JS)
      judge(ctx, expanded, 'expanded')
      checked += collapsed.cards.length + expanded.cards.length
      runs.push({ ...ctx, collapsed, expanded })
    }
    await page.close()
  }
} finally {
  await browser.close()
}

/* ---- report ---- */
const combos = SHELLS.length * DIRS.length * ROOTS.length * STRESS.length * WIDTHS.length
const failingCombos = new Set(failures.map(f => `${f.shell}|${f.dir}|${f.root}|${f.stress}|${f.width}`)).size
const byCheck = {}
for (const f of failures) (byCheck[f.check] ||= []).push(f)
console.log(`post-card overflow matrix: ${combos} combinations, ${checked} card measurements`)
console.log(failures.length ? `FAILED: ${failures.length} findings in ${failingCombos} of ${combos} combinations` : 'PASSED: no findings')
for (const [check, list] of Object.entries(byCheck).sort()) {
  const cards = {}
  for (const f of list) (cards[f.card] ||= []).push(f)
  console.log(`\n  ${check}  — ${list.length}`)
  for (const [card, fl] of Object.entries(cards)) {
    const widths = [...new Set(fl.map(f => f.width))].sort((a, b) => a - b).join('/')
    const dirs = [...new Set(fl.map(f => f.dir))].join('+')
    console.log(`    ${card.padEnd(20)} ×${String(fl.length).padStart(3)}  w ${widths}  ${dirs}  e.g. ${fl[0].detail}`)
  }
}
if (consoleProblems.size) { console.log('\n  page errors:'); for (const p of consoleProblems) console.log('    ' + p) }
if (OUT) writeFileSync(join(OUT, 'summary.json'), JSON.stringify({ base: BASE, combos, checked, failingCombos, failures, consoleProblems: [...consoleProblems], runs }, null, 1))
if (ASSERT && (failures.length || consoleProblems.size)) process.exit(1)
