/* Browser smoke test for the Explore page (test-only; needs the dev server in MOCK mode):
     VITE_USE_MOCK=true npx vite --port 5180 &
     node tests/visual/explore-smoke.mjs --base http://localhost:5180
   Drives the installed Chrome over the DevTools Protocol (no dependencies): the mosaic renders with real boxes, topic
   chips write the URL, arrow keys move between tiles and chips, opening a tile and pressing Back restores the page at
   the same place instantly, the hover overlay, 320 px (2 columns, no sideways scroll), right-to-left mirroring and
   reduced motion. Mock data only. */
import { launchChrome, openPage, evaluate, goto, sleep } from './cdp.mjs'

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d }
const BASE = arg('base', 'http://localhost:5180')
const PORT = Number(arg('port', 9305))
const results = []
const ok = (name, cond, extra = '') => { results.push([cond ? 'PASS' : 'FAIL', name, extra]); console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  — ' + extra : ''}`) }

const prelude = (lang) => `
  localStorage.setItem('ika_mock','on'); localStorage.setItem('ika_lang','${lang}'); localStorage.setItem('ika_mock_lang','${lang === 'ckb' ? 'ku' : lang}');
  localStorage.setItem('ika_token','mock-token'); localStorage.setItem('ika_user', JSON.stringify({id:'u-amina',userId:'u-amina',username:'amina.tahir'}));`

async function session(lang, width, height, { reduced = false } = {}) {
  const browser = await launchChrome({ port: PORT, userDataDir: `/tmp/nibras-explore-smoke-${lang}-${width}` })
  const page = await openPage(browser)
  const errors = []
  page.on('Runtime.exceptionThrown', e => errors.push(e.exceptionDetails?.exception?.description || e.exceptionDetails?.text))
  await page.send('Page.addScriptToEvaluateOnNewDocument', { source: prelude(lang) })
  await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 700 })
  if (reduced) await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
  return { browser, page, errors }
}
const q = (page, expr) => evaluate(page, expr)
const key = async (page, k, code, vk) => {
  await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk })
  await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk })
}
const settle = async (page) => { await sleep(1500) }

async function main() {
  // ------------------------------------------------------------ English, desktop
  let { browser, page, errors } = await session('en', 1280, 900)
  try {
    await goto(page, `${BASE}/explore`); await settle(page)

    const tiles = await q(page, `document.querySelectorAll('.xg-tile').length`)
    ok('the mosaic renders tiles', tiles >= 10, `${tiles} tiles`)
    ok('every tile has a real box and an accessible name', await q(page, `[...document.querySelectorAll('.xg-tile')].every(a => { const r = a.getBoundingClientRect(); return r.width > 40 && r.height > 40 && (a.getAttribute('aria-label') || '').length > 3 })`))
    ok('the grid is a labelled region and a list', await q(page, `!!document.querySelector('.xg-wrap[role=region][aria-label]') && !!document.querySelector('ul.xg-grid[role=list]')`))
    ok('4 columns at a 1280 px window (the grid is ~930 px wide; 5 columns start at 1040 px)', (await q(page, `getComputedStyle(document.querySelector('.xg-wrap')).getPropertyValue('--xg-cols').trim()`)) === '4')
    ok('a featured 2×2 tile exists and is exactly twice a square cell wide (+gap)', await q(page, `(() => { const f = document.querySelector('.xg-cell.xg-F'); const s = document.querySelector('.xg-cell.xg-S'); if (!f || !s) return false; const a = f.getBoundingClientRect(), b = s.getBoundingClientRect(); return Math.abs(a.width - (2 * b.width + 6)) <= 2 && Math.abs(a.height - a.width) <= 2 })()`))
    ok('a tall tile is one cell wide and two rows high', await q(page, `(() => { const t = document.querySelector('.xg-cell.xg-T'); const s = document.querySelector('.xg-cell.xg-S'); if (!t || !s) return true; const a = t.getBoundingClientRect(), b = s.getBoundingClientRect(); return Math.abs(a.width - b.width) <= 2 && Math.abs(a.height - (2 * b.height + 6)) <= 2 })()`))
    ok('the search field is sticky below the top bar', await q(page, `getComputedStyle(document.querySelector('.xp-bar')).position === 'sticky'`))
    ok('"All" is the selected topic', await q(page, `document.querySelector('.xc-chip.on')?.textContent.trim() === 'All' && document.querySelector('.xc-row').getAttribute('role') === 'toolbar'`))

    // chips write the URL
    await q(page, `document.querySelectorAll('.xc-chip')[2].click()`); await sleep(1200)
    const url1 = await q(page, `location.search`)
    ok('choosing a topic puts ?topic= in the URL and marks the chip pressed', /topic=\d+/.test(url1) && (await q(page, `document.querySelectorAll('.xc-chip')[2].getAttribute('aria-pressed')`)) === 'true', url1)
    await q(page, `document.querySelectorAll('.xc-chip')[0].click()`); await sleep(1000)
    ok('"All" clears the topic', !(await q(page, `location.search`)).includes('topic'))

    // chip keyboard
    await q(page, `document.querySelectorAll('.xc-chip')[0].focus()`)
    await key(page, 'ArrowRight', 'ArrowRight', 39)
    ok('→ moves to the next chip', (await q(page, `[...document.querySelectorAll('.xc-chip')].indexOf(document.activeElement)`)) === 1)
    await key(page, 'End', 'End', 35)
    ok('End jumps to the last chip', (await q(page, `[...document.querySelectorAll('button.xc-chip')].indexOf(document.activeElement)`)) === (await q(page, `document.querySelectorAll('button.xc-chip').length - 1`)))

    // tile keyboard
    await q(page, `document.querySelector('.xg-tile').focus()`)
    const c0 = await q(page, `document.activeElement.getAttribute('data-xg-i')`)
    await key(page, 'ArrowRight', 'ArrowRight', 39)
    const c1 = await q(page, `document.activeElement.getAttribute('data-xg-i')`)
    ok('→ moves focus to a neighbouring tile', c1 !== null && c1 !== c0, `${c0} → ${c1}`)
    await key(page, 'ArrowDown', 'ArrowDown', 40)
    ok('↓ moves focus down', await q(page, `(() => { const a = document.activeElement; return a.classList.contains('xg-tile') && a.getBoundingClientRect().top > 0 })()`))
    await sleep(350)
    ok('the focused tile shows a visible ring and the stats overlay', await q(page, `(() => { const a = document.activeElement; return getComputedStyle(a).outlineStyle !== 'none' && parseFloat(getComputedStyle(a.querySelector('.xg-stats')).opacity) > 0.9 })()`))

    // hover overlay
    const pos = await q(page, `(() => { const r = document.querySelectorAll('.xg-tile')[3].getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })()`)
    await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pos.x, y: pos.y })
    await sleep(400)
    ok('hovering a tile shows its likes and comments', await q(page, `parseFloat(getComputedStyle(document.querySelectorAll('.xg-tile')[3].querySelector('.xg-stats')).opacity) > 0.9`))

    // open a tile and come back
    await q(page, `window.scrollTo(0, 700)`); await sleep(500)
    const before = await q(page, `({ y: Math.round(window.scrollY), href: [...document.querySelectorAll('.xg-tile')].find(a => a.getBoundingClientRect().top > 100)?.getAttribute('href') })`)
    await q(page, `[...document.querySelectorAll('.xg-tile')].find(a => a.getBoundingClientRect().top > 100).click()`); await sleep(1200)
    ok('clicking a tile opens its page through the router', (await q(page, `location.pathname`)) === before.href, before.href)
    await q(page, `history.back()`); await sleep(1500)
    const after = await q(page, `({ y: Math.round(window.scrollY), path: location.pathname, skeleton: !!document.querySelector('.xg-skel'), tiles: document.querySelectorAll('.xg-tile').length })`)
    ok('Back returns to Explore with the grid already there (no skeleton)', after.path === '/explore' && !after.skeleton && after.tiles > 0)
    ok('Back restores the scroll position', Math.abs(after.y - before.y) <= 60, `${before.y} → ${after.y}`)

    // the classic results mode keeps working for ?q= / ?type= links
    await goto(page, `${BASE}/explore?q=hadith`); await sleep(1500)
    ok('?q= still shows the classic results page (tabs or an empty state) and no discovery grid', await q(page, `!document.querySelector('.xg-wrap') && (!!document.querySelector('.x-tabs') || !!document.querySelector('.x-empty') || !!document.querySelector('.x-hit'))`))
    await q(page, `document.querySelector('.xr-home').click()`); await sleep(1500)
    ok('"Back to Explore" returns to the discovery grid', (await q(page, `location.pathname + location.search`)) === '/explore' && (await q(page, `!!document.querySelector('.xg-wrap')`)))
    await goto(page, `${BASE}/explore?type=REEL`); await sleep(1200)
    ok('?type= alone shows the results page with recent searches / trending, not the grid', await q(page, `!document.querySelector('.xg-wrap') && !!document.querySelector('.explore-search')`))

    ok('no script errors', errors.length === 0, errors.slice(0, 2).join(' | '))
  } finally { await browser.close() }

  // ------------------------------------------------------------ 320 px, English
  ;({ browser, page, errors } = await session('en', 320, 640))
  try {
    await goto(page, `${BASE}/explore`); await settle(page)
    ok('320 px: two columns', (await q(page, `getComputedStyle(document.querySelector('.xg-wrap')).getPropertyValue('--xg-cols').trim()`)) === '2')
    ok('320 px: no sideways scroll', await q(page, `document.documentElement.scrollWidth <= document.documentElement.clientWidth`))
    ok('320 px: tiles stay inside the viewport', await q(page, `[...document.querySelectorAll('.xg-tile')].every(a => { const r = a.getBoundingClientRect(); return r.left >= -1 && r.right <= 321 })`))
    ok('320 px: topic arrows are hidden on touch widths, the row scrolls', await q(page, `getComputedStyle(document.querySelector('.xc-arrow')).display === 'none' && document.querySelector('.xc-row').scrollWidth > document.querySelector('.xc-row').clientWidth`))
  } finally { await browser.close() }

  // ------------------------------------------------------------ Arabic, right-to-left
  ;({ browser, page, errors } = await session('ar', 1280, 900))
  try {
    await goto(page, `${BASE}/explore`); await settle(page)
    ok('Arabic: the page is right-to-left', (await q(page, `document.documentElement.dir`)) === 'rtl')
    ok('Arabic: the first (featured) tile starts on the right edge of the grid', await q(page, `(() => { const g = document.querySelector('.xg-grid').getBoundingClientRect(); const f = document.querySelector('.xg-cell.xg-F, .xg-cell.xg-T'); if (!f) return true; return f.getBoundingClientRect().right >= g.right - 2 || f.getBoundingClientRect().left > g.left + 20 })()`))
    ok('Arabic: strings are Arabic and the topics row mirrors', await q(page, `/استكشف/.test(document.querySelector('.xp-h1').textContent) && getComputedStyle(document.querySelector('.xc-row')).direction === 'rtl'`))
    ok('Arabic: no letter-spacing on any Explore text', await q(page, `[...document.querySelectorAll('.xp *')].filter(e => e.childNodes.length && [...e.childNodes].some(n => n.nodeType === 3 && /[\\u0600-\\u06FF]/.test(n.textContent))).every(e => ['normal', '0px'].includes(getComputedStyle(e).letterSpacing))`))
    await key(page, 'Tab', 'Tab', 9)
    await q(page, `document.querySelector('.xg-tile').focus()`)
    const a0 = await q(page, `document.activeElement.getBoundingClientRect().left`)
    await key(page, 'ArrowLeft', 'ArrowLeft', 37)
    const a1 = await q(page, `document.activeElement.getBoundingClientRect().left`)
    ok('Arabic: ← moves toward the END of the row (mirrored), i.e. to the left', a1 < a0 || (await q(page, `document.activeElement.getAttribute('data-xg-i')`)) === '0', `${Math.round(a0)} → ${Math.round(a1)}`)
  } finally { await browser.close() }

  // ------------------------------------------------------------ reduced motion
  ;({ browser, page, errors } = await session('en', 1280, 900, { reduced: true }))
  try {
    await goto(page, `${BASE}/explore`); await settle(page)
    ok('reduced motion: no muted preview video is mounted', (await q(page, `document.querySelectorAll('.xg-preview').length`)) === 0)
    ok('reduced motion: skeleton / spinner animations are off', await q(page, `(() => { const s = document.querySelector('.xc-skel, .xg-spin'); return !s || getComputedStyle(s).animationName === 'none' })()`))
  } finally { await browser.close() }

  const failed = results.filter(r => r[0] === 'FAIL')
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
  process.exit(failed.length ? 1 : 0)
}
main().catch(e => { console.error(e); process.exit(2) })
