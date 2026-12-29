/* Copy for steps 7-11 of the sign-up (interests, photo, contacts, follow, notifications) and for the two settings that share
   them ("What I want to see", "Contacts and discoverability"). English only (owner, 2026-12-26): no ar / ckb / kmr drafts.

   Same rules as signupStrings.js: a key that does not exist answers '' (never the raw key), every error code has a sentence
   (tests/onboardStrings.test.js proves it), and nothing here ever holds a phone number, a code or a birth date — a text takes at
   most a count or a topic name. Shared chrome (Back, Continue, Try again, the progress line) falls back to signupStrings.js.

   The topic labels live HERE, keyed by the topic id the server sends (the database holds no labels). The catalog is the 24
   starter topics of the brief (section 4.5); there is nothing about religion, politics, health, sexual orientation or ethnicity. */
import React from 'react'
import { uiLang, UI_LANG_EVENT } from './uiLang.js'
import { signupText, waitText as waitTextOf } from './signupStrings.js'

/** The 24 starter topic ids in the brief's order (groups: entertainment, sport and body, knowledge, creative, life). */
export const TOPIC_IDS = [
  'music', 'movies_series', 'comedy', 'gaming', 'anime_comics',
  'football', 'sports_other', 'fitness',
  'technology', 'science', 'education', 'books_poetry', 'history', 'business_money',
  'art_design', 'photography', 'fashion_beauty', 'diy_crafts',
  'food_cooking', 'travel', 'nature_outdoors', 'pets_animals', 'cars', 'home_garden',
]

/** Every error code a person can meet in steps 7-11, by group. The test walks every list. */
export const ONBOARD_CODES = {
  /** errorCode of the API envelope (and the client-side kinds) that are not refined by a detail code. */
  api: ['INTERESTS_INVALID', 'ONBOARDING_STEP_INVALID', 'CONTACTS_MINOR', 'CONTACTS_BUDGET', 'CONTACTS_FLAGGED', 'RATE_LIMITED', 'VALIDATION_FAILED', 'NETWORK', 'SERVER', 'UNKNOWN'],
  /** INTERESTS_INVALID details.code and the validateInterests codes of the shared rules. */
  interests: ['too_few', 'too_many', 'too_many_less', 'conflict', 'unknown_topic'],
  /** What the lookup box finds before it asks the server. */
  lookup: ['empty', 'invalid', 'not_mobile'],
  /** Photo problems found on the page (the server's own sentence is shown for upload refusals). */
  photo: ['upload_failed', 'not_image'],
}

const TOPICS = {
  music: 'Music', movies_series: 'Movies and series', comedy: 'Comedy', gaming: 'Gaming', anime_comics: 'Anime and comics',
  football: 'Football', sports_other: 'Other sports', fitness: 'Fitness',
  technology: 'Technology', science: 'Science', education: 'Education', books_poetry: 'Books and poetry', history: 'History', business_money: 'Business and money',
  art_design: 'Art and design', photography: 'Photography', fashion_beauty: 'Fashion and beauty', diy_crafts: 'DIY and crafts',
  food_cooking: 'Food and cooking', travel: 'Travel', nature_outdoors: 'Nature and outdoors', pets_animals: 'Pets and animals', cars: 'Cars', home_garden: 'Home and garden',
}

export const ONBOARD_STRINGS = {
  en: {
    skip: 'Skip', close: 'Close', notNow: 'Not now', saving: 'Saving…', saved: 'Saved.', loadFailed: 'We could not load this. Check your connection and try again.',
    ...Object.fromEntries(Object.entries(TOPICS).map(([id, label]) => [`topic.${id}`, label])),

    /* 7 interests */
    intTitle: 'What do you want to see?', intLede: 'Pick 3 to 10 topics to start your feed. You can change them any time in Settings.',
    intGroup: 'Topics',
    intCountNone: 'Pick at least 3 topics to continue.', intCountFew: '{n} picked. Pick {more} more to continue.',
    intCountOk: '{n} picked. You can pick up to {max}.', intCountMax: '{n} picked. That is the most you can pick. Unpick one to choose another.',
    intLessToggle: 'Anything you would like to see less of?', intLessHelp: 'Optional. Pick up to {max} topics we should show you less of.',
    intLessCount: '{n} picked, up to {max}.', intLessGroup: 'Show me less of',
    intContinue: 'Continue', intSkip: 'Skip: show me popular posts', intSkipAll: 'Skip all remaining steps',
    intSkipAllHint: 'Skip all goes straight to Nibras. Everything stays in Settings.',
    intLoadFailed: 'We could not load the topics. Check your connection and try again.',
    /* settings: What I want to see */
    setIntTitle: 'What I want to see', setIntSub: 'Topics that shape your feed. Saving replaces your earlier choice. Nobody else sees them.',
    setIntSave: 'Save', setIntSaving: 'Saving…', setIntClear: 'Clear my choice', setIntCleared: 'Cleared. Your feed starts from popular posts.',
    setIntClearTitle: 'Clear what you want to see?', setIntClearMsg: 'Your feed goes back to popular and regional posts until you pick topics again.', setIntClearAction: 'Clear',
    setIntSavedMsg: 'Saved. Your feed will follow these topics.', setIntNeed: 'Pick at least 3 topics, or clear your choice.',

    /* 8 photo */
    photoTitle: 'Add a photo', photoLede: 'A photo helps people recognise you. You can change it any time.',
    photoChoose: 'Choose a photo', photoChange: 'Choose a different photo', photoUse: 'Use this photo', photoUploading: 'Uploading…',
    photoNotNow: 'Not now', photoHint: 'JPG, PNG or WebP, up to 10 MB.', photoPreview: 'Your photo preview', photoPreviewReady: 'Photo chosen. Press Use this photo to save it.',
    photoDone: 'Photo saved.',

    /* 9 contacts */
    conTitle: 'Find people you know', conLede: 'On the web you can look up one phone number at a time. Nothing is read from your device.',
    conPoint1: 'Only the number you type is sent, and only to check whether someone on Nibras has it.',
    conPoint2: 'Names, photos and your address book are never read or uploaded here.',
    conPoint3: 'If you later turn on contact sync in the Nibras mobile app, we keep only a scrambled one-way fingerprint (an HMAC) of each number, never a name. You can delete it all with one tap in Settings.',
    conLookupTitle: 'Find a friend by phone number', conLookupHint: 'One number at a time, up to 20 a day. Type it the way you dial it.',
    conLookupLabel: 'Phone number', conLookupCountry: 'Country', conFind: 'Find', conFinding: 'Looking…', conNoResult: 'Nothing found.',
    conResultsHeading: 'Result', conManage: 'Manage or delete contact data in Settings',
    conMinor: 'Finding people by phone number is not available on your account.',
    /* discoverability */
    discTitle: 'Who can find me by my phone number?', discLoading: 'Loading your choice…',
    discEveryone: 'Everyone', discEveryoneDesc: 'Anyone who has your number can find you on Nibras.',
    discMutual: 'Mutual contacts', discMutualDesc: 'Only people who have your number, when you have theirs too.',
    discNobody: 'Nobody', discNobodyDesc: 'No one can find you by your number.',
    discMinor: 'Because of your age, people can’t find you by your phone number.',
    discSaved: 'Saved. Anyone who tries will see only what you allowed.', discFailed: 'We could not save that. Your earlier choice is still in place.',
    /* settings: contacts and discoverability */
    setConTitle: 'Contacts and discoverability', setConSub: 'Choose who can find you by your phone number, and delete any contact numbers Nibras stored.',
    setConLookupTitle: 'Find a friend by phone number',
    setConDeleteTitle: 'Disconnect and delete contacts', setConDeleteDesc: 'Removes every phone number Nibras stored from your contacts and switches contact features off.',
    setConDeleteAction: 'Disconnect and delete', setConDeleteWorking: 'Deleting…',
    setConConfirmTitle: 'Disconnect and delete contacts?', setConConfirmMsg: 'Every stored contact number is removed and the contact features are switched off. People you already follow are not affected.',
    setConConfirmAction: 'Delete',
    removedOne: '1 number removed', removedMany: '{n} numbers removed', removedNone: '0 numbers removed',
    setConDeleteFailed: 'We could not delete your contacts. Please try again.',
    setConLoadFailed: 'We could not load your contact settings.',

    /* 10 follow */
    folTitle: 'Follow accounts to start', folLede: 'Follow 5 to feel the feed, but nothing forces it. You can follow or unfollow any time.',
    folCount: '{n} followed', folCountNone: 'None followed yet', folHint: 'A few follows make your feed feel alive. Skipping is fine.',
    folList: 'Suggested accounts', folEmpty: 'No suggestions yet. You can find people any time from Explore.',
    folSrcContact: 'In your contacts', folSrcInterest: 'Because you like {topic}', folSrcInterestAny: 'Matches your topics', folSrcPopular: 'Popular on Nibras',
    folContinue: 'Continue', folSkip: 'Skip', folLoadFailed: 'We could not load suggestions. You can skip this step.',
    folPrivate: 'Private account',

    /* 11 notifications */
    notTitle: 'Stay in the loop', notLede: 'Nibras can tell you when something needs you. We only ask your browser after you press the button.',
    notPoint1: 'Replies to your posts, questions and comments', notPoint2: 'New followers and follow requests', notPoint3: 'Messages from people you chat with',
    notTurnOn: 'Turn on notifications', notAsking: 'Waiting for your browser…', notNotNow: 'Not now', notFinish: 'Finish',
    notOn: 'Notifications are on. Nibras will alert you while it is open.',
    notOnPush: 'To get alerts when Nibras is closed, add this device under Push devices in Settings.',
    notSettings: 'Open notification settings',
    notDenied: 'Notifications are blocked in your browser, so we will not ask again. You can change it in your browser’s site settings.',
    notUnsupported: 'This browser can’t show notifications, so there is nothing to turn on.',
    notDismissed: 'No problem. You can turn notifications on any time in Settings.',

    /* errors */
    'api.INTERESTS_INVALID': 'Those topics can’t be saved. Please check your picks and try again.',
    'api.ONBOARDING_STEP_INVALID': 'Something went out of order. Please reload the page.',
    'api.CONTACTS_MINOR': 'This is not available on your account.',
    'api.CONTACTS_BUDGET': 'You have used today’s lookups. Please try again tomorrow.',
    'api.CONTACTS_FLAGGED': 'Lookups are not available right now. Please try again later.',
    'api.RATE_LIMITED': 'Too many tries. Please wait a little and try again.',
    'api.VALIDATION_FAILED': 'Please check what you typed and try again.',
    'api.NETWORK': 'We could not reach Nibras. Check your connection and try again.',
    'api.SERVER': 'Something went wrong on our side. Please try again in a moment.',
    'api.UNKNOWN': 'Something went wrong. Please try again.',
    'interests.too_few': 'Pick at least 3 topics.', 'interests.too_many': 'Pick 10 topics at most.',
    'interests.too_many_less': 'Pick 10 topics at most to see less of.', 'interests.conflict': 'A topic can’t be in both lists.',
    'interests.unknown_topic': 'One of those topics is not available any more. Please reload the page and pick again.',
    'lookup.empty': 'Enter a phone number.', 'lookup.invalid': 'That does not look like a phone number. Check the digits and the country.', 'lookup.not_mobile': 'Please enter a mobile number.',
    'photo.upload_failed': 'We could not upload that photo. Try another one.', 'photo.not_image': 'Please choose a picture file.',
  },
}

/** Every key a group can produce, as the strings table spells it. */
export const onboardKeysOf = (codes = ONBOARD_CODES) => Object.entries(codes).flatMap(([group, list]) => list.map(c => `${group}.${c}`))

/** The text for a key, placeholders filled. Unknown key → the shared sign-up chrome, then '' (never the raw key). */
export function onboardText(key, vars, lang = 'en') {
  let s = ONBOARD_STRINGS[lang]?.[key] ?? ONBOARD_STRINGS.en[key]
  if (typeof s !== 'string') return signupText(key, vars, lang)
  if (vars) for (const k of Object.keys(vars)) s = s.replaceAll(`{${k}}`, String(vars[k]))
  return s
}

export function useOnboardText() {
  const [lang, setLang] = React.useState(uiLang)
  React.useEffect(() => {
    const h = () => setLang(uiLang())
    window.addEventListener(UI_LANG_EVENT, h)
    return () => window.removeEventListener(UI_LANG_EVENT, h)
  }, [])
  return { t: React.useCallback((k, v) => onboardText(k, v, lang), [lang]), lang }
}

/** "n numbers removed" for the result of DELETE /me/contacts. */
export function removedText(n, t = onboardText) {
  const c = Math.max(0, Math.floor(Number(n) || 0))
  return c === 0 ? t('removedNone') : c === 1 ? t('removedOne') : t('removedMany', { n: c })
}

/** The label of a topic id (the 24 starter ids). An id this build has no label for → '' (it is not shown). */
export const topicLabel = (id, t = onboardText) => t(`topic.${id}`)

/** The sentence for an error described by onboardErrorInfo(). Always a friendly sentence, never a code. */
export function onboardErrorText(info, t = onboardText) {
  if (!info) return t('api.UNKNOWN')
  const s = t(info.key) || t('api.UNKNOWN')
  return info.retryAfterMs > 0 ? `${s} ${t('retryIn', { when: waitTextOf(info.retryAfterMs) })}` : s
}
