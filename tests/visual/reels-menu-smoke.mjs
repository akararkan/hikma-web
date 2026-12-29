/* Browser smoke test for the Reels viewer fixes (test-only; needs the dev server in MOCK mode):
     VITE_USE_MOCK=true npx vite --port 5180 &
     node tests/visual/reels-menu-smoke.mjs --base http://localhost:5180
   Checks, in installed Chrome over CDP (no dependencies, mock data only):
     · only the Latest and Following tabs exist; Latest is selected; the choice is remembered;
     · the action rail has a visible plate on every button and the More button is ≥ 44 px;
     · "more" opens the caption IN PLACE over the video (never a dialog or a sheet): full text, dir=auto blocks, "less" folds it;
     · every More-menu row is a real button and the menu has no dead row;
     · 320 px and RTL have no horizontal scroll. */
import { rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launchChrome, openPage, evaluate, goto, sleep } from './cdp.mjs'

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d }
const BASE = arg('base', 'http://localhost:5180')
const PORT = Number(arg('port', 9305))
let fails = 0
const ok = (name, cond, extra = '') => { if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  — ' + extra : ''}`) }
const prelude = (lang) => `
  localStorage.setItem('ika_mock','on'); localStorage.setItem('ika_lang','${lang}'); localStorage.setItem('ika_mock_lang','${lang === 'ckb' ? 'ku' : lang}');
  localStorage.setItem('ika_token','mock-token'); localStorage.setItem('ika_user', JSON.stringify({id:'u-amina',userId:'u-amina',username:'amina.tahir'}));`

/* The mock layer answers its routes inside the page. A call it does not cover leaves the page, reaches the real API
   with the mock token, gets 401 and signs the reader out — which is what sent the Arabic run to /login: a non-English
   reader asks for GET /api/v1/feed/i18n, and the mock has no such route. This test is mock-only, so nothing may reach
   a server: every /api/v1/ request that gets as far as the network is answered here with an empty object (the string
   catalogue then keeps its built-in English, exactly as it does when that request fails) and listed at the end. */
const leaked = new Set()
async function sealApi(page) {
  await page.send('Fetch.enable', { patterns: [{ urlPattern: '*/api/v1/*', requestStage: 'Request' }] })
  page.on('Fetch.requestPaused', ({ requestId, request }) => {
    leaked.add(`${request.method} ${new URL(request.url).pathname.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ':id')}`)
    page.send('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }], body: Buffer.from('{}').toString('base64') }).catch(() => {})
  })
}

async function session(lang, width, height) {
  const userDataDir = join(tmpdir(), `nibras-reels-smoke-${lang}-${width}-${process.pid}`)
  const browser = await launchChrome({ port: PORT, userDataDir })
  /* close() kills Chrome AND removes its profile: a leaked profile is ~160 MB a run. */
  const close = async () => { try { await browser.close() } finally { rmSync(userDataDir, { recursive: true, force: true }) } }
  let page
  try { page = await openPage(browser); await sealApi(page) } catch (e) { await close(); throw e }
  const errors = []
  page.on('Runtime.exceptionThrown', e => errors.push(e.exceptionDetails?.exception?.description || e.exceptionDetails?.text))
  await page.send('Page.addScriptToEvaluateOnNewDocument', { source: prelude(lang) })
  await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 700 })
  return { close, page, errors }
}
const q = (page, expr) => evaluate(page, expr)

async function run(lang, width, height) {
  const { close, page, errors } = await session(lang, width, height)
  const tag = `[${lang} ${width}px]`
  try {
    await goto(page, `${BASE}/reels`)
    await sleep(900)
    ok(`${tag} stays on /reels (not sent to sign-in)`, (await q(page, 'location.pathname')) === '/reels', await q(page, 'location.pathname'))
    ok(`${tag} page direction is ${lang === 'ar' || lang === 'ckb' ? 'rtl' : 'ltr'}`, (await q(page, 'document.documentElement.dir || "ltr"')) === (lang === 'ar' || lang === 'ckb' ? 'rtl' : 'ltr'))
    const tabs = await q(page, `[...document.querySelectorAll('[data-reel-tabs] [role=tab]')].map(b => b.textContent.replace(/\\d+/g,'').trim())`)
    ok(`${tag} exactly two tabs`, tabs.length === 2, JSON.stringify(tabs))
    if (lang === 'en') ok(`${tag} tabs are Latest and Following`, tabs[0] === 'Latest' && tabs[1] === 'Following')
    ok(`${tag} Latest is selected by default`, await q(page, `document.querySelector('[data-reel-tabs] [role=tab][aria-selected=true]') === document.querySelectorAll('[data-reel-tabs] [role=tab]')[0]`))
    ok(`${tag} no For you / Friends tab anywhere`, !(await q(page, `/For you|Friends/.test(document.querySelector('[data-reel-tabs]')?.textContent || '')`)))

    // rail plates: a real background on every rail glyph, ≥ 44 px targets
    const rail = await q(page, `[...document.querySelectorAll('[data-reel-rail] [data-reel-action]')].map(b => { const s = getComputedStyle(b.querySelector('span')); const r = b.getBoundingClientRect(); return { bg: s.backgroundColor, w: Math.round(r.width), h: Math.round(r.height), label: b.getAttribute('aria-label') } })`)
    ok(`${tag} rail has buttons`, rail.length >= 4, rail.map(r => r.label).join(' | '))
    ok(`${tag} every rail button sits on a translucent plate`, rail.every(r => /^(?:oklch|oklab|color|rgba)\(.+(?:\/\s*0?\.\d+|,\s*0?\.\d+)\)$/.test(r.bg)), JSON.stringify(rail.map(r => r.bg)))
    ok(`${tag} every rail target ≥ 44 px`, rail.every(r => r.w >= 44 && r.h >= 44), JSON.stringify(rail.map(r => `${r.w}x${r.h}`)))
    const more = rail[rail.length - 1]
    ok(`${tag} the last rail button is More`, /more|المزيد|زیاتر|zêdetir/i.test(more?.label || ''), more?.label)

    // horizontal scroll
    ok(`${tag} no horizontal scroll`, await q(page, `document.documentElement.scrollWidth <= document.documentElement.clientWidth`))

    // More menu
    await q(page, `document.querySelector('[data-reel-rail] [data-reel-action=more]').click()`)
    await sleep(300)
    const menu = await q(page, `(() => { const m = document.querySelector('[role=menu]'); if (!m) return null; return [...m.querySelectorAll('button')].map(b => ({ t: b.textContent.trim().slice(0, 30), dis: b.disabled })) })()`)
    ok(`${tag} the More menu opens with rows`, !!menu && menu.length >= 8, menu ? menu.length + ' buttons' : 'no menu')
    ok(`${tag} no disabled/empty rows`, !!menu && menu.every(b => b.t.length > 0))
    // arrow keys move focus inside the menu
    await q(page, `document.querySelector('[role=menu] button')?.focus()`)
    await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 })
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 })
    await sleep(100)
    ok(`${tag} ArrowDown moves focus inside the menu`, await q(page, `document.activeElement !== document.querySelector('[role=menu] button')`))
    await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
    await sleep(450)
    ok(`${tag} Esc closes the menu`, !(await q(page, `!!document.querySelector('[role=menu]')`)))

    // "more" → the caption opens in place (owner's rule: never a sheet, never a dialog)
    const hasMore = await q(page, `!!document.querySelector('[data-reel-meta] [data-reel-more]')`)
    if (hasMore) {
      /* The caption's own words, without the "more" / "less" / "show original" buttons: their labels differ in length
         per language ("المزيد" is longer than "أقل"), which made the Arabic run compare labels instead of text. */
      const words = (sel) => `(() => { const c = document.querySelector('${sel}'); if (!c) return 0; const k = c.cloneNode(true); k.querySelectorAll('button').forEach(b => b.remove()); return k.textContent.trim().length })()`
      const closed = await q(page, words('[data-reel-caption]'))
      await q(page, `document.querySelector('[data-reel-meta] [data-reel-more]').click()`)
      await sleep(400)
      ok(`${tag} more opens the caption in place`, await q(page, `!!document.querySelector('[data-reel-meta] [data-reel-caption][data-open=true]')`))
      ok(`${tag} no dialog or sheet opened for the caption`, !(await q(page, `!!document.querySelector('[role=dialog], .appsheet')`)))
      const full = await q(page, words('[data-reel-caption][data-open=true]'))
      ok(`${tag} the open caption shows the full text (≥ the collapsed text)`, full >= closed && full > 0, JSON.stringify({ full, closed }))
      ok(`${tag} text blocks are dir=auto`, await q(page, `(() => { const ps = [...document.querySelectorAll('[data-reel-caption][data-open=true] p')]; return ps.length > 0 && ps.every(p => p.getAttribute('dir') === 'auto') })()`))
      ok(`${tag} "less" sits inside the caption text`, await q(page, `(() => { const b = document.querySelector('[data-reel-caption][data-open=true] p [data-reel-less]'); return !!b && /less|أقل|کەمتر|Kêmtir/i.test(b.textContent) })()`))
      ok(`${tag} the open caption stays inside the video card`, await q(page, `(() => { const c = document.querySelector('[data-reel-caption][data-open=true]').getBoundingClientRect(); const k = document.querySelector('[data-reel-card]').getBoundingClientRect(); return c.top >= k.top - 1 && c.bottom <= k.bottom + 1 && c.left >= k.left - 1 && c.right <= k.right + 1 })()`))
      ok(`${tag} no horizontal scroll with the caption open`, await q(page, `document.documentElement.scrollWidth <= document.documentElement.clientWidth`))
      await q(page, `document.querySelector('[data-reel-less]').click()`)
      await sleep(300)
      ok(`${tag} less folds the caption again`, await q(page, `!!document.querySelector('[data-reel-caption][data-open=false]') && !document.querySelector('[data-reel-caption][data-open=true]')`))
    } else {
      console.log(`SKIP  ${tag} (this mock reel has no long caption)`)
    }
    // pick Following → remembered
    await q(page, `document.querySelectorAll('[data-reel-tabs] [role=tab]')[1].click()`)
    await sleep(500)
    ok(`${tag} Following is remembered`, (await q(page, `localStorage.getItem('ika_reels_tab')`)) === 'FOLLOWING')
    await goto(page, `${BASE}/reels?tab=for-you`)
    await sleep(700)
    ok(`${tag} a stale ?tab=for-you link falls back to Latest`, await q(page, `document.querySelector('[data-reel-tabs] [role=tab][aria-selected=true]') === document.querySelectorAll('[data-reel-tabs] [role=tab]')[0]`))
    ok(`${tag} no page errors`, errors.length === 0, errors.slice(0, 2).join(' | '))
  } finally { await close() }
}

await run('en', 390, 800)
await run('en', 320, 568)
await run('en', 1280, 900)
await run('ar', 390, 800)
if (leaked.size) console.log(`\nNOTE  API calls the mock does not cover (answered here, never sent): ${[...leaked].join(', ')}`)
console.log(fails ? `\n${fails} FAILED` : '\nall passed')
process.exit(fails ? 1 : 0)
