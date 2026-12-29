// The /stories/{authorId}/{storyId} marker on a story reply in chat.
import test from 'node:test'
import assert from 'node:assert/strict'
import { storyMarkerFromText, stripStoryMarker } from '../src/lib/storyMarker.js'

const A = '0b9a1c9e-1111-4222-8333-444455556666', S = 'f1e2d3c4-aaaa-4bbb-8ccc-ddddeeeeffff'

test('a reply body ends with the marker on its own line', () => {
  const body = `Great photo!\n/stories/${A}/${S}`
  assert.deepEqual(storyMarkerFromText(body), { authorId: A, storyId: S })
  assert.equal(stripStoryMarker(body), 'Great photo!')
})

test('a reaction message is the symbol plus the marker', () => {
  assert.deepEqual(storyMarkerFromText(`❤️\n/stories/${A}/${S}`), { authorId: A, storyId: S })
  assert.equal(stripStoryMarker(`❤️\n/stories/${A}/${S}`), '❤️')
})

test('a bare marker (no text) is recognised and strips to empty', () => {
  assert.deepEqual(storyMarkerFromText(`/stories/${A}/${S}`), { authorId: A, storyId: S })
  assert.equal(stripStoryMarker(`/stories/${A}/${S}`), '')
})

test('Arabic text before the marker is kept intact', () => {
  assert.equal(stripStoryMarker(`ما شاء الله 👏\n/stories/${A}/${S}`), 'ما شاء الله 👏')
})

test('a link in the middle of a sentence, a reel link, or plain text is not a story marker', () => {
  assert.equal(storyMarkerFromText(`see /stories/${A}/${S} please`), null)
  assert.equal(storyMarkerFromText(`https://nibras.test/reels/${A}`), null)
  assert.equal(storyMarkerFromText('hello'), null)
  assert.equal(storyMarkerFromText(null), null)
  assert.equal(stripStoryMarker('hello'), 'hello')
})
