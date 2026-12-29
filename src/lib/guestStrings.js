/* Guest-mode copy (brief docs/guest/BRIEF.md 4.3, 4.4, 4.5). English only for now (owner, 2026-12-26): no ar / ckb / kmr drafts.
   Same pattern as signupStrings.js: a key that does not exist answers '' and never the raw key, so a missing sentence can never
   show up on screen as `gate.like`. tests/guestStrings.test.js proves that every gate text the rules file can ask for exists,
   and that no sentence contains an id, a number placeholder that is never filled, or a raw key.

   The text of an action's gate is addressed by the `copy` key of GATED_ACTIONS (src/lib/guest/guest.js): `gate.like`, `gate.follow` … */
import React from 'react'
import { uiLang, UI_LANG_EVENT } from './uiLang.js'

export const GUEST_STRINGS = {
  en: {
    /* the gate sheet (brief 4.3 draft texts) */
    'gate.title.sub': 'Join Nibras to like, follow, comment and message',
    'gate.like': 'Sign up to like this',
    'gate.follow': 'Sign up to follow',
    'gate.save': 'Sign up to save this',
    'gate.comment': 'Sign up to join the conversation',
    'gate.share': 'Sign up to send this to a friend',
    'gate.message': 'Sign up to send a message',
    'gate.buy': 'Sign up to buy',
    'gate.story': 'Sign up to watch stories',
    'gate.create': 'Sign up to share your own',
    'gate.report': 'Sign up to report this',
    'gate.generic': 'Sign up to continue',
    'gate.nudge': 'Like what you see? Create an account to get reels picked for you',
    'gate.reportAlt': 'Report without an account',
    'gate.cta.signup': 'Create account',
    'gate.cta.login': 'Log in',
    'gate.cta.later': 'Not now',
    'gate.dialogLabel': 'Create an account or log in',

    /* an account-only address opened by a visitor (a small page, never a redirect) */
    'gatePage.title': 'This part of Nibras is for members',
    'gatePage.body': 'Create an account or log in to open it. You can keep watching reels without one.',
    'gatePage.watch': 'Watch reels',

    /* hidden, missing, private, removed: one screen for every reason */
    'unavailable.title': "This content isn't available",
    'unavailable.body': 'It may have been removed, or it is not shared with everyone.',
    'unavailable.watch': 'Watch reels',

    /* signed-out shell */
    'nav.login': 'Log in',
    'nav.signup': 'Create account',
    'nav.settings': 'Language and theme',
    'nav.chats': 'Chats',
    'nav.me': 'Me',
    'nav.reels': 'Reels',
    'nav.home': 'Home',
    'nav.explore': 'Explore',
    'nav.create': 'Create',
    'nav.guestTabs': 'Main navigation',

    /* guest settings sheet (GUEST_SETTINGS: language and theme only) */
    'settings.title': 'Language and theme',
    'settings.language': 'Language',
    'settings.theme': 'Theme',
    'settings.themeLight': 'Light',
    'settings.themeDark': 'Dark',
    'settings.themeSystem': 'Match my device',
    'settings.done': 'Done',

    /* composers and read-only comments */
    'composer.join': 'Sign up to join the conversation',
    'composer.joinCta': 'Create account',
    'comments.readOnly': 'Comments are read only until you sign up.',
    'comments.none': 'No comments yet.',
    'comments.loadError': 'Could not load the comments.',

    /* Home and Explore for a visitor */
    'home.popular': 'Popular posts',
    'home.empty': 'Nothing to show yet.',
    'explore.title': 'Explore',
    'explore.searchPlaceholder': 'Search people',
    'explore.searchLabel': 'Search people',
    'explore.people': 'Popular people',
    'explore.tags': 'Trending tags',
    'explore.noPeople': 'No people to show yet.',
    'explore.noTags': 'No tags to show yet.',
    'search.title': 'Search',
    'search.people': 'People',
    'search.tags': 'Tags',
    'search.hint': 'Type at least 2 characters.',
    'search.none': 'No results.',
    'tag.title': 'Tag',
    'tag.empty': 'No public posts with this tag yet.',
    'tag.follow': 'Follow',
    'profile.postsTab': 'Posts',
    'profile.follow': 'Follow',
    'profile.message': 'Message',
    'profile.more': 'More options',
    'profile.report': 'Report',
    'profile.block': 'Block',
    'profile.mute': 'Mute',
    'profile.back': 'Back',
    'profile.empty': 'No public posts yet.',
    'profile.followers': 'followers',
    'profile.following': 'following',
    'profile.posts': 'posts',
    'more.loadMore': 'Show more',

    /* reels on the web */
    'reels.play': 'Play',
    'reels.moreReels': 'More reels',
    'reels.endOfList': 'You are all caught up. Create an account to get reels picked for you.',
    'reels.noReels': 'No reels yet.',
    'reels.keys': 'Up and Down for the next and previous reel, Space to play or pause, M to mute',

    /* connection and limits (brief 4.1, E19, E27) */
    'share.title': 'Share',
    'share.copy': 'Copy link',
    'share.copied': 'Link copied',
    'share.via': 'Share via...',
    'share.toFriend': 'Send to a friend in Nibras',
    'net.offline': 'No connection',
    'net.offlineBody': 'Check your connection and try again.',
    'net.retry': 'Retry',
    'net.wait': 'Please wait {n} seconds',
    'net.waitOne': 'Please wait 1 second',
    'net.failed': 'Something went wrong. Please try again.',

    /* the small app banner (never a full-page interstitial) */
    'banner.text': 'Nibras is better in the app',
    'banner.open': 'Open the app',
    'banner.dismiss': 'Dismiss',
    'reel.play': 'Play video',

    /* after sign-up or log-in (brief 4.6) */
    'replay.liked': 'Liked',
    'replay.commentLiked': 'Liked the comment',
    'replay.followed': 'Following',
    'replay.saved': 'Saved',
    'replay.undo': 'Undo',
    'replay.failed': 'We could not finish that. You can try again.',
    'interests.useWatched': 'Use what I watched',
    'interests.watchedHint': 'We picked up to 8 topics from the reels you watched on this device. Nothing was sent before you tap this.',

    /* info pages */
    'info.back': 'Back to reels',
    'info.loading': 'Loading…',
    'info.loadError': 'This page could not be loaded.',
    'info.about.title': 'About Nibras',
    'info.about.body': 'Nibras is a scholarly community built on trust and isnad. People share posts and reels, publish research with its own Nibras code, ask and answer questions, and learn from each other. You can look around without an account. An account lets you like, follow, comment and message.',
    'info.terms.title': 'Terms of use',
    'info.privacy.title': 'Privacy policy',
    'info.help.title': 'Help',
    'info.help.intro': 'You can watch reels, read posts and open profiles without an account. To like, follow, save, comment, send a message or share something of your own, create an account or log in.',
    'info.help.reportTitle': 'Report something',
    'info.help.reportBody': 'To report a post, a reel, a comment or a profile, log in and use the Report option on it. No account? Use the public report form.',
    'info.help.reportCta': 'Report content',
    'info.report.title': 'Report content',
    'info.report.intro': 'Tell our moderators about a post, a reel, a comment or a profile that breaks the community guidelines. You do not need an account.',
    'info.report.kind': 'What are you reporting?',
    'info.report.target': 'Link or ID',
    'info.report.targetHelp': 'Paste the link to it, or its ID. For a profile, a username works too.',
    'info.report.detected': 'We read this as: {kind}',
    'info.report.reason': 'Reason',
    'info.report.details': 'Details (optional)',
    'info.report.detailsPlaceholder': 'Add anything the moderators should know',
    'info.report.email': 'Your e-mail (optional)',
    'info.report.emailHelp': 'Only used to follow up on this report. We do not add it to any list.',
    'info.report.privacy': 'We keep what you send here only to review it. Nothing is saved in your browser, and your name is never shown to the person you report.',
    'info.report.submit': 'Send report',
    'info.report.sending': 'Sending…',
    'info.report.thanks': 'Thanks — our moderators will review it',
    'info.report.thanksBody': 'If you gave an e-mail, we may write to you about this report.',
    'info.report.another': 'Report something else',
    'info.report.err.targetRequired': 'Add the link or ID of what you are reporting.',
    'info.report.err.targetInvalid': 'We could not read that. Paste a Nibras link, or an ID with letters, numbers, dashes and underscores only.',
    'info.report.err.reason': 'Choose a reason.',
    'info.report.err.details': 'Details can be at most 1000 characters.',
    'info.report.err.email': 'That e-mail address does not look right.',
    'info.report.err.invalid': 'Something in the form could not be accepted. Check it and try again.',
    'info.report.err.offline': 'No connection. Check your connection and try again.',
    'info.report.err.generic': 'The report could not be sent. Please try again in a moment.',
    'info.report.waitMinutes': 'Please wait about {n} minutes',
    'info.report.kind.post': 'Post',
    'info.report.kind.reel': 'Reel',
    'info.report.kind.profile': 'Profile',
    'info.report.kind.comment': 'Comment',
    'info.help.links': 'Read more',
    'info.help.terms': 'Terms of use',
    'info.help.privacy': 'Privacy policy',
    'info.help.guidelines': 'Community guidelines',
    'info.guidelines.title': 'Community guidelines',
  },
}

/* Every `gate.*` key a gated action can ask for, in the order of the brief. The test walks GATED_ACTIONS and checks each is here. */
export const GATE_KEYS = ['gate.like', 'gate.follow', 'gate.save', 'gate.comment', 'gate.share', 'gate.message', 'gate.buy', 'gate.story', 'gate.create', 'gate.report', 'gate.generic']

export const guestKeysOf = () => Object.keys(GUEST_STRINGS.en)

export function guestText(key, vars, lang = 'en') {
  let s = GUEST_STRINGS[lang]?.[key] ?? GUEST_STRINGS.en[key]
  if (typeof s !== 'string') return ''
  if (vars) for (const k of Object.keys(vars)) s = s.replaceAll(`{${k}}`, String(vars[k]))
  return s
}

/** "Please wait N seconds" for a Retry-After of `seconds` (1 is singular). */
export function waitMessage(seconds, lang = 'en') {
  const n = Math.max(1, Math.ceil(Number(seconds) || 1))
  return n === 1 ? guestText('net.waitOne', undefined, lang) : guestText('net.wait', { n }, lang)
}

export function useGuestText() {
  const [lang, setLang] = React.useState(uiLang)
  React.useEffect(() => {
    const h = () => setLang(uiLang())
    window.addEventListener(UI_LANG_EVENT, h)
    return () => window.removeEventListener(UI_LANG_EVENT, h)
  }, [])
  return { t: React.useCallback((k, v) => guestText(k, v, lang), [lang]), lang }
}
