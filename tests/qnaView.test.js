import test from 'node:test'
import assert from 'node:assert/strict'
import {
  COVER_RATIO, COVER_MAX_WIDTH, coverFromDto, coverFrame, coverPayload, cropRect, outputSize, panOffsets,
  clampZoom, coverTooSmall, questionState, sortAnswers, bodyPreview, ownerCan, coverErrorText, coverStateText,
} from '../src/lib/qnaView.js'

const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} !~ ${b}`)

test('coverFromDto reads an object, flat fields, and nothing', () => {
  assert.equal(coverFromDto(null), null)
  assert.equal(coverFromDto({}), null)
  const a = coverFromDto({ cover: { url: '/c.jpg', width: 1600, height: 900, blurHash: 'LEHV6n', dominantColor: '#123456' } })
  assert.equal(a.url, '/c.jpg'); close(a.ratio, 16 / 9); assert.equal(a.blurHash, 'LEHV6n'); assert.equal(a.dominantColor, '#123456')
  const b = coverFromDto({ coverImageUrl: '/x.jpg', coverWidth: 1000, coverHeight: 1000 })
  assert.equal(b.url, '/x.jpg'); assert.equal(b.ratio, 1)
  const c = coverFromDto({ coverUrl: '/y.jpg' })
  close(c.ratio, COVER_RATIO)                      // unknown size → the cover ratio, so a box can still be reserved
})

test('coverFrame: cards are always 16:9, the hero follows the shape inside bounds', () => {
  const tall = { ratio: 0.5 }, pano = { ratio: 4 }, std = { ratio: 1.5 }
  assert.equal(coverFrame(tall), COVER_RATIO)
  assert.equal(coverFrame(tall, { mode: 'hero' }), 1.2)
  assert.equal(coverFrame(pano, { mode: 'hero' }), 2.4)
  assert.equal(coverFrame(std, { mode: 'hero' }), 1.5)
  close(coverFrame(null, { mode: 'hero' }), COVER_RATIO)
})

test('coverPayload: set, remove, leave alone', () => {
  assert.deepEqual(coverPayload({ mediaId: 'm1' }), { coverMediaId: 'm1' })
  assert.deepEqual(coverPayload({ remove: true }), { removeCover: true })
  assert.deepEqual(coverPayload({}), {})
  assert.deepEqual(coverPayload({ mediaId: 'm1', remove: true }), { removeCover: true })   // remove wins
})

test('cropRect: always inside the image, always the target ratio', () => {
  for (const [w, h] of [[4000, 3000], [3000, 4000], [1600, 900], [1000, 1000], [5000, 1000], [800, 4800]]) {
    for (const zoom of [1, 1.5, 4, 99]) {
      for (const [ox, oy] of [[0, 0], [0.5, 0.5], [1, 1], [2, -3]]) {
        const r = cropRect({ natW: w, natH: h, zoom, ox, oy })
        assert.ok(r.sx >= -1e-9 && r.sy >= -1e-9, 'origin inside')
        assert.ok(r.sx + r.sw <= w + 1e-6 && r.sy + r.sh <= h + 1e-6, `${w}x${h} z${zoom}: rect inside`)
        close(r.sw / r.sh, COVER_RATIO, 1e-6)
      }
    }
  }
  assert.deepEqual(cropRect({ natW: 0, natH: 10 }), { sx: 0, sy: 0, sw: 0, sh: 0 })
})

test('cropRect zoom 1 is the largest 16:9 that fits; zoom shrinks it', () => {
  const portrait = cropRect({ natW: 1000, natH: 2000 })       // width-limited
  assert.equal(portrait.sw, 1000); close(portrait.sh, 562.5)
  const wide = cropRect({ natW: 4000, natH: 1000 })           // height-limited
  assert.equal(wide.sh, 1000); close(wide.sw, 1000 * COVER_RATIO)
  const z2 = cropRect({ natW: 1000, natH: 2000, zoom: 2 })
  close(z2.sw, 500)
})

test('outputSize never upscales past the crop and caps at the max width', () => {
  assert.deepEqual(outputSize({ sw: 4000, sh: 2250 }), { width: COVER_MAX_WIDTH, height: 900 })
  assert.deepEqual(outputSize({ sw: 800, sh: 450 }), { width: 800, height: 450 })
  assert.equal(outputSize({ sw: 0.2, sh: 0.1 }).width, 1)
})

test('panOffsets moves with the pointer and clamps', () => {
  const base = { ox: 0.5, oy: 0.5, natW: 2000, natH: 2000, zoom: 1, frameW: 400, frameH: 225 }
  const down = panOffsets({ ...base, dx: 0, dy: 100 })       // drag down → show the upper part → oy decreases
  assert.ok(down.oy < 0.5)
  const up = panOffsets({ ...base, dx: 0, dy: -100 })
  assert.ok(up.oy > 0.5)
  assert.equal(panOffsets({ ...base, dx: 0, dy: 99999 }).oy, 0)
  assert.equal(panOffsets({ ...base, dx: 50, dy: 0 }).ox, 0.5)  // no horizontal slack at zoom 1 on a square → unchanged center
})

test('clampZoom / coverTooSmall', () => {
  assert.equal(clampZoom(0.2), 1); assert.equal(clampZoom(9), 4); assert.equal(clampZoom(NaN), 1)
  assert.equal(coverTooSmall(300, 300), true); assert.equal(coverTooSmall(1600, 900), false)
})

test('questionState never uses acceptance', () => {
  assert.equal(questionState({ status: 'OPEN', answers: 0 }), 'open')
  assert.equal(questionState({ status: 'OPEN', answers: 3 }), 'answered')
  assert.equal(questionState({ status: 'CLOSED', answers: 3 }), 'closed')
  assert.equal(questionState({ status: 'ANSWERED', answers: 0, hasAcceptedAnswer: true }), 'open')   // a stale accepted flag changes nothing
  assert.equal(questionState(null), 'open')
})

test('sortAnswers: top = likes then newest; newest/oldest by time; stable; non-mutating', () => {
  const a = { id: 'a', likes: 2, createdAt: '2026-01-01T00:00:00Z', accepted: true }
  const b = { id: 'b', likes: 5, createdAt: '2026-01-02T00:00:00Z' }
  const c = { id: 'c', likes: 5, createdAt: '2026-01-03T00:00:00Z' }
  const d = { id: 'd', likes: 0 }
  const list = [a, b, c, d]
  assert.deepEqual(sortAnswers(list, 'top').map(x => x.id), ['c', 'b', 'a', 'd'])        // an `accepted` flag does not lift `a`
  assert.deepEqual(sortAnswers(list, 'newest').map(x => x.id), ['c', 'b', 'a', 'd'])
  assert.deepEqual(sortAnswers(list, 'oldest').map(x => x.id), ['d', 'a', 'b', 'c'])
  assert.deepEqual(list.map(x => x.id), ['a', 'b', 'c', 'd'])                            // input untouched
  assert.deepEqual(sortAnswers(null, 'top'), [])
  assert.deepEqual(sortAnswers([{ id: 'x' }, { id: 'y' }], 'top').map(x => x.id), ['x', 'y'])   // ties keep input order
})

test('bodyPreview cuts on a word boundary and says whether it cut', () => {
  assert.deepEqual(bodyPreview('short text'), { text: 'short text', truncated: false })
  const long = 'word '.repeat(100)
  const p = bodyPreview(long, 50)
  assert.equal(p.truncated, true); assert.ok(p.text.endsWith('…')); assert.ok(p.text.length <= 52)
  assert.ok(!/\s…$/.test(p.text))
  assert.equal(bodyPreview(null).text, '')
  assert.equal(bodyPreview('a\n\n b   c').text, 'a b c')                                   // whitespace collapsed
})

test('ownerCan: only the owner, even for ADMIN; the server flag wins', () => {
  const q = { author: 'u1' }
  assert.equal(ownerCan({ id: 'u1', role: 'USER' }, q), true)
  assert.equal(ownerCan({ id: 'u2', role: 'USER' }, q), false)
  assert.equal(ownerCan({ id: 'admin', role: 'ADMIN' }, q), false)
  assert.equal(ownerCan({ id: 'admin', role: 'ADMIN' }, { ...q, canEdit: true }), true)
  assert.equal(ownerCan({ id: 'u1', role: 'USER' }, { ...q, canEdit: false }), false)
  assert.equal(ownerCan(null, q), false)
})

test('owner-only cover states carry no url but are kept; others get null', () => {
  const pending = coverFromDto({ cover: { mediaId: 'm', status: 'PENDING_REVIEW' } })
  assert.equal(pending.url, null); assert.equal(pending.status, 'PENDING_REVIEW'); assert.equal(pending.mediaId, 'm')
  assert.equal(coverFromDto({ cover: { mediaId: 'm', status: 'REJECTED' } }).status, 'REJECTED')
  assert.equal(coverFromDto({ cover: { mediaId: 'm', status: 'APPROVED' } }), null)       // approved without a url is nothing to draw
  assert.equal(coverFromDto({ cover: { url: '/a.webp', status: 'APPROVED', width: 1600, height: 900 } }).status, 'APPROVED')
})

test('cover error and state text: localized, English fallback, empty for other errors', () => {
  assert.equal(coverErrorText({ code: 'COVER_TOO_LARGE' }, 'en'), 'The cover image is larger than 10 MB.')
  assert.match(coverErrorText({ code: 'COVER_NOT_IMAGE' }, 'ckb'), /وێنە/)
  assert.equal(coverErrorText({ code: 'COVER_NOT_IMAGE' }, 'xx'), 'The cover must be an image.')
  assert.equal(coverErrorText({ code: 'SOMETHING_ELSE' }, 'en'), '')
  assert.equal(coverErrorText(null), '')
  assert.equal(coverStateText('PENDING_REVIEW', 'en'), 'Cover under review')
  assert.equal(coverStateText('NOPE', 'en'), '')
})
