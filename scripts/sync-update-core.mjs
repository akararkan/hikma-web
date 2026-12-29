#!/usr/bin/env node
/* Generates src/lib/update/update.js (a plain ES module) from the update-prompt rules file in the BACKEND repository
   (nibras-backend/docs/update/code/update.ts): the version rules, the policy parser, the app decision and, for this
   repository, the WEB rules: parseWebVersion, decideWebUpdate, afterWebLater, shouldPollWeb and chunkErrorAction.
   One source, so the phone, the browser and the server's golden.json cannot disagree.

     node scripts/sync-update-core.mjs            write the generated module and golden.json
     node scripts/sync-update-core.mjs --check    exit 1 when they differ from the backend source

   Compiles with this repository's own TypeScript (the web gains no dependency) to an ES2022 module. NO patch is needed:
   update.ts uses no Node API (no Buffer, no process, no crypto), so the module runs in a browser as it is. The script
   proves that on every run: it stops when the source mentions Buffer or require().

   golden.json is not stored upstream: golden.ts prints it. This script compiles update.ts + golden.ts into a scratch
   folder, runs golden.js with Node and keeps the output (every answer the rules give for a fixed grid of inputs). A change
   to a rule changes golden.json, and `--check` (and tests/updateCore.test.js) shows it as a diff.

   Reads the backend repository; never writes to it. Set NIBRAS_BACKEND_DIR when it is not a sibling folder. */
import { readFileSync, writeFileSync, existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { dirname, join, resolve } from 'node:path'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, '..')
const OUT = join(ROOT, 'src', 'lib', 'update')
const BACKEND = process.env.NIBRAS_BACKEND_DIR ? resolve(process.env.NIBRAS_BACKEND_DIR) : resolve(ROOT, '..', 'nibras-backend')
const SRC = join(BACKEND, 'docs', 'update', 'code')
const TSC = join(ROOT, 'node_modules', '.bin', 'tsc')
const CHECK = process.argv.includes('--check')

const HEADER = `/* GENERATED from nibras-backend/docs/update/code/update.ts — do not edit.
   Regenerate with: npm run update:sync   (npm run update:check fails when this copy is stale)
   No patch is applied: the source uses no Node API, so it is browser-safe as it is. */
`

function build() {
  const update = readFileSync(join(SRC, 'update.ts'), 'utf8')
  const golden = readFileSync(join(SRC, 'golden.ts'), 'utf8')
  if (/\bBuffer\b|\brequire\(|\bprocess\./.test(update)) throw new Error('update.ts uses a Node API — it would not run in a browser; update scripts/sync-update-core.mjs')
  const tmp = mkdtempSync(join(tmpdir(), 'update-core-'))
  try {
    mkdirSync(join(tmp, 'in'))
    writeFileSync(join(tmp, 'in', 'update.ts'), update)
    writeFileSync(join(tmp, 'in', 'golden.ts'), golden)
    writeFileSync(join(tmp, 'out-package.json'), '{"type":"module"}')
    const args = ['--outDir', join(tmp, 'out'), '--rootDir', join(tmp, 'in'), '--target', 'ES2022', '--module', 'ES2022', '--moduleResolution', 'bundler',
      '--lib', 'ES2022', '--strict', '--skipLibCheck', '--typeRoots', join(ROOT, 'node_modules', '@types'), '--types', 'node', join(tmp, 'in', 'update.ts'), join(tmp, 'in', 'golden.ts')]
    const run = spawnSync(TSC, args, { cwd: tmp, encoding: 'utf8' })
    const js = join(tmp, 'out', 'update.js')
    if (!existsSync(js)) throw new Error(`tsc failed:\n${run.stdout}${run.stderr}`)
    if (run.status !== 0) throw new Error(`tsc reported errors:\n${run.stdout}${run.stderr}`)
    writeFileSync(join(tmp, 'out', 'package.json'), '{"type":"module"}')
    const g = spawnSync(process.execPath, [join(tmp, 'out', 'golden.js')], { cwd: tmp, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    if (g.status !== 0) throw new Error(`golden.js failed:\n${g.stderr}`)
    const code = HEADER + readFileSync(js, 'utf8').split('\n').map(l => l.trimEnd()).join('\n').replace(/\n{3,}/g, '\n\n')
    return { code, golden: JSON.stringify(JSON.parse(g.stdout), null, 1) + '\n' }
  } finally { rmSync(tmp, { recursive: true, force: true }) }
}

if (!existsSync(join(SRC, 'update.ts')) || !existsSync(TSC)) {
  console.error(`update:sync — update.ts or the TypeScript compiler was not found (${SRC}; set NIBRAS_BACKEND_DIR).`)
  process.exit(CHECK ? 0 : 1)       // a web-only checkout cannot check; the generated copy is still tested
}

const next = build()
const targets = [['update.js', next.code], ['golden.json', next.golden]]
let stale = 0
if (!CHECK) mkdirSync(OUT, { recursive: true })
for (const [name, want] of targets) {
  const file = join(OUT, name)
  if (CHECK) {
    if (!existsSync(file) || readFileSync(file, 'utf8') !== want) { stale += 1; console.error(`update:sync — src/lib/update/${name} is out of date`) }
  } else writeFileSync(file, want)
}
if (CHECK && stale) { console.error('Run: npm run update:sync'); process.exit(1) }
console.log(CHECK ? 'update:sync — the generated module matches the backend source' : 'update:sync — wrote src/lib/update/update.js and golden.json')
