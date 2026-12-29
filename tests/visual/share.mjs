/* Browser smoke: the share sheet and the shared card in a chat (brief §10–§12, §21).
     node tests/visual/share.mjs --base http://localhost:5180 [--shots <dir>]      (mock mode, see nsc-common.mjs)
   Per width × language × theme:
     sheet   opens from a feed post · search field · recipients are checkboxes with names · Send is disabled until someone is picked and
             then says "Send to N" · an 11th pick is refused with a message and the sheet stays · a double tap on Send is ONE share
             (idempotency key) · the sheet closes with a "Sent to N" toast · Copy link puts a /p/{token} link on the clipboard
     layout  no sideways scroll · targets >= 44px · no yellow
     card    the chat shows the shared card in its true shape (reserved before any image loads) and the unavailable card without author /
             caption / thumbnail */
import { session, goto, evaluate, sleep, ok, finish, shot, overflowX, BASE } from './nsc-common.mjs'

const YELLOW = `(() => { let n = 0; for (const el of document.querySelectorAll('.nsh-who,.nsh-check,.nsh-send,.chs-card,.chs-play,.nsh-note')) { const cs = getComputedStyle(el); for (const v of [cs.backgroundColor, cs.color, cs.borderColor]) { const m = v.match(/[\\d.]+/g); if (!m) continue; const [r,g,b,a] = m.map(Number); if (a === 0) continue; if (r > 180 && g > 150 && b < 110 && r - b > 90 && Math.abs(r - g) < 90) n++ } } return n })()`
const key = (page, k, code, vk) => Promise.all([
  page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk }),
  page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk }),
])

for (const [lang, width, height, theme] of [['en', 1280, 900, 'light'], ['en', 390, 844, 'dark'], ['en', 320, 640, 'light'], ['ckb', 390, 844, 'light'], ['ckb', 1280, 900, 'dark']]) {
  const { browser, page, errors, consoleIssues } = await session(lang, width, height, theme)
  const tag = `${lang}@${width}/${theme}`
  try {
    await browser.send('Browser.grantPermissions', { permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'] }).catch(() => {})
    await goto(page, `${BASE}/`, { idleMs: 1000 }); await sleep(900)
    const opened = await evaluate(page, '(() => { const b = [...document.querySelectorAll("button.pca")].find(x => /share/i.test(x.textContent) && !x.disabled); if (!b) return false; b.click(); return true })()')
    ok(`${tag} a feed post has a Share button`, opened)
    await sleep(900)
    ok(`${tag} the share sheet opens (dialog with a title)`, await evaluate(page, '!!document.querySelector("[role=dialog] [data-as-title]")'))
    const rows = await evaluate(page, 'document.querySelectorAll(".nsh-who").length')
    ok(`${tag} recipients are listed`, rows >= 5, `${rows}`)
    ok(`${tag} every recipient is a named checkbox`, await evaluate(page, '[...document.querySelectorAll(".nsh-who")].every(b => b.getAttribute("role") === "checkbox" && (b.getAttribute("aria-label") || "").length > 2)'))
    ok(`${tag} Send is disabled until someone is picked`, await evaluate(page, 'document.querySelector(".nsh-send")?.disabled === true'))
    ok(`${tag} search field is present and labelled`, await evaluate(page, '!!document.querySelector(".nsh-search input[aria-label]")'))
    ok(`${tag} no sideways scroll`, (await overflowX(page)) <= 1, `${await overflowX(page)}px`)
    const small = await evaluate(page, '[...document.querySelectorAll(".nsh-who,.nsh-send,.share-act")].filter(b => { const r = b.getBoundingClientRect(); return r.height < 43.5 }).length')
    ok(`${tag} targets are >= 44px`, small === 0, `${small}`)

    await evaluate(page, '[...document.querySelectorAll(".nsh-who")].slice(0, 2).forEach(b => b.click())')
    await sleep(300)
    const label = await evaluate(page, 'document.querySelector(".nsh-send")?.textContent')
    ok(`${tag} Send states the count`, /2/.test(label || '') && (lang === 'ckb' ? !/^Send/.test(label) : /Send to 2/.test(label)), label)
    ok(`${tag} the message field appears once someone is selected`, await evaluate(page, '!!document.querySelector(".nsh-msg")'))
    ok(`${tag} selected recipients show a check mark (not colour alone)`, (await evaluate(page, 'document.querySelectorAll(".nsh-check").length')) === 2)
    ok(`${tag} no yellow`, (await evaluate(page, YELLOW)) === 0)
    await shot(page, `share-${tag.replace(/[/@]/g, '-')}`)

    // 11th pick is refused
    await evaluate(page, '[...document.querySelectorAll(".nsh-who")].slice(2).forEach(b => b.click())')
    await sleep(300)
    const picked = await evaluate(page, 'document.querySelectorAll(".nsh-who[aria-checked=true]").length')
    ok(`${tag} an 11th recipient is refused and the sheet stays open`, picked === 10 && (await evaluate(page, '!!document.querySelector("[role=dialog]")')), `${picked} picked`)
    ok(`${tag} the limit is explained in a toast`, await evaluate(page, '/10/.test(document.querySelector("#toast")?.textContent || "")'))
    await evaluate(page, '[...document.querySelectorAll(".nsh-who[aria-checked=true]")].slice(2).forEach(b => b.click())')
    await sleep(250)

    // double tap on Send = one share
    await evaluate(page, '(() => { const b = document.querySelector(".nsh-send"); b.click(); b.click() })()')
    await sleep(900)
    const sends = await evaluate(page, 'Object.keys(window.__ikaMockDb?.__nsc?.sends || {}).length')
    ok(`${tag} a double tap on Send is ONE share (idempotency)`, sends === 1, `${sends}`)
    ok(`${tag} the sheet closes and a "Sent" toast shows`, !(await evaluate(page, '!!document.querySelector("[role=dialog]")')) && (await evaluate(page, '/2/.test(document.querySelector("#toast")?.textContent || "")')))

    // copy link
    await evaluate(page, '[...document.querySelectorAll("button.pca")].find(x => /share/i.test(x.textContent) && !x.disabled)?.click()')
    await sleep(900)
    await evaluate(page, '[...document.querySelectorAll(".share-act")].find(b => /copy|کۆپی/i.test(b.textContent))?.click()')
    await sleep(700)
    const clip = await evaluate(page, 'navigator.clipboard.readText().catch(() => "")')
    ok(`${tag} Copy link puts a /p/{token} link on the clipboard`, /\/p\/[A-Za-z0-9]{8,10}$/.test(clip), clip)
    await key(page, 'Escape', 'Escape', 27); await sleep(500)

    // the shared card in the chat
    await goto(page, `${BASE}/chat/c-dm-karwan`, { idleMs: 900 }); await sleep(900)
    const cards = await evaluate(page, 'document.querySelectorAll(".chs-card").length')
    ok(`${tag} the chat shows two shared cards (live + unavailable)`, cards === 2, `${cards}`)
    const live = await evaluate(page, '(() => { const c = document.querySelector(".chs-card:not(.gone)"); if (!c) return null; const m = c.querySelector(".chs-media"); const r = m?.getBoundingClientRect(); return { h: r?.height || 0, w: r?.width || 0, who: c.querySelector(".chs-who")?.textContent, kind: c.querySelector(".chs-kind")?.textContent } })()')
    ok(`${tag} the live card reserves its true shape before any image loads`, !!live && live.h > 40 && Math.abs(live.w / live.h - 1.7778) < 0.1, JSON.stringify(live))
    ok(`${tag} the live card names the author and the type`, !!live && !!live.who && !!live.kind)
    const gone = await evaluate(page, '(() => { const c = document.querySelector(".chs-card.gone"); return c ? { txt: c.textContent.trim(), imgs: c.querySelectorAll("img").length, who: !!c.querySelector(".chs-who") } : null })()')
    ok(`${tag} the unavailable card shows no author, no caption, no image`, !!gone && gone.imgs === 0 && !gone.who && gone.txt.length > 5, JSON.stringify(gone))
    ok(`${tag} no sideways scroll in the chat`, (await overflowX(page)) <= 1)
    await shot(page, `shared-card-${tag.replace(/[/@]/g, '-')}`)
    ok(`${tag} no uncaught errors / React warnings`, errors.length === 0 && consoleIssues.length === 0, [...errors, ...consoleIssues].slice(0, 2).join(' | ').slice(0, 220))
  } catch (e) { ok(`${tag} share script ran`, false, String(e).slice(0, 220)) }
  finally { await browser.close() }
}

// "Add to story": the Create flow reads the share state and opens the story editor with the item drawn as a card
{
  const { browser, page, errors } = await session('en', 1280, 900, 'light')
  try {
    await goto(page, `${BASE}/`, { idleMs: 1000 }); await sleep(900)
    await evaluate(page, '[...document.querySelectorAll("button.pca")].find(x => /share/i.test(x.textContent) && !x.disabled)?.click()')
    await sleep(900)
    await evaluate(page, '[...document.querySelectorAll(".share-act")].find(b => /story/i.test(b.textContent))?.click()')
    let path = ''
    for (let i = 0; i < 20 && !/\/create\/story\/edit/.test(path); i++) { await sleep(400); path = await evaluate(page, 'location.pathname') }
    ok('Add to story opens the story editor (/create/story/edit)', /\/create\/story\/edit/.test(path), path)
    ok('the story editor holds the card as its item (a preview image is shown)', await evaluate(page, '!!document.querySelector(".cf img, .cf canvas, .cf video")'))
    ok('no uncaught errors', errors.length === 0, errors.slice(0, 1).join('').slice(0, 160))
    await shot(page, 'add-to-story')
  } catch (e) { ok('add-to-story script ran', false, String(e).slice(0, 200)) }
  finally { await browser.close() }
}
finish()
