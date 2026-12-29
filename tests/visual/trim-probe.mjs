#!/usr/bin/env node
/* Empirical check of lib/trimVideo.js in installed Chrome (CDP; test-only):
     VITE_USE_MOCK=true vite --port 5180 &   then   node tests/visual/trim-probe.mjs --base http://localhost:5180 --clip <mp4> --out <dir>
   Serves the clip over a tiny CORS http server, runs planTrim + trimVideo inside the page (with a user gesture, as a
   click would give), writes the recorded file to --out and prints the page's verdict. Run `ffprobe` on the output to
   confirm the container really has audio, video and a duration. */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { launchChrome, openPage, goto } from './cdp.mjs'

const argv = process.argv.slice(2)
const arg = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d }
const BASE = arg('base', 'http://localhost:5180')
const CLIP = arg('clip')
const OUT = arg('out', '/tmp/trim-probe')
const MAX = Number(arg('max', 2 * 1024 * 1024))
fs.mkdirSync(OUT, { recursive: true })

const srv = http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*'); res.setHeader('Content-Type', 'video/mp4')
  fs.createReadStream(CLIP).pipe(res)
}).listen(0)
const clipUrl = `http://127.0.0.1:${srv.address().port}/clip.mp4`

const browser = await launchChrome({ port: 9304, userDataDir: path.join(OUT, 'chrome') })
let code = 0
try {
  const page = await openPage(browser)
  await goto(page, BASE + '/', { idleMs: 400 })
  const expr = `(async () => {
    const m = await import('/src/lib/trimVideo.js')
    const blob = await (await fetch(${JSON.stringify(clipUrl)})).blob()
    const file = new File([blob], 'clip.mp4', { type: 'video/mp4' })
    const support = m.trimSupport()
    // duration of the source via a plain element
    const v = document.createElement('video'); v.src = URL.createObjectURL(file)
    await new Promise(r => { v.onloadedmetadata = r })
    const plan = m.planTrim({ durationMs: v.duration * 1000, bytes: file.size, maxBytes: ${MAX} })
    if (!support.ok || !plan.ok) return { support, plan }
    const t0 = performance.now()
    let res, error = null
    try { res = await m.trimVideo(file, { maxBytes: ${MAX}, keepMs: plan.keepMs, videoBps: plan.videoBps, audioBps: plan.audioBps }) }
    catch (e) { error = { code: e.code, message: e.message } }
    if (error) return { support, plan, error, ms: Math.round(performance.now() - t0) }
    const b = new Uint8Array(await res.file.arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000))
    return { support, plan, ms: Math.round(performance.now() - t0), size: res.file.size, durationMs: res.durationMs, mime: res.mime, name: res.file.name, b64: btoa(s) }
  })()`
  const r = await page.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true, timeout: 120000 })
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text)
  const v = r.result.value
  if (v.b64) { fs.writeFileSync(path.join(OUT, v.name), Buffer.from(v.b64, 'base64')); delete v.b64 }
  console.log(JSON.stringify(v, null, 1))
  if (v.error || !v.size) code = 2
} catch (e) { console.error('PROBE FAILED:', e.message); code = 1 }
finally { await browser.close(); srv.close() }
process.exit(code)
