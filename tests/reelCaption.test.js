// Reel caption: when "See more" appears, and how the full caption splits into per-direction blocks.
import test from 'node:test'
import assert from 'node:assert/strict'
import { needsSeeMore, captionBlocks, captionDir, COLLAPSED_CHARS } from '../src/lib/reelCaption.js'

test('no See more for an empty or short single-line caption', () => {
  assert.equal(needsSeeMore(''), false)
  assert.equal(needsSeeMore('   '), false)
  assert.equal(needsSeeMore(null), false)
  assert.equal(needsSeeMore('A short caption #nibras'), false)
  assert.equal(needsSeeMore('x'.repeat(COLLAPSED_CHARS)), false)
})

test('See more for a long caption, or one with more than two lines', () => {
  assert.equal(needsSeeMore('x'.repeat(COLLAPSED_CHARS + 1)), true)
  assert.equal(needsSeeMore('one\ntwo\nthree'), true)
  assert.equal(needsSeeMore('one\ntwo'), false)
})

test('the measured height beats the character guess (a narrow phone wraps a short caption onto three lines)', () => {
  assert.equal(needsSeeMore('a short one', { scrollHeight: 66, clientHeight: 44 }), true)
  assert.equal(needsSeeMore('a short one', { scrollHeight: 44, clientHeight: 44 }), false)
  assert.equal(needsSeeMore('a short one', { scrollHeight: 45, clientHeight: 44 }), false)     // one pixel of rounding is not an overflow
  assert.equal(needsSeeMore('x'.repeat(200), { scrollHeight: 44, clientHeight: 44 }), true)    // plainly long still counts
  assert.equal(needsSeeMore('hi', { scrollHeight: NaN, clientHeight: 0 }), false)
})

test('blocks: one per line, blank lines collapse to a single spacer, edges trimmed', () => {
  assert.deepEqual(captionBlocks('\n\nFirst line\r\n\r\n\r\nSecond line  \n\n'), [
    { text: 'First line', blank: false }, { text: '', blank: true }, { text: 'Second line', blank: false },
  ])
  assert.deepEqual(captionBlocks(''), [])
  assert.deepEqual(captionBlocks(null), [])
})

test('a mixed Arabic / Sorani / English caption keeps every paragraph and its tags and mentions intact', () => {
  const cap = 'مرحبا بكم في القناة #نبراس\nسڵاو لە هەمووان @sara.k\nPlain English line with #tag and https://example.com/x'
  const blocks = captionBlocks(cap).filter(b => !b.blank)
  assert.equal(blocks.length, 3)
  assert.ok(blocks[0].text.includes('#نبراس'))
  assert.ok(blocks[1].text.includes('@sara.k'))
  assert.ok(blocks[2].text.includes('https://example.com/x'))
})

test('the first strong letter decides the direction', () => {
  assert.equal(captionDir('مرحبا'), 'rtl')
  assert.equal(captionDir('سڵاو'), 'rtl')                 // Sorani
  assert.equal(captionDir('Hello'), 'ltr')
  assert.equal(captionDir('Silav, çawa yî?'), 'ltr')      // Kurmanji (Latin)
  assert.equal(captionDir('123 #!! مرحبا'), 'rtl')        // digits and punctuation are not strong
  assert.equal(captionDir('1234'), 'auto')
  assert.equal(captionDir(''), 'auto')
})

test('a very long caption is kept whole (nothing is truncated for the panel)', () => {
  const long = Array.from({ length: 400 }, (_, i) => 'line ' + i).join('\n')
  assert.equal(captionBlocks(long).filter(b => !b.blank).length, 400)
})
