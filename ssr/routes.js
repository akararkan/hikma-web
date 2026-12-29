/* What kind of page is this address? One table: the web's route rules (src/lib/guest/returnPath.js, which is the rules' parseRoute with
   the web's own addresses added), so the server and the app cannot disagree about which addresses are public.

   → { type, ...params }
     reel      /reels/:id
     post      /p/:uuid · /posts/:id
     link      /p/:token (a copied share link: no public data, shell only)
     profile   /u/:username
     tag       /tags/:tag · /tag/:tag
     info      /about /terms /privacy /help /help/report
     reels     /reels (the first page)
     gate      an account-only address a visitor may open: 200, noindex, no redirect
     missing   a public address with a bad or unusable id, an address for something that does not exist here (/shop, /store), or a
               UUID profile: the one "not available" answer
     shell     anything else: the plain app shell (noindex), nothing is invented about it */
import { parseWebRoute } from '../src/lib/guest/returnPath.js'
import { UUID_RE } from '../src/lib/guest/paths.js'

const HEADS = new Set(['reels', 'p', 'posts', 'u', 'tags', 'tag', 'shop', 'store'])

export function classify(rawPath) {
  const raw = typeof rawPath === 'string' ? rawPath : ''
  const bare = raw.split('#')[0].split('?')[0].replace(/\/+$/, '') || '/'
  const r = parseWebRoute(bare)
  if (!r) {
    const head = bare.split('/')[1]
    return HEADS.has(head) ? { type: 'missing' } : { type: 'shell' }
  }
  const seg = r.path.split('/').filter(Boolean).map(s => decodeURIComponent(s))
  switch (r.screen) {
    case 'reels': return { type: 'reels' }
    case 'reel': return { type: 'reel', id: seg[1] }
    case 'post': return seg[0] === 'p' && !UUID_RE.test(seg[1]) ? { type: 'link' } : { type: 'post', id: seg[1] }
    case 'profile': return seg[1] && UUID_RE.test(seg[1]) ? { type: 'missing' } : { type: 'profile', username: seg[1] }
    case 'tag': return { type: 'tag', tag: seg[1] }
    case 'info': return { type: 'info', page: seg.join('/') }
    case 'products': case 'product': case 'store': return { type: 'missing' }
    case 'home': case 'explore': case 'search': case 'policy': case 'unavailable': return { type: 'shell' }
    default: return r.open ? { type: 'shell' } : { type: 'gate' }
  }
}
