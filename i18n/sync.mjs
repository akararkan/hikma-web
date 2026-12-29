#!/usr/bin/env node
/* Generates src/lib/i18n/core/*.js from the MOBILE app's i18n core (nibras-mobile/src/shared/i18n/core/*.ts):
   the locale registry, digits, bidirectional text, search folding, citation references and the catalog lint.
   One source, so the phone and the browser cannot disagree about a language's direction, plural forms, default
   digits or how a search query is folded.

     node i18n/sync.mjs            write the generated files
     node i18n/sync.mjs --check    exit 1 when they differ from the mobile source

   The mobile files use erasable TypeScript only, so "generate" is: erase the types, point the imports at .js.
   Reads the mobile repository; never writes to it. Needs no dependency (Node's own type stripping). */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { mobileRoot } from '../tokens/read-mobile-theme.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const OUT = join(HERE, '..', 'src', 'lib', 'i18n', 'core')
export const CORE_FILES = ['locales', 'digits', 'bidi', 'searchFold', 'citationRef', 'catalogLint', 'index']
const SRC = join(mobileRoot(), 'src', 'shared', 'i18n', 'core')
const CHECK = process.argv.includes('--check')

const HEADER = (name) => `/* GENERATED — do not edit. Source: nibras-mobile/src/shared/i18n/core/${name}.ts
   Regenerate with: npm run i18n:sync   (npm run i18n:check fails when this copy is stale) */
`

function generate(name) {
  const ts = readFileSync(join(SRC, `${name}.ts`), 'utf8')
  const js = stripTypeScriptTypes(ts, { mode: 'strip' })
    .replace(/(from\s+['"]\.\/[\w-]+)\.ts(['"])/g, '$1.js$2')
    .split('\n').map(l => l.trimEnd()).join('\n')      // erased types leave trailing blanks
    .replace(/\n{3,}/g, '\n\n')
  return HEADER(name) + js
}

if (!existsSync(SRC)) {
  console.error(`i18n:sync — the mobile i18n core was not found at ${SRC} (set NIBRAS_MOBILE_DIR).`)
  process.exit(CHECK ? 0 : 1)       // a web-only checkout cannot check; the generated copy is still tested
}

let stale = 0
if (!CHECK) mkdirSync(OUT, { recursive: true })
for (const name of CORE_FILES) {
  const next = generate(name)
  const file = join(OUT, `${name}.js`)
  if (CHECK) {
    if (!existsSync(file) || readFileSync(file, 'utf8') !== next) { stale += 1; console.error(`i18n:sync — src/lib/i18n/core/${name}.js is out of date`) }
  } else {
    writeFileSync(file, next)
  }
}
if (CHECK && stale) { console.error('Run: npm run i18n:sync'); process.exit(1) }
console.log(CHECK ? 'i18n:sync — the generated core matches the mobile source' : `i18n:sync — wrote ${CORE_FILES.length} files to src/lib/i18n/core`)
