/* Browser smoke test for the Create flow + AppSheet + upload tracker (test-only; needs the dev server in MOCK mode):
     VITE_USE_MOCK=true npx vite --port 5183 &
     node tests/visual/create-smoke.mjs --base http://localhost:5183
   Drives the installed Chrome over the DevTools Protocol (no dependencies): opens the hub, walks the post flow with a
   generated picture, shares it, checks the tracker, the sheet's layer/handle/RTL, and 320 px overflow. Mock data only. */
import { launchChrome, openPage, evaluate, goto, sleep } from './cdp.mjs'
import { rmSync } from 'node:fs'

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d }
const BASE = arg('base', 'http://localhost:5183')
const PORT = Number(arg('port', 9304))
const results = []
const ok = (name, cond, extra = '') => { results.push([cond ? 'PASS' : 'FAIL', name, extra]); console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  — ' + extra : ''}`) }

const prelude = (lang) => `
  localStorage.setItem('ika_mock','on'); localStorage.setItem('ika_lang','${lang}'); localStorage.setItem('ika_mock_lang','${lang === 'ckb' ? 'ku' : lang}');
  localStorage.setItem('ika_token','mock-token'); localStorage.setItem('ika_user', JSON.stringify({id:'u-amina',userId:'u-amina',username:'amina.tahir'}));`

async function session(lang, width = 1280, height = 900) {
  const userDataDir = `/tmp/nibras-create-smoke-${lang}`
  const browser = await launchChrome({ port: PORT, userDataDir })
  // close() kills Chrome; the temp profile (≈160 MB) goes with it, so a run leaves nothing behind.
  const quit = browser.close
  browser.close = async () => { try { await quit() } finally { try { rmSync(userDataDir, { recursive: true, force: true }) } catch { /* best effort */ } } }
  const page = await openPage(browser)
  /* Mock mode is meant to run with no backend behind the dev server: a call the fixture does not cover gets a 404, and
     that 404 is the signal the app's fallbacks are built on (feed → the legacy feed, publish jobs → the legacy create
     endpoints; see EXPECTED_MOCK_404 in routes.mjs). A dev server that ALSO proxies /api to a live backend answers the
     fixture's 'mock-token' with 401 instead, and the app signs the mock user out (the flow lands on /login). So every
     /api/v1 request that escapes the fixture is answered 404 here in the browser — and nothing this test does reaches
     a server. */
  await page.send('Fetch.enable', { patterns: [{ urlPattern: '*/api/v1/*' }] })
  const notFound = Buffer.from(JSON.stringify({ errorCode: 'NOT_FOUND', message: 'Not in the mock fixture.' })).toString('base64')
  page.on('Fetch.requestPaused', e => { page.send('Fetch.fulfillRequest', { requestId: e.requestId, responseCode: 404, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }], body: notFound }).catch(() => {}) })
  const errors = []
  page.on('Runtime.exceptionThrown', e => errors.push(e.exceptionDetails?.exception?.description || e.exceptionDetails?.text))
  page.on('Runtime.consoleAPICalled', e => { if (e.type === 'error') errors.push((e.args || []).map(a => a.value || a.description).join(' ')) })
  await page.send('Page.addScriptToEvaluateOnNewDocument', { source: prelude(lang) })
  await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 700 })
  return { browser, page, errors }
}
const q = (page, expr) => evaluate(page, expr)

async function main() {
  // ------------------------------------------------------------ English, desktop
  let { browser, page, errors } = await session('en')
  try {
    await goto(page, `${BASE}/create`)
    await sleep(500)
    ok('hub opens as a modal dialog with a title', await q(page, `!!document.querySelector('[role=dialog][data-create-hub]') && document.querySelector('[data-hub-title]')?.textContent.trim() === 'Create'`))
    ok('hub has 3 rows (no drafts) — at most 4', (await q(page, `document.querySelectorAll('[data-create-hub] [data-hub-row]').length`)) === 3)
    ok('hub is a centred dialog on a wide screen (shadcn Dialog, not the drawer)', await q(page, `(() => { const d = document.querySelector('[data-create-hub]'); if (!d || d.getAttribute('data-slot') !== 'dialog-content') return false; const r = d.getBoundingClientRect(); return Math.abs((r.left + r.width / 2) - innerWidth / 2) < 2 && Math.abs((r.top + r.height / 2) - innerHeight / 2) < 2 })()`))
    ok('hub is the hit target at its center (top layer)', await q(page, `(() => { const r = document.querySelector('[data-create-hub]').getBoundingClientRect(); const el = document.elementFromPoint(r.left + r.width/2, r.top + r.height/2); return !!el && el.closest('[data-create-hub]') !== null })()`))
    ok('focus moved into the hub, onto its first row', await q(page, `document.activeElement === document.querySelector('[data-create-hub] [data-hub-row]')`))
    ok('page scroll is locked while the hub is open (the dialog locks the body)', await q(page, `document.body.hasAttribute('data-scroll-locked')`))
    await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
    await sleep(500)
    ok('Escape closes the hub', !(await q(page, `!!document.querySelector('[data-create-hub]')`)))

    // post flow
    await goto(page, `${BASE}/create/post/pick`)
    await sleep(400)
    ok('pick step shows the drop zone and "Step 1 of 4"', await q(page, `!!document.querySelector('[data-cf=drop]') && /Step 1 of 4/.test(document.querySelector('[data-cf=title] small')?.textContent || '')`))
    ok('Next is disabled with a text reason when nothing is chosen', await q(page, `document.querySelector('[data-cf=foot] [data-cf=primary]').disabled && /at least one/i.test(document.querySelector('[data-cf=reason]')?.textContent || '')`))
    await q(page, `(async () => {
      const c = document.createElement('canvas'); c.width = 400; c.height = 300; const x = c.getContext('2d'); x.fillStyle = '#163e66'; x.fillRect(0,0,400,300); x.fillStyle = '#fff'; x.fillRect(40,40,120,80);
      const blob = await new Promise(r => c.toBlob(r, 'image/png'));
      const f = new File([blob], 'test-a.png', { type: 'image/png' });
      const dt = new DataTransfer(); dt.items.add(f);
      const input = document.querySelector('input[type=file]'); input.files = dt.files; input.dispatchEvent(new Event('change', { bubbles: true }));
    })()`)
    await sleep(900)
    ok('a picked photo appears numbered, with its true ratio label (4:3)', await q(page, `document.querySelectorAll('[data-cf=tile]').length === 1 && document.querySelector('[data-cf=ratio]')?.textContent === '4:3' && document.querySelector('[data-cf=num]')?.textContent === '1'`))
    await q(page, `document.querySelector('[data-cf=foot] [data-cf=primary]').click()`); await sleep(400)
    ok('Next goes to Edit (state kept)', /\/create\/post\/edit$/.test(await q(page, `location.pathname`)) && (await q(page, `document.querySelectorAll('[data-cf=tile]').length`)) === 1)
    await q(page, `document.querySelector('[data-cf=foot] [data-cf=primary]').click()`); await sleep(400)
    console.log('      layout step text:', (await q(page, `document.querySelector('[data-cf=body]')?.textContent.replace(/\\s+/g,' ').slice(0,140)`)))
    ok('Layout step renders the media-layout panel (original shape, nothing cropped)', await q(page, `!!document.querySelector('[data-cf=body] .ls .ls-preview')`))
    await q(page, `document.querySelector('[data-cf=foot] [data-cf=primary]').click()`); await sleep(400)
    ok('Details step has caption, audience and settings', await q(page, `!!document.querySelector('#cf-caption') && document.querySelectorAll('[data-cf=audience] [role=radio]').length === 3 && document.querySelectorAll('[data-cf=toggle] [role=switch]').length === 3`))
    ok('Share is enabled on the last step', await q(page, `!document.querySelector('[data-cf=foot] [data-cf=primary]').disabled && /Share/.test(document.querySelector('[data-cf=foot] [data-cf=primary]').textContent)`))
    // close-with-work → the three-action sheet
    await q(page, `document.querySelector('[data-cf=bar] [data-cf=close]').click()`); await sleep(500)
    ok('Close asks: Save draft / Discard / Keep editing', await q(page, `[...document.querySelectorAll('.appsheet .cf-btn')].map(b => b.textContent.trim()).join('|') === 'Save draft|Discard|Keep editing'`))
    await q(page, `[...document.querySelectorAll('.appsheet .cf-btn')].find(b => b.textContent.trim() === 'Keep editing').click()`); await sleep(500)
    ok('Keep editing closes the sheet and stays in the flow', !(await q(page, `!!document.querySelector('.appsheet')`)) && /details$/.test(await q(page, `location.pathname`)))

    // share → back in the app at once, tracker takes over
    const t0 = Date.now()
    await q(page, `document.querySelector('[data-cf=foot] [data-cf=primary]').click()`)
    await sleep(120)
    ok('Share returns to the app immediately (path is /)', (await q(page, `location.pathname`)) === '/', `${Date.now() - t0} ms`)
    await sleep(900)
    const job = await q(page, `JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => k.startsWith('ika:publish-jobs')) || '') || '[]')`)
    ok('the job was persisted with an idempotency key', Array.isArray(job) && job.length === 1 && /^web-/.test(job[0].idempotencyKey || ''), job[0] ? `state=${job[0].state}` : '')
    ok('the tracker region is on the page', await q(page, `!!document.querySelector('.cj-tracker[role=region] [data-cj=card]') || ${job.length > 0 && job[0].state === 'PUBLISHED'}`))
    ok('no first-party console errors', errors.filter(e => !/favicon|\[api\] 404|Failed to load resource/i.test(e || '')).length === 0, errors.slice(0, 2).join(' | '))
  } finally { await browser.close() }

  // ------------------------------------------------------------ Arabic (RTL), phone width, 320 px overflow
  ;({ browser, page, errors } = await session('ar', 320, 640))
  try {
    await goto(page, `${BASE}/create`)
    await sleep(600)
    ok('RTL: <html dir=rtl>', (await q(page, `document.documentElement.dir`)) === 'rtl')
    ok('RTL: a phone shows a bottom drawer (not the dialog)', await q(page, `document.querySelector('[data-create-hub]')?.getAttribute('data-slot') === 'drawer-content'`))
    ok('RTL: the row icon tile sits on the START side (right) and the chevron on the end', await q(page, `(() => { const row = document.querySelector('[data-create-hub] [data-hub-row]'); const s = row.getBoundingClientRect(); const tile = row.firstElementChild.getBoundingClientRect(); const chev = row.lastElementChild.getBoundingClientRect(); return tile.left > s.left + s.width/2 && chev.left < s.left + s.width/2 })()`))
    ok('no horizontal scroll at 320 px with the hub open', await q(page, `document.documentElement.scrollWidth <= document.documentElement.clientWidth`))
    ok('hub title is Arabic', await q(page, `/[\\u0600-\\u06FF]/.test(document.querySelector('[data-hub-title]')?.textContent || '')`))
    ok('the drawer grabber is decoration only (not a focusable control)', await q(page, `!document.querySelector('[data-create-hub] > div:first-child')?.matches('button,[tabindex]')`))
    await goto(page, `${BASE}/create/post/pick`)
    await sleep(500)
    ok('RTL pick step: no horizontal scroll at 320 px', await q(page, `document.documentElement.scrollWidth <= document.documentElement.clientWidth`))
    // Tailwind v4 mirrors with the `scale` property (rtl:-scale-x-100), older markup with `transform`: either way the arrow must be flipped on x.
    ok('RTL: the step back-arrow mirrors', await q(page, `(() => { const cs = getComputedStyle(document.querySelector('[data-cf=back] .ico')); return /^-1(\\s|$)/.test(cs.scale) || /^matrix\\(-1,/.test(cs.transform) })()`))
  } finally { await browser.close() }


  // ------------------------------------------------------------ AppSheet detents, story pause, share sheet (English, desktop→phone)
  ;({ browser, page, errors } = await session('en', 420, 800))
  try {
    await goto(page, `${BASE}/`)
    await sleep(900)
    // the Share sheet is an AppSheet with half/full detents; open it from the first post's share button
    // Click the real Share button on a feed post. (An earlier version imported ShareSheet.jsx by URL and called
    // openShare(): after any HMR update Vite serves the mounted module as ShareSheet.jsx?t=…, so that import got a
    // second, host-less instance and the sheet never opened — a harness artifact, not an app bug.)
    const opened = await q(page, `(() => { const b = [...document.querySelectorAll('.pca')].find(x => /^\\s*Share\\s*$/.test(x.textContent) && !x.disabled); if (!b) return false; b.click(); return true })()`)
    await sleep(700)
    if (opened && await q(page, `!!document.querySelector('.appsheet')`)) {
      const h0 = await q(page, `Math.round(document.querySelector('.appsheet').getBoundingClientRect().height)`)
      ok('Share sheet opens at half height on a phone (detent half ≈ 50 %)', Math.abs(h0 - 400) <= 8, `height ${h0}px of 800`)
      ok('the handle is an enabled button labelled "Drag to resize"', await q(page, `(() => { const h = document.querySelector('.as-handle'); return !!h && !h.disabled && h.getAttribute('aria-label') === 'Drag to resize' })()`))
      await q(page, `document.querySelector('.as-handle').click()`); await sleep(500)
      const h1 = await q(page, `Math.round(document.querySelector('.appsheet').getBoundingClientRect().height)`)
      ok('activating the handle expands to full (≈ 92 %)', Math.abs(h1 - 736) <= 8, `height ${h1}px`)
      ok('the change is announced politely ("expanded")', await q(page, `/expanded/i.test(document.querySelector('.appsheet-layer [aria-live=polite]')?.textContent || '')`))
      await q(page, `document.querySelector('.as-handle').click()`); await sleep(500)
      ok('the handle cycles back (collapsed ↔ half ↔ full)', Math.round(await q(page, `document.querySelector('.appsheet').getBoundingClientRect().height`)) < h1)
      ok('a visible Close button exists and is ≥ 44 px', await q(page, `(() => { const r = document.querySelector('.as-close').getBoundingClientRect(); return r.width >= 44 && r.height >= 44 })()`))
      await q(page, `document.querySelector('.as-close').click()`); await sleep(500)
      ok('Close dismisses the sheet and releases the scroll lock', await q(page, `!document.querySelector('.appsheet') && !document.documentElement.classList.contains('as-scroll-lock')`))
    } else { ok('Share sheet could be opened from the feed (mock data has a post with a Share button)', false) }

    // story pause: a host-pause (what <AppSheet pauseHost> acquires) freezes the story viewer like a press-and-hold
    await goto(page, `${BASE}/`)
    await sleep(900)
    const storyOpen = await q(page, `(() => { const t = document.querySelector('.fbst:not(.fbst-add)'); if (!t) return false; t.click(); return true })()`)
    await sleep(900)
    if (storyOpen && await q(page, `!!document.querySelector('.sp')`)) {
      ok('story viewer is not held at rest', await q(page, `!document.querySelector('.sp').classList.contains('is-paused')`))
      await q(page, `(async () => { const m = await import('/src/lib/sheetHost.js'); window.__release = m.acquireHostPause() })()`)
      await sleep(300)
      ok('a host pause freezes the story (is-paused)', await q(page, `document.querySelector('.sp').classList.contains('is-paused')`))
      await q(page, `window.__release()`); await sleep(300)
      ok('releasing it resumes the story', await q(page, `!document.querySelector('.sp').classList.contains('is-paused')`))
    } else { ok('a story could be opened from the rail (mock data has stories)', false) }
  } finally { await browser.close() }

  const failed = results.filter(r => r[0] === 'FAIL')
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
  process.exit(failed.length ? 1 : 0)
}
main().catch(e => { console.error(e); process.exit(2) })
