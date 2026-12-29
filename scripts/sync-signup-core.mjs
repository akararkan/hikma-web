#!/usr/bin/env node
/* Generates src/lib/signup/*.js (plain ES modules) from the MOBILE app's shared sign-up logic package
   (nibras-mobile/packages/signup-core/src/*.ts): names, usernames, birth date and age gate, password rules, interests,
   the step machine, OTP limits, contact upload rules, who may be matched, the starter follow list, the built-in phone parser and the libphonenumber adapter (the library itself is passed in by src/lib/signupFlow.js).
   One source, so the phone, the browser and the server's golden.json cannot disagree.

     node scripts/sync-signup-core.mjs            write the generated files
     node scripts/sync-signup-core.mjs --check    exit 1 when they differ from the mobile source

   Compiles the mobile sources with the MOBILE repository's own TypeScript (the web gains no dependency) to ES2022 modules.
   Left out on purpose: hmac.ts (node:crypto, server and test only), golden.ts and the tests.
   golden.json and phone-vectors.json are copied next to the modules so tests/signupCore.test.js can replay them.
   Reads the mobile repository; never writes to it. Set NIBRAS_MOBILE_DIR when it is not a sibling folder. */
import { readFileSync, writeFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, copyFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { mobileRoot } from '../tokens/read-mobile-theme.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const OUT = join(HERE, '..', 'src', 'lib', 'signup')
export const MODULES = ['signup', 'contacts', 'phoneParser', 'libphoneParser', 'index']
export const COPIES = ['golden.json', 'phone-vectors.json']
const PKG = join(mobileRoot(), 'packages', 'signup-core')
const TSC = join(mobileRoot(), 'node_modules', '.bin', 'tsc')
const CHECK = process.argv.includes('--check')

const HEADER = (name) => `/* GENERATED from nibras-mobile/packages/signup-core/src/${name}.ts — do not edit.
   Regenerate with: npm run signup:sync   (npm run signup:check fails when this copy is stale) */
${name === 'signup' ? '/* eslint-disable no-misleading-character-class -- the rules list invisible format characters (zero-width joiner and others) on purpose */\n' : ''}`

function compile() {
  const tmp = mkdtempSync(join(tmpdir(), 'signup-core-'))
  try {
    const args = ['--outDir', tmp, '--rootDir', join(PKG, 'src'), '--target', 'ES2022', '--module', 'ES2022', '--moduleResolution', 'bundler',
      '--lib', 'ES2022', '--strict', '--skipLibCheck', ...MODULES.map(m => join(PKG, 'src', `${m}.ts`))]
    const run = spawnSync(TSC, args, { cwd: tmp, encoding: 'utf8' })
    if (run.status !== 0) throw new Error(`tsc failed:\n${run.stdout}${run.stderr}`)
    const out = {}
    for (const name of MODULES) {
      const js = readFileSync(join(tmp, `${name}.js`), 'utf8')
        .replace(/(from\s+['"]\.\/[\w-]+)(['"])/g, (m, a, q) => (a.endsWith('.js') ? m : `${a}.js${q}`))   // relative imports need their extension in the browser
        .split('\n').map(l => l.trimEnd()).join('\n')
        .replace(/\n{3,}/g, '\n\n')
      out[`${name}.js`] = HEADER(name) + js
    }
    return out
  } finally { rmSync(tmp, { recursive: true, force: true }) }
}

if (!existsSync(PKG) || !existsSync(TSC)) {
  console.error(`signup:sync — the mobile signup-core package or its TypeScript was not found at ${PKG} (set NIBRAS_MOBILE_DIR).`)
  process.exit(CHECK ? 0 : 1)       // a web-only checkout cannot check; the generated copy is still tested
}

const files = compile()
let stale = 0
if (!CHECK) mkdirSync(OUT, { recursive: true })
for (const [name, next] of Object.entries(files)) {
  const file = join(OUT, name)
  if (CHECK) {
    if (!existsSync(file) || readFileSync(file, 'utf8') !== next) { stale += 1; console.error(`signup:sync — src/lib/signup/${name} is out of date`) }
  } else writeFileSync(file, next)
}
for (const name of COPIES) {
  const from = join(PKG, name), to = join(OUT, name)
  if (CHECK) {
    if (!existsSync(to) || readFileSync(to, 'utf8') !== readFileSync(from, 'utf8')) { stale += 1; console.error(`signup:sync — src/lib/signup/${name} is out of date`) }
  } else copyFileSync(from, to)
}
if (CHECK && stale) { console.error('Run: npm run signup:sync'); process.exit(1) }
console.log(CHECK ? 'signup:sync — the generated modules match the mobile source' : `signup:sync — wrote ${Object.keys(files).length} modules and ${COPIES.length} data files to src/lib/signup`)
