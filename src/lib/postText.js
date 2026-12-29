/* =========================================================
   postText — the pure half of showing a post / comment body.
   No React, no DOM: unit-tested with `node --test tests/` (tests/postText.test.js).

   · normalizePostText  what is drawn: the author's text with only the edits that protect the reader
                        (see each rule below). The stored text is never changed.
   · tokenizePostText   text → plain / hashtag / mention / link segments. Concatenating every `.value`
                        gives the input back exactly, so nothing is ever dropped or reordered.
   · urlLabel / shortenUrl   how a link is worded.

   Hashtags and mentions use the SAME grammar as the rest of the app and the backend's TagExtractor
   (lib/searchText.js → segmentText): Unicode letters, marks, digits, underscore and the zero-width
   non-joiner, so Arabic, Sorani and Kurmanji tags are links and a ZWNJ stays INSIDE its word.
   Links are found first, so a `#fragment` inside an address is never read as a tag.
   ========================================================= */
import { segmentText } from './searchText.js'

/* An address runs to the first space, angle bracket or quote. */
const URL_RE = /https?:\/\/[^\s<>"]+/g
/* Sentence punctuation that ends up glued to an address or a handle belongs to the sentence, not the link —
   including the Arabic comma, semicolon and question mark. */
const TRAILING = /[.,!?;:)\]}'’”»…،؛؟]+$/u
/* U+202A–U+202E: explicit embeddings and overrides. They can reverse how the following text is drawn and so
   fake what a link or a name says. Isolates (U+2066–U+2069) and the LRM/RLM marks are legitimate and stay. */
const BIDI_OVERRIDES = /[\u202A-\u202E]/g

/** How many lines a body shows before "See more" (owner decision 4; mirrored in tokens/index.mjs → --clamp-*). */
export const CLAMP_LINES = { post: 5, comment: 3, embed: 3 }

/**
 * The text as it is drawn.
 *  · line endings unified; the author's own line breaks kept
 *  · three or more blank lines collapse to one blank line
 *  · leading blank lines and trailing whitespace dropped (they only add empty space to the card)
 *  · bidi override characters removed
 */
export function normalizePostText(text) {
  return String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(BIDI_OVERRIDES, '')
    .replace(/\n(?:[ \t\u00A0]*\n){2,}/g, '\n\n')
    .replace(/^(?:[ \t\u00A0]*\n)+/, '')
    .replace(/\s+$/u, '')
}

/** The address without its scheme and `www.` — what a reader needs to recognise where a link goes. */
export function urlLabel(url) {
  return String(url ?? '').replace(/^https?:\/\/(www\.)?/i, '')
}

/**
 * A short label for places that need a STRING (a tooltip, a share title). At most `max` characters, counted in
 * code points so an emoji or a non-BMP letter is never cut in half. The post body does not use this: it draws the
 * whole label and lets CSS do the ellipsis, so copying a post copies the full address.
 */
export function shortenUrl(url, max = 36) {
  const points = Array.from(urlLabel(url))
  return points.length <= max ? points.join('') : points.slice(0, Math.max(1, max - 1)).join('') + '\u2026'
}

/* A closing bracket is part of the address only when the address opened it: …/wiki/Stone_(material) keeps its ")". */
function splitTrailing(raw) {
  let end = raw.length
  while (end > 0) {
    const m = raw.slice(0, end).match(TRAILING)
    if (!m) break
    const tail = m[0]
    const last = tail[tail.length - 1]
    if (last === ')' || last === ']' || last === '}') {
      const open = last === ')' ? '(' : last === ']' ? '[' : '{'
      const body = raw.slice(0, end)
      const opens = body.split(open).length - 1, closes = body.split(last).length - 1
      if (opens >= closes) break
    }
    end -= 1
  }
  return [raw.slice(0, end), raw.slice(end)]
}

/**
 * @returns {Array<{type:'text',value:string}|{type:'hashtag',value:string,tag:string}|{type:'mention',value:string,handle:string}|{type:'url',value:string,href:string,label:string}>}
 */
export function tokenizePostText(text) {
  const src = String(text ?? '')
  const out = []
  const pushText = (value) => {
    if (!value) return
    const prev = out[out.length - 1]
    if (prev && prev.type === 'text') prev.value += value
    else out.push({ type: 'text', value })
  }
  const pushWords = (chunk) => {
    for (const seg of segmentText(chunk)) {
      if (seg.kind === 'tag') out.push({ type: 'hashtag', value: seg.text, tag: seg.key })
      else if (seg.kind === 'mention') {
        /* "…thanks @rojin." — the full stop ends the sentence, it is not part of the handle. */
        const dots = seg.text.match(/\.+$/)?.[0] || ''
        const value = dots ? seg.text.slice(0, -dots.length) : seg.text
        if (value.length > 1) out.push({ type: 'mention', value, handle: value.slice(1) })
        else pushText(value)
        pushText(dots)
      } else pushText(seg.text)
    }
  }
  let at = 0
  for (const m of src.matchAll(URL_RE)) {
    const [href, tail] = splitTrailing(m[0])
    /* "https://" followed by punctuation only is not an address. */
    if (!/^https?:\/\/[^\s/?#]/i.test(href)) continue
    if (m.index > at) pushWords(src.slice(at, m.index))
    out.push({ type: 'url', value: href, href, label: urlLabel(href) })
    at = m.index + href.length
    if (tail) { pushText(tail); at += tail.length }
  }
  if (at < src.length) pushWords(src.slice(at))
  return out
}
