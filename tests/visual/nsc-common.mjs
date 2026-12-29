/* Shared helpers for the notifications / share / chat-style smoke scripts (test-only; the dev server must run in MOCK mode):
     VITE_USE_MOCK=true npx vite --port 5180 &
   Chrome over CDP, no dependencies, mock data only. Nothing here touches :5173 (the user's own dev server). */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launchChrome, openPage, evaluate, goto, sleep } from './cdp.mjs'

export { evaluate, goto, sleep }
export const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d }
export const BASE = arg('base', 'http://localhost:5180')
export const PORT = Number(arg('port', 9311))
export const SHOTS = arg('shots', '')
if (SHOTS) mkdirSync(SHOTS, { recursive: true })

let failed = 0
export const ok = (name, cond, extra = '') => { if (!cond) failed++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  — ' + extra : ''}`) }
export const finish = () => { console.log(failed ? `\n${failed} check(s) FAILED` : '\nall checks passed'); process.exit(failed ? 1 : 0) }

const prelude = (lang, theme) => `
  localStorage.setItem('ika_mock','on'); localStorage.setItem('ika_lang','${lang}'); localStorage.setItem('ika_mock_lang','${lang === 'ckb' ? 'ku' : lang}');
  localStorage.setItem('ika_token','mock-token'); localStorage.setItem('ika_user', JSON.stringify({id:'u-amina',userId:'u-amina',username:'amina.tahir'}));
  const applyTheme = () => { if (document.documentElement && document.documentElement.getAttribute('data-theme') !== '${theme}') document.documentElement.setAttribute('data-theme','${theme}'); if (document.documentElement) document.documentElement.classList.toggle('dark', '${theme}' === 'dark') };  /* shadcn/Tailwind read the .dark class */
  applyTheme(); document.addEventListener('DOMContentLoaded', () => { applyTheme(); new MutationObserver(applyTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] }) });`

export async function session(lang, width, height, theme = 'light') {
  const browser = await launchChrome({ port: PORT, userDataDir: `/tmp/nibras-nsc-${lang}-${width}-${theme}-${process.pid}` })
  const page = await openPage(browser)
  const errors = []
  const consoleIssues = []
  page.on('Runtime.exceptionThrown', e => errors.push(e.exceptionDetails?.exception?.description || e.exceptionDetails?.text))
  page.on('Runtime.consoleAPICalled', e => {
    if (e.type !== 'error' && e.type !== 'warning') return
    const t = (e.args || []).map(a => a.value || a.description || '').join(' ')
    if (!/^\[api\]/.test(t) && !/Failed to load resource/.test(t)) consoleIssues.push(t)
  })
  await page.send('Page.addScriptToEvaluateOnNewDocument', { source: prelude(lang, theme) })
  await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 700 })
  return { browser, page, errors, consoleIssues }
}
export const shot = async (page, name) => {
  if (!SHOTS) return
  const s = await page.send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(join(SHOTS, name + '.png'), Buffer.from(s.data, 'base64'))
}
export const overflowX = (page) => evaluate(page, 'document.documentElement.scrollWidth - document.documentElement.clientWidth')

/** Rough WCAG contrast of an element's text against its own background (first opaque ancestor). */
export const CONTRAST_JS = `(sel) => {
  const el = document.querySelector(sel); if (!el) return 0
  /* Any CSS colour (rgb, oklch, color-mix …) → [r, g, b, a]: let the browser resolve it by painting one canvas pixel. */
  const cv = document.createElement('canvas'); cv.width = cv.height = 1
  const cx = cv.getContext('2d', { willReadFrequently: true })
  const rgb = (c) => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = '#000'; cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); const d = cx.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255] }
  const lum = ([r,g,b]) => { const f = v => { v/=255; return v<=.03928 ? v/12.92 : Math.pow((v+.055)/1.055,2.4) }; return .2126*f(r)+.7152*f(g)+.0722*f(b) }
  let bg = [255,255,255]; let n = el
  while (n) { const c = rgb(getComputedStyle(n).backgroundColor); if (c.length >= 3 && (c[3] === undefined || c[3] > .9)) { bg = c; break } n = n.parentElement }
  const fg = rgb(getComputedStyle(el).color)
  const a = lum(fg), b = lum(bg); return (Math.max(a,b)+.05)/(Math.min(a,b)+.05)
}`
