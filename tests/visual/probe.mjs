/* Quick single-URL probe: node tests/visual/probe.mjs <url> [lang] [w] [h] [out.png] */
import { writeFileSync } from 'node:fs'
import { launchChrome, openPage, evaluate, goto, sleep } from './cdp.mjs'
import { preludeSource, diagnosticsSource } from './checks.mjs'
const [url, lang = 'en', w = '1440', h = '900', png, storageJson] = process.argv.slice(2)
const b = await launchChrome({ port: 9311, userDataDir: '/tmp/visual-probe-' + process.pid })
try {
  const p = await openPage(b)
  const errs = []
  p.on('Runtime.exceptionThrown', (e) => errs.push(e.exceptionDetails?.exception?.description?.split('\n')[0]))
  p.on('Runtime.consoleAPICalled', (e) => { if (e.type === 'error') errs.push((e.args || []).map(a => a.value ?? a.description).join(' ').slice(0, 160)) })
  await p.send('Emulation.setDeviceMetricsOverride', { width: +w, height: +h, deviceScaleFactor: 1, mobile: +w < 800 })
  const storage = storageJson ? JSON.parse(storageJson) : { ika_mock: 'on', ika_lang: lang }
  await p.send('Page.addScriptToEvaluateOnNewDocument', { source: preludeSource({ storage }) })
  await goto(p, url); await sleep(800)
  const d = await evaluate(p, diagnosticsSource({}))
  const info = await evaluate(p, `({ href: location.href, title: document.title, h1: document.querySelector('h1,h2')?.textContent?.slice(0,80), text: document.body.innerText.slice(0, 300) })`)
  console.log(JSON.stringify({ info, errs, hScroll: d.hScroll, cls: d.cls, undefinedVars: d.undefinedVars, overflow: d.overflowOffenders.slice(0, 5), fonts: d.fontCoverage, low: d.lowContrast.length, yellow: d.yellow, arabic: d.arabicTypography.slice(0,3) }, null, 1))
  if (png) { const s = await p.send('Page.captureScreenshot', { format: 'png' }); writeFileSync(png, Buffer.from(s.data, 'base64')) }
} finally { await b.close() }
