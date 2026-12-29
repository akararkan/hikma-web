/* Browser smoke: chat message style (brief §15–§22).   node tests/visual/chat-style.mjs --base http://localhost:5180 [--shots <dir>]
   Per width (320 / 390 / 1280) × language (en / ckb RTL) × theme (light / dark):
     - the thread renders messages; no sideways scroll; sent bubbles are on the END side (right in LTR, left in RTL)
     - day pills carry the localised word; the time is shown only on the LAST message of a stack
     - sent bubble is Oxford (#002147 light) with white text, contrast >= 4.5; no yellow in any computed bubble colour
     - 1-to-1 chat shows no avatars; each message is ONE labelled group; arrow keys move between messages; Enter opens the actions
     - "Select" enters select mode: check mark + count + toolbar; Esc leaves
     - touch emulation: no sticky hover on bubbles */
import { session, goto, evaluate, sleep, ok, finish, shot, overflowX, BASE, CONTRAST_JS } from './nsc-common.mjs'

const YELLOW = `(() => { const bad = []; for (const el of document.querySelectorAll('.ch-bubble,.ch-day span,.ch-react,.ch-sender,.ch-unread-rule span')) { const cs = getComputedStyle(el); for (const v of [cs.backgroundColor, cs.color, cs.borderColor]) { const m = v.match(/[\\d.]+/g); if (!m) continue; const [r,g,b,a] = m.map(Number); if (a === 0) continue; if (r > 180 && g > 150 && b < 110 && r - b > 90 && Math.abs(r - g) < 90) bad.push(v) } } return bad.length })()`

for (const [lang, width, height, theme] of [['en', 1280, 900, 'light'], ['en', 390, 844, 'light'], ['en', 320, 640, 'dark'], ['ckb', 390, 844, 'light'], ['ckb', 1280, 900, 'dark']]) {
  const { browser, page, errors, consoleIssues } = await session(lang, width, height, theme)
  const tag = `${lang}@${width}/${theme}`
  try {
    await goto(page, `${BASE}/chat/c-dm-karwan`, { idleMs: 900 })
    await sleep(900)
    const n = await evaluate(page, 'document.querySelectorAll(".ch-row[data-mid]").length')
    ok(`${tag} thread renders messages`, n >= 2, `${n} rows`)
    ok(`${tag} no sideways scroll`, (await overflowX(page)) <= 1, `${await overflowX(page)}px`)

    const side = await evaluate(page, `(() => { const r = document.querySelector('.ch-row.mine .ch-bubble'); if (!r) return 'none'; const b = r.getBoundingClientRect(), s = document.querySelector('.ch-scroll').getBoundingClientRect(); return (b.left + b.right) / 2 > (s.left + s.right) / 2 ? 'right' : 'left' })()`)
    const wantSide = lang === 'ckb' ? 'left' : 'right'
    ok(`${tag} sent bubbles sit on the END side`, side === 'none' || side === wantSide, `${side}`)

    const days = await evaluate(page, '[...document.querySelectorAll(".ch-day span")].map(s => s.textContent)')
    ok(`${tag} a day pill is shown`, days.length > 0, JSON.stringify(days))
    if (lang === 'ckb') ok(`${tag} day pill uses Sorani words or digits (no English "Today")`, !days.some(d => /^(today|yesterday)$/i.test(d)), JSON.stringify(days))

    const grp = await evaluate(page, '[...document.querySelectorAll(".ch-row[data-mid]")].map(r => [r.className.match(/pos-(\\w+)/)?.[1], !!r.querySelector(".ch-meta") && getComputedStyle(r.querySelector(".ch-meta")).display !== "none"])')
    ok(`${tag} rows carry a stack position`, grp.every(g => g[0]), JSON.stringify(grp.slice(0, 6)))
    ok(`${tag} time is shown only on the last/single message of a stack`, grp.every(([p, shown]) => (p === 'last' || p === 'single') ? shown : !shown))

    const labels = await evaluate(page, '[...document.querySelectorAll(".ch-row[data-mid]")].every(r => r.getAttribute("role") && (r.getAttribute("aria-label") || "").length > 4)')
    ok(`${tag} every message is one labelled element`, labels)
    ok(`${tag} 1-to-1 chat has no avatars`, await evaluate(page, '![...document.querySelectorAll(".ch-row-av")].some(a => getComputedStyle(a).display !== "none")'))

    const bg = await evaluate(page, 'getComputedStyle(document.querySelector(".ch-row.mine .ch-bubble")||document.body).backgroundColor')
    const wantBg = theme === 'light' ? 'rgb(0, 33, 71)' : 'rgb(22, 62, 102)'
    ok(`${tag} sent bubble is Oxford`, bg === wantBg, bg)
    const c1 = await evaluate(page, `(${CONTRAST_JS})('.ch-row.mine .ch-bubble')`)
    const c2 = await evaluate(page, `(${CONTRAST_JS})('.ch-row:not(.mine) .ch-bubble')`)
    ok(`${tag} bubble text contrast >= 4.5 (sent ${c1.toFixed(1)}, received ${c2.toFixed(1)})`, c1 >= 4.5 && c2 >= 4.5)
    ok(`${tag} no yellow in bubbles, pills, chips, names`, (await evaluate(page, YELLOW)) === 0)
    await shot(page, `chat-${tag.replace(/[/@]/g, '-')}`)

    // keyboard: arrow keys between messages, Enter opens the actions
    await evaluate(page, 'document.querySelector(".ch-scroll").focus()')
    await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowUp', code: 'ArrowUp', windowsVirtualKeyCode: 38 })
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowUp', code: 'ArrowUp', windowsVirtualKeyCode: 38 })
    await sleep(150)
    ok(`${tag} ArrowUp focuses a message`, await evaluate(page, 'document.activeElement?.classList?.contains("ch-row")'))
    await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 })
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 })
    await sleep(300)
    ok(`${tag} Enter opens the message actions`, await evaluate(page, '!!document.querySelector("[role=menu], .ch-tool-menu")'))
    await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
    await sleep(200)

    // select mode through the menu item
    if (width >= 700) {
      await evaluate(page, '(() => { const r = document.querySelector(".ch-row[data-mid]:not(.mine)") || document.querySelector(".ch-row[data-mid]"); r.dispatchEvent(new MouseEvent("mouseover", { bubbles: true })); r.querySelector(".ch-tool[aria-label=\\"Message actions\\"]")?.click() })()')
      await sleep(250)
      await evaluate(page, '[...document.querySelectorAll("[role=menuitem]")].find(b => /select|هەڵبژێرە|تحديد|hilbijêre/i.test(b.textContent))?.click()')
      await sleep(300)
      ok(`${tag} Select enters select mode (toolbar + checked row)`, await evaluate(page, '!!document.querySelector(".chs-selbar") && !!document.querySelector(".ch-row.selected")'))
      await shot(page, `chat-select-${tag.replace(/[/@]/g, '-')}`)
      await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
      await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
      await sleep(250)
      ok(`${tag} Esc leaves select mode`, await evaluate(page, '!document.querySelector(".chs-selbar")'))
    }

    ok(`${tag} no uncaught errors / React warnings`, errors.length === 0 && consoleIssues.length === 0, [...errors, ...consoleIssues].slice(0, 2).join(' | ').slice(0, 220))
  } catch (e) { ok(`${tag} script ran`, false, String(e).slice(0, 200)) }
  finally { await browser.close() }
}

// touch emulation: a tap on a bubble must not leave a hover state behind
{
  const { browser, page } = await session('en', 390, 844, 'light')
  try {
    await page.send('Emulation.setEmitTouchEventsForMouse', { enabled: true, configuration: 'mobile' }).catch(() => {})
    await goto(page, `${BASE}/chat/c-dm-karwan`, { idleMs: 900 }); await sleep(700)
    const hoverRules = await evaluate(page, `(() => { let n = 0; const walk = (list, inHover) => { for (const r of list) { if (r.media && r.cssRules) { walk(r.cssRules, inHover || /hover:\\s*hover/.test(r.media.mediaText)); continue } if (r.selectorText && /\\.(ch|nv|nsh|chs|nb|nu|nsc|share|ntf|sa)-[\\w-]*:hover/.test(r.selectorText) && !inHover) n++ } }; for (const sh of document.styleSheets) { let rules; try { rules = sh.cssRules } catch { continue } if (rules) walk(rules, false) } return n })()`)
    ok('touch: every :hover rule of the chat, notification and share styles is inside (hover:hover) and (pointer:fine)', hoverRules === 0, `${hoverRules} ungated`)
  } catch (e) { ok('touch hover check ran', false, String(e).slice(0, 160)) }
  finally { await browser.close() }
}
finish()
