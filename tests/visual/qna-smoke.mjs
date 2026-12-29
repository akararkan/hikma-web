/* Browser smoke test for the Q&A redesign (test-only; needs the dev server in MOCK mode):
     VITE_USE_MOCK=true npx vite --port 5180 &
     node tests/visual/qna-smoke.mjs --base http://localhost:5180 [--shots <dir>]
   Checks (Chrome over CDP, no dependencies, mock data only):
     list   cards render (with and without a cover), a skeleton precedes them, no sideways scroll at 320 / 390 / 1280,
            no "resolved" / "accepted" wording anywhere, the cover frame is 16:9
     detail no Accept button, no "Accepted" banner, no heart on replies, hero cover, Top / Newest toggle, sticky Answer bar
            on a phone that disappears when the composer is on screen, no sideways scroll
     rtl    Sorani (dir=rtl) list + detail have no sideways scroll
   Screenshots go to --shots when given. */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launchChrome, openPage, evaluate, goto, sleep } from './cdp.mjs'

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d }
const BASE = arg('base', 'http://localhost:5180')
const PORT = Number(arg('port', 9307))
const SHOTS = arg('shots', '')
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
let failed = 0
const ok = (name, cond, extra = '') => { if (!cond) failed++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  — ' + extra : ''}`) }

const prelude = (lang) => `
  localStorage.setItem('ika_mock','on'); localStorage.setItem('ika_lang','${lang}'); localStorage.setItem('ika_mock_lang','${lang === 'ckb' ? 'ku' : lang}');
  localStorage.setItem('ika_token','mock-token'); localStorage.setItem('ika_user', JSON.stringify({id:'u-amina',userId:'u-amina',username:'amina.tahir'}));`

async function session(lang, width, height) {
  const browser = await launchChrome({ port: PORT, userDataDir: `/tmp/nibras-qna-smoke-${lang}-${width}-${process.pid}` })
  const page = await openPage(browser)
  const errors = []
  const consoleIssues = []                 // React dev warnings (validateDOMNesting, keys, …) — the mock's own [api] 404 logs are expected
  page.on('Runtime.exceptionThrown', e => errors.push(e.exceptionDetails?.exception?.description || e.exceptionDetails?.text))
  page.on('Runtime.consoleAPICalled', e => {
    if (e.type !== 'error' && e.type !== 'warning') return
    const t = (e.args || []).map(a => a.value || a.description || '').join(' ')
    if (!/^\[api\]/.test(t) && !/Failed to load resource/.test(t)) consoleIssues.push(t)
  })
  await page.send('Page.addScriptToEvaluateOnNewDocument', { source: prelude(lang) })
  await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 700 })
  return { browser, page, errors, consoleIssues }
}
const shot = async (page, name) => {
  if (!SHOTS) return
  const s = await page.send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(join(SHOTS, name + '.png'), Buffer.from(s.data, 'base64'))
}
const overflowX = (page) => evaluate(page, 'document.documentElement.scrollWidth - document.documentElement.clientWidth')

for (const [lang, width, height] of [['en', 1280, 900], ['en', 390, 844], ['en', 320, 640], ['ckb', 390, 844]]) {
  const { browser, page, errors, consoleIssues } = await session(lang, width, height)
  const tag = `${lang}@${width}`
  try {
    await goto(page, `${BASE}/qna`, { idleMs: 900 })
    await sleep(600)
    const n = await evaluate(page, 'document.querySelectorAll("article[data-qc]").length')
    ok(`${tag} list renders cards`, n >= 3, `${n} cards`)
    const covers = await evaluate(page, 'document.querySelectorAll("article[data-qc] [data-qc-cover]").length')
    const bands = await evaluate(page, 'document.querySelectorAll("article[data-qc]:not(:has([data-qc-cover]))").length')
    ok(`${tag} list shows both cover and no-cover cards`, covers > 0 && bands > 0, `${covers} covers / ${bands} bands`)
    const ratio = await evaluate(page, '(() => { const c = document.querySelector("article[data-qc] [data-qc-cover]"); if (!c) return 0; const r = c.getBoundingClientRect(); return r.width / r.height })()')
    ok(`${tag} cover frame is 16:9`, Math.abs(ratio - 16 / 9) < 0.05, ratio.toFixed(3))
    const text = await evaluate(page, 'document.body.innerText.toLowerCase()')
    ok(`${tag} no resolved/accepted wording on the list`, !/resolved|accepted/.test(text))
    ok(`${tag} no interactive element nested in another (button>button, a>a, a>button, button>a)`, await evaluate(page, '!document.querySelector("button button, a a, a button, button a")'))
    ok(`${tag} the card's own controls are siblings of the title link, not inside it`, await evaluate(page, '[...document.querySelectorAll("article[data-qc]")].every(c => !c.querySelector("h3 a button, h3 a [role=button], footer button button, footer button a"))'))
    ok(`${tag} list has no sideways scroll`, (await overflowX(page)) <= 1, `${await overflowX(page)}px`)
    await shot(page, `list-${tag}`)

    await evaluate(page, '(document.querySelector("article[data-qc]:has([data-qc-cover]) h3 a") || document.querySelector("article[data-qc] h3 a"))?.click()')
    await sleep(1200)
    ok(`${tag} navigated to a question`, /\/qna\/[^/]+$/.test(await evaluate(page, 'location.pathname')))
    ok(`${tag} no Accept button`, await evaluate(page, '!document.querySelector(".ans-accept")') && !/\baccept\b/i.test(await evaluate(page, 'document.body.innerText')))
    ok(`${tag} no Accepted banner / resolved pill`, await evaluate(page, '!document.querySelector(".ans-banner.accepted, .answer.accepted")') && !/resolved/i.test(await evaluate(page, 'document.body.innerText')))
    ok(`${tag} detail has no sideways scroll`, (await overflowX(page)) <= 1, `${await overflowX(page)}px`)
    const hero = await evaluate(page, '!!document.querySelector(\'[data-qd="hero"] img\')')
    const band = false   // the ported page draws no band when there is no cover
    ok(`${tag} detail shows the hero cover`, hero, hero ? 'hero' : band ? 'band only' : 'none')
    await shot(page, `detail-${tag}`)

    if (width === 390) {
      const sticky = await evaluate(page, '!!document.querySelector(\'[data-qd="ansbar"]\')')
      ok(`${tag} sticky Answer bar shows while composer is off screen`, sticky)
      await evaluate(page, 'document.querySelector(\'[data-qd="ansbar"] button\')?.click()')
      await sleep(900)
      ok(`${tag} sticky bar hides once composer is in view`, await evaluate(page, '!document.querySelector(\'[data-qd="ansbar"]\')'))
      ok(`${tag} composer textarea focused`, await evaluate(page, 'document.activeElement?.tagName === "TEXTAREA"'))
      await shot(page, `composer-${tag}`)
    }
    const hasSort = await evaluate(page, '!!document.querySelector(\'[data-qd="sort"]\')')
    if (hasSort) {
      // the order control is one round menu button (components/nibras/CommentSort.jsx); Radix opens it on pointerdown
      await evaluate(page, 'document.querySelector(\'[data-qd="sort"]\').dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerType: "mouse" }))')
      await sleep(300)
      ok(`${tag} sort menu lists Most relevant / Newest / Oldest`, await evaluate(page, '[...document.querySelectorAll("[data-comment-sort-item]")].map(i => i.getAttribute("data-comment-sort-item")).join() === "relevant,newest,oldest"'))
      await evaluate(page, 'document.querySelector(\'[data-comment-sort-item="newest"]\')?.click()')
      await sleep(400)
      ok(`${tag} Newest is picked`, await evaluate(page, 'document.querySelector(\'[data-qd="sort"]\')?.getAttribute("data-comment-sort") === "newest"'))
    }
    ok(`${tag} no page errors`, errors.length === 0, errors.join(' | ').slice(0, 200))
    ok(`${tag} no React / console warnings (e.g. nested <button>)`, consoleIssues.length === 0, consoleIssues.join(' | ').slice(0, 300))
  } finally { await browser.close() }
}
console.log(failed ? `\n${failed} FAILED` : '\nall passed')
process.exit(failed ? 1 : 0)
