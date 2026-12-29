/* =========================================================
   postStrings — the words on a post card, in the reader's language.

   These are NOT a second copy of the translations: every entry is a key of the reels viewer's sheet
   (lib/reelStrings.js), which already carries the same idea in en · ar · ckb · kmr — "See more", "Comments, 3
   comments", "Share" … One sentence per idea, so the post card and the reels viewer cannot drift apart. The
   Arabic, Sorani and Kurmanji lines there are DRAFTS that still need a native proofreader (NEEDS_NATIVE_REVIEW).

   `n` picks the plural form (CLDR; Arabic has six) and fills `{n}` with the exact number; with n = 0 the sheet
   answers with the bare word ("Share"), which is what a visible button label needs.
   ========================================================= */
import React from 'react'
import { countA11y } from './reelFormat.js'
import { createText } from './createStrings.js'
import { uiLang, UI_LANG_EVENT } from './uiLang.js'

export const POST_TEXT_KEYS = {
  more: 'seeMore',
  less: 'seeLess',
  like: 'likeA11y',
  unlike: 'unlikeA11y',
  comments: 'commentA11y',
  share: 'shareA11y',
  save: 'saveA11y',
  unsave: 'unsaveA11y',
  repost: 'repost',
  options: 'more',
  views: 'views',
}

/* Who can see a post — the composer's own audience words (lib/createStrings.js), so the card names an audience
   exactly as the screen that set it did. */
export const POST_AUDIENCE_KEYS = { PUBLIC: 'audPublic', FOLLOWERS: 'audFollowers', ONLY_ME: 'audOnlyMe' }

/** `key` in `lang`; falls back to English, never to the raw key. The number is spoken exactly ("Like, 12,400 likes"). */
export function postText(key, lang = 'en', n = 0) {
  const k = POST_TEXT_KEYS[key]
  return k ? countA11y(k, n, { lang }) : ''
}

/** The audience of a post in words. Anything that is not public or followers is shown as "Only me" — the same
 *  fallback the card's icon uses (a lock). */
export function postAudience(visibility, lang = 'en') {
  return createText(POST_AUDIENCE_KEYS[visibility] || POST_AUDIENCE_KEYS.ONLY_ME, lang)
}

/** `t(key, n?)` bound to the reader's UI language; re-renders when they change it (here or in another tab). */
export function usePostText() {
  const [lang, setLang] = React.useState(uiLang)
  React.useEffect(() => {
    const on = () => setLang(uiLang())
    window.addEventListener(UI_LANG_EVENT, on)
    window.addEventListener('storage', on)
    return () => { window.removeEventListener(UI_LANG_EVENT, on); window.removeEventListener('storage', on) }
  }, [])
  return React.useMemo(() => Object.assign(
    (key, n) => postText(key, lang, n),
    { audience: (visibility) => postAudience(visibility, lang), lang },
  ), [lang])
}
