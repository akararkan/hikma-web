#!/usr/bin/env node
/* Generates src/lib/textmod/textmod.js (a plain ES module) and tests/textmodRules.test.js from the text-moderation rules in the
   BACKEND repository (nibras-backend/docs/moderation/code/{textmod.ts, textmod.test.ts, golden.ts}): text preparation, the
   surfaces and profiles, the word-list matcher and the decision function. One source, so the phone, the browser, the admin panel
   and the Java port cannot disagree.

     node scripts/sync-textmod-core.mjs            write the generated files and the trimmed golden
     node scripts/sync-textmod-core.mjs --check    exit 1 when they differ from the backend source, or when the golden md5 moved

   This repository has no TypeScript need beyond erasing types: it uses Node's own `module.stripTypeScriptTypes` (Node 22.13+),
   like the admin panel's copy of sync-update-core. textmod.ts uses no enum or namespace and no Node API (no Buffer, no process,
   no require), so the result runs in a browser as it is. The script proves that on every run.

   GOLDEN. golden.ts prints the whole contract (about 2 MB; 5,612 of the answers are decision cases the browser never needs, because
   the app decides nothing: the server does). This script runs golden.js, checks the md5 of the exact bytes against GOLDEN_MD5 (the
   value in the brief, Appendix notes) and keeps only a TRIMMED copy (tests/fixtures/textmod-golden.json): every section except
   `decisions`, plus the count and a hash of the decisions it dropped. A change to a rule changes the md5 and `--check` fails.

   Reads the backend repository; never writes to it. Set NIBRAS_BACKEND_DIR when it is not a sibling folder. */
import { readFileSync, writeFileSync, existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { stripTypeScriptTypes } from 'node:module'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { dirname, join, resolve } from 'node:path'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, '..')
const BACKEND = process.env.NIBRAS_BACKEND_DIR ? resolve(process.env.NIBRAS_BACKEND_DIR) : resolve(ROOT, '..', 'nibras-backend')
const SRC = join(BACKEND, 'docs', 'moderation', 'code')
const CHECK = process.argv.includes('--check')
/* md5 of `node golden.js` output, as written in the brief (BRIEF.md, Appendix notes). */
export const GOLDEN_MD5 = 'db852942bc73a2df5b9838653c9fd55c'

const HEADER = `/* eslint-disable */
/* GENERATED from nibras-backend/docs/moderation/code/textmod.ts — do not edit.
   Regenerate with: npm run textmod:sync   (npm run textmod:check fails when this copy is stale)
   Only the TypeScript types were erased: the source uses no Node API, so it is browser-safe as it is.
   The browser only PRECHECKS (prepareText, SURFACES, MAX_TEXT_CHARS); the decision stays on the server. */
`
const TEST_HEADER = `// GENERATED from nibras-backend/docs/moderation/code/textmod.test.ts — do not edit (npm run textmod:sync).
// The 43 tests of the shared rules, run against the browser copy of textmod.js. Only harmless placeholder words are used.
`

const erase = (ts) => stripTypeScriptTypes(ts)
const tidy = (js) => js.split('\n').map(l => l.trimEnd()).join('\n').replace(/\n{3,}/g, '\n\n').replace(/\n*$/, '\n')

function build() {
  const rules = readFileSync(join(SRC, 'textmod.ts'), 'utf8')
  const golden = readFileSync(join(SRC, 'golden.ts'), 'utf8')
  const tests = readFileSync(join(SRC, 'textmod.test.ts'), 'utf8')
  if (/\bBuffer\b|\brequire\(|\bprocess\./.test(rules)) throw new Error('textmod.ts uses a Node API — it would not run in a browser; update scripts/sync-textmod-core.mjs')
  const js = erase(rules)
  const tmp = mkdtempSync(join(tmpdir(), 'textmod-core-'))
  try {
    writeFileSync(join(tmp, 'package.json'), '{"type":"module"}')
    writeFileSync(join(tmp, 'textmod.js'), js)
    writeFileSync(join(tmp, 'golden.js'), erase(golden))
    const g = spawnSync(process.execPath, [join(tmp, 'golden.js')], { cwd: tmp, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    if (g.status !== 0) throw new Error(`golden.js failed:\n${g.stderr}`)
    const md5 = createHash('md5').update(g.stdout).digest('hex')
    if (md5 !== GOLDEN_MD5) throw new Error(`the golden output md5 is ${md5}, expected ${GOLDEN_MD5} — the rules changed; review them, then update GOLDEN_MD5 in this script`)
    const full = JSON.parse(g.stdout)
    const { decisions, ...rest } = full
    const trimmed = { ...rest, decisionsDropped: { count: decisions.length, goldenMd5: md5 } }
    const testJs = tests.includes("'./textmod.js'") ? erase(tests).replace(/from '\.\/textmod\.js'/g, "from '../src/lib/textmod/textmod.js'") : null
    if (!testJs) throw new Error('textmod.test.ts no longer imports ./textmod.js — update scripts/sync-textmod-core.mjs')
    return {
      code: HEADER + tidy(js),
      golden: JSON.stringify(trimmed, null, 1).replace(/[\u007f-\uffff]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')) + '\n',
      test: TEST_HEADER + tidy(testJs),
    }
  } finally { rmSync(tmp, { recursive: true, force: true }) }
}

if (!existsSync(join(SRC, 'textmod.ts'))) {
  console.error(`textmod:sync — textmod.ts was not found (${SRC}; set NIBRAS_BACKEND_DIR).`)
  process.exit(CHECK ? 0 : 1)       // a web-only checkout cannot check; the generated copy is still tested
}

const next = build()
const targets = [
  ['src/lib/textmod/textmod.js', next.code],
  ['tests/fixtures/textmod-golden.json', next.golden],
  ['tests/textmodRules.test.js', next.test],
]
let stale = 0
for (const [rel, want] of targets) {
  const file = join(ROOT, rel)
  if (CHECK) {
    if (!existsSync(file) || readFileSync(file, 'utf8') !== want) { stale += 1; console.error(`textmod:sync — ${rel} is out of date`) }
  } else { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, want) }
}
if (CHECK && stale) { console.error('Run: npm run textmod:sync'); process.exit(1) }
console.log(CHECK ? `textmod:sync — the generated files match the backend source (golden md5 ${GOLDEN_MD5})` : 'textmod:sync — wrote src/lib/textmod/textmod.js, tests/textmodRules.test.js and the trimmed golden')
