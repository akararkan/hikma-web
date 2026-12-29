/* PNG decode/encode (8-bit RGB/RGBA, non-interlaced — what Chrome emits) and a pixel diff. No deps. */
import { inflateSync, deflateSync } from 'node:zlib'

const SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])

export function decodePng(buf) {
  if (!buf.subarray(0, 8).equals(SIG)) throw new Error('not a PNG')
  let off = 8, w = 0, h = 0, depth = 0, ctype = 0, interlace = 0
  const idat = []
  while (off < buf.length) {
    const len = buf.readUInt32BE(off); const type = buf.toString('ascii', off + 4, off + 8)
    const data = buf.subarray(off + 8, off + 8 + len)
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); depth = data[8]; ctype = data[9]; interlace = data[12] }
    else if (type === 'IDAT') idat.push(data)
    else if (type === 'IEND') break
    off += 12 + len
  }
  if (depth !== 8 || interlace) throw new Error(`unsupported PNG depth=${depth} interlace=${interlace}`)
  const ch = { 2: 3, 6: 4, 0: 1, 4: 2 }[ctype]
  if (!ch) throw new Error('unsupported color type ' + ctype)
  const raw = inflateSync(Buffer.concat(idat))
  const stride = w * ch
  const out = Buffer.alloc(w * h * 4)
  let prev = Buffer.alloc(stride)
  for (let y = 0; y < h; y++) {
    const ft = raw[y * (stride + 1)]
    const line = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)))
    for (let x = 0; x < stride; x++) {
      const a = x >= ch ? line[x - ch] : 0, b = prev[x], c = x >= ch ? prev[x - ch] : 0
      let v = line[x]
      if (ft === 1) v += a
      else if (ft === 2) v += b
      else if (ft === 3) v += (a + b) >> 1
      else if (ft === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c) }
      line[x] = v & 255
    }
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4, i = x * ch
      if (ch >= 3) { out[o] = line[i]; out[o + 1] = line[i + 1]; out[o + 2] = line[i + 2]; out[o + 3] = ch === 4 ? line[i + 3] : 255 }
      else { out[o] = out[o + 1] = out[o + 2] = line[i]; out[o + 3] = ch === 2 ? line[i + 1] : 255 }
    }
    prev = line
  }
  return { width: w, height: h, data: out }
}

const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0 } return t })()
function crc32(buf) { let c = 0xffffffff; for (const b of buf) c = CRC_TABLE[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td))
  return Buffer.concat([len, td, crc])
}
export function encodePng({ width, height, data }) {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 6
  const raw = Buffer.alloc((width * 4 + 1) * height)
  for (let y = 0; y < height; y++) data.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4)
  return Buffer.concat([SIG, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))])
}

/** Per-pixel diff. threshold = max channel delta tolerated (anti-aliasing noise). Returns ratio and a diff image. */
export function diffPng(aBuf, bBuf, { threshold = 16 } = {}) {
  const a = decodePng(aBuf), b = decodePng(bBuf)
  const w = Math.max(a.width, b.width), h = Math.max(a.height, b.height)
  const out = Buffer.alloc(w * h * 4); let changed = 0
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = (y * w + x) * 4
    const inA = x < a.width && y < a.height, inB = x < b.width && y < b.height
    const ia = (y * a.width + x) * 4, ib = (y * b.width + x) * 4
    let diff = !(inA && inB)
    if (!diff) for (let k = 0; k < 3; k++) if (Math.abs(a.data[ia + k] - b.data[ib + k]) > threshold) { diff = true; break }
    if (diff) { changed++; out[o] = 214; out[o + 1] = 40; out[o + 2] = 57; out[o + 3] = 255 }
    else { const g = inA ? Math.round((a.data[ia] + a.data[ia + 1] + a.data[ia + 2]) / 3 * 0.35 + 166) : 255; out[o] = out[o + 1] = out[o + 2] = g; out[o + 3] = 255 }
  }
  return { ratio: changed / (w * h), changed, width: w, height: h, sizeChanged: a.width !== b.width || a.height !== b.height, image: encodePng({ width: w, height: h, data: out }) }
}
