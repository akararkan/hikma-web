// Pure-helper tests for the media/moderation parity work. Run: `node --test tests/`
// (no test runner is installed in this project; node:test is built in.)
import test from 'node:test'
import assert from 'node:assert/strict'
import { pickImageUrl, pictureFor, ratioFromSize, formatOrder } from '../src/lib/imageVariants.js'
import { thumbHashToRGBA, thumbHashToAspectRatio, base64ToBytes, placeholderBackground } from '../src/lib/thumbhash.js'
import { reviewState, assetIdFromUrl, recheckDelays, isMoving, noticeText, appealLine } from '../src/lib/mediaModeration.js'
import {
  VIDEO_MAX_BYTES, checkVideoSize, findOversizeVideo, hasVideoPart, videoTooLargeText, videoErrorText, secondsThatFit,
  formatMb, videoLangOf, isVideoUploadError, setVideoMaxBytes, getVideoMaxBytes, trimAdvice,
} from '../src/lib/videoLimit.js'
import { isHeicFile, jpegNameFor } from '../src/lib/heic.js'

const V = {
  optThumbWebp: '/t.webp', optThumb2xWebp: '/t2.webp',
  optMediumAvif: '/m.avif', optMediumWebp: '/m.webp', optMediumJpeg: '/m.jpg',
  optLargeAvif: '/l.avif', optLargeWebp: '/l.webp', optLargeJpeg: '/l.jpg',
  optFullWebp: '/f.webp', optShareJpeg: '/s.jpg',
  feed: '/legacy-feed.jpg', full: '/legacy-full.jpg', thumb: '/legacy-thumb.jpg',
}

// ── image variants ───────────────────────────────────────────────────────────
test('picker prefers AVIF when the browser decodes it, else WebP, else JPEG', () => {
  assert.equal(pickImageUrl(V, 'feed', '/own', { avif: true, webp: true }), '/m.avif')
  assert.equal(pickImageUrl(V, 'feed', '/own', { avif: false, webp: true }), '/m.webp')
  assert.equal(pickImageUrl(V, 'feed', '/own', { avif: false, webp: false }), '/m.jpg')
  assert.deepEqual(formatOrder({}), ['Jpeg'])
})
test('picker falls back through legacy keys, then the item url; never empty', () => {
  assert.equal(pickImageUrl({ feed: '/legacy-feed.jpg', full: '/lf.jpg' }, 'feed', '/own', { avif: true, webp: true }), '/legacy-feed.jpg')
  assert.equal(pickImageUrl({ full: '/lf.jpg' }, 'large', '/own', {}), '/lf.jpg')
  assert.equal(pickImageUrl(null, 'feed', '/own', {}), '/own')
  assert.equal(pickImageUrl({}, 'thumb', '/own', {}), '/own')
  assert.equal(pickImageUrl(undefined, 'full', '/own'), '/own')
})
test('use=full / large / share pick the right sizes; share is always JPEG', () => {
  assert.equal(pickImageUrl(V, 'full', '/own', { webp: true }), '/f.webp')
  assert.equal(pickImageUrl(V, 'large', '/own', { avif: true }), '/l.avif')
  assert.equal(pickImageUrl(V, 'share', '/own', { avif: true, webp: true }), '/s.jpg')
})
test('thumb uses the @2x only on dense screens', () => {
  assert.equal(pickImageUrl(V, 'thumb', '/own', { webp: true, dpr: 2 }), '/t2.webp')
  assert.equal(pickImageUrl(V, 'thumb', '/own', { webp: true, dpr: 1 }), '/t.webp')
})
test('pictureFor builds AVIF + WebP sources with width descriptors and a JPEG img src', () => {
  const p = pictureFor(V, 'feed', '/own')
  assert.deepEqual(p.sources.map(s => s.type), ['image/avif', 'image/webp'])
  assert.equal(p.sources[0].srcSet, '/m.avif 640w, /l.avif 1080w')
  assert.equal(p.src, '/m.jpg')
  assert.equal(p.hasOptimized, true)
})
test('pictureFor on legacy media is a plain img of the legacy url (no sources)', () => {
  const p = pictureFor({ feed: '/f.jpg' }, 'feed', '/own')
  assert.deepEqual(p.sources, [])
  assert.equal(p.src, '/f.jpg')
  assert.equal(p.hasOptimized, false)
  assert.equal(pictureFor(null, 'feed', '/own').src, '/own')
})
test('ratioFromSize', () => {
  assert.equal(ratioFromSize(1600, 900), 1600 / 900)
  assert.equal(ratioFromSize(0, 10), null)
  assert.equal(ratioFromSize(undefined, undefined), null)
  assert.equal(ratioFromSize('800', '400'), 2)
})

// ── thumbhash ────────────────────────────────────────────────────────────────
// A hand-built hash: landscape (lx=7, ly=3), no alpha, luminance DC=1, chroma DC≈0, every AC scale 0 → a flat near-white.
function flatHash({ lScale = 0, acNibble = 0 } = {}) {
  const lDc = 63, pDc = 32, qDc = 32
  const header24 = lDc | (pDc << 6) | (qDc << 12) | (lScale << 18)
  const header16 = 3 | (1 << 15)
  const b = new Uint8Array(5 + 16)
  b[0] = header24 & 255; b[1] = (header24 >> 8) & 255; b[2] = (header24 >> 16) & 255
  b[3] = header16 & 255; b[4] = (header16 >> 8) & 255
  for (let i = 5; i < b.length; i++) b[i] = acNibble | (acNibble << 4)
  return b
}
test('thumbhash aspect ratio comes from the header', () => {
  assert.ok(Math.abs(thumbHashToAspectRatio(flatHash()) - 7 / 3) < 1e-9)
})
test('thumbhash decodes a flat hash to a uniform near-white opaque bitmap', () => {
  const { w, h, rgba } = thumbHashToRGBA(flatHash())
  assert.equal(w, 32); assert.equal(h, 14)
  assert.equal(rgba.length, w * h * 4)
  for (let i = 0; i < rgba.length; i += 4) {
    assert.ok(rgba[i] >= 250 && rgba[i + 1] >= 250 && rgba[i + 2] >= 245, `pixel ${i / 4} not near white`)
    assert.equal(rgba[i + 3], 255)
  }
})
test('thumbhash with luminance AC coefficients is NOT flat', () => {
  const { rgba } = thumbHashToRGBA(flatHash({ lScale: 20, acNibble: 15 }))
  let min = 255, max = 0
  for (let i = 0; i < rgba.length; i += 4) { min = Math.min(min, rgba[i]); max = Math.max(max, rgba[i]) }
  assert.ok(max - min > 20, `range ${max - min}`)
})
test('thumbhash rejects garbage; base64 helper handles url-safe and bad input', () => {
  assert.throws(() => thumbHashToRGBA(new Uint8Array(2)))
  assert.equal(base64ToBytes('AQID').join(','), '1,2,3')
  assert.equal(base64ToBytes('AQID').length, 3)
  assert.deepEqual([...base64ToBytes('-_8')], [251, 255])
})
test('placeholderBackground falls back to the dominant colour, and to null', () => {
  assert.deepEqual(placeholderBackground({ dominantColor: '#336699' }), { backgroundColor: '#336699' })
  assert.equal(placeholderBackground({ dominantColor: 'red' }), null)    // not a safe #rrggbb → ignored
  assert.equal(placeholderBackground({}), null)
  assert.equal(placeholderBackground(), null)
})

// ── moderation state ─────────────────────────────────────────────────────────
test('review state mapping', () => {
  assert.equal(reviewState(null), 'checking')
  assert.equal(reviewState({ status: 'APPROVED', public: true }), 'live')
  assert.equal(reviewState({ status: 'APPROVED', public: false }), 'live')
  assert.equal(reviewState({ status: 'PENDING_SCAN' }), 'checking')
  assert.equal(reviewState({ status: 'SCANNING' }), 'checking')
  assert.equal(reviewState({ status: 'REVIEW' }), 'review')
  assert.equal(reviewState({ status: 'REJECTED' }), 'restricted')
  assert.equal(reviewState({ status: 'SCAN_FAILED' }), 'unavailable')
})
test('polling: moving states re-ask, terminal ones do not', () => {
  assert.ok(isMoving('checking') && isMoving('review') && isMoving('unavailable'))
  assert.ok(!isMoving('live') && !isMoving('restricted'))
  assert.equal(recheckDelays('restricted').length, 0)
  assert.equal(recheckDelays('live').length, 0)
  assert.ok(recheckDelays('checking').length > recheckDelays('review').length)
  const d = recheckDelays('checking'); assert.deepEqual(d, [...d].sort((a, b) => a - b))
})
test('asset id is read from media urls, case-folded; non-media urls give null', () => {
  const id = '0A1B2C3D-0000-4000-8000-ABCDEFABCDEF'
  assert.equal(assetIdFromUrl(`https://cdn.x/api/v1/media/media/${id}/thumb.webp`), id.toLowerCase())
  assert.equal(assetIdFromUrl(`/images/${id}/v1/medium.avif`), id.toLowerCase())
  assert.equal(assetIdFromUrl(`videos/${id}/v1/hls/master.m3u8`), id.toLowerCase())
  assert.equal(assetIdFromUrl('https://cdn.x/avatars/me.jpg'), null)
  assert.equal(assetIdFromUrl(null), null)
})
test('notice text never mentions scores or models; appeal line follows the appeal status', () => {
  const t = noticeText('restricted', { appeal: { status: 'OPEN' } })
  assert.match(t.note, /looking at your request again/)
  assert.doesNotMatch(JSON.stringify(t), /score|model|nsfw|categor/i)
  assert.equal(appealLine({ appeal: { status: 'NONE' } }), null)
  assert.equal(noticeText('live'), null)
})

// ── video limit ──────────────────────────────────────────────────────────────
const vid = (size, name = 'a.mp4', type = 'video/mp4') => ({ size, name, type })
test('30 MiB boundary: exactly 31,457,280 passes, one byte more is refused', () => {
  assert.equal(VIDEO_MAX_BYTES, 31_457_280)
  assert.equal(checkVideoSize(vid(31_457_280)), null)
  const r = checkVideoSize(vid(31_457_281))
  assert.equal(r.code, 'VIDEO_TOO_LARGE'); assert.equal(r.maxBytes, 31_457_280); assert.equal(r.receivedBytes, 31_457_281)
  assert.equal(r.i18nKey, 'video.upload.too_large')
})
test('only videos are subject to the video cap', () => {
  assert.equal(checkVideoSize(vid(50_000_000, 'a.jpg', 'image/jpeg')), null)
  assert.ok(checkVideoSize(vid(50_000_000, 'clip.mov', '')))            // type missing → by extension
})
test('FormData scan finds an oversize video part and detects video parts', () => {
  const fd = new FormData()
  fd.append('caption', 'hi')
  fd.append('files', new File(['x'], 'ok.mp4', { type: 'video/mp4' }))
  assert.equal(findOversizeVideo(fd), null)
  assert.equal(hasVideoPart(fd), true)
  const big = new File(['x'], 'big.mp4', { type: 'video/mp4' })
  Object.defineProperty(big, 'size', { value: 31_457_281 })
  fd.append('files', big)
  assert.equal(findOversizeVideo(fd).code, 'VIDEO_TOO_LARGE')
  const fd2 = new FormData(); fd2.append('image', new File(['x'], 'p.jpg', { type: 'image/jpeg' }))
  assert.equal(hasVideoPart(fd2), false)
})
test('localized too-large text in all four languages carries the limit', () => {
  assert.equal(videoTooLargeText('en'), 'Video is too large. The maximum size is 30 MB.')
  assert.match(videoTooLargeText('ar'), /30 MB/)
  assert.match(videoTooLargeText('ckb'), /قەبارەی ڤیدیۆکە/)
  assert.match(videoTooLargeText('kmr'), /Mezinahiya vîdyoyê pir mezin e\. Mezinahiya herî zêde 30 MB ye\./)
  assert.equal(videoTooLargeText('xx'), videoTooLargeText('en'))      // unknown language → English, never a guess
})
test('error text uses the server maxBytes when present; unknown codes pass the server message through', () => {
  const e = { code: 'VIDEO_TOO_LARGE', details: { maxBytes: 10_485_760 } }
  assert.match(videoErrorText(e, 'en'), /10 MB/)
  assert.equal(videoErrorText({ code: 'INVALID_VIDEO' }, 'en'), 'This file is not a valid video or is damaged.')
  assert.equal(videoErrorText({ code: 'DURATION_TOO_LARGE' }, 'en'), videoErrorText({ code: 'DURATION_TOO_LONG' }, 'en'))
  assert.equal(videoErrorText({ code: 'OTHER', message: 'server says' }, 'en'), 'server says')
  assert.ok(isVideoUploadError({ code: 'SIZE_MISMATCH' })); assert.ok(!isVideoUploadError({ code: 'X' }))
})
test('seconds that fit; formatMb; language mapping; trim advice', () => {
  assert.equal(secondsThatFit(60_000_000, 60_000), Math.floor(60 * (31_457_280 / 60_000_000) * 0.9))
  assert.equal(secondsThatFit(0, 1000), null)
  assert.equal(secondsThatFit(31_457_280 * 1000, 1000), 1)
  assert.equal(formatMb(31_457_280), '30 MB'); assert.equal(formatMb(1_572_864), '1.5 MB')
  assert.equal(videoLangOf('ar-SA'), 'ar'); assert.equal(videoLangOf('KU'), 'ckb'); assert.equal(videoLangOf('ckb'), 'ckb')
  assert.equal(videoLangOf('kmr'), 'kmr'); assert.equal(videoLangOf('ku-Latn'), 'kmr'); assert.equal(videoLangOf('fr'), 'en')
  assert.match(trimAdvice(60_000_000, 60_000), /About \d+ seconds of this clip fit/)
  assert.doesNotMatch(trimAdvice(60_000_000, null), /About/)
})
test('server limit replaces the constant; junk is ignored', () => {
  setVideoMaxBytes(10_485_760); assert.equal(getVideoMaxBytes(), 10_485_760)
  assert.ok(checkVideoSize(vid(10_485_761)))
  setVideoMaxBytes('nope'); setVideoMaxBytes(-5); assert.equal(getVideoMaxBytes(), 10_485_760)
  setVideoMaxBytes(VIDEO_MAX_BYTES)
})

// ── heic ─────────────────────────────────────────────────────────────────────
test('HEIC detection by mime or extension; jpeg name', () => {
  assert.ok(isHeicFile({ type: 'image/heic', name: 'a.bin' }))
  assert.ok(isHeicFile({ type: '', name: 'IMG_0001.HEIC' }))
  assert.ok(isHeicFile({ type: 'image/heif-sequence', name: '' }))
  assert.ok(!isHeicFile({ type: 'image/jpeg', name: 'a.jpg' }))
  assert.ok(!isHeicFile(null))
  assert.equal(jpegNameFor('IMG_0001.HEIC'), 'IMG_0001.jpg'); assert.equal(jpegNameFor(''), 'photo.jpg')
})
