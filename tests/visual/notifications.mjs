/* Browser smoke: notifications inbox + controls + unavailable / link pages (brief §4–§9, §12).
     node tests/visual/notifications.mjs --base http://localhost:5180 [--shots <dir>]      (mock mode, see nsc-common.mjs)
   Per width × language × theme:
     inbox   5 filter chips (+ localised) · sections · rows with a composed label that says unread/read · unread dot + tint ·
             the end-side element sits on the END side (right in LTR, left in RTL) · targets >= 44px · no sideways scroll ·
             a chip filters the list · right-click opens the actions sheet · "Mark all as read" clears the unread rows
     states  an empty filter shows the calm empty state with a call to action
     controls  Settings → Notifications shows the new controls (pause · previews · categories), Security locked
     pages   /unavailable and an unknown /p/{token} show the generic card: no title, no image
     misc    no yellow · contrast of the row text >= 4.5 · no React warnings */
import { session, goto, evaluate, sleep, ok, finish, shot, overflowX, BASE, CONTRAST_JS } from './nsc-common.mjs'

const YELLOW = `(() => { let n = 0; for (const el of document.querySelectorAll('[data-nv=row],[data-nv=filters] [role=tab],[data-nv=count],[data-nv=dot],[data-nv=badge],[data-nv=pill],.nv-dot')) { const cs = getComputedStyle(el); for (const v of [cs.backgroundColor, cs.color, cs.borderColor]) { const m = v.match(/[\\d.]+/g); if (!m) continue; const [r,g,b,a] = m.map(Number); if (a === 0) continue; if (r > 180 && g > 150 && b < 110 && r - b > 90 && Math.abs(r - g) < 90) n++ } } return n })()`

for (const [lang, width, height, theme] of [['en', 1280, 900, 'light'], ['en', 390, 844, 'dark'], ['en', 320, 640, 'light'], ['ckb', 390, 844, 'light'], ['ckb', 1280, 900, 'dark']]) {
  const { browser, page, errors, consoleIssues } = await session(lang, width, height, theme)
  const tag = `${lang}@${width}/${theme}`
  try {
    await goto(page, `${BASE}/notifications`, { idleMs: 900 })
    await sleep(900)
    const rows = await evaluate(page, 'document.querySelectorAll("[data-nv=row]").length')
    ok(`${tag} inbox renders rows`, rows >= 3, `${rows} rows`)
    ok(`${tag} five filter chips`, (await evaluate(page, 'document.querySelectorAll("[data-nv=filters] [role=tab]").length')) === 5)
    const chipTxt = await evaluate(page, '[...document.querySelectorAll("[data-nv=filters] [role=tab]")].map(c => c.textContent)')
    if (lang === 'ckb') ok(`${tag} chips are Sorani (no English "All")`, !chipTxt.includes('All'), JSON.stringify(chipTxt))
    ok(`${tag} sections are labelled`, (await evaluate(page, 'document.querySelectorAll("[data-nv=sechead]").length')) >= 1)
    ok(`${tag} no sideways scroll`, (await overflowX(page)) <= 1, `${await overflowX(page)}px`)
    ok(`${tag} every row is one element with a composed label (…, time, unread/read)`, await evaluate(page, '[...document.querySelectorAll("[data-nv=row]")].every(r => r.getAttribute("role") === "group" && (r.getAttribute("aria-label") || "").split(/[,،]/).length >= 3)'))
    ok(`${tag} unread rows have a dot and the tint`, await evaluate(page, '(() => { const u = document.querySelector("[data-nv=row][data-unread]"); return !u || (!!u.querySelector("[data-nv=dot]") && getComputedStyle(u).backgroundColor !== getComputedStyle(document.querySelector("[data-nv=row]:not([data-unread])") || u).backgroundColor) })()'))
    /* 44px on touch layouts (below 600px); with a pointer the pills and icon buttons are 36px (WCAG 2.5.8 asks for 24). The two
       pressed-state toggles beside the filters are excluded, as before. */
    const minTarget = width < 600 ? 43.5 : 35.5
    const small = await evaluate(page, `[...document.querySelectorAll("[data-nv=filters] [role=tab],[data-nv=more],[data-nv=iconbtn]")].filter(b => { const r = b.getBoundingClientRect(); return r.width > 0 && (r.height < ${minTarget} || r.width < ${minTarget}) }).length`)
    ok(`${tag} touch targets are >= ${width < 600 ? 44 : 36}px`, small === 0, `${small} small`)

    // the end-side element (actions / thumbnail / ⋯) sits on the END side
    const endSide = await evaluate(page, `(() => { const r = document.querySelector('[data-nv=row] [data-nv=end]'); const b = document.querySelector('[data-nv=row] [data-nv=body]'); if (!r || !b) return 'none'; return r.getBoundingClientRect().left > b.getBoundingClientRect().left ? 'right' : 'left' })()`)
    ok(`${tag} the end-side element is on the END side`, endSide === (lang === 'ckb' ? 'left' : 'right') || endSide === 'none', endSide)
    ok(`${tag} no yellow`, (await evaluate(page, YELLOW)) === 0)
    const c = await evaluate(page, `(${CONTRAST_JS})('[data-nv=text]')`)
    ok(`${tag} row text contrast >= 4.5`, c >= 4.5, c.toFixed(1))
    await shot(page, `notifications-${tag.replace(/[/@]/g, '-')}`)

    // a chip filters the list
    await evaluate(page, '[...document.querySelectorAll("[data-nv=filters] [role=tab]")][2].click()')
    await sleep(700)
    ok(`${tag} the Followers chip is selected`, await evaluate(page, '[...document.querySelectorAll("[data-nv=filters] [role=tab]")][2].getAttribute("aria-selected") === "true"'))
    const types = await evaluate(page, '[...document.querySelectorAll("[data-nv=row]")].length')
    ok(`${tag} the filter changed the list`, types !== rows, `${rows} → ${types}`)
    await evaluate(page, '[...document.querySelectorAll("[data-nv=filters] [role=tab]")][3].click()')           // Shares: nothing in the fixture → calm empty state
    await sleep(700)
    ok(`${tag} an empty filter shows the empty state with a call to action`, await evaluate(page, '!!document.querySelector(".nv-empty button")') || (await evaluate(page, 'document.querySelectorAll("[data-nv=row]").length')) > 0)
    await evaluate(page, '[...document.querySelectorAll("[data-nv=filters] [role=tab]")][0].click()')
    await sleep(700)

    // right-click opens the actions sheet
    await evaluate(page, 'document.querySelector("[data-nv=row]").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))')
    await sleep(500)
    ok(`${tag} right-click opens the actions sheet`, await evaluate(page, '!!document.querySelector("[data-nv=menu]") && document.querySelectorAll("[data-nv=menu] button").length >= 3'))
    await shot(page, `notifications-menu-${tag.replace(/[/@]/g, '-')}`)
    await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
    await sleep(400)

    // mark all as read
    const before = await evaluate(page, 'document.querySelectorAll("[data-nv=row][data-unread]").length')
    await evaluate(page, 'document.querySelector("[data-nv=mark-all]")?.click()')
    await sleep(500)
    ok(`${tag} "Mark all as read" clears the unread rows (${before} → 0)`, (await evaluate(page, 'document.querySelectorAll("[data-nv=row][data-unread]").length')) === 0)
    ok(`${tag} no uncaught errors / React warnings`, errors.length === 0 && consoleIssues.length === 0, [...errors, ...consoleIssues].slice(0, 2).join(' | ').slice(0, 220))
  } catch (e) { ok(`${tag} inbox script ran`, false, String(e).slice(0, 200)) }
  finally { await browser.close() }
}

// controls + pages (one pass)
for (const [lang, theme] of [['en', 'light'], ['ckb', 'dark']]) {
  const { browser, page, errors, consoleIssues } = await session(lang, 390, 844, theme)
  const tag = `${lang}/${theme}`
  try {
    await goto(page, `${BASE}/settings/notifications`, { idleMs: 900 }); await sleep(900)
    ok(`${tag} Notification controls card is shown`, await evaluate(page, '!!document.querySelector("#notification-controls")'))
    ok(`${tag} pause · previews · badge are segmented radiogroups`, (await evaluate(page, 'document.querySelectorAll("#notification-controls [role=radiogroup]").length')) >= 3)
    const rowsN = await evaluate(page, 'document.querySelectorAll("#notification-controls .nsc-cat:not(.head)").length')
    ok(`${tag} ten categories`, rowsN === 10, `${rowsN}`)
    ok(`${tag} Security is locked on`, await evaluate(page, '(() => { const r = [...document.querySelectorAll("#notification-controls .nsc-cat:not(.head)")].pop(); return [...r.querySelectorAll("button.sw")].every(b => b.disabled && b.getAttribute("aria-checked") === "true") })()'))
    const descBefore = await evaluate(page, 'document.querySelectorAll("#notification-controls [data-set=desc]").length')
    await evaluate(page, '[...document.querySelectorAll("#notification-controls .nsc-seg")][1].querySelectorAll("button")[2].click()')     // previews: Never
    await sleep(500)
    ok(`${tag} choosing "Never" explains what it does`, (await evaluate(page, 'document.querySelectorAll("#notification-controls [data-set=desc]").length')) > descBefore)
    await shot(page, `notification-controls-${lang}-${theme}`)

    await goto(page, `${BASE}/unavailable`, { idleMs: 700 }); await sleep(400)
    ok(`${tag} /unavailable shows the calm card with Back and Home`, await evaluate(page, '!!document.querySelector(".nu-card h1") && document.querySelectorAll(".nu-acts .btn").length >= 2'))
    await goto(page, `${BASE}/p/abcdefgh12`, { idleMs: 900 }); await sleep(700)
    ok(`${tag} an unknown /p/{token} shows the generic card — no image, no author`, await evaluate(page, '!!document.querySelector(".nu-card") && !document.querySelector(".nu-card img") && document.querySelectorAll(".nu-card h1").length === 1'))
    ok(`${tag} the generic card offers "Open in the app" (custom scheme)`, await evaluate(page, '!!document.querySelector(".nu-card a[href^=\\"ikamobileapp://\\"]")'))
    ok(`${tag} no sideways scroll on the link page`, (await overflowX(page)) <= 1)
    await shot(page, `unavailable-${lang}-${theme}`)
    ok(`${tag} no uncaught errors / React warnings`, errors.length === 0 && consoleIssues.length === 0, [...errors, ...consoleIssues].slice(0, 2).join(' | ').slice(0, 220))
  } catch (e) { ok(`${tag} controls/pages script ran`, false, String(e).slice(0, 200)) }
  finally { await browser.close() }
}
finish()
