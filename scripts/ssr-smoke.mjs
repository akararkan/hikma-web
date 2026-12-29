#!/usr/bin/env node
/* A `curl`-style smoke test of the server renderer with NO JavaScript running and NO network (docs/guest/BRIEF.md AC17).
   It runs the real renderer in-process against a fake public API and the repository's index.html, then prints what `curl -i` would show
   for a reel: the status line, the headers, the <head> (title, description, canonical, Open Graph, robots, JSON-LD) and the text inside
   <div id="root">.

     node scripts/ssr-smoke.mjs                 a reel
     node scripts/ssr-smoke.mjs /u/ali.hasan    another address (reel, post, profile, tag, gate and info addresses are known to the fake API)
     node scripts/ssr-smoke.mjs --hidden        an address the API does not know: the one "not available" page
   Set PUBLIC_WEB_ORIGIN to print another origin. Add --full to print the whole document.

     node scripts/ssr-smoke.mjs --api http://localhost:8080 /reels/<id>     the same renderer against a REAL backend (GET only, no network
                                                                              fake); prints the whole <head>, the first 40 lines of #root
                                                                              and checks that every JSON-LD block parses. */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { handleRequest } from '../ssr/handle.js'
import { fakeApi, REEL_ID, HIDDEN_ID } from '../ssr/fixtures.js'

const args = process.argv.slice(2)
const full = args.includes('--full')
const hidden = args.includes('--hidden')
const path = args.find(a => a.startsWith('/')) || (hidden ? `/reels/${HIDDEN_ID}` : `/reels/${REEL_ID}`)
const template = readFileSync(fileURLToPath(new URL('../index.html', import.meta.url)), 'utf8')
const apiIdx = args.indexOf('--api')
const liveApi = apiIdx >= 0 ? args[apiIdx + 1] : null
const { fetchImpl } = liveApi ? { fetchImpl: (url, init) => (String(init?.method || 'GET') === 'GET' ? fetch(url, init) : Promise.reject(new Error('read only'))) } : fakeApi()
const env = { PUBLIC_WEB_ORIGIN: process.env.PUBLIC_WEB_ORIGIN || 'https://nibras.example', ...(liveApi ? { PUBLIC_API_ORIGIN: liveApi } : {}) }

const out = await handleRequest({ method: 'GET', path, headers: { host: 'nibras.example', 'accept-language': 'ar-IQ,ar;q=0.9,en;q=0.5' }, env, fetchImpl, loadTemplate: async () => template })
console.log(`$ curl -i -H 'Accept-Language: ar-IQ' ${env.PUBLIC_WEB_ORIGIN}${path}`)
console.log(`HTTP/1.1 ${out.status}`)
for (const [k, v] of Object.entries(out.headers)) console.log(`${k.toLowerCase()}: ${v}`)
console.log('')
if (full) { console.log(out.body); process.exit(0) }
if (liveApi) {
  const head = /<head>([\s\S]*?)<\/head>/.exec(out.body)?.[1] || ''
  console.log(/<html[^>]*>/.exec(out.body)?.[0])
  console.log('<head>')
  const lines = head.split('\n').map(l => l.trim()).filter(Boolean)
  const from = lines.findIndex(l => l.startsWith('<title'))      // the template's own tags (icons, fonts, splash) come before; the renderer's start at <title>
  console.log('  ... (template tags: icons, fonts, boot splash) ...')
  for (const t of lines.slice(Math.max(0, from))) { if (!/__GUEST_SEED__/.test(t)) console.log('  ' + (t.length > 500 ? t.slice(0, 500) + ' ...' : t)) }
  console.log(`  <script>window.__GUEST_SEED__=... (${(/__GUEST_SEED__=([\s\S]*?)<\/script>/.exec(head)?.[1] || '').length} bytes)</script>`)
  console.log('</head>')
  const root = /<div id="root">([\s\S]*?)<\/div>\s*<script/.exec(out.body)?.[1] || ''
  console.log('<div id="root">')
  console.log(root.replace(/></g, '>\n<').split('\n').slice(0, 40).join('\n'))
  const blocks = [...head.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => m[1])
  let bad = 0
  for (const b of blocks) { try { const j = JSON.parse(b); console.log(`\nJSON-LD ok: @type ${j['@type']}, keys ${Object.keys(j).join(', ')}`) } catch { bad++; console.log('\nJSON-LD does NOT parse') } }
  if (!blocks.length) console.log(`\n(no JSON-LD on this page: ${/name="robots" content="noindex"/.test(head) ? 'noindex' : 'none written'})`)
  process.exit(bad ? 1 : 0)
}
const head = /<head>([\s\S]*?)<\/head>/.exec(out.body)?.[1] || ''
console.log(/<html[^>]*>/.exec(out.body)?.[0])
console.log('<head>')
for (const line of head.split('\n')) { if (/<title|name="description"|rel="canonical"|name="robots"|property="og:|name="twitter:|ld\+json|__GUEST_SEED__/.test(line)) console.log('  ' + line.trim().slice(0, 400)) }
console.log('</head>')
console.log(/<div id="root">[\s\S]*?<\/div>\s*<script/.exec(out.body)?.[0].replace(/<script$/, '') || '')
