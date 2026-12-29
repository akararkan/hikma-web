/* =========================================================
   The yellow guard — brand rule: Nibras has no yellow.

   A colour counts as yellow when its hue is 40–70° with real saturation and a
   lightness that still reads as a colour (web-port brief §3.2). Near-white,
   near-black and grey are not hues and pass.

   Accepts #rgb, #rrggbb, #rrggbbaa, rgb() and rgba(). A fully transparent
   colour paints nothing and passes.
   ========================================================= */

/** @returns {{r:number,g:number,b:number,a:number}|null} channels 0–1, or null when `value` is not a colour literal. */
export function parseColor(value) {
  const v = String(value ?? '').trim().toLowerCase()
  let m = v.match(/^#([0-9a-f]{3,8})$/)
  if (m) {
    let h = m[1]
    if (h.length === 3 || h.length === 4) h = [...h].map(ch => ch + ch).join('')
    if (h.length !== 6 && h.length !== 8) return null
    const n = (i) => parseInt(h.slice(i, i + 2), 16) / 255
    return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? n(6) : 1 }
  }
  m = v.match(/^rgba?\(\s*([\d.]+)\s*[, ]\s*([\d.]+)\s*[, ]\s*([\d.]+)\s*(?:[,/]\s*([\d.]+%?)\s*)?\)$/)
  if (m) {
    const a = m[4] == null ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4])
    return { r: +m[1] / 255, g: +m[2] / 255, b: +m[3] / 255, a }
  }
  return null
}

export function toHsl({ r, g, b }) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b)
  const l = (max + min) / 2, d = max - min
  if (d === 0) return { h: 0, s: 0, l }
  const s = d / (1 - Math.abs(2 * l - 1))
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  h = (h * 60 + 360) % 360
  return { h, s, l }
}

/** Brief §3.2 name, kept for the hex case. Throws on anything that is not #rgb / #rrggbb. */
export function hexToHsl(hex) {
  const c = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(String(hex).trim()) ? parseColor(hex) : null
  if (!c) throw new Error(`Use #rgb or #rrggbb, got "${hex}"`)
  return toHsl(c)
}

export function isYellowish(value) {
  const c = parseColor(value)
  if (!c) throw new Error(`Not a colour the yellow guard can read: "${value}"`)
  if (c.a === 0) return false
  const { h, s, l } = toHsl(c)
  return h >= 40 && h <= 70 && s >= 0.35 && l >= 0.2 && l <= 0.92
}

/** Throws when any colour in the map is yellow. `where` names the map in the message. */
export function assertNoYellow(colors, where) {
  const bad = Object.entries(colors).filter(([, v]) => isYellowish(v)).map(([k, v]) => `${k}=${v}`)
  if (bad.length) throw new Error(`Yellow is not allowed (${where}): ${bad.join(', ')}`)
}

/** Every colour literal in a piece of CSS or source text, with its 1-based line number. */
export function colorLiterals(text) {
  const out = []
  const re = /#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)/g
  const lines = String(text).split('\n')
  for (let i = 0; i < lines.length; i++) {
    for (const m of lines[i].matchAll(re)) {
      if (parseColor(m[0])) out.push({ value: m[0], line: i + 1, text: lines[i].trim().slice(0, 160) })
    }
  }
  return out
}
