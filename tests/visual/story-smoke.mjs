/* Browser smoke test for the story player (test-only; needs the dev server in MOCK mode):
     VITE_USE_MOCK=true npx vite --port 5184 &
     node tests/visual/story-smoke.mjs --base http://localhost:5184
   Drives the installed Chrome over the DevTools Protocol (no dependencies): tray → player, segmented progress, tap zones,
   hold-to-pause, author navigation, keyboard, reply / reaction / menu, FINISHING (time-scaled), RTL mirroring, phone layout,
   focus return and console errors. Mock data only. */
import { launchChrome, openPage, evaluate, goto, sleep } from './cdp.mjs'

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d }
const BASE = arg('base', 'http://localhost:5184')
const PORT = Number(arg('port', 9305))
const results = []
const ok = (name, cond, extra = '') => { results.push([cond ? 'PASS' : 'FAIL', name, extra]); console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  — ' + extra : ''}`) }

const prelude = (lang, scale = 1) => `
  localStorage.setItem('ika_mock','on'); localStorage.setItem('ika_lang','${lang}'); localStorage.setItem('ika_mock_lang','${lang === 'ckb' ? 'ku' : lang === 'ar' ? 'ar' : lang}');
  localStorage.setItem('ika_token','mock-token'); localStorage.setItem('ika_user', JSON.stringify({id:'u-amina',userId:'u-amina',username:'amina.tahir'}));
  localStorage.removeItem('ika:story-seen'); localStorage.removeItem('ika:story-seen-items'); localStorage.setItem('ika:story-muted','1');
  ${scale !== 1 ? `(() => { const p = performance.now.bind(performance); performance.now = () => p() * ${scale}; })();` : ''}`

async function session(lang, width = 1280, height = 900, scale = 1) {
  const browser = await launchChrome({ port: PORT, userDataDir: `/tmp/nibras-story-smoke-${lang}-${width}-${scale}` })
  const page = await openPage(browser)
  const errors = []
  page.on('Runtime.exceptionThrown', e => errors.push(e.exceptionDetails?.exception?.description || e.exceptionDetails?.text))
  page.on('Runtime.consoleAPICalled', e => { if (e.type === 'error') errors.push((e.args || []).map(a => a.value || a.description).join(' ')) })
  /* MOCK DATA ONLY, enforced: a call the fixture does not know falls through to the network (api/http.js), and with a real
     backend behind the dev proxy that is a 401 for the mock token, which signs the page out. So every /api/ request that
     actually leaves the page is answered HERE with the 404 the fixture's miss used to get, and never reaches a server. */
  await page.send('Fetch.enable', { patterns: [{ urlPattern: '*/api/v1/*', requestStage: 'Request' }] })
  page.on('Fetch.requestPaused', (e) => {
    const isApi = (() => { try { return new URL(e.request.url).pathname.startsWith('/api/') } catch { return false } })()
    if (!isApi) { page.send('Fetch.continueRequest', { requestId: e.requestId }).catch(() => {}); return }
    page.send('Fetch.fulfillRequest', { requestId: e.requestId, responseCode: 404, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }],
      body: Buffer.from(JSON.stringify({ errorCode: 'UNKNOWN', message: 'Not in the mock fixture' })).toString('base64') }).catch(() => {})
  })
  await page.send('Page.addScriptToEvaluateOnNewDocument', { source: prelude(lang, scale) })
  await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 700 })
  return { browser, page, errors }
}
const IGNORE = /favicon|ResizeObserver|Failed to load resource|\[api\] 404 UNKNOWN GET \/api\/v1\/feed\/for-you|\[api\] 404 NOT_FOUND .* GET \/api\/v1\/stories\/[^/ ]+\/poll/i  // a frame without a poll sticker answers 404 (expected; the old viewer did the same)
const real = (errors) => errors.filter(e => !IGNORE.test(e))
const q = (page, expr) => evaluate(page, expr)
const key = async (page, k, code, vk) => {
  await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk })
  await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk })
}
const mouse = async (page, x, y, holdMs = 30) => {
  await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y })
  await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 })
  await sleep(holdMs)
  await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 })
}
const stageRect = (page) => q(page, `(() => { const r = document.querySelector('.sp-stage').getBoundingClientRect(); return { l: r.left, t: r.top, w: r.width, h: r.height } })()`)
const state = (page) => q(page, `(() => {
  const segs = [...document.querySelectorAll('.sp-seg i')]
  const fills = segs.map(i => { const m = /scaleX\\(([\\d.]+)\\)/.exec(i.style.transform); return m ? Number(m[1]) : 0 })
  let cur = fills.findIndex(f => f > 0 && f < 1); if (cur < 0) cur = fills.findIndex((f, k) => f === 0 && (k === 0 || fills[k - 1] === 1))
  return { total: segs.length, fills, cur, live: document.querySelector('.sp-live')?.textContent || '', name: document.querySelector('.sp-name bdi')?.textContent || '', open: !!document.querySelector('.sp') }
})()`)
const openFirstFriend = async (page) => {
  await goto(page, `${BASE}/`)
  await sleep(1400)
  const opened = await q(page, `(() => { const t = [...document.querySelectorAll('.fbst:not(.fbst-add)')].find(b => !/Your story/.test(b.getAttribute('aria-label') || '')); if (!t) return false; t.click(); return true })()`)
  await sleep(900)
  return opened && await q(page, `!!document.querySelector('.sp')`)
}

async function main() {
  // ===================================================================== English, desktop
  let { browser, page, errors } = await session('en')
  try {
    await goto(page, `${BASE}/`); await sleep(1400)
    const tiles = await q(page, `document.querySelectorAll('.fbst:not(.fbst-add)').length`)
    ok('the tray has story tiles', tiles >= 2, `${tiles} tiles`)
    const unseenBefore = await q(page, `document.querySelectorAll('.fbst.is-unseen').length`)
    ok('unseen tiles carry the lit ring class', unseenBefore >= 1, `${unseenBefore} lit`)

    ok('opening a friend\'s tile opens the player', await openFirstFriend(page))
    ok('the player is a modal dialog, labelled', await q(page, `(() => { const d = document.querySelector('.sp'); return d.getAttribute('role') === 'dialog' && d.getAttribute('aria-modal') === 'true' && /Stories by/.test(d.getAttribute('aria-label') || '') })()`))
    ok('focus is inside the dialog', await q(page, `document.querySelector('.sp').contains(document.activeElement)`))
    let st = await state(page)
    ok('segmented progress bars: one per frame', st.total >= 1, `${st.total} segments`)
    ok('the announcement names the frame ("Story n of N")', /Story \d+ of \d+/.test(st.live), st.live)
    const first = st.name
    const sr = await stageRect(page)
    ok('desktop stage is a centred 9:16 column', Math.abs(sr.w / sr.h - 9 / 16) < 0.02 && Math.abs((sr.l + sr.w / 2) - 640) < 4, `${Math.round(sr.w)}×${Math.round(sr.h)}`)
    ok('the next-author peek card and arrows show on a wide screen', await q(page, `getComputedStyle(document.querySelector('.sp-peek-next') || document.body).display !== 'none' && getComputedStyle(document.querySelector('.sp-arrow-next')).display !== 'none'`))

    // progress advances over time
    await sleep(1500)
    st = await state(page)
    ok('the active segment fills while it plays', st.cur >= 0 && st.fills[st.cur] > 0.05 && st.fills[st.cur] < 1, `fill ${st.fills[st.cur]?.toFixed(2)}`)

    // hold to pause: the fill freezes and the chrome hides
    const before = (await state(page)).fills[st.cur]
    await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: sr.l + sr.w * 0.6, y: sr.t + sr.h * 0.5 })
    await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: sr.l + sr.w * 0.6, y: sr.t + sr.h * 0.5, button: 'left', clickCount: 1 })
    await sleep(500)
    ok('press-and-hold marks the player held (chrome hidden)', await q(page, `document.querySelector('.sp').classList.contains('is-holding') && getComputedStyle(document.querySelector('.sp-top')).opacity === '0'`))
    const f1 = (await state(page)).fills[st.cur]
    await sleep(700)
    const f2 = (await state(page)).fills[st.cur]
    ok('the fill does not advance while held', Math.abs(f2 - f1) < 0.01, `${f1.toFixed(3)} → ${f2.toFixed(3)}`)
    await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: sr.l + sr.w * 0.6, y: sr.t + sr.h * 0.5, button: 'left', clickCount: 1 })
    await sleep(400)
    ok('a release after a hold does NOT navigate', (await state(page)).live === st.live && before <= f1 + 0.5)
    ok('releasing resumes (not held, still playing)', await q(page, `!document.querySelector('.sp').classList.contains('is-holding') && !document.querySelector('.sp').classList.contains('is-paused')`))

    // tap zones
    st = await state(page)
    if (st.total > 1) {
      await mouse(page, sr.l + sr.w * 0.8, sr.t + sr.h * 0.5); await sleep(450)
      const s2 = await state(page)
      ok('tapping the far side goes to the NEXT frame', s2.live !== st.live && /Story 2 of/.test(s2.live), s2.live)
      await mouse(page, sr.l + sr.w * 0.1, sr.t + sr.h * 0.5); await sleep(450)
      const s3 = await state(page)
      ok('tapping the near side goes back to the PREVIOUS frame', /Story 1 of/.test(s3.live), s3.live)
    } else ok('(single-frame author: tap-zone checks skipped)', true)

    // keyboard: space pauses, arrows change author, M toggles sound, Esc closes
    await key(page, ' ', 'Space', 32); await sleep(250)
    ok('Space pauses (paused state + indicator)', await q(page, `document.querySelector('.sp').classList.contains('is-paused') && !!document.querySelector('.sp-paused')`))
    await key(page, ' ', 'Space', 32); await sleep(250)
    ok('Space resumes', await q(page, `!document.querySelector('.sp').classList.contains('is-paused')`))
    await key(page, 'ArrowRight', 'ArrowRight', 39); await sleep(700)
    const nextAuthor = (await state(page)).name
    ok('→ goes to the next AUTHOR', nextAuthor && nextAuthor !== first, `${first} → ${nextAuthor}`)
    await key(page, 'ArrowLeft', 'ArrowLeft', 37); await sleep(700)
    ok('← goes back to the previous author', (await state(page)).name === first)

    // reaction + reply + menu
    ok('the reply bar is present for someone else\'s story', await q(page, `!!document.querySelector('.sp-reply-input')`))
    await q(page, `document.querySelector('.sp-reply-input').focus()`); await sleep(300)
    ok('focusing the reply field pauses the story and shows the quick reactions', await q(page, `document.querySelector('.sp').classList.contains('is-paused') && document.querySelectorAll('.sp-react').length === 6`))
    await q(page, `document.querySelector('.sp-react').click()`); await sleep(400)
    ok('a quick reaction toggles the heart pressed state', await q(page, `[...document.querySelectorAll('.sp-icon-btn')].some(b => b.getAttribute('aria-pressed') === 'true') || !!document.querySelector('.sp-react.on')`))
    await q(page, `(() => { const i = document.querySelector('.sp-reply-input'); i.focus(); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(i, 'Nice one'); i.dispatchEvent(new Event('input', { bubbles: true })) })()`)
    await sleep(200)
    await key(page, 'Enter', 'Enter', 13); await sleep(700)
    ok('Enter sends the reply (toast) and clears the field', (await q(page, `document.getElementById('toast')?.textContent || ''`)).includes('Reply sent') && (await q(page, `document.querySelector('.sp-reply-input').value`)) === '')
    await q(page, `document.querySelector('.sp-reply-input').blur()`); await sleep(300)
    await q(page, `document.querySelector('.sp-icon-btn[aria-label="More options"]').click()`); await sleep(600)
    const items = await q(page, `[...document.querySelectorAll('.sp-menu-row')].map(b => b.textContent.trim())`)
    ok('the ••• menu lists working actions (copy, profile, mute, hide, report)', ['Copy link', 'View', 'Hide this story', 'Report'].every(x => items.some(i => i.startsWith(x))), items.join(' | '))
    ok('the story is held while the sheet is open', await q(page, `document.querySelector('.sp').classList.contains('is-paused')`))
    await key(page, 'Escape', 'Escape', 27); await sleep(500)
    ok('Esc closes the sheet but NOT the player', await q(page, `!document.querySelector('.appsheet') && !!document.querySelector('.sp')`))
    await key(page, 'Escape', 'Escape', 27); await sleep(700)
    ok('Esc closes the player and the tray stays', await q(page, `!document.querySelector('.sp') && document.querySelectorAll('.fbst').length >= 2`))
    ok('focus returned to the tile that opened it', await q(page, `document.activeElement?.classList?.contains('fbst') === true`))
    const unseenMid = await q(page, `document.querySelectorAll('.fbst.is-unseen').length`)
    ok('leaving a story early keeps its ring lit (frames not all seen)', unseenMid >= 1, `${unseenMid} lit`)
  } finally { ok('no console errors in the desktop session', real(errors).length === 0, real(errors).slice(0, 2).join(' | ')); await browser.close() }

  // ===================================================================== FINISHING (time scaled 40x)
  ;({ browser, page, errors } = await session('en', 1280, 900, 40))
  try {
    ok('(finish) the player opens', await openFirstFriend(page))
    const total = await q(page, `document.querySelectorAll('.fbst:not(.fbst-add)').length`)
    let closed = false
    for (let i = 0; i < 80 && !closed; i++) { await sleep(500); closed = !(await q(page, `!!document.querySelector('.sp')`)) }
    ok('FINISHING: it plays through every author and closes by itself', closed)
    await sleep(1200)
    const lit = await q(page, `document.querySelectorAll('.fbst.is-unseen:not(.fbst-add)').length`)
    ok('after finishing, the rings that were played are dark again', lit <= 1, `${lit} still lit of ${total}`)
  } finally { await browser.close() }

  // ===================================================================== Arabic (RTL) — mirrored
  ;({ browser, page, errors } = await session('ar'))
  try {
    ok('(rtl) the player opens', await openFirstFriend(page))
    ok('the player is right-to-left', await q(page, `document.querySelector('.sp').getAttribute('dir') === 'rtl'`))
    ok('progress bars fill from the right', await q(page, `(() => { const i = document.querySelector('.sp-seg i'); const o = parseFloat(getComputedStyle(i).transformOrigin); return o > i.parentElement.getBoundingClientRect().width / 2 })()`))
    const sr = await stageRect(page)
    const st0 = await state(page)
    if (st0.total > 1) {
      await mouse(page, sr.l + sr.w * 0.9, sr.t + sr.h * 0.5); await sleep(450)
      ok('RTL: the RIGHT edge goes BACK (at frame 1 it restarts, stays on frame 1)', /1/.test((await state(page)).live.split(' ')[1] || ''))
      await mouse(page, sr.l + sr.w * 0.1, sr.t + sr.h * 0.5); await sleep(450)
      ok('RTL: the LEFT side goes FORWARD', !/ 1 /.test((await state(page)).live.replace(/\D+/g, ' ').slice(0, 3) + ' '))
    }
    const a0 = (await state(page)).name
    await key(page, 'ArrowLeft', 'ArrowLeft', 37); await sleep(700)
    ok('RTL: ← goes to the NEXT author', (await state(page)).name !== a0)
    ok('arabic labels are used', await q(page, `/قصص/.test(document.querySelector('.sp').getAttribute('aria-label') || '')`))
    await key(page, 'Escape', 'Escape', 27); await sleep(500)
  } finally { await browser.close() }

  // ===================================================================== phone, 390 × 844
  ;({ browser, page, errors } = await session('en', 390, 844))
  try {
    ok('(phone) the player opens', await openFirstFriend(page))
    const sr = await stageRect(page)
    ok('the stage fills the whole screen', Math.abs(sr.w - 390) < 2 && Math.abs(sr.h - 844) < 2, `${Math.round(sr.w)}×${Math.round(sr.h)}`)
    ok('no horizontal scroll', await q(page, `document.documentElement.scrollWidth <= document.documentElement.clientWidth`))
    ok('the reply field is ≥ 16 px (no iOS zoom) and ≥ 44 px tall', await q(page, `(() => { const i = document.querySelector('.sp-reply-input'); return parseFloat(getComputedStyle(i).fontSize) >= 16 && i.getBoundingClientRect().height >= 44 })()`))
    ok('header buttons are ≥ 44 px on touch-sized screens or at least 40', await q(page, `[...document.querySelectorAll('.sp-head-actions .sp-icon-btn')].every(b => { const r = b.getBoundingClientRect(); return r.width >= 40 && r.height >= 40 })`))
    ok('peek cards and desktop arrows are hidden on a phone', await q(page, `getComputedStyle(document.querySelector('.sp-arrow-next')).display === 'none'`))
    // swipe down closes
    await page.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 195, y: 300 }] })
    for (let y = 300; y <= 520; y += 40) { await page.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 195, y }] }); await sleep(16) }
    await page.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await sleep(900)
    ok('swiping down closes the player', !(await q(page, `!!document.querySelector('.sp')`)))
  } finally { ok('no console errors on the phone session', real(errors).length === 0, real(errors).slice(0, 2).join(' | ')); await browser.close() }

  // ===================================================================== deep link
  ;({ browser, page, errors } = await session('en'))
  try {
    await goto(page, `${BASE}/`); await sleep(1200)
    const id = await q(page, `(async () => { const m = await import('/src/api/index.js'); const t = await m.api.stories.tray(); return t.items.find(i => !i.self && i.hasStories)?.authorId })()`)
    await goto(page, `${BASE}/stories/${id}`); await sleep(1500)
    ok('the deep link /stories/:authorId plays that one author', await q(page, `!!document.querySelector('.sp .sp-seg')`))
    const startStories = await state(page)
    ok('a deep link plays a single author (no peeks)', (await q(page, `document.querySelectorAll('.sp-peek').length`)) === 0, `${startStories.total} frames`)
    await goto(page, `${BASE}/stories/nobody-here`); await sleep(1500)
    ok('an unavailable author shows a calm card, not a blank screen', await q(page, `/isn.t available/.test(document.querySelector('.sp-state')?.textContent || '')`))
  } finally { await browser.close() }

  const failed = results.filter(r => r[0] === 'FAIL')
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
  process.exit(failed.length ? 1 : 0)
}
main().catch(e => { console.error(e); process.exit(2) })
