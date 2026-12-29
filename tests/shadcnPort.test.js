/* Guard rails for the shadcn/Tailwind port (docs/web/SHADCN_BRIEF.md, CLAUDE.md rules).
   They scan the NEW code only — components/ui, components/nibras, styles/nibras, globals.css — plus every Tailwind
   class written anywhere in src/, so an old screen can be ported file by file without the check going red first. */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const walk = (dir, out = []) => {
  if (!existsSync(dir)) return out
  for (const f of readdirSync(dir)) { const p = join(dir, f); statSync(p).isDirectory() ? walk(p, out) : out.push(p) }
  return out
}
const rel = (p) => p.slice(ROOT.length + 1)
const read = (p) => readFileSync(p, 'utf8')
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

const NEW_JSX = [...walk(join(ROOT, 'src/components/ui')), ...walk(join(ROOT, 'src/components/nibras'))].filter(f => /\.jsx?$/.test(f))
const NEW_CSS = [...walk(join(ROOT, 'src/styles/nibras')), join(ROOT, 'src/styles/globals.css')].filter(f => f.endsWith('.css'))
const ALL_JSX = walk(join(ROOT, 'src')).filter(f => /\.jsx$/.test(f))

const PALETTE = /(?<![\w-])(?:bg|text|border|ring|fill|stroke|from|to|via|outline|decoration|divide|shadow|accent|caret|placeholder)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}(?![\w-])/g
const BW = /(?<![\w-])(?:bg|text|border|ring|fill|stroke)-(?:white|black)(?![\w-])/g
/* Physical sides. `data-[side=left]:slide-in-from-right-2` and friends describe where a popper physically sits and are allowed. */
const PHYSICAL = /(?<![\w-])(?:[a-z-]+:)*(?:pl|pr|ml|mr|left|right|border-l|border-r|rounded-l|rounded-r|rounded-tl|rounded-tr|rounded-bl|rounded-br|scroll-ml|scroll-mr|scroll-pl|scroll-pr)-(?:\[[^\]]+\]|\d[\w./]*|px|auto|full|none|sm|md|lg|xl|pill)(?![\w-])|(?<![\w-])text-(?:left|right)(?![\w-])|(?<![\w-])(?:border-l|border-r)(?![\w-])/g

test('new code has no Tailwind palette colours (bg-blue-500 …): semantic classes only', () => {
  const bad = []
  for (const f of ALL_JSX) for (const m of stripComments(read(f)).matchAll(PALETTE)) bad.push(`${rel(f)}: ${m[0]}`)
  assert.deepEqual(bad, [])
})

test('components/nibras uses no bg-white / text-black: surfaces and ink are theme tokens', () => {
  const bad = []
  for (const f of NEW_JSX.filter(f => f.includes('/nibras/'))) for (const m of stripComments(read(f)).matchAll(BW)) bad.push(`${rel(f)}: ${m[0]}`)
  assert.deepEqual(bad, [])
})

test('new code has no hard-coded colour (hex / rgb / hsl)', () => {
  const bad = []
  const COLOR = /#[0-9a-fA-F]{3,8}\b|\b(?:rgb|rgba|hsl|hsla)\(/g
  for (const f of [...NEW_JSX.filter(f => f.includes('/nibras/')), ...NEW_CSS]) {
    for (const m of stripComments(read(f)).matchAll(COLOR)) bad.push(`${rel(f)}: ${m[0]}`)
  }
  assert.deepEqual(bad, [])
})

test('Tailwind classes are logical (ps-/pe-/ms-/me-/start-/end-), never physical — in every JSX file, components/ui included', () => {
  const bad = []
  for (const f of ALL_JSX) {
    const src = stripComments(read(f))
    for (const cls of src.matchAll(/className=(?:"([^"]*)"|\{`([^`]*)`\}|\{cn\(([\s\S]*?)\)\})/g)) {
      const text = cls[1] ?? cls[2] ?? cls[3] ?? ''
      for (const m of text.matchAll(PHYSICAL)) {
        if (/data-\[side=|data-\[state=|slide-(?:in|out)|origin-/.test(m[0])) continue
        bad.push(`${rel(f)}: ${m[0]}`)
      }
    }
  }
  assert.deepEqual(bad, [])
})

test('new stylesheets use logical properties and no !important', () => {
  const bad = []
  for (const f of NEW_CSS.filter(f => f.includes('/nibras/'))) {
    const css = stripComments(read(f))
    for (const m of css.matchAll(/(?<![\w-])(?:margin|padding|border)-(?:left|right)\b|(?<![\w-])(?:left|right)\s*:|text-align\s*:\s*(?:left|right)|!important/g)) bad.push(`${rel(f)}: ${m[0]}`)
  }
  assert.deepEqual(bad, [])
})

test('no letter-spacing utility on new components (Arabic script must stay unspaced)', () => {
  const bad = []
  for (const f of NEW_JSX.filter(f => f.includes('/nibras/'))) for (const m of stripComments(read(f)).matchAll(/(?<![\w-])tracking-[\w.[\]-]+/g)) bad.push(`${rel(f)}: ${m[0]}`)
  assert.deepEqual(bad, [])
})

test('the default shadcn theme did not survive: no :root/.dark colour block outside the generated file', () => {
  const g = stripComments(read(join(ROOT, 'src/styles/globals.css')))
  assert.doesNotMatch(g, /--(?:background|foreground|primary|sidebar)\s*:/, 'globals.css must not define theme colours')
  assert.match(g, /@import "\.\/tokens\.generated\.css"/)
})

test('the theme carries no yellow', () => {
  const css = read(join(ROOT, 'src/styles/tokens.generated.css'))
  for (const m of css.matchAll(/oklch\(([\d.]+) ([\d.]+) ([\d.]+)/g)) {
    const [, , c, h] = m.map(Number)
    assert.ok(!(c > 0.08 && h >= 75 && h <= 115), `yellow-ish colour in theme: ${m[0]}`)
  }
})
