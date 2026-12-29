#!/usr/bin/env node
/* Bundle analyzer without extra packages: runs a Vite build (into a scratch dir) with a tiny inline plugin that
   reads each chunk's per-module rendered sizes. Prints the biggest chunks and, for the entry chunk, the biggest modules.
     node scripts/perf/analyze-bundle.mjs [--top 25] [--chunk index] [--out <scratch dir>] */
import { build } from 'vite'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const argv = process.argv.slice(2)
const arg = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d }
const TOP = Number(arg('top', 25))
const CHUNK = arg('chunk', 'index')
const OUT = arg('out', join(tmpdir(), 'nibras-bundle-analysis'))

const report = { chunks: [], modules: new Map() }
const plugin = {
  name: 'nibras-bundle-analyzer',
  generateBundle(_o, bundle) {
    for (const [file, c] of Object.entries(bundle)) {
      if (c.type !== 'chunk') continue
      const mods = Object.entries(c.modules || {}).map(([id, m]) => ({ id, size: m.renderedLength ?? 0 }))
      report.chunks.push({ file, size: c.code.length, isEntry: c.isEntry, isDynamic: c.isDynamicEntry, mods })
    }
  },
}
await build({ logLevel: 'silent', build: { outDir: OUT, emptyOutDir: true, write: false, minify: true }, plugins: [plugin] })

const kb = (n) => (n / 1024).toFixed(1).padStart(8)
const short = (id) => { const m = id.match(/node_modules\/((?:@[^/]+\/)?[^/]+)/); return m ? 'node_modules/' + m[1] : id.split('/src/').pop().replace(/^\//, 'src/') }
console.log('== biggest chunks (minified, uncompressed)')
for (const c of [...report.chunks].sort((a, b) => b.size - a.size).slice(0, TOP)) console.log(kb(c.size), 'KB ', c.file, c.isEntry ? '[entry]' : '')
const entry = report.chunks.find(c => c.file.includes('/' + CHUNK + '-') || c.file.startsWith(CHUNK + '-')) || report.chunks.find(c => c.isEntry)
if (entry) {
  const by = new Map()
  for (const m of entry.mods) by.set(short(m.id), (by.get(short(m.id)) || 0) + m.size)
  console.log(`\n== biggest modules inside ${entry.file}`)
  for (const [k, v] of [...by].sort((a, b) => b[1] - a[1]).slice(0, TOP)) console.log(kb(v), 'KB ', k)
}
