/* The request's language for <html lang dir>: the `ika_lang` cookie (the web client mirrors the interface language into it), else the
   Accept-Language list (q-values, same matching as the client's browserLang), else English. ar and ckb are right-to-left.
   The mapping itself is the client's (src/lib/uiLang.js), so the server and the browser cannot disagree about a language's direction. */
import { fromBrowserTag, isRtlLang, PREF_KEY } from '../src/lib/uiLang.js'

const CODES = new Set(['en', 'ar', 'ckb', 'kmr'])

export function cookieValue(header, name) {
  if (typeof header !== 'string' || !header) return null
  for (const part of header.split(';')) {
    const i = part.indexOf('=')
    if (i < 0) continue
    if (part.slice(0, i).trim() === name) { try { return decodeURIComponent(part.slice(i + 1).trim()) } catch { return null } }
  }
  return null
}

/** "ar-IQ,ar;q=0.9,en;q=0.5" → tags in preference order (q=0 dropped). */
export function acceptedTags(header) {
  if (typeof header !== 'string' || !header) return []
  return header.split(',').map((p, i) => {
    const [tag, ...params] = p.trim().split(';')
    const q = params.map(x => /^\s*q\s*=\s*([0-9.]+)\s*$/i.exec(x)).find(Boolean)
    return { tag: tag.trim(), q: q ? Number(q[1]) : 1, i }
  }).filter(x => x.tag && x.tag !== '*' && x.q > 0 && Number.isFinite(x.q)).sort((a, b) => b.q - a.q || a.i - b.i).map(x => x.tag)
}

export function pickLang({ cookie, acceptLanguage } = {}) {
  const saved = cookieValue(cookie, PREF_KEY)
  if (saved && CODES.has(saved)) return saved
  for (const tag of acceptedTags(acceptLanguage)) { const c = fromBrowserTag(tag); if (c) return c }
  return 'en'
}

export const dirOf = (lang) => (isRtlLang(lang) ? 'rtl' : 'ltr')
