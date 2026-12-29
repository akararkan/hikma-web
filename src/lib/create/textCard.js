/* A text-only story rendered to an image (the old story editor flattened text the same way): the backend has no
   background field for text stories, so the card is drawn here at 1080×1920 and sent as an ordinary photo story.
   Direction is chosen from the text itself (first strong letter), so Arabic / Kurdish / Latin all read correctly. */
export const CARD_COLORS = ['#002147', '#163e66', '#1f4e7e', '#426a5a', '#9c3a33', '#3d4f7a']   // brand blues, green, red, slate — never yellow

/* Built from code points (not literals) so no invisible characters live in this file: Hebrew/Arabic/Syriac/Thaana blocks,
   Hebrew + Arabic presentation forms. */
const RTL_RANGES = [[0x0590, 0x08FF], [0xFB1D, 0xFDFF], [0xFE70, 0xFEFF]]
const inRanges = (cp, ranges) => ranges.some(([a, b]) => cp >= a && cp <= b)
const isLatin = (cp) => (cp >= 65 && cp <= 90) || (cp >= 97 && cp <= 122)
/** True when the first strong letter is right-to-left (so the card is drawn RTL). */
export function isRtlText(text) {
  for (const ch of String(text)) {
    const cp = ch.codePointAt(0)
    if (inRanges(cp, RTL_RANGES)) return true
    if (isLatin(cp)) return false
  }
  return false
}

/** Greedy word-wrap using a measure function (pure; the canvas supplies the measure). */
export function wrapLines(text, maxWidth, measure) {
  const out = []
  for (const para of String(text).split(/\r?\n/)) {
    let line = ''
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word
      if (measure(next) <= maxWidth || !line) line = next
      else { out.push(line); line = word }
    }
    out.push(line)
  }
  return out
}

export async function renderTextCard(text, color = CARD_COLORS[0], { w = 1080, h = 1920 } = {}) {
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  const ctx = c.getContext('2d')
  const g = ctx.createLinearGradient(0, 0, 0, h)
  g.addColorStop(0, color); g.addColorStop(1, '#00172f')
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h)
  const rtl = isRtlText(text)
  ctx.direction = rtl ? 'rtl' : 'ltr'
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
  ctx.fillStyle = '#ffffff'
  let size = 96
  let lines
  for (; size >= 40; size -= 8) {
    ctx.font = `600 ${size}px system-ui, -apple-system, "Segoe UI", "Noto Naskh Arabic", sans-serif`
    lines = wrapLines(text, w - 160, s => ctx.measureText(s).width)
    if (lines.length * size * 1.35 <= h - 320) break
  }
  const lh = size * 1.35
  const top = h / 2 - ((lines.length - 1) * lh) / 2
  lines.forEach((l, i) => ctx.fillText(l, w / 2, top + i * lh))
  const blob = await new Promise(res => c.toBlob(res, 'image/jpeg', 0.92))
  return new File([blob], `story-${Date.now()}.jpg`, { type: 'image/jpeg' })
}
