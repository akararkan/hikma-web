/* =========================================================
   One function per kind of page: public data in → a "page" out. Nothing here touches the network or the template; ssr/document.js turns
   a page into HTML. Every piece of data reaches markup through esc() (ssr/escape.js); JSON goes through safeJson().

   page = { status, noindex, title, description, canonicalPath, image, ogType, jsonLd: [..], body: '<main>..</main>', seed: {paths, responses} | null }

   Same content for crawlers and people (BRIEF 5.7): the block below is the text a visitor sees once the app has started. It is plain
   semantic HTML — headings, links, paragraphs, a video or picture — with no script, and the app replaces it when it starts.
   ========================================================= */
import { esc, cleanText } from './escape.js'
import { mediaOf, isoDuration, isoDate, isHls } from './media.js'
import { absUrl } from './origin.js'
import { postDto, commentDto, profileDto, pageDto, indexableOf, tagHeadDto } from './dto.js'
import { GUEST_STRINGS } from '../src/lib/guestStrings.js'

const T = GUEST_STRINGS.en
export const SITE = 'Nibras'
const enc = encodeURIComponent

const para = (text) => String(text || '').split(/\r?\n+/).map(s => s.trim()).filter(Boolean).map(s => `<p dir="auto">${esc(s)}</p>`).join('')
const joinRow = `<p><a href="/signup">${esc(T['gate.cta.signup'])}</a> · <a href="/login">${esc(T['gate.cta.login'])}</a> · <a href="/reels">${esc(T['unavailable.watch'])}</a></p>`
const reportLink = `<p><a href="/help/report">${esc(T['info.help.reportCta'])}</a></p>`
const hrefOfPost = (p) => (p.kind === 'reel' ? `/reels/${enc(p.id)}` : `/p/${enc(p.id)}`)
const nameOf = (a) => cleanText(a?.displayName || a?.username || 'Nibras member', 80)

export function notAvailablePage() {
  return {
    status: 404, noindex: true, title: `${T['unavailable.title']} | ${SITE}`, description: T['unavailable.body'], canonicalPath: null, image: null, ogType: 'website', jsonLd: [], seed: null,
    body: `<main data-ssr="unavailable"><h1>${esc(T['unavailable.title'])}</h1><p>${esc(T['unavailable.body'])}</p><p><a href="/reels">${esc(T['unavailable.watch'])}</a></p></main>`,
  }
}

export function gatePage() {
  return {
    status: 200, noindex: true, title: `${T['gatePage.title']} | ${SITE}`, description: T['gatePage.body'], canonicalPath: null, image: null, ogType: 'website', jsonLd: [], seed: null,
    body: `<main data-ssr="gate"><h1>${esc(T['gatePage.title'])}</h1><p>${esc(T['gatePage.body'])}</p>${joinRow}</main>`,
  }
}

/** The plain app shell: no data, noindex. Used for an address the renderer does not know and when the public API could not be read. */
export function shellPage({ noindex = true } = {}) {
  return { status: 200, noindex, title: SITE, description: null, canonicalPath: null, image: null, ogType: 'website', jsonLd: [], seed: null, body: '', keepTemplateHead: true }
}

export function reelsPage() {
  return {
    status: 200, noindex: false, title: `Reels | ${SITE}`, description: 'Watch reels from the Nibras community. No account needed.', canonicalPath: '/reels', image: null, ogType: 'website', jsonLd: [], seed: null,
    body: `<main data-ssr="reels"><h1>Reels</h1><p>Watch reels from the Nibras community. No account needed.</p>${joinRow}</main>`,
  }
}

/* ---------- a reel or a post ---------- */
export function postPage(res, ctx) {
  const post = postDto(res?.post)
  if (!post) return notAvailablePage()
  const { origin } = ctx
  const indexable = indexableOf(res.post)
  const comments = pageDto(res.comments, commentDto)
  const m = mediaOf(post, origin)
  const name = nameOf(post.author)
  const handle = post.author?.username ? `@${post.author.username}` : ''
  const isReel = post.kind === 'reel'
  const noun = isReel ? 'Reel' : (m.video ? 'Video' : 'Post')
  const snippet = cleanText(post.caption, 70)
  const headline = snippet || `${noun} by ${name}`
  const title = `${snippet ? `${snippet} - ${name}` : `${noun} by ${name}`} | ${SITE}`
  const description = cleanText(post.caption, 160) || `${m.video ? 'Watch' : 'Read'} this ${noun.toLowerCase()} by ${name} on ${SITE}.`
  const canonicalPath = isReel ? `/reels/${enc(post.id)}` : `/p/${enc(post.id)}`
  const published = isoDate(post.publishedAt)
  const authorUrl = post.author?.username && origin ? `${origin}/u/${enc(post.author.username)}` : null
  const author = { '@type': 'Person', name, ...(authorUrl ? { url: authorUrl } : {}) }
  const canonical = origin ? origin + canonicalPath : null

  const jsonLd = []
  if (indexable) {
    if (m.videoUrl) {
      const ld = { '@context': 'https://schema.org', '@type': 'VideoObject', name: cleanText(headline, 110), description,
        thumbnailUrl: [m.poster || absUrl('/ika-logo.png', origin)].filter(Boolean), contentUrl: m.videoUrl, author }
      if (published) ld.uploadDate = published
      const d = isoDuration(m.durationMs); if (d) ld.duration = d
      if (canonical) ld.url = canonical
      if (post.language) ld.inLanguage = post.language
      jsonLd.push(ld)
    } else {
      const ld = { '@context': 'https://schema.org', '@type': 'SocialMediaPosting', headline: cleanText(headline, 110), articleBody: cleanText(post.caption, 500) || undefined, author }
      if (published) ld.datePublished = published
      if (m.poster) ld.image = m.poster
      if (canonical) ld.url = canonical
      jsonLd.push(ld)
    }
  }

  const mediaHtml = m.video
    ? (m.videoUrl && !isHls(m.videoUrl)
        ? `<video controls preload="none" playsinline${m.poster ? ` poster="${esc(m.poster)}"` : ''} src="${esc(m.videoUrl)}"></video>`
        : `${m.poster ? `<img src="${esc(m.poster)}" alt="${esc(snippet || headline)}">` : ''}${m.videoUrl ? `<p><a href="${esc(m.videoUrl)}">Watch the video</a></p>` : ''}`)
    : m.images.map(i => { const u = absUrl(i.url, origin); return u ? `<img src="${esc(u)}" alt="${esc(snippet || headline)}"${i.width ? ` width="${esc(i.width)}"` : ''}${i.height ? ` height="${esc(i.height)}"` : ''}>` : '' }).join('')
  const tagsHtml = post.tags.length ? `<ul>${post.tags.map(t => `<li><a href="/tags/${enc(t.tag.replace(/^[#＃﹟]+/, ''))}" dir="auto">#${esc(t.displayName.replace(/^[#＃﹟]+/, ''))}</a></li>`).join('')}</ul>` : ''
  const commentsHtml = comments.items.length
    ? `<section aria-labelledby="ssr-comments"><h2 id="ssr-comments">Comments</h2><ul>${comments.items.map(c => `<li><strong dir="auto">${esc(nameOf(c.author))}</strong> <span dir="auto">${esc(c.body)}</span></li>`).join('')}</ul></section>`
    : ''
  const body = `<main data-ssr="${isReel ? 'reel' : 'post'}"><article>`
    + `<header><a href="${post.author?.username ? `/u/${esc(enc(post.author.username))}` : '/reels'}"><span dir="auto">${esc(name)}</span></a>${handle ? ` <span dir="ltr">${esc(handle)}</span>` : ''}${published ? ` <time datetime="${esc(published)}">${esc(published.slice(0, 10))}</time>` : ''}</header>`
    + `<h1 dir="auto">${esc(headline)}</h1>${mediaHtml}${para(post.caption)}`
    + `<p>${esc(post.likeCount)} ${post.likeCount === 1 ? 'like' : 'likes'} · ${esc(post.commentCount)} ${post.commentCount === 1 ? 'comment' : 'comments'}</p>${tagsHtml}${commentsHtml}</article>${joinRow}</main>`

  const responses = { [`/posts/${enc(post.id)}`]: post }
  if (res.comments) responses[`/posts/${enc(post.id)}/comments`] = comments
  const paths = [`/reels/${post.id}`, `/p/${post.id}`, `/posts/${post.id}`]
  return { status: 200, noindex: !indexable, title, description, canonicalPath, image: m.poster, ogType: m.video ? 'video.other' : 'article', jsonLd, body, seed: { paths, responses }, video: m.videoUrl ? { url: m.videoUrl } : null }
}

/* ---------- a profile ---------- */
export function profilePage(res, ctx) {
  const u = profileDto(res?.user)
  if (!u) return notAvailablePage()
  const { origin } = ctx
  const indexable = indexableOf(res.user)
  const posts = pageDto(res.posts, postDto)
  const name = nameOf(u)
  const title = `${name} (@${u.username}) | ${SITE}`
  const description = cleanText(u.bio, 160) || `${name} on ${SITE}. ${u.followersCount} followers, ${u.postsCount} posts.`
  const canonicalPath = `/u/${enc(u.username)}`
  const canonical = origin ? origin + canonicalPath : null
  const avatar = absUrl(u.avatarUrl, origin)
  const jsonLd = indexable ? [{
    '@context': 'https://schema.org', '@type': 'ProfilePage',
    mainEntity: { '@type': 'Person', name, alternateName: `@${u.username}`, ...(u.bio ? { description: cleanText(u.bio, 300) } : {}), ...(avatar ? { image: avatar } : {}), ...(canonical ? { url: canonical } : {}) },
  }] : []
  const grid = posts.items.length
    ? `<ul>${posts.items.map(p => `<li><a href="${esc(hrefOfPost(p))}" dir="auto">${esc(cleanText(p.caption, 80) || (p.kind === 'reel' ? 'Reel' : 'Post'))}</a></li>`).join('')}</ul>`
    : ''
  const body = `<main data-ssr="profile"><article><header>${avatar ? `<img src="${esc(avatar)}" alt="" width="96" height="96">` : ''}<h1 dir="auto">${esc(name)}</h1><p dir="ltr">@${esc(u.username)}</p></header>`
    + `${para(u.bio)}<p>${esc(u.postsCount)} posts · ${esc(u.followersCount)} followers · ${esc(u.followingCount)} following</p>${grid}</article>${joinRow}</main>`
  const responses = { [`/users/${enc(u.username)}`]: u }
  if (res.posts) responses[`/users/${enc(u.username)}/posts`] = posts
  return { status: 200, noindex: !indexable, title, description, canonicalPath, image: avatar, ogType: 'profile', jsonLd, body, seed: { paths: [`/u/${u.username}`], responses } }
}

/* ---------- a tag ---------- */
export function tagPage(res, tag) {
  const posts = pageDto(res?.tag, postDto)
  const urlKey = String(tag || '').replace(/^[#＃﹟]+/, '')
  const head = tagHeadDto(res?.tag, urlKey)
  const key = head.tag.replace(/^[#＃﹟]+/, '') || urlKey
  const label = cleanText(head.displayName, 60).replace(/^[#＃﹟]+/, '') || key
  const canonicalPath = `/tags/${enc(key)}`
  const list = posts.items.length
    ? `<ul>${posts.items.map(p => `<li><a href="${esc(hrefOfPost(p))}" dir="auto">${esc(cleanText(p.caption, 80) || (p.kind === 'reel' ? 'Reel' : 'Post'))}</a></li>`).join('')}</ul>`
    : `<p>${esc(T['tag.empty'] || '')}</p>`
  const count = head.postCount ? `<p>${esc(head.postCount)} ${head.postCount === 1 ? 'post' : 'posts'}</p>` : ''
  return {
    status: 200, noindex: posts.items.length === 0, title: `#${label} | ${SITE}`, description: `Posts and reels tagged #${label} on ${SITE}.`, canonicalPath, image: null, ogType: 'website', jsonLd: [],
    body: `<main data-ssr="tag"><h1 dir="auto">#${esc(label)}</h1>${count}${list}${joinRow}</main>`,
    seed: { paths: [`/tags/${urlKey}`, `/tag/${urlKey}`], responses: { [`/tags/${enc(urlKey)}`]: { ...head, ...posts } } },
  }
}

/* ---------- /about /terms /privacy /help ---------- */
export function infoPage(page, policy) {
  const canonicalPath = `/${page}`
  if (page === 'help/report') {
    return { status: 200, noindex: false, title: `${T['info.report.title']} | ${SITE}`, description: cleanText(T['info.report.intro'], 160), canonicalPath, image: null, ogType: 'website', jsonLd: [], seed: null,
      body: `<main data-ssr="info"><article><h1>${esc(T['info.report.title'])}</h1>${para(T['info.report.intro'])}${para(T['info.report.privacy'])}<p><a href="/help">${esc(T['info.help.title'])}</a></p></article>${joinRow}</main>` }
  }
  if (page === 'about') {
    return { status: 200, noindex: false, title: `${T['info.about.title']} | ${SITE}`, description: cleanText(T['info.about.body'], 160), canonicalPath, image: null, ogType: 'website', jsonLd: [], seed: null,
      body: `<main data-ssr="info"><article><h1>${esc(T['info.about.title'])}</h1>${para(T['info.about.body'])}</article>${reportLink}${joinRow}</main>` }
  }
  if (page === 'help') {
    return { status: 200, noindex: false, title: `${T['info.help.title']} | ${SITE}`, description: cleanText(T['info.help.intro'], 160), canonicalPath, image: null, ogType: 'website', jsonLd: [], seed: null,
      body: `<main data-ssr="info"><article><h1>${esc(T['info.help.title'])}</h1>${para(T['info.help.intro'])}<h2>${esc(T['info.help.reportTitle'])}</h2>${para(T['info.help.reportBody'])}<p><a href="/help/report">${esc(T['info.help.reportCta'])}</a></p><ul><li><a href="/terms">${esc(T['info.help.terms'])}</a></li><li><a href="/privacy">${esc(T['info.help.privacy'])}</a></li><li><a href="/policies/guidelines">${esc(T['info.help.guidelines'])}</a></li></ul></article>${joinRow}</main>` }
  }
  const heading = T[`info.${page}.title`] || SITE
  const doc = policy && typeof policy === 'object' ? policy : null
  const title = cleanText(doc?.title, 100) || heading
  const text = typeof doc?.body === 'string' ? doc.body.slice(0, 60000) : ''
  return { status: 200, noindex: false, title: `${title} | ${SITE}`, description: cleanText(text.replace(/[#*_`>[\]()-]+/g, ' '), 160) || heading, canonicalPath, image: null, ogType: 'website', jsonLd: [], seed: null,
    body: `<main data-ssr="info"><article><h1>${esc(title)}</h1>${para(text)}</article>${reportLink}${joinRow}</main>` }
}
