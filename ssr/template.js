/* =========================================================
   Where the built index.html comes from, on Vercel.

   1. The file the build produced, bundled with the function (vercel.json `functions."api/ssr.js".includeFiles = "dist/index.html"`):
      same deployment, same hashed asset names, no network. Looked for at <cwd>/dist/index.html and next to the function.
   2. If that is missing: a fetch of `${VERCEL_URL or PUBLIC_WEB_ORIGIN}/index.html` (a static file, served before any rewrite, so it
      cannot loop back into the function). The host is NEVER taken from the request (a forged Host header must not make the server
      fetch an address of the caller's choosing). Kept for 60 s.
   3. Neither: the caller serves a tiny built-in shell (the page text and meta are complete; the app scripts are missing, so a browser
      shows the plain content). Better than an error for a crawler.
   ========================================================= */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { checkTemplate } from './document.js'

const here = fileURLToPath(new URL('.', import.meta.url))

export function createTemplateLoader({ env = {}, fetchImpl = globalThis.fetch, read = (p) => readFile(p, 'utf8'), cwd = process.cwd(), ttlMs = 60000, now = Date.now } = {}) {
  let bundled = null
  let fetched = null   // { html, at }
  return async function load() {
    if (bundled) return bundled
    for (const p of [join(cwd, 'dist', 'index.html'), join(here, '..', 'dist', 'index.html')]) {
      try { const html = await read(p); if (checkTemplate(html)) { bundled = html; return html } } catch { /* try the next place */ }
    }
    if (fetched && now() - fetched.at < ttlMs) return fetched.html
    const host = String(env.PUBLIC_WEB_ORIGIN || '').trim().replace(/\/+$/, '') || (env.VERCEL_URL ? `https://${env.VERCEL_URL}` : '')
    if (host && /^https?:\/\/[A-Za-z0-9.-]+(?::\d{1,5})?$/.test(host)) {
      try {
        const res = await fetchImpl(`${host}/index.html`, { headers: { Accept: 'text/html' }, redirect: 'manual' })
        if (res.status === 200) { const html = await res.text(); if (checkTemplate(html)) { fetched = { html, at: now() }; return html } }
      } catch { /* fall through */ }
    }
    return fetched?.html || null
  }
}

/** Last resort: a complete little page without the app's scripts. */
export const FALLBACK_TEMPLATE = '<!doctype html>\n<html lang="en">\n  <head>\n    <meta charset="UTF-8" />\n    <meta name="viewport" content="width=device-width, initial-scale=1.0" />\n    <title>Nibras</title>\n  </head>\n  <body>\n    <div id="root"></div>\n  </body>\n</html>\n'
