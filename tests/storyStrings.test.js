// Story copy: every language has every key, placeholders survive translation, English is the fallback, no raw keys leak.
import test from 'node:test'
import assert from 'node:assert/strict'
import { STORY_STRINGS, storyTextFor, STORY_NEEDS_NATIVE_REVIEW } from '../src/lib/storyStrings.js'

const placeholders = (s) => [...String(s).matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort().join(',')

test('ar / ckb / kmr carry every English key (a missing key would fall back to English text in a Kurdish UI)', () => {
  for (const lang of ['ar', 'ckb', 'kmr']) {
    const missing = Object.keys(STORY_STRINGS.en).filter(k => !(k in STORY_STRINGS[lang]))
    assert.deepEqual(missing, [], `${lang} is missing ${missing.join(', ')}`)
  }
})

test('placeholders are identical in every language', () => {
  for (const [k, v] of Object.entries(STORY_STRINGS.en)) {
    for (const lang of ['ar', 'ckb', 'kmr']) assert.equal(placeholders(STORY_STRINGS[lang][k]), placeholders(v), `${lang}.${k}`)
  }
})

test('fill-in, fallback and unknown keys', () => {
  assert.equal(storyTextFor('storyOf', 'en', { n: 2, total: 5 }), 'Story 2 of 5')
  assert.match(storyTextFor('storyOf', 'ar', { n: 2, total: 5 }), /2/)
  assert.equal(storyTextFor('close', 'xx'), 'Close')              // unknown language → English
  assert.equal(storyTextFor('nope', 'en'), '')                     // never a raw key on screen
})

test('the drafts are flagged for native review', () => {
  assert.deepEqual(STORY_NEEDS_NATIVE_REVIEW, ['ar', 'ckb', 'kmr'])
})
