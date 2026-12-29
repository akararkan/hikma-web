import test from 'node:test'
import assert from 'node:assert/strict'
import { extensionOf, isReadableInPage, isWebUrl } from '../src/lib/documentKind.js'

test('PDF and text read in the page; other files do not', () => {
  assert.equal(isReadableInPage({ mime: 'application/pdf' }), true)
  assert.equal(isReadableInPage({ name: 'Paper.PDF' }), true)
  assert.equal(isReadableInPage({ url: 'https://files.example.test/a/paper.pdf?X-Amz-Signature=1' }), true)
  assert.equal(isReadableInPage({ name: 'notes.txt' }), true)
  assert.equal(isReadableInPage({ name: 'data.xlsx' }), false)
  assert.equal(isReadableInPage({ mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', name: 'x.pdf' }), false)
  assert.equal(isReadableInPage({ url: 'https://example.test/article' }), false)
})

test('extensions ignore the query and dots in folders', () => {
  assert.equal(extensionOf('https://example.test/v1.2/file?name=a.pdf'), '')
  assert.equal(extensionOf('https://example.test/v1.2/file.PDF'), 'pdf')
})

test('only web addresses load', () => {
  assert.equal(isWebUrl('https://example.test/a.pdf'), true)
  for (const u of ['javascript:alert(1)', 'data:application/pdf;base64,AA', 'file:///x', '', null]) assert.equal(isWebUrl(u), false)
})
