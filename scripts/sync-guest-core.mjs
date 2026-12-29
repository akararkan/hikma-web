#!/usr/bin/env node
/* Generates src/lib/guest/guest.js (a plain ES module) from the guest-mode rules file in the BACKEND repository
   (nibras-backend/docs/guest/code/guest.ts): what a person who is not signed in may see and do, the 16 gated actions, the
   route table and return-path checks, intents and replay, the soft nudge, the guest id, topics from watching, visibility,
   the public-profile allow-list, abuse budgets and cache policy. One source, so the phone, the browser and the server's
   golden.json cannot disagree.

     node scripts/sync-guest-core.mjs            write the generated file and copy golden.json
     node scripts/sync-guest-core.mjs --check    exit 1 when they differ from the backend source

   Compiles with this repository's own TypeScript (the web gains no dependency) to an ES2022 module.

   ONE PATCH, documented on purpose: guest.ts builds the guest id with Node's `Buffer.from(bytes).toString('base64url')`.
   `Buffer` does not exist in a browser, so BEFORE compiling, that one expression is replaced by `base64url(bytes)`, a small
   encoder (RFC 4648 section 5, no padding) that is added at the top of the file. It yields the same 22 characters for the
   same 16 bytes (tests/guestCore.test.js replays the golden vectors, including the all-zero and all-255 inputs). If the
   upstream line ever changes, this script stops with an error instead of shipping a module that needs Buffer.
   The random bytes themselves come from crypto.getRandomValues in src/lib/guest/guestStore.js, never from here.

   Reads the backend repository; never writes to it. Set NIBRAS_BACKEND_DIR when it is not a sibling folder. */
import { readFileSync, writeFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, copyFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { dirname, join, resolve } from 'node:path'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, '..')
const OUT = join(ROOT, 'src', 'lib', 'guest')
const BACKEND = process.env.NIBRAS_BACKEND_DIR ? resolve(process.env.NIBRAS_BACKEND_DIR) : resolve(ROOT, '..', 'nibras-backend')
const SRC = join(BACKEND, 'docs', 'guest', 'code')
const TSC = join(ROOT, 'node_modules', '.bin', 'tsc')
const CHECK = process.argv.includes('--check')

const HEADER = `/* GENERATED from nibras-backend/docs/guest/code/guest.ts — do not edit.
   Regenerate with: npm run guest:sync   (npm run guest:check fails when this copy is stale)
   One patch is applied by scripts/sync-guest-core.mjs: Buffer.from(...).toString('base64url') becomes the browser-safe base64url() below. */
/* eslint-disable no-control-regex -- the route and text rules name control characters on purpose (they are what they refuse) */
`

const BASE64URL = `// Browser-safe replacement for Buffer.from(bytes).toString('base64url') (patched in by scripts/sync-guest-core.mjs).
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
function base64url(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i]! << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out += B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]!;
    if (i + 1 < bytes.length) out += B64[(n >> 6) & 63]!;
    if (i + 2 < bytes.length) out += B64[n & 63]!;
  }
  return out;
}
`
const BUFFER_EXPR = "Buffer.from(random16).toString('base64url')"

function compile() {
  const source = readFileSync(join(SRC, 'guest.ts'), 'utf8')
  if (!source.includes(BUFFER_EXPR)) throw new Error('guest.ts no longer contains the Buffer expression this script patches — update scripts/sync-guest-core.mjs')
  const patched = BASE64URL + source.replace(BUFFER_EXPR, 'base64url(random16)')
  if (/\bBuffer\b/.test(patched.replace(BASE64URL, ''))) throw new Error('guest.ts uses Buffer somewhere else — it would not run in a browser')
  const tmp = mkdtempSync(join(tmpdir(), 'guest-core-'))
  try {
    mkdirSync(join(tmp, 'in'))
    writeFileSync(join(tmp, 'in', 'guest.ts'), patched)
    const args = ['--outDir', join(tmp, 'out'), '--rootDir', join(tmp, 'in'), '--target', 'ES2022', '--module', 'ES2022', '--moduleResolution', 'bundler',
      '--lib', 'ES2022', '--strict', '--skipLibCheck', '--noEmitOnError', 'false', join(tmp, 'in', 'guest.ts')]
    const run = spawnSync(TSC, args, { cwd: tmp, encoding: 'utf8' })
    const js = join(tmp, 'out', 'guest.js')
    if (!existsSync(js)) throw new Error(`tsc failed:\n${run.stdout}${run.stderr}`)
    if (run.status !== 0) throw new Error(`tsc reported errors:\n${run.stdout}${run.stderr}`)
    return HEADER + readFileSync(js, 'utf8').split('\n').map(l => l.trimEnd()).join('\n').replace(/\n{3,}/g, '\n\n')
  } finally { rmSync(tmp, { recursive: true, force: true }) }
}

if (!existsSync(join(SRC, 'guest.ts')) || !existsSync(TSC)) {
  console.error(`guest:sync — guest.ts or the TypeScript compiler was not found (${SRC}; set NIBRAS_BACKEND_DIR).`)
  process.exit(CHECK ? 0 : 1)       // a web-only checkout cannot check; the generated copy is still tested
}

const next = compile()
const targets = [['guest.js', () => next], ['golden.json', () => readFileSync(join(SRC, 'golden.json'), 'utf8')]]
let stale = 0
if (!CHECK) mkdirSync(OUT, { recursive: true })
for (const [name, make] of targets) {
  const file = join(OUT, name), want = make()
  if (CHECK) {
    if (!existsSync(file) || readFileSync(file, 'utf8') !== want) { stale += 1; console.error(`guest:sync — src/lib/guest/${name} is out of date`) }
  } else writeFileSync(file, want)
}
if (CHECK && stale) { console.error('Run: npm run guest:sync'); process.exit(1) }
console.log(CHECK ? 'guest:sync — the generated module matches the backend source' : 'guest:sync — wrote src/lib/guest/guest.js and golden.json')
