/* Text-moderation copy (nibras-backend docs/moderation/DESIGN.md §9, BRIEF 4.9). English only for now (owner, 2026-12-26): no ar / ckb / kmr
   drafts. Same pattern as guestStrings.js: a key that does not exist answers '' and never the raw key, so a missing sentence can never
   show up on screen as `mod.nudgeTitle`. tests/textmodStrings.test.js proves that the 24 keys of the contract all exist, that none is
   empty, and that no sentence names a reason, a word or a score.

   RULES the copy keeps: calm and short; never "toxic", "hate", "offensive word"; never says why; never quotes a word.
   The `mod.*` keys are the server's `messageKey` values. The `ui.*` keys are this app's own labels around them. */
import React from 'react'
import { uiLang, UI_LANG_EVENT } from './uiLang.js'

/** The 24 keys of DESIGN §9, in the contract's order. */
export const MOD_KEYS = [
  'mod.nudgeTitle', 'mod.nudgeBody', 'mod.edit', 'mod.postAnyway', 'mod.nudgeSent', 'mod.limited', 'mod.limitedReader', 'mod.show',
  'mod.hold', 'mod.underReview', 'mod.block', 'mod.blockName', 'mod.appeal', 'mod.appealNote', 'mod.appealSent', 'mod.appealOverturned',
  'mod.appealUpheld', 'mod.supportTitle', 'mod.supportBody', 'mod.supportCta', 'mod.supportLater', 'mod.report', 'mod.reportThanks', 'mod.checking',
]

export const TEXTMOD_STRINGS = {
  en: {
    'mod.nudgeTitle': 'This may hurt someone',
    'mod.nudgeBody': 'Do you want to change it?',
    'mod.edit': 'Edit',
    'mod.postAnyway': 'Post anyway',
    'mod.nudgeSent': 'That may have sounded hurtful.',
    'mod.limited': 'Hidden behind a warning for others',
    'mod.limitedReader': 'This may be hurtful.',
    'mod.show': 'Show',
    'mod.hold': 'We are checking this. It will appear if it follows our rules.',
    'mod.underReview': 'Under review',
    'mod.block': "This text can't be posted. You can change it and try again.",
    'mod.blockName': 'This name can\'t be used. Please choose another.',
    'mod.appeal': 'Ask for a review',
    'mod.appealNote': 'Add a note (optional)',
    'mod.appealSent': 'Thank you. A person will take another look.',
    'mod.appealOverturned': 'We looked again and restored it.',
    'mod.appealUpheld': 'We looked again and our decision stays.',
    'mod.supportTitle': 'It sounds like things may be hard right now',
    'mod.supportBody': 'You are not alone. Talking to someone can help.',
    'mod.supportCta': 'See support options',
    'mod.supportLater': 'Not now',
    'mod.report': 'Report',
    'mod.reportThanks': 'Thank you. We will take a look.',
    'mod.checking': 'Checking…',

    /* the app's own words around them */
    'ui.nudgeLabel': 'Before you post',
    'ui.hide': 'Hide',
    'ui.limitedHidden': 'Hidden text',
    'ui.limitedMessage': 'Message hidden. This may be hurtful.',
    'ui.limitedPreview': 'Message',
    'ui.holdNote': 'Only you can see this until it is checked.',
    'ui.appealTitle': 'Ask for a review',
    'ui.appealIntro': 'A person will take another look. You can add a note.',
    'ui.appealCounter': '{n} of 500',
    'ui.appealSend': 'Send',
    'ui.appealCancel': 'Cancel',
    'ui.appealSending': 'Sending…',
    'ui.appealClose': 'Close',
    'ui.appealAlready': 'You already asked for a review of this.',
    'ui.appealGone': "We can't find this decision any more.",
    'ui.appealFailed': 'Could not send. Please try again.',
    'ui.appealOpen': 'Waiting for a review',
    'ui.appealUpheldShort': 'Decision stays',
    'ui.appealOverturnedShort': 'Restored',
    'ui.decisionsTitle': 'My decisions',
    'ui.decisionsIntro': 'The last 30 days. We never show the text again here.',
    'ui.decisionsEmpty': 'Nothing here. No decisions in the last 30 days.',
    'ui.decisionsMore': 'Show more',
    'ui.decisionsFailed': 'Could not load your decisions.',
    'ui.decisionsRetry': 'Try again',
    'ui.action.limit': 'Hidden behind a warning',
    'ui.action.hold': 'Held for review',
    'ui.action.block': 'Not posted',
    'ui.action.escalate': 'Not posted',
    'ui.action.nudge': 'Reminder',
    'ui.surface.username': 'Username',
    'ui.surface.display_name': 'Name',
    'ui.surface.tag': 'Tag',
    'ui.surface.bio': 'Bio',
    'ui.surface.caption': 'Caption',
    'ui.surface.comment': 'Comment',
    'ui.surface.reply': 'Reply',
    'ui.surface.chat': 'Message',
    'ui.surface.search': 'Search',
    'ui.savedNothing': 'Nothing was saved. Please change the highlighted field and try again.',
    'ui.savedPartly': 'Some changes were saved. Please change the highlighted field and save again.',
    'ui.heldSaved': 'Saved. We are checking it, so only you can see it for now.',
    'ui.nameBlocked': 'This name can\'t be used. Please choose another.',
  },
}

export const textmodKeysOf = () => Object.keys(TEXTMOD_STRINGS.en)

export function textmodText(key, vars, lang = 'en') {
  let s = TEXTMOD_STRINGS[lang]?.[key] ?? TEXTMOD_STRINGS.en[key]
  if (typeof s !== 'string') return ''
  if (vars) for (const k of Object.keys(vars)) s = s.replaceAll(`{${k}}`, String(vars[k]))
  return s
}

/** The words for a server `messageKey`, or '' for a key we do not know (the caller then keeps the server's own sentence). */
export const textForKey = (messageKey) => (typeof messageKey === 'string' && messageKey.startsWith('mod.') ? textmodText(messageKey) : '')

export function useTextmodText() {
  const [lang, setLang] = React.useState(uiLang)
  React.useEffect(() => {
    const h = () => setLang(uiLang())
    window.addEventListener(UI_LANG_EVENT, h)
    return () => window.removeEventListener(UI_LANG_EVENT, h)
  }, [])
  return { t: React.useCallback((k, v) => textmodText(k, v, lang), [lang]), lang }
}
