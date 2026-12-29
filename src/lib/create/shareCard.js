/* =========================================================
   "Add to story" from the share sheet (brief §11): the shared post / reel becomes a CARD in the story. The story editor has no
   sticker layer except the poll, and the backend stories take a plain photo — so, exactly like the text story (textCard.js), the
   card is drawn here at 1080×1920 and sent as an ordinary photo story: author, a type label, the approved thumbnail in its TRUE
   shape (fitted, never cropped) and up to four lines of caption on the brand gradient. Only what the public link summary already
   shows is drawn (author, caption, approved thumbnail) — nothing private. Direction follows the caption's first strong letter.
   `layoutCard()` is pure (and tested); `renderShareCard()` needs a canvas.
   ========================================================= */
import { isRtlText, wrapLines } from './textCard.js'

/** Fit an image of (iw × ih) inside (bw × bh) without cropping; centred. */
export function fitContain(iw, ih, bw, bh) {
  if (!(iw > 0 && ih > 0)) return { w: bw, h: Math.round(bw * 9 / 16), x: 0, y: 0 }
  const s = Math.min(bw / iw, bh / ih)
  const w = Math.round(iw * s), h = Math.round(ih * s)
  return { w, h, x: Math.round((bw - w) / 2), y: Math.round((bh - h) / 2) }
}

/** Positions of the card parts on a w × h canvas (pure). */
export function layoutCard({ w = 1080, h = 1920, imgW = 0, imgH = 0 } = {}) {
  const pad = 72
  const cardW = w - pad * 2
  const mediaBox = { x: pad + 36, y: 0, w: cardW - 72, h: 820 }
  const hasImg = imgW > 0 && imgH > 0
  const media = hasImg ? fitContain(imgW, imgH, mediaBox.w, mediaBox.h) : { w: 0, h: 0, x: 0, y: 0 }
  const headH = 150, capH = 330
  const cardH = headH + (hasImg ? media.h + 36 : 0) + capH
  const cardY = Math.round((h - cardH) / 2)
  return { pad, cardW, cardH, cardX: pad, cardY, headY: cardY + 36, mediaX: mediaBox.x + media.x, mediaY: cardY + headH, media, capY: cardY + headH + (hasImg ? media.h + 36 : 0) + 20 }
}

async function loadBitmap(url) {
  try {
    const res = await fetch(url)
    if (!res.ok) return null
    return await createImageBitmap(await res.blob())
  } catch { return null }
}

/**
 * @param {{ typeLabel:string, author:string, caption:string, thumbnailUrl?:string|null }} card
 * @returns {Promise<File>} a 1080×1920 JPEG
 */
export async function renderShareCard({ typeLabel, author, caption, thumbnailUrl }, { w = 1080, h = 1920 } = {}) {
  const img = thumbnailUrl ? await loadBitmap(thumbnailUrl) : null
  const L = layoutCard({ w, h, imgW: img?.width || 0, imgH: img?.height || 0 })
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  const ctx = c.getContext('2d')
  const g = ctx.createLinearGradient(0, 0, 0, h)
  g.addColorStop(0, '#163e66'); g.addColorStop(1, '#00172f')
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h)
  // the card
  ctx.fillStyle = '#ffffff'
  ctx.beginPath(); ctx.roundRect(L.cardX, L.cardY, L.cardW, L.cardH, 40); ctx.fill()
  const rtl = isRtlText(`${author} ${caption}`)
  const font = (px, wt = 600) => `${wt} ${px}px system-ui, -apple-system, "Segoe UI", "Noto Naskh Arabic", sans-serif`
  ctx.direction = rtl ? 'rtl' : 'ltr'
  ctx.textBaseline = 'middle'
  ctx.textAlign = rtl ? 'right' : 'left'
  const x0 = rtl ? L.cardX + L.cardW - 48 : L.cardX + 48
  ctx.fillStyle = '#1c2330'; ctx.font = font(46, 700)
  ctx.fillText(author, x0, L.headY + 40, L.cardW - 260)
  ctx.fillStyle = '#4d5768'; ctx.font = font(34, 500)
  ctx.fillText(typeLabel, x0, L.headY + 92)
  if (img) {
    ctx.save(); ctx.beginPath(); ctx.roundRect(L.mediaX, L.mediaY, L.media.w, L.media.h, 24); ctx.clip()
    ctx.drawImage(img, L.mediaX, L.mediaY, L.media.w, L.media.h); ctx.restore()
  }
  ctx.fillStyle = '#1c2330'; ctx.font = font(40, 500)
  ctx.textBaseline = 'top'
  const lines = wrapLines(caption || '', L.cardW - 96, s => ctx.measureText(s).width).slice(0, 4)
  lines.forEach((ln, i) => ctx.fillText(i === 3 && lines.length === 4 ? `${ln}…` : ln, x0, L.capY + i * 56))
  const blob = await new Promise(res => c.toBlob(res, 'image/jpeg', 0.92))
  return new File([blob], `story-card-${Date.now()}.jpg`, { type: 'image/jpeg' })
}
