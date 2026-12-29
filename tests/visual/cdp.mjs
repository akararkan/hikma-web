/* =========================================================
   Minimal Chrome DevTools Protocol driver — no dependencies.
   Uses the installed Google Chrome and Node's global WebSocket/fetch.
   Test-only: lives under tests/, never imported by src/, so it
   cannot ship in the Vite build.
   ========================================================= */
import { spawn } from 'node:child_process'
import { mkdirSync, rmSync } from 'node:fs'

export const CHROME = process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

export async function launchChrome({ port = 9301, userDataDir, headless = true, extraArgs = [] } = {}) {
  rmSync(userDataDir, { recursive: true, force: true })
  mkdirSync(userDataDir, { recursive: true })
  const args = [
    headless ? '--headless=new' : '', `--remote-debugging-port=${port}`, `--user-data-dir=${userDataDir}`,
    '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-background-networking',
    '--disable-sync', '--disable-component-update', '--mute-audio', '--hide-scrollbars=false',
    '--font-render-hinting=none', '--force-color-profile=srgb', '--disable-gpu', '--autoplay-policy=user-gesture-required',
    ...extraArgs,
    'about:blank',
  ].filter(Boolean)
  const proc = spawn(CHROME, args, { stdio: 'ignore', detached: false })
  let ws
  for (let i = 0; i < 100; i++) {
    try { ws = (await (await fetch(`http://127.0.0.1:${port}/json/version`)).json()).webSocketDebuggerUrl; break } catch { await sleep(100) }
  }
  if (!ws) { proc.kill('SIGKILL'); throw new Error('Chrome did not expose a DevTools endpoint') }
  const browser = await CDP.connect(ws)
  browser.proc = proc
  browser.close = async () => {
    try { await browser.send('Browser.close') } catch { /* already gone */ }
    await sleep(300); try { proc.kill('SIGKILL') } catch { /* gone */ }
    try { browser.ws.close() } catch { /* gone */ }
  }
  return browser
}

export class CDP {
  static connect(url) {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url)
      const c = new CDP(ws)
      ws.addEventListener('open', () => resolve(c), { once: true })
      ws.addEventListener('error', (e) => reject(e?.error || new Error('ws error')), { once: true })
    })
  }
  constructor(ws) {
    this.ws = ws; this.id = 0; this.pending = new Map(); this.listeners = new Map()
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString('utf8'))
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject, method } = this.pending.get(msg.id); this.pending.delete(msg.id)
        msg.error ? reject(new Error(`${method}: ${msg.error.message}`)) : resolve(msg.result)
      } else if (msg.method) {
        for (const fn of this.listeners.get(msg.method) || []) fn(msg.params, msg.sessionId)
        for (const fn of this.listeners.get('*') || []) fn(msg.method, msg.params, msg.sessionId)
      }
    })
  }
  send(method, params = {}, sessionId) {
    const id = ++this.id
    this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }))
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject, method }))
  }
  on(method, fn) { if (!this.listeners.has(method)) this.listeners.set(method, []); this.listeners.get(method).push(fn); return () => this.off(method, fn) }
  off(method, fn) { const a = this.listeners.get(method) || []; const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1) }
}

/** One page (tab) bound to a flattened session. */
export async function openPage(browser) {
  const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' })
  const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true })
  const page = {
    targetId, sessionId,
    send: (m, p) => browser.send(m, p, sessionId),
    on: (m, fn) => browser.on(m, (params, sid) => { if (sid === sessionId) fn(params) }),
    close: () => browser.send('Target.closeTarget', { targetId }).catch(() => {}),
  }
  await Promise.all(['Page.enable', 'Runtime.enable', 'Network.enable', 'Log.enable', 'DOM.enable', 'CSS.enable']
    .map(m => page.send(m).catch(() => {})))
  return page
}

/** Evaluate an expression (string or function source) and return its JSON value. */
export async function evaluate(page, expr, { awaitPromise = true, timeout = 20000 } = {}) {
  const res = await page.send('Runtime.evaluate', { expression: expr, awaitPromise, returnByValue: true, timeout })
  if (res.exceptionDetails) throw new Error('evaluate: ' + (res.exceptionDetails.exception?.description || res.exceptionDetails.text))
  return res.result?.value
}

/** Navigate and wait for load + network quiet (no request in flight for `idleMs`). */
export async function goto(page, url, { idleMs = 600, timeout = 30000 } = {}) {
  let inflight = 0; let last = Date.now()
  const offs = [
    page.on('Network.requestWillBeSent', () => { inflight++; last = Date.now() }),
    page.on('Network.loadingFinished', () => { inflight = Math.max(0, inflight - 1); last = Date.now() }),
    page.on('Network.loadingFailed', () => { inflight = Math.max(0, inflight - 1); last = Date.now() }),
  ]
  const loaded = new Promise(r => { const off = page.on('Page.loadEventFired', () => { off?.(); r() }) })
  await page.send('Page.navigate', { url })
  const start = Date.now()
  await Promise.race([loaded, sleep(timeout)])
  while (Date.now() - start < timeout) {
    if (inflight <= 0 && Date.now() - last > idleMs) break
    // long-lived streams (SSE/HLS) never finish — don't wait on them forever
    if (Date.now() - last > idleMs * 4) break
    await sleep(100)
  }
  offs.forEach(o => o && o())
}
export { sleep }
