/* =========================================================
   Post-card text lab — TEST ONLY (web-port brief §1.3, §7.8).

   Renders the REAL <PostCard> inside the real shell classes (.app > main >
   .main > .col-main > .feed-list) with the brief's text fixtures, so the
   overflow checks measure the shipped component and the shipped cascade, not
   a copy. Driven by tests/visual/post-card-overflow.mjs.

   Query: ?dir=ltr|rtl  &lang=en|ar|ckb|kmr  &root=16|24 (root font px)
          &shell=feed|center  &theme=light|dark  &stress=1  &only=<fixture id>

   Nothing here talks to a server: the three reads a card can make on its own
   (comments, the original of a repost, a view beacon) are answered locally.
   All names and text are invented (post-text-fixtures.mjs).

   The stylesheet list below MUST equal src/main.jsx's, in order — the cascade
   order is part of what is being tested. tests/postText.test.js fails if the
   two lists drift.
   ========================================================= */
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'

import '/src/styles/tokens.css'
import '/src/styles/styles.css'
import '/src/styles/styles-feed.css'
import '/src/styles/styles-content.css'
import '/src/styles/styles-user.css'
import '/src/styles/styles-richtext.css'
import '/src/styles/styles-responsive.css'
import '/src/styles/warm/theme.css'
import '/src/styles/warm/core.css'
import '/src/styles/warm/richtext.css'
import '/src/styles/warm/stories.css'
import '/src/styles/warm/qna.css'
import '/src/styles/warm/research.css'
import '/src/styles/warm/feed.css'
import '/src/styles/warm/feed-v2.css'
import '/src/styles/warm/reels.css'
import '/src/styles/warm/reels-viewer.css'
import '/src/styles/warm/user.css'
import '/src/styles/warm/settings.css'
import '/src/styles/search.css'
import '/src/styles/warm/social.css'
import '/src/styles/warm/chat.css'
import '/src/styles/warm/chat-extras.css'
import '/src/styles/warm/ika-messages-theme.css'
import '/src/styles/warm/chat-payloads.css'
import '/src/styles/warm/moderation.css'
import '/src/styles/warm/moderation-admin.css'
import '/src/styles/attachments.css'
import '/src/styles/warm/dark.css'
import '/src/styles/warm/responsive.css'
import '/src/styles/warm/prefs.css'
import '/src/styles/media-parity.css'
import '/src/styles/chat-v2.css'
import '/src/styles/media-layout.css'
import '/src/styles/qna-v2.css'
import '/src/styles/nsc.css'
import '/src/styles/script.css'
import '/src/styles/targets.css'
import '/src/styles/appsheet.css'
import '/src/styles/create.css'
import '/src/styles/story-player.css'
import '/src/styles/post-card.css'

import { PostCard } from '/src/components/PostCard.jsx'
import { api } from '/src/api/index.js'
import { TEXT_FIXTURES, STRESS, ARABIC, LONG_URL, LONG_WORD } from './post-text-fixtures.mjs'

const params = new URLSearchParams(location.search)
const DIR = params.get('dir') === 'rtl' ? 'rtl' : 'ltr'
const LANG = params.get('lang') || (DIR === 'rtl' ? 'ckb' : 'en')
const ROOT = Number(params.get('root')) || 16
const SHELL = params.get('shell') === 'center' ? 'center' : 'feed'
const STRESSED = params.get('stress') === '1'
const ONLY = params.get('only')

document.documentElement.dir = DIR
document.documentElement.lang = LANG
if (params.get('theme') === 'dark') document.documentElement.setAttribute('data-theme', 'dark')
/* "150 % text size" the way it reaches THIS app: lib/prefs.js sets --ui-font-scale on <html> (Settings → Appearance →
   text size / large text), and styles/warm/prefs.css multiplies the root font size by it. */
if (ROOT !== 16) document.documentElement.style.setProperty('--ui-font-scale', String(ROOT / 16))

/* ---- local answers for the card's own reads (no server in the lab) ---- */
const author = (over = {}) => ({
  id: 'u-lab', full: 'Rojin Karim', handle: 'rojin.reads', initials: 'RK', avc: '#002147', verified: true, role: 'MEMBER', profileImage: null, ...over,
})
const ORIGINAL = {
  id: 'p-original', author: 'u-orig', _author: author({ id: 'u-orig', full: STRESS.longName, handle: STRESS.longHandle, initials: 'AM' }),
  type: 'TEXT', time: '3 h', body: 'The original note. ' + LONG_URL + '\n' + ARABIC, media: [],
}
const COMMENTS = [
  { id: 'c1', author: 'u-c1', _author: author({ id: 'u-c1', full: STRESS.longName, initials: 'AM', verified: true }), body: 'See ' + LONG_URL, time: '2 h', likes: 3, liked: false },
  { id: 'c2', author: 'u-c2', _author: author({ id: 'u-c2', full: STRESS.longNameUnbroken, initials: 'FF', verified: false }), body: LONG_WORD, time: '1 h', likes: STRESS.bigCount, liked: true },
  { id: 'c3', author: 'u-c3', _author: author({ id: 'u-c3', full: STRESS.longNameRtl, initials: 'عر' }), body: ARABIC, time: '5 min', likes: 0, liked: false },
]
api.posts.get = async (id) => (id === 'p-original' ? ORIGINAL : { id, sharedPostId: 'p-original', status: 'PUBLISHED' })
api.posts.comments = async () => COMMENTS
api.posts.recordView = async () => ({})

const base = (id, body, over = {}) => ({
  id: 'p-' + id, author: 'u-lab', _author: author(), type: 'TEXT', visibility: 'PUBLIC', status: 'PUBLISHED',
  time: '2 h', body, location: null, media: [], likes: 12, comments: 3, shares: 1, views: 40, liked: false, saved: false, ...over,
})

/* The stress variant makes everything AROUND the body long too (brief §7.8: "also vary the header"). */
const stressOver = (i) => ({
  _author: author({
    full: [STRESS.longName, STRESS.longNameUnbroken, STRESS.longNameRtl][i % 3],
    handle: STRESS.longHandle,
  }),
  location: STRESS.longLocation,
  time: '23 Dec 2026, 11:59 pm',
  likes: STRESS.bigCount, comments: STRESS.bigCount, shares: STRESS.bigCount, views: STRESS.bigCount, liked: true, saved: true,
})

const cases = TEXT_FIXTURES
  .filter(f => !ONLY || f.id === ONLY)
  .map((f, i) => ({ id: f.id, post: base(f.id, f.body, STRESSED ? stressOver(i) : {}) }))

/* The v2 feed's extras around a post: who-reacted line, the social-context bar, a featured friend comment. */
const person = (id, name) => ({ id, name, avatar: null })
const STORY = (placement) => ({
  social: {
    placement, actors: [person('u-s1', STRESS.longName), person('u-s2', STRESS.longNameRtl)],
    headline: { key: 'social.liked.many', params: { a: STRESS.longName, b: STRESS.longNameRtl, count: STRESS.bigCount } },
  },
  reactionTypes: ['LIKE', 'LOVE', 'INSIGHT'], namedLikers: [STRESS.longNameUnbroken],
  featured: [
    { id: 'f1', author: person('u-f1', STRESS.longNameUnbroken), text: 'See ' + LONG_URL, dir: 'auto', time: '2 h', social: true },
    { id: 'f2', author: person('u-f2', STRESS.longNameRtl), text: ARABIC, dir: 'rtl', time: '1 h', social: false },
  ],
})

/* Composite cards on top of the text matrix: a repost that carries a long original, an open comment thread, the feed-v2
   extras in both placements, and a "Suggested for you" card (it adds a Follow button to the author row). */
const extras = ONLY ? [] : [
  { id: 'repost_embed', post: base('repost', 'Worth reading twice.', { type: 'REPOST', sharedPostId: 'p-original', ...(STRESSED ? stressOver(0) : {}) }) },
  { id: 'comments_open', post: base('comments', 'Open thread below.', STRESSED ? stressOver(1) : {}), openComments: true },
  { id: 'story_header', post: base('story-h', LONG_WORD, { likes: STRESS.bigCount, _story: STORY('HEADER'), ...(STRESSED ? stressOver(2) : {}) }) },
  { id: 'story_footer', post: base('story-f', 'Friends are reading this.', { likes: 3, _story: STORY('FOOTER'), ...(STRESSED ? stressOver(0) : {}) }) },
  { id: 'explore_follow', post: base('explore', 'A note from someone new.', { source: 'EXPLORE', ...stressOver(1) }) },
]

function Lab() {
  const all = [...cases, ...extras]
  return (
    <div className="app">
      <header className="topbar" aria-hidden="true"/>
      <aside className="sidebar" aria-hidden="true"/>
      <main style={{ minWidth: 0 }}>
        <div className={'main' + (SHELL === 'center' ? ' center' : '')}>
          <div className="col-main">
            <div className="feed-list">
              {all.map((c, i) => (
                <section key={c.id} data-case={c.id} data-open-comments={c.openComments ? '1' : undefined}>
                  <PostCard post={c.post} index={i} observeView={false} onLike={() => {}} onSave={() => {}} onOpenComments={() => {}}/>
                </section>
              ))}
            </div>
          </div>
          {SHELL === 'feed' && <div className="col-side" aria-hidden="true"/>}
        </div>
      </main>
    </div>
  )
}

window.__lab = { ready: false, cases: [...cases, ...extras].map(c => c.id), dir: DIR, lang: LANG, root: ROOT, shell: SHELL, stressed: STRESSED }

createRoot(document.getElementById('lab-root')).render(<MemoryRouter><Lab/></MemoryRouter>)

/* Ready = fonts settled and two frames painted, so a measurement never races a font swap. */
const settle = async () => {
  try { await document.fonts.ready } catch { /* older engines */ }
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
  window.__lab.ready = true
}
settle()
