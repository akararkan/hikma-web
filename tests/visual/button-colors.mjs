#!/usr/bin/env node
/* Brand check (test-only): every primary / call-to-action button must be Oxford-blue family — never green, never
   black-on-colour. Reads the COMPUTED background and text colour of each primary-looking control on the key pages, in
   light and dark, English and Arabic, and fails on a green hue (70°–170°) or a near-black label on a coloured plate.
     VITE_USE_MOCK=true vite --port 5180 &    node tests/visual/button-colors.mjs --base http://localhost:5180 [--assert]  */
import { launchChrome, openPage, goto, sleep } from './cdp.mjs'

const argv = process.argv.slice(2)
const arg = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d }
const BASE = arg('base', 'http://localhost:5180')
const ASSERT = argv.includes('--assert')
const ROUTES = ['/', '/explore', '/profile', '/settings', '/settings/privacy', '/create', '/create/post/pick', '/follow-requests', '/chat']
const SELECTOR = '.btn-primary, .cf-btn.primary, .cta-compose, button.primary, a.btn-primary, .btn-brand, [class*="btn-primary"], .nav-compose, a.mid'

const probe = `(() => {
  const parse = (c) => { const m = c.match(/rgba?\\(([^)]+)\\)/); if (!m) return null; const [r, g, b, a = 1] = m[1].split(',').map(Number); return { r, g, b, a } }
  const hsl = ({ r, g, b }) => { r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2; const d = mx - mn; let h = 0, s = 0
    if (d) { s = d / (1 - Math.abs(2 * l - 1)); h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h = (h * 60 + 360) % 360 } return { h, s, l } }
  const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
  const out = []
  for (const el of document.querySelectorAll(${JSON.stringify(SELECTOR)})) {
    const r = el.getBoundingClientRect(); if (r.width < 8 || r.height < 8) continue
    const cs = getComputedStyle(el); const bg = parse(cs.backgroundColor); const fg = parse(cs.color)
    if (!bg || bg.a < 0.5) continue                         // transparent: not a coloured plate
    const H = hsl(bg)
    out.push({ cls: String(el.className).slice(0, 40), text: (el.textContent || '').trim().slice(0, 20), bg: cs.backgroundColor, fg: cs.color,
      hue: Math.round(H.h), sat: +H.s.toFixed(2), green: H.s > 0.2 && H.h >= 70 && H.h <= 170,
      blackOnColour: H.s > 0.15 && lum(fg) < 0.02 })
  }
  return out
})()`

const browser = await launchChrome({ port: 9310, userDataDir: '/tmp/button-colors-chrome' })
const fails = []; let seen = 0
try {
  const page = await openPage(browser)
  await page.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false })
  for (const theme of ['light', 'dark']) for (const lang of ['en', 'ar']) {
    await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] })
    await page.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: '1' }).catch(() => {})
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.setItem('ika_mock','on'); localStorage.setItem('ika_lang','${lang}'); localStorage.setItem('ika_mock_lang','${lang === 'ar' ? 'ar' : 'en'}'); localStorage.setItem('ika_theme','${theme}'); localStorage.setItem('ika_token','mock-token'); localStorage.setItem('ika_user', JSON.stringify({id:'u-amina',userId:'u-amina',username:'amina.tahir'}));` })
    for (const path of ROUTES) {
      await goto(page, BASE + path, { idleMs: 300 }); await sleep(500)
      const r = await page.send('Runtime.evaluate', { expression: probe, returnByValue: true })
      for (const b of r.result.value || []) {
        seen++
        if (b.green || b.blackOnColour) fails.push({ theme, lang, path, ...b })
      }
    }
  }
} finally { await browser.close() }
console.log(`checked ${seen} primary-looking buttons; ${fails.length} green or black-on-colour`)
for (const f of fails.slice(0, 20)) console.log(' ', JSON.stringify(f))
process.exit(ASSERT && fails.length ? 1 : 0)
