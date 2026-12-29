/* Browser run for edit / delete own posts (docs/post-actions). Mock data only; needs the dev server in MOCK mode:
     VITE_USE_MOCK=true npx vite --port 5198 --strictPort &
     node tests/visual/post-actions-smoke.mjs --base http://localhost:5198 --out <dir for screenshots>
   Real Chrome over CDP (no dependencies). Keyboard-only paths use real key events (Tab, arrows, Enter, Escape). */
import { rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launchChrome, openPage, evaluate, goto, sleep } from './cdp.mjs'

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d }
const BASE = arg('base', 'http://localhost:5198')
const OUT = arg('out', join(tmpdir(), 'nibras-postactions-shots'))
const PORT = Number(arg('port', 9318))
mkdirSync(OUT, { recursive: true })
let fails = 0
const ok = (name, cond, extra = '') => { if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  — ' + extra : ''}`) }

const prelude = `
  localStorage.setItem('ika_mock','on'); localStorage.setItem('ika_lang','en'); localStorage.setItem('ika_mock_lang','en');
  localStorage.setItem('ika_token','mock-token'); localStorage.setItem('ika_user', JSON.stringify({id:'u-amina',userId:'u-amina',username:'amina.tahir'}));`
const leaked = new Set()
async function sealApi(page) {
  await page.send('Fetch.enable', { patterns: [{ urlPattern: '*/api/v1/*', requestStage: 'Request' }] })
  page.on('Fetch.requestPaused', ({ requestId, request }) => {
    leaked.add(`${request.method} ${new URL(request.url).pathname.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ':id')}`)
    page.send('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }], body: Buffer.from('{}').toString('base64') }).catch(() => {})
  })
}
const userDataDir = join(tmpdir(), `nibras-postactions-${process.pid}`)
const browser = await launchChrome({ port: PORT, userDataDir })
const close = async () => { try { await browser.close() } finally { rmSync(userDataDir, { recursive: true, force: true }) } }
const page = await openPage(browser)
await sealApi(page)
const errors = []
page.on('Runtime.exceptionThrown', e => errors.push(e.exceptionDetails?.exception?.description || e.exceptionDetails?.text))
await page.send('Page.addScriptToEvaluateOnNewDocument', { source: prelude })
const q = (expr) => evaluate(page, expr)
const shot = async (name) => {
  const { data } = await page.send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(join(OUT, name + '.png'), Buffer.from(data, 'base64'))
}
const size = (w, h, mobile = false) => page.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile })
const key = async (k, mods = 0) => {
  const map = { Tab: [9, 'Tab'], Enter: [13, 'Enter'], Escape: [27, 'Escape'], ArrowDown: [40, 'ArrowDown'], ArrowUp: [38, 'ArrowUp'], End: [35, 'End'], Home: [36, 'Home'], ' ': [32, 'Space'] }
  const [code, name] = map[k]
  const base = { key: k, code: name, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code, modifiers: mods }
  await page.send('Input.dispatchKeyEvent', { type: k === 'Enter' || k === ' ' ? 'keyDown' : 'rawKeyDown', ...base, ...(k === 'Enter' ? { text: '\r' } : k === ' ' ? { text: ' ' } : {}) })
  await page.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base })
  await sleep(120)
}
const active = () => q(`(() => { const a = document.activeElement; return a ? (a.getAttribute('data-alert-cancel') !== null ? 'CANCEL' : a.getAttribute('data-alert-ok') !== null ? 'OK' : (a.getAttribute('aria-label') || a.textContent || a.tagName).trim().slice(0, 60)) : null })()`)
/* A real mouse click at the centre of the element the expression returns (Radix menus open on pointerdown, not on click()). */
const mclick = async (elExpr) => {
  const r = await q(`(() => { const e = ${elExpr}; if (!e) return null; e.scrollIntoView({ block: 'nearest' }); const b = e.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 } })()`)
  if (!r) throw new Error('mclick: no element for ' + elExpr)
  await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: r.x, y: r.y })
  await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: r.x, y: r.y, button: 'left', clickCount: 1 })
  await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: r.x, y: r.y, button: 'left', clickCount: 1 })
  await sleep(150)
}
const spa = (path) => q(`(() => { history.pushState({}, '', ${JSON.stringify(path)}); dispatchEvent(new PopStateEvent('popstate')) })()`)
const wait = async (cond, ms = 5000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await q(cond)) return true; await sleep(100) } return false }

/* A card of mine in the Home feed: the first card whose handle is @amina.tahir. */
const MY_CARD = `(() => [...document.querySelectorAll('article.post-card')].find(a => a.querySelector('.pc-handle')?.textContent.includes('amina.tahir')))()`
const cardIds = () => q(`[...document.querySelectorAll('article.post-card')].map(a => (a.querySelector('.pc-body')?.textContent || a.querySelector('.pc-handle')?.textContent || '').trim().slice(0, 24)).join('|')`)

try {
  /* ============ desktop ============ */
  await size(1280, 900)
  await goto(page, `${BASE}/`)
  await sleep(1200)
  ok('home loads signed in', (await q('location.pathname')) === '/')
  ok('the feed has cards', (await q(`document.querySelectorAll('article.post-card').length`)) > 2)

  /* ---- owner menu: open it with the keyboard ---- */
  const mineIdx = await q(`[...document.querySelectorAll('article.post-card')].findIndex(a => a.querySelector('.pc-handle')?.textContent.includes('amina.tahir'))`)
  ok('found a post of mine in the feed', mineIdx >= 0, String(mineIdx))
  const before = await cardIds()
  await q(`(() => { const a = document.querySelectorAll('article.post-card')[${mineIdx}]; a.scrollIntoView({block:'center'}); a.querySelector('.pc-side button').focus(); })()`)
  await sleep(300)
  await key('Enter')
  ok('menu opens with Enter on the options button', await wait(`!!document.querySelector('[role="menu"]')`))
  const rows = await q(`[...document.querySelectorAll('[role="menu"] [role="menuitem"]')].map(x => x.textContent.trim())`)
  ok('owner menu: Edit first, Delete last', rows[0] === 'Edit' && rows.at(-1) === 'Delete', JSON.stringify(rows))
  ok('owner menu has no Report / Mute on own post', !rows.some(r => /Report|Mute/.test(r)))
  ok('a separator sits before Delete', await q(`(() => { const m = document.querySelector('[role="menu"]'); const items = [...m.children]; const di = items.findIndex(x => x.getAttribute('data-menu') === 'delete'); return di > 0 && items[di-1].getAttribute('role') === 'separator' })()`))
  ok('Delete uses the destructive colour', await q(`(() => { const d = document.querySelector('[data-menu="delete"]'); return d?.getAttribute('data-variant') === 'destructive' })()`))
  await shot('01-owner-menu-open-desktop')

  /* ---- Delete, keyboard only: End goes to the last row, Enter opens the dialog ---- */
  await key('End'); await key('Enter')
  ok('delete dialog opens', await wait(`!!document.querySelector('[data-post-alert]')`))
  const t = await q(`document.querySelector('[data-post-alert]').innerText`)
  ok('dialog words', /Delete this post\?/.test(t) && /moves to Recently deleted for 30 days/.test(t), t.replace(/\n/g, ' | '))
  ok('default focus is Cancel', (await active()) === 'CANCEL', await active())
  await shot('02-delete-dialog-desktop')
  await key('Tab'); ok('Tab moves to Delete', (await active()) === 'OK', await active())
  await key('Tab', 0); await key('Tab', 0)
  await page.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, modifiers: 8 }); await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, modifiers: 8 }); await sleep(100)
  ok('focus stays trapped inside the dialog', await q(`!!document.activeElement.closest('[data-post-alert]')`))
  await key('Escape')
  ok('Escape means Cancel: dialog closed, nothing deleted', await wait(`!document.querySelector('[data-post-alert]')`) && (await cardIds()) === before)
  ok('focus returns to the options button', (await q(`document.activeElement?.closest('article.post-card') ? 'yes' : 'no'`)) === 'yes')

  /* ---- Delete for real: keyboard again, then Tab to the destructive button, Enter ---- */
  await key('Enter'); await wait(`!!document.querySelector('[role="menu"]')`); await key('End'); await key('Enter')
  await wait(`!!document.querySelector('[data-post-alert]')`)
  ok('second delete dialog open', await q(`!!document.querySelector('[data-post-alert]')`))
  await key('Tab'); ok('focus on Delete before Enter', (await active()) === 'OK', await active()); await key('Enter')
  ok('the card leaves at once', await wait(`(() => { return true })()`) && (await cardIds()) !== before)
  const undoShown = await wait(`!!document.querySelector('[data-sonner-toast] [data-button]')`)
  ok('ONE toast: "Post deleted" with Undo', undoShown && (await q(`document.querySelectorAll('[data-sonner-toast]').length`)) === 1 && /Post deleted/.test(await q(`document.querySelector('[data-sonner-toast]').innerText`)), await q(`document.querySelector('[data-sonner-toast]')?.innerText`))
  await shot('03-undo-toast-desktop')
  const afterDelete = await cardIds()
  await q(`document.querySelector('[data-sonner-toast] [data-button]').click()`)
  ok('Undo puts the card back in the same place', await wait(`document.querySelectorAll('article.post-card').length >= ${before.split('|').length}`) && (await cardIds()) === before, `${before} vs ${await cardIds()}`)
  ok('after delete the list differed', afterDelete !== before)

  /* ---- Delete again, then Recently deleted ---- */
  await mclick(`document.querySelectorAll('article.post-card')[${mineIdx}].querySelector('.pc-side button')`)
  await wait(`!!document.querySelector('[data-menu="delete"]')`)
  await mclick(`document.querySelector('[data-menu="delete"]')`)
  await wait(`!!document.querySelector('[data-post-alert]')`)
  await mclick(`document.querySelector('[data-alert-ok]')`)
  await sleep(600)
  await q(`(() => { history.pushState({}, '', '/activity'); dispatchEvent(new PopStateEvent('popstate')) })()`)   // in-app move: the mock data lives in the page
  await sleep(1200)
  ok('Activity page links to Recently deleted', await q(`!!document.querySelector('[data-recently-deleted-link]')`))
  await q(`document.querySelector('[data-recently-deleted-link]').click()`)
  await wait(`location.pathname === '/activity/deleted'`)
  await sleep(900)
  ok('Recently deleted lists the post (no caption text)', (await q(`document.querySelectorAll('[data-deleted-id]').length`)) >= 1)
  ok('Recently deleted rows show days left', /30 days left|29 days left/.test(await q(`document.body.innerText`)))
  await shot('04-recently-deleted-desktop')
  await q(`[...document.querySelectorAll('[data-deleted-id] button')].find(b => /Delete forever/.test(b.textContent)).click()`)
  ok('Delete forever asks first, default focus Cancel', await wait(`!!document.querySelector('[data-post-alert]')`) && (await active()) === 'CANCEL')
  await shot('05-delete-forever-dialog')
  await key('Escape'); await sleep(300)
  await q(`[...document.querySelectorAll('[data-deleted-id] button')].find(b => /Restore/.test(b.textContent)).click()`)
  ok('Restore removes the row from the list', await wait(`document.querySelectorAll('[data-deleted-id]').length === 0`))
  ok('empty state after the last restore', /No deleted posts/.test(await q(`document.body.innerText`)))

  /* ---- Edit dialog ---- */
  await goto(page, `${BASE}/`); await sleep(1200)
  // post p-2 (two photos, mine) is the target: open it through its menu
  const photoIdx = await q(`[...document.querySelectorAll('article.post-card')].findIndex(a => a.querySelector('.pc-handle')?.textContent.includes('amina.tahir') && a.querySelectorAll('.ml-pic').length > 1)`)
  await mclick(`document.querySelectorAll('article.post-card')[${photoIdx >= 0 ? photoIdx : mineIdx}].querySelector('.pc-side button')`)
  await wait(`!!document.querySelector('[data-menu="edit"]')`)
  await mclick(`document.querySelector('[data-menu="edit"]')`)
  ok('edit dialog opens', await wait(`!!document.querySelector('[data-post-edit] [data-edit-text]')`))
  await sleep(800)
  ok('Save is off until something changes', await q(`[...document.querySelectorAll('[data-post-edit] header button')].find(b => /^Save/.test(b.textContent.trim()))?.disabled === true`))
  ok('media is a read-only preview (no file input but the cover one)', await q(`!document.querySelector('[data-post-edit] input[type=file]:not([hidden])')`))
  await shot('06-edit-dialog-desktop')
  await q(`(() => { const t = document.querySelector('[data-edit-text]'); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(t, t.value + ' (edited)'); t.dispatchEvent(new Event('input', { bubbles: true })) })()`)
  await sleep(300)
  ok('Save turns on after a change', await q(`[...document.querySelectorAll('[data-post-edit] header button')].find(b => /^Save/.test(b.textContent.trim()))?.disabled === false`))
  await key('Escape')
  ok('leaving with changes asks: Discard / Keep editing, focus on Keep editing', await wait(`!!document.querySelector('[data-post-alert]')`) && /Discard your changes\?/.test(await q(`document.querySelector('[data-post-alert]').innerText`)) && (await active()) === 'CANCEL')
  await shot('07-discard-prompt')
  await key('Enter')                       // Enter on the focused Keep editing
  ok('Keep editing returns to the dialog with the change', await wait(`!document.querySelector('[data-post-alert]')`) && !!(await q(`document.querySelector('[data-edit-text]')?.value.includes('(edited)')`)))
  await q(`[...document.querySelectorAll('[data-post-edit] header button')].find(b => /^Save/.test(b.textContent.trim())).click()`)
  ok('saved: the dialog closes', await wait(`!document.querySelector('[data-post-edit]')`))
  ok('the card shows the small Edited label', await wait(`!!document.querySelector('article.post-card [data-edited]')`))
  await q(`document.querySelector('article.post-card [data-edited]').closest('article').scrollIntoView({block:'center'})`)
  await sleep(300)
  await shot('08-edited-label-desktop')
  await q(`document.querySelector('article.post-card [data-edited]').click()`); await sleep(400)
  ok('tapping Edited shows the time of the edit', /Edited .*20\d\d/.test(await q(`document.querySelector('[data-slot="popover-content"]')?.innerText || ''`)), await q(`document.querySelector('[data-slot="popover-content"]')?.innerText`))
  await shot('09-edited-time-popover')
  await key('Escape')

  /* ---- conflict: another device edits first ---- */
  await mclick(`document.querySelector('article.post-card [data-edited]').closest('article').querySelector('.pc-side button')`)
  await wait(`!!document.querySelector('[data-menu="edit"]')`); await mclick(`document.querySelector('[data-menu="edit"]')`)
  await wait(`!!document.querySelector('[data-edit-text]')`); await sleep(700)
  const pid = await q(`document.querySelector('[data-post-edit]').getAttribute('data-post-id')`)
  /* "Another device" edits the same post: the app's own mock database, version + 1. */
  const other = await q(`(() => { const row = window.__ikaMockDb.posts.find(p => String(p.id) === ${JSON.stringify(pid)}); row.textContent = 'changed on another device'; row.version = (row.version || 1) + 1; return row.version })()`)
  console.log('   other device wrote:', pid, 'now version', other, 'dialog has version', await q(`document.querySelector('[data-post-edit]').getAttribute('data-post-version')`))
  await q(`(() => { const t = document.querySelector('[data-edit-text]'); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(t, 'my change'); t.dispatchEvent(new Event('input', { bubbles: true })) })()`)
  await sleep(200)
  await q(`[...document.querySelectorAll('[data-post-edit] header button')].find(b => /^Save/.test(b.textContent.trim())).click()`)
  ok('409 shows the reload message', await wait(`/changed on another device/.test(document.querySelector('[data-edit-error]')?.innerText || '')`))
  await shot('10-edit-conflict')
  await q(`[...document.querySelectorAll('[data-edit-error] button')].find(b => /Reload/.test(b.textContent)).click()`)
  ok('Reload brings the other device\'s text', await wait(`document.querySelector('[data-edit-text]')?.value === 'changed on another device'`))
  await key('Escape'); await sleep(300)

  /* ---- profile grid tile menu: hover AND keyboard focus ---- */
  await goto(page, `${BASE}/profile`); await sleep(1200)
  await q(`(() => { const b = [...document.querySelectorAll('button[aria-label]')].find(x => /grid/i.test(x.getAttribute('aria-label')) && x.hasAttribute('aria-pressed')); b?.click() })()`)
  await sleep(500)
  ok('grid shows tiles', (await q(`document.querySelectorAll('.pg-cell').length`)) > 0)
  ok('tile menus exist on my own tiles', (await q(`document.querySelectorAll('.pg-cell [data-grid-menu]').length`)) > 0)
  ok('tile ⋯ is hidden until hover or focus', await q(`getComputedStyle(document.querySelector('.pg-cell [data-grid-menu]')).opacity === '0'`))
  await q(`document.querySelector('.pg-cell [data-grid-menu] button').focus()`); await sleep(250)
  ok('keyboard focus shows the tile ⋯', await q(`getComputedStyle(document.querySelector('.pg-cell [data-grid-menu]')).opacity === '1'`))
  await shot('11-grid-tile-menu-focus')
  await key('Enter'); await sleep(300)
  const gridRows = await q(`[...document.querySelectorAll('[role="menu"] [role="menuitem"]')].map(x => x.textContent.trim())`)
  ok('tile menu: Edit, Copy link, Delete', JSON.stringify(gridRows) === JSON.stringify(['Edit', 'Copy link', 'Delete']), JSON.stringify(gridRows))
  await shot('12-grid-tile-menu-open')
  await key('Escape')

  /* ---- Saved: an unavailable card, and a post page that was deleted live ---- */
  await goto(page, `${BASE}/saved`); await sleep(1200)
  const savedId = await q(`(() => { const a = document.querySelector('article.post-card'); return a ? a.querySelector('.pc-body')?.textContent.slice(0, 10) : null })()`)
  const sid = await q(`(async () => { const m = await import('/src/mock/index.js'); const r = await m.resolveMock('GET', '/api/v1/posts/users/u-amina/saves', {}); return (r.value || [])[0]?.id || null })()`)
  ok('Saved has a post', !!sid, String(sid))
  await q(`window.dispatchEvent(new CustomEvent('ika:post-deleted', { detail: { id: ${JSON.stringify(sid)}, own: false } }))`)
  ok('Saved shows "no longer available" with Remove from saved', await wait(`!!document.querySelector('[data-post-unavailable]')`) && /This post is no longer available\./.test(await q(`document.querySelector('[data-post-unavailable]').innerText`)))
  await shot('13-saved-unavailable-card')
  void savedId

  await goto(page, `${BASE}/posts/p-2`); await sleep(1500)
  await shot('14-post-page-owner-menu-comments')
  /* a photo post of mine: the edit dialog shows the photos read-only, with the remove / arrangement controls */
  await mclick(`document.querySelector('article.post-card .pc-side button')`)
  await wait(`!!document.querySelector('[data-menu="edit"]')`)
  await mclick(`document.querySelector('[data-menu="edit"]')`)
  await wait(`!!document.querySelector('[data-edit-text]')`); await sleep(900)
  const rm = await q(`[...document.querySelectorAll('[data-post-edit] button')].filter(b => /Remove this photo/.test(b.getAttribute('aria-label') || b.textContent)).length`)
  ok('photo post: one remove button per photo', rm === 2, String(rm))
  await q(`document.querySelector('[data-post-edit]').scrollTo?.(0, 0)`)
  await shot('20-edit-dialog-photo-post-desktop')
  await q(`[...document.querySelectorAll('[data-post-edit] button')].find(b => /Remove this photo/.test(b.getAttribute('aria-label') || b.textContent)).click()`)
  await sleep(300)
  ok('removing one photo: the other cannot be removed (the last is kept) and the note says why', await q(`[...document.querySelectorAll('[data-post-edit] button')].filter(b => /Remove this photo/.test(b.getAttribute('aria-label') || b.textContent) && !b.disabled).length`) === 0 && /at least one photo/.test(await q(`document.querySelector('[data-post-edit]').innerText`)))
  await shot('21-edit-dialog-photo-removed')
  await key('Escape'); await wait(`!!document.querySelector('[data-post-alert]')`)
  await key('Tab'); await key('Enter')                  // Discard
  await wait(`!document.querySelector('[data-post-edit]')`)
  const cm = await q(`[...document.querySelectorAll('.cmt-meta button[aria-label="Comment options"]')].length`)
  ok('comments carry a ⋯ menu', cm > 0, String(cm))
  await q(`window.dispatchEvent(new CustomEvent('ika:post-deleted', { detail: { id: 'p-2', own: false } }))`)
  ok('post page: calm "This post was deleted." (no redirect)', await wait(`/This post was deleted\./.test(document.body.innerText)`) && (await q('location.pathname')) === '/posts/p-2')
  await shot('15-post-deleted-live')
  await goto(page, `${BASE}/posts/does-not-exist`); await sleep(1200)
  ok('unknown post: calm unavailable state', /This post is no longer available\./.test(await q('document.body.innerText')))
  await shot('16-post-unavailable')

  /* ============ 390 px ============ */
  await size(390, 844, true)
  await goto(page, `${BASE}/`); await sleep(1400)
  const mi = await q(`[...document.querySelectorAll('article.post-card')].findIndex(a => a.querySelector('.pc-handle')?.textContent.includes('amina.tahir') && a.querySelectorAll('.ml-pic').length > 1)`)
  await mclick(`document.querySelectorAll('article.post-card')[${mi >= 0 ? mi : mineIdx}].querySelector('.pc-side button')`)
  await wait(`!!document.querySelector('[data-menu="edit"]')`); await sleep(300)
  await shot('17-owner-menu-390')
  await mclick(`document.querySelector('[data-menu="edit"]')`)
  await wait(`!!document.querySelector('[data-edit-text]')`); await sleep(900)
  await shot('18-edit-dialog-390')
  ok('390px: the edit dialog has no horizontal scroll', await q(`(() => { const d = document.querySelector('[data-post-edit]'); return d.scrollWidth <= d.clientWidth + 1 })()`))
  await q(`document.querySelector('[data-post-edit] [aria-label="Close"]').click()`); await sleep(300)
  await goto(page, `${BASE}/activity/deleted`); await sleep(900)
  await shot('19-recently-deleted-390')
  ok('390px: page has no horizontal scroll', await q(`document.documentElement.scrollWidth <= window.innerWidth + 1`))

  console.log('LEAKED (answered empty):', [...leaked].slice(0, 20).join(' ; ') || 'none')
  console.log('PAGE ERRORS:', errors.length ? errors.slice(0, 5).join('\n') : 'none')
} catch (e) {
  fails++; console.log('FAIL  harness threw:', e?.message || e)
  try { await shot('zz-failure') } catch { /* ignore */ }
} finally { await close() }
console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED')
process.exit(fails ? 1 : 0)
