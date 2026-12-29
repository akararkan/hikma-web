/* =========================================================
   The server renderer, without Vercel: request in → { status, headers, body } out. api/ssr.js is a thin wrapper around this, and
   tests/ssr*.test.js and scripts/ssr-smoke.mjs call it directly with a fake API.

   Rules (docs/guest/BRIEF.md 4.7, 5.6, 5.7, E20-E22):
     · hidden, private, removed, minor, flagged, opted-out, malformed, never-existed → ONE answer: 404, the generic "This content isn't
       available" page, noindex, the same headers. Nothing in the page names the id or the reason.
     · account-only addresses → 200, a small gate page, noindex, no redirect.
     · a page whose public answer is not `indexable: true` is noindex; JSON-LD is only written for indexable pages.
     · the public API cannot be read (429, 5xx, timeout) → the plain app shell, 200, noindex, short cache: the browser fetches for itself.
     · the request's Cookie / Authorization are used for the language only (the cookie) and never forwarded; nothing is set (no Set-Cookie).
     · Cache-Control: content pages public, max-age=0, s-maxage=60, stale-while-revalidate=300; 404 no-store.
       The 404 is never cached (docs/post-actions): a post that was deleted and then restored with Undo must not stay "gone" at the edge.
       A page cached BEFORE the delete can still be served for up to ~6 minutes (60 s fresh + 300 s stale-while-revalidate): the edge has
       no purge call we can make from here, so that window is accepted and documented (docs/post-actions/WEB.md).
   ========================================================= */
import { classify } from './routes.js'
import { createReader } from './reader.js'
import { webOrigin } from './origin.js'
import { pickLang } from './lang.js'
import { renderDocument } from './document.js'
import { postPage, profilePage, tagPage, infoPage, notAvailablePage, gatePage, shellPage, reelsPage } from './pages.js'
import { FALLBACK_TEMPLATE } from './template.js'

export const CACHE_CONTENT = 'public, max-age=0, s-maxage=60, stale-while-revalidate=300'
export const CACHE_NOT_FOUND = 'no-store'
export const CACHE_SHELL = 'public, max-age=0, s-maxage=5'

async function build(route, { reader, origin }) {
  switch (route.type) {
    case 'reel': case 'post': {
      const [post, comments] = await Promise.all([reader.post(route.id), reader.comments(route.id)])
      if (!post.ok) return post.reason === 'missing' ? notAvailablePage() : null
      return postPage({ post: post.data, comments: comments.ok ? comments.data : null }, { origin })
    }
    case 'profile': {
      const [user, posts] = await Promise.all([reader.user(route.username), reader.userPosts(route.username)])
      if (!user.ok) return user.reason === 'missing' ? notAvailablePage() : null
      return profilePage({ user: user.data, posts: posts.ok ? posts.data : null }, { origin })
    }
    case 'tag': {
      const tag = await reader.tag(route.tag)
      if (!tag.ok) return tag.reason === 'missing' ? notAvailablePage() : null
      return tagPage({ tag: tag.data }, route.tag)
    }
    case 'info': {
      const policy = route.page === 'terms' || route.page === 'privacy' ? await reader.policy(route.page) : null
      return infoPage(route.page, policy?.ok ? policy.data : null)
    }
    case 'reels': return reelsPage()
    case 'gate': return gatePage()
    case 'missing': return notAvailablePage()
    case 'link': return shellPage({ noindex: true })
    default: return shellPage({ noindex: true })
  }
}

/** { method, path, headers (lower-case names), env, fetchImpl, loadTemplate } → { status, headers, body } */
export async function handleRequest({ method = 'GET', path = '/', headers = {}, env = {}, fetchImpl, loadTemplate } = {}) {
  const base = { 'Content-Type': 'text/html; charset=utf-8', 'X-Content-Type-Options': 'nosniff', Vary: 'Accept-Language, Cookie' }
  if (method !== 'GET' && method !== 'HEAD') return { status: 405, headers: { ...base, Allow: 'GET, HEAD', 'Cache-Control': 'no-store' }, body: '' }
  const origin = webOrigin(headers, env)
  const lang = pickLang({ cookie: headers.cookie, acceptLanguage: headers['accept-language'] })
  const reader = createReader({ fetchImpl, env })
  const route = classify(path)
  let page = await build(route, { reader, origin })
  let cache = CACHE_CONTENT
  if (!page) { page = shellPage({ noindex: true }); cache = CACHE_SHELL }
  else if (page.status === 404) cache = CACHE_NOT_FOUND
  let template
  try { template = loadTemplate ? await loadTemplate() : null } catch { template = null }
  let body
  try { body = renderDocument({ template: template || FALLBACK_TEMPLATE, page: template ? page : { ...page, keepTemplateHead: false }, lang, origin }) }
  catch { body = renderDocument({ template: FALLBACK_TEMPLATE, page: { ...page, keepTemplateHead: false }, lang, origin }) }
  const out = { ...base, 'Cache-Control': cache }
  if (page.noindex) out['X-Robots-Tag'] = 'noindex'
  return { status: page.status, headers: out, body: method === 'HEAD' ? '' : body }
}
