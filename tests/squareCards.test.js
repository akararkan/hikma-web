/* Almost-square cards (owner 2026-12-29, web: "we need a very very little radius"): card and dialog radius = 6px (owner raised it from 2px: "2px is still few").
   Every card / panel / dialog / sheet / popover takes its radius from the `card` or `dialog` token. Both must stay at the small
   6px value in design/tokens.json (the source) and in the generated stylesheet. Avatars, chat bubbles, radios, buttons, chips,
   badges and inputs keep their own round tokens (pill, sm .. 2xl).  node --test tests/ */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => readFileSync(join(ROOT, p), 'utf8')
const tokens = JSON.parse(read('design/tokens.json'))
const walk = (d) => readdirSync(join(ROOT, d), { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]))

test('card and dialog radius tokens are a small 6px (slightly rounded cards at every width)', () => {
  assert.equal(tokens.radius.card, 6, 'design/tokens.json radius.card must stay 6')
  assert.equal(tokens.radius.dialog, 6, 'design/tokens.json radius.dialog must stay 6')
})

test('the generated stylesheet carries the small card and dialog radii', () => {
  const css = read('src/styles/tokens.generated.css')
  const root = css.slice(css.indexOf(':root {'), css.indexOf('}', css.indexOf(':root {')))
  assert.match(root, /--r-card: 0\.375rem;/)
  assert.match(root, /--r-dialog: 0\.375rem;/)
  assert.match(css, /--radius-card: var\(--r-card\);/)
  assert.match(css, /--radius-dialog: var\(--r-dialog\);/)
})

test('round things stay round: pill and the control radii are not zero', () => {
  assert.ok(tokens.radius.pill > 0, 'buttons / chips / badges use the pill radius')
  for (const k of ['sm', 'md', 'lg']) assert.ok(tokens.radius[k] > 0, `radius.${k} is for inputs and small controls`)
})

test('no wide-breakpoint rounding is put back on a card: md:/lg:/xl:/sm: rounded-xl|2xl on a surface', () => {
  const bad = []
  for (const f of walk('src').filter(p => /\.(jsx|js)$/.test(p) && !p.includes('components/ui/'))) {
    read(f).split('\n').forEach((line, i) => {
      if (!/(?:sm|md|lg|xl|2xl):rounded-(?:t-|b-)?(?:xl|2xl)\b/.test(line)) return
      if (/\bbg-(card|popover|muted|sunken)\b|border-border/.test(line)) bad.push(`${f}:${i + 1}`)
    })
  }
  assert.deepEqual(bad, [], 'use rounded-card / rounded-dialog for surfaces')
})

test('shadcn panels (card, dialog, alert dialog, popover, dropdown, drawer) use the card / dialog radius', () => {
  const need = { 'card.jsx': 'rounded-card', 'dialog.jsx': 'rounded-dialog', 'alert-dialog.jsx': 'rounded-dialog', 'popover.jsx': 'rounded-card', 'dropdown-menu.jsx': 'rounded-card', 'drawer.jsx': 'rounded-t-dialog' }
  for (const [f, cls] of Object.entries(need)) assert.ok(read(`src/components/ui/${f}`).includes(cls), `${f} should use ${cls}`)
})

test('the auth card and the sign-up shell are square', () => {
  assert.ok(read('src/components/nibras/AuthFrame.jsx').includes('rounded-card'))
  assert.ok(!/rounded-(xl|2xl|lg)\b/.test(read('src/components/nibras/AuthFrame.jsx')))
})
