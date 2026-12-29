#!/usr/bin/env node
/* Bundle-size budget guard (spec §14 "Regression guard"). No dependencies.

     npm run perf:bundle                         # builds into a scratch dir, then checks perf-budget.json
     node scripts/perf/bundle-budget.mjs --dir <existing dist dir>   # check a build you already have
     node scripts/perf/bundle-budget.mjs --update                    # rewrite perf-budget.json from the current build (+headroom)

   What is budgeted (all GZIP bytes, what the browser downloads):
     entryJs    the entry chunk that every page pays for (assets/index-*.js)
     entryCss   the render-blocking stylesheet (assets/index-*.css)
     totalJs    all JS chunks together (what a full deploy ships)
     maxChunk   the largest single non-entry, non-vendor chunk (a route growing out of control shows up here)
   The mock fixture chunks (data-*, handlers-*) are test scaffolding that only loads in mock mode; they are reported
   but not budgeted. Exit code 1 when any budget is exceeded. */
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)), '..')
const argv = process.argv.slice(2)
const flag = (k) => argv.includes('--' + k)
const arg = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d }
const BUDGET_FILE = join(ROOT, 'perf-budget.json')
const HEADROOM = 1.05 // --update leaves 5 % so a normal change does not trip the guard

let dir = arg('dir')
if (!dir) {
  dir = join(tmpdir(), 'nibras-bundle-budget')
  execFileSync(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', dir, '--emptyOutDir', '--logLevel', 'error'], { cwd: ROOT, stdio: 'inherit' })
}
const assets = join(resolve(dir), 'assets')
if (!existsSync(assets)) { console.error('no assets/ in', dir); process.exit(2) }

const gz = (f) => gzipSync(readFileSync(join(assets, f)), { level: 9 }).length
const files = readdirSync(assets)
const js = files.filter(f => f.endsWith('.js'))
const css = files.filter(f => f.endsWith('.css'))
const MOCK = /^(data|handlers|mock)-/
const VENDOR = /^(hls|richtext)-/   // lazy third-party / editor payloads that are budgeted by being lazy, not by size

const sizes = Object.fromEntries(js.map(f => [f, gz(f)]))
const entryJsFile = js.find(f => f.startsWith('index-'))
const entryCssFile = css.find(f => f.startsWith('index-'))
const real = js.filter(f => !MOCK.test(f))
const chunks = real.filter(f => f !== entryJsFile && !VENDOR.test(f)).sort((a, b) => sizes[b] - sizes[a])
const measured = {
  entryJs: sizes[entryJsFile] || 0,
  entryCss: entryCssFile ? gz(entryCssFile) : 0,
  totalJs: real.reduce((s, f) => s + sizes[f], 0),
  maxChunk: chunks.length ? sizes[chunks[0]] : 0,
}
const kb = (n) => (n / 1024).toFixed(1) + ' KB'
console.log('measured (gzip):', Object.entries(measured).map(([k, v]) => `${k}=${kb(v)}`).join('  '))
console.log('largest route chunks:', chunks.slice(0, 5).map(f => `${f.replace(/-[\w-]{6,}\.js$/, '')} ${kb(sizes[f])}`).join(', '))
const mock = js.filter(f => MOCK.test(f)).reduce((s, f) => s + sizes[f], 0)
if (mock) console.log('(not budgeted) mock fixture chunks:', kb(mock))

if (flag('update')) {
  const next = Object.fromEntries(Object.entries(measured).map(([k, v]) => [k, Math.ceil(v * HEADROOM)]))
  writeFileSync(BUDGET_FILE, JSON.stringify({ unit: 'gzip bytes', note: 'Regenerate with: node scripts/perf/bundle-budget.mjs --update (only when a size increase is intended and reviewed).', budget: next }, null, 2) + '\n')
  console.log('wrote', BUDGET_FILE)
  process.exit(0)
}
if (!existsSync(BUDGET_FILE)) { console.error('perf-budget.json missing — run with --update once to create it'); process.exit(2) }
const { budget } = JSON.parse(readFileSync(BUDGET_FILE, 'utf8'))
const over = Object.entries(budget).filter(([k, limit]) => measured[k] > limit)
if (over.length) {
  console.error('\nBUNDLE BUDGET EXCEEDED\n' + over.map(([k, limit]) => `  ${k}: ${kb(measured[k])} > ${kb(limit)}`).join('\n'))
  process.exit(1)
}
console.log('bundle budget ok')
