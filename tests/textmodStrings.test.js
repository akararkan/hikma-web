// Text moderation v2 copy, brand and the sync check. English only (owner 2026-12-26). No DOM.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { MOD_KEYS, TEXTMOD_STRINGS, textmodText, textForKey } from '../src/lib/textmodStrings.js'
import { checkAnswer } from '../src/mock/handlers/textmod.js'

const root = new URL('../', import.meta.url)
const read = (p) => readFileSync(new URL(p, root), 'utf8')

test('the 24 keys of the contract all exist, none is empty, none is a raw key', () => {
  assert.equal(MOD_KEYS.length, 24)
  assert.equal(new Set(MOD_KEYS).size, 24)
  for (const k of MOD_KEYS) {
    const v = TEXTMOD_STRINGS.en[k]
    assert.ok(typeof v === 'string' && v.trim().length > 3, k)
    assert.ok(!v.startsWith('mod.'), k)
    assert.equal(textForKey(k), v)
  }
  assert.equal(textmodText('mod.doesNotExist'), '')
  assert.equal(textForKey('nope'), '')
  assert.equal(textForKey(null), '')
})

test('the copy never says why, never says toxic / hate / offensive, never quotes a word', () => {
  for (const [k, v] of Object.entries(TEXTMOD_STRINGS.en)) assert.doesNotMatch(v, /\b(toxic|toxicity|hate speech|offensive|slur|insult|score|banned word|profanity)\b/i, k)
  assert.equal(textmodText('mod.nudgeSent'), 'That may have sounded hurtful.')
  assert.equal(textmodText('mod.limitedReader'), 'This may be hurtful.')
})

test('the text-moderation files carry no yellow, amber or gold and no hard-coded colour', () => {
  const dirs = ['src/components/textmod', 'src/lib/textmod']
  const files = [...dirs.flatMap(d => readdirSync(new URL(d + '/', root)).filter(f => /\.(jsx?|css)$/.test(f)).map(f => `${d}/${f}`)),
    'src/styles/nibras/textmod.css', 'src/lib/textmodStrings.js', 'src/api/textmod.js']
  const bad = []
  for (const f of files) {
    if (f.endsWith('lib/textmod/textmod.js')) continue                       // the generated rules core has no UI
    const t = read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
    for (const m of t.matchAll(/yellow|amber|gold|brass|--warn\b|#[0-9a-fA-F]{3,8}\b|\b(?:rgb|rgba|hsl|hsla)\(|\b(?:bg|text|border|ring)-(?:yellow|amber|orange)-\d+/gi)) bad.push(`${f}: ${m[0]}`)
  }
  assert.deepEqual(bad, [])
})

test('radius: the card-like sheets use the dialog token, never a square or a pill for the dialog itself', () => {
  assert.match(read('src/components/textmod/ModSheet.jsx'), /rounded-dialog/)
})

test('the mock check answers in the contract shape and never scores', () => {
  assert.deepEqual(Object.keys(checkAnswer('comment', 'hello')).sort(), ['action', 'appealable', 'decisionId', 'messageKey', 'supportCard'])
  assert.equal(checkAnswer('comment', 'nudgeme').action, 'nudge')
  assert.equal(checkAnswer('username', 'blockme').messageKey, 'mod.blockName')
  assert.equal(checkAnswer('comment', 'blockme').messageKey, 'mod.block')
  assert.equal(checkAnswer('comment', 'careme').supportCard, true)
})

test('npm run textmod:check: the generated rules, golden fixture and ported tests match the backend source', () => {
  const r = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', 'scripts/sync-textmod-core.mjs', '--check'], { cwd: new URL('.', root).pathname, encoding: 'utf8' })
  // the backend checkout may be absent (CI): the script then says so and exits non-zero with this phrase; the generated files are still the source of truth
  if (r.status !== 0 && /not found|ENOENT|NIBRAS_BACKEND_DIR/.test(r.stderr + r.stdout)) return
  assert.equal(r.status, 0, r.stderr + r.stdout)
})
