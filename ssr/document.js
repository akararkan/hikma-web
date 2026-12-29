/* =========================================================
   page + built index.html → the HTML a crawler, a no-JS reader and a browser all receive (docs/guest/BRIEF.md 4.7, 5.7).

   The template is the BUILT index.html (so the hashed script and style tags are the deployment's own). We:
     · set <html lang dir>;
     · drop the template's own title, description, Open Graph, Twitter, canonical and robots tags and write the page's;
     · add JSON-LD, the guest seed and (for a page that must not be indexed) <meta name="robots" content="noindex">;
     · put the plain semantic block inside <div id="root"> (the app's createRoot().render replaces it; the boot splash covers it until
       then, and a <noscript> rule removes the splash for readers without JavaScript).
   Every value goes through esc(); every JSON blob through safeJson() (ssr/escape.js).
   ========================================================= */
import { esc, safeJson } from './escape.js'
import { absUrl } from './origin.js'
import { dirOf } from './lang.js'
import { SITE } from './pages.js'

const HEAD_TAGS = [
  /<title\b[^>]*>[\s\S]*?<\/title>\s*/gi,
  /<meta\b[^>]*\bname=["']description["'][^>]*>\s*/gi,
  /<meta\b[^>]*\bproperty=["']og:[^"']*["'][^>]*>\s*/gi,
  /<meta\b[^>]*\bname=["']twitter:[^"']*["'][^>]*>\s*/gi,
  /<link\b[^>]*\brel=["']canonical["'][^>]*>\s*/gi,
  /<meta\b[^>]*\bname=["']robots["'][^>]*>\s*/gi,
]

export function checkTemplate(html) {
  return typeof html === 'string' && /<html\b[^>]*>/i.test(html) && /<\/head>/i.test(html) && /<div id="root"><\/div>/.test(html)
}

export function renderDocument({ template, page, lang, origin }) {
  if (!checkTemplate(template)) throw new Error('index.html template is not usable')
  let html = template.replace(/<html\b[^>]*>/i, `<html lang="${esc(lang)}" dir="${esc(dirOf(lang))}">`)
  const parts = []
  if (!page.keepTemplateHead) {
    for (const re of HEAD_TAGS) html = html.replace(re, '')
    const canonical = page.canonicalPath && origin ? origin + page.canonicalPath : null
    const image = absUrl(page.image, origin) || absUrl('/ika-logo.png', origin)
    const m = (attr, name, value) => (value ? `<meta ${attr}="${esc(name)}" content="${esc(value)}">` : '')
    parts.push(`<title>${esc(page.title)}</title>`)
    if (page.description) parts.push(m('name', 'description', page.description))
    if (canonical) parts.push(`<link rel="canonical" href="${esc(canonical)}">`)
    if (page.noindex) parts.push('<meta name="robots" content="noindex">')
    parts.push(m('property', 'og:site_name', SITE), m('property', 'og:type', page.ogType || 'website'), m('property', 'og:title', page.title))
    parts.push(m('property', 'og:description', page.description), m('property', 'og:url', canonical), m('property', 'og:image', image))
    parts.push(m('name', 'twitter:card', page.image ? 'summary_large_image' : 'summary'), m('name', 'twitter:title', page.title), m('name', 'twitter:description', page.description), m('name', 'twitter:image', image))
    for (const ld of page.jsonLd || []) parts.push(`<script type="application/ld+json">${safeJson(ld)}</script>`)
  } else if (page.noindex) {
    html = html.replace(HEAD_TAGS[5], '')
    parts.push('<meta name="robots" content="noindex">')
  }
  if (page.seed) parts.push(`<script>window.__GUEST_SEED__=${safeJson({ v: 1, paths: page.seed.paths, responses: page.seed.responses })}</script>`)
  if (page.body) parts.push('<noscript><style>#boot-splash{display:none}</style></noscript>')
  html = html.replace(/<\/head>/i, () => `${parts.filter(Boolean).join('\n    ')}\n  </head>`)
  html = html.replace('<div id="root"></div>', () => `<div id="root">${page.body || ''}</div>`)
  return html
}
