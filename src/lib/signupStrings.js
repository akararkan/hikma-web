/* Sign-up copy (steps 1-6 of the phone sign-up). English only for now (owner, 2026-12-26): no ar / ckb / kmr drafts.
   Same pattern as shellStrings.js, with one difference on purpose: a key that does not exist answers '' and never the raw key,
   and every error code the server (docs/signup/API.md) or the shared rules (src/lib/signup) can produce has a sentence here,
   so a raw code can never reach the screen. tests/signupStrings.test.js proves the coverage.

   Errors are addressed as `<group>.<code>` — see SIGNUP_CODES for the groups. Pages call signupErrorText(error) and never
   build a key by hand. Nothing here ever contains a phone number, a code, a birth date or a password: the texts take
   at most a count or a wait time. */
import React from 'react'
import { uiLang, UI_LANG_EVENT } from './uiLang.js'

/* The code groups. One list per place a code can come from; the test walks every list. */
const NAME_PART_CODES = ['empty', 'too_long', 'bad_char', 'no_letter', 'bad_punctuation', 'repeated', 'mixed_script', 'blocked_word']
export const SIGNUP_CODES = {
  /** errorCode of the API envelope (docs/signup/API.md) that is not refined by a detail code. */
  api: [
    'SIGNUP_COUNTRY_UNSUPPORTED', 'SIGNUP_CODE_INVALID', 'SIGNUP_BLOCKED', 'SIGNUP_SESSION_EXPIRED', 'SIGNUP_USERNAME_UNAVAILABLE',
    'SIGNUP_PHONE_TAKEN', 'SIGNUP_STEP_ORDER', 'SIGNUP_RATE_LIMITED', 'RATE_LIMITED', 'VALIDATION_FAILED', 'NETWORK', 'SERVER', 'UNKNOWN',
  ],
  /** SIGNUP_PHONE_INVALID details.code, plus what the client finds before it asks. */
  phone: ['invalid', 'not_mobile', 'empty'],
  /** SIGNUP_RATE_LIMITED details.why (a decideOtpSend reason). */
  rate: ['country', 'locked', 'too_soon', 'number_hour', 'number_day', 'ip', 'device', 'country_budget'],
  /** SIGNUP_NAME_INVALID details.code and validateNames codes: "first:too_long" … */
  name: ['first', 'last'].flatMap(p => NAME_PART_CODES.map(c => `${p}:${c}`)),
  /** SIGNUP_BIRTHDATE_INVALID details.code and checkBirthDate codes. too_young is never shown: it leads to the neutral screen. */
  birth: ['invalid_date', 'future', 'too_old', 'too_young', 'missing'],
  /** SIGNUP_USERNAME_INVALID details.code and validateUsername codes. */
  user: ['too_short', 'too_long', 'bad_char', 'bad_edge', 'double_dot', 'all_digits', 'too_many_digits', 'reserved', 'empty'],
  /** check-username `why`. taken, reserved and held all say the same neutral thing. */
  check: ['taken', 'reserved', 'held', 'invalid'],
  /** SIGNUP_PASSWORD_INVALID details.code and validatePassword codes. */
  pw: ['too_short', 'too_long', 'common', 'repeated', 'contains_identity', 'empty'],
  /** signup-core step machine codes (completeStep / skipStep). A person should never meet them; they get a calm "start again". */
  flow: ['not_allowed', 'unknown_step', 'required'],
}

export const SIGNUP_STRINGS = {
  en: {
    /* brand panel + chrome */
    brandLineStart: 'A scholarly community, built on', brandTrust: 'trust', brandAnd: 'and', brandIsnad: 'isnad',
    brandLede: 'Share posts, publish peer-reviewed research with its own Nibras code, ask and answer questions, and learn from people across the world.',
    brandPoint1: 'Verified profile badges', brandPoint2: 'Publish research with its own Nibras code',
    brandPoint3: 'Follow, learn, and collaborate with colleagues', brandPoint4: 'Moderation and dispute resolution with clear appeals',
    footer: '© 2026 Nibras · Erbil, Iraq',
    back: 'Back', stepOf: 'Step {n} of {total}', progressLabel: 'Sign-up progress', stepAnnounce: 'Step {n} of {total}: {title}',
    errorsHeading: 'Please fix this to continue', errorsHeadingMany: 'Please fix these to continue',
    continue: 'Continue', working: 'Please wait…', loading: 'Loading…', tryAgain: 'Try again', required: 'Required', optional: 'Optional',
    haveAccount: 'Already have an account?', signIn: 'Sign in', createAccount: 'Create account', newHere: 'New here?',
    consentLine: 'By continuing you accept the {terms}, the {guidelines} and the {privacy}.', terms: 'Terms', guidelines: 'Community Guidelines', privacy: 'Privacy Policy',
    opensNewTab: 'opens in a new tab',
    noticeExpired: 'Your sign-up timed out, so we started again. Nothing was saved.',
    noticeNumberAgain: 'Please enter your number again to get a new code.',
    noticeAccountExists: 'That number already has an account. Sign in with your password.',
    noticeUsernameTaken: 'That username was taken while you were finishing. Please pick another one.',
    sessionLoadFailed: 'We could not reach Nibras. Check your connection and try again.',

    /* 1 phone */
    phoneTitle: 'Your phone number', phoneLede: 'We will text you a 6-digit code to confirm it is you.',
    phoneCountry: 'Country', phoneCountrySearch: 'Search countries', phoneCountryNone: 'No country found.', phoneCountryPick: 'Choose a country',
    phoneNumber: 'Phone number', phonePlaceholder: '750 123 4567', phoneHint: 'Type it the way you dial it. A leading 0 is fine.',
    phonePreview: 'We will send the code to {number}', phoneFindable: 'People who have your number can find you on Nibras. Change this any time in Settings.',
    phoneSend: 'Send code', phoneSending: 'Sending…',
    /* 2 code */
    codeTitle: 'Enter the code', codeLede: 'We sent a 6-digit code to {number}.', codeLedeLost: 'We sent a 6-digit code to your phone.',
    codeLabel: 'Verification code', codeHint: 'Six digits. You can paste the whole code.', codeVerify: 'Verify', codeVerifying: 'Checking…',
    codeResend: 'Send a new code', codeResendIn: 'Send a new code in {time}', codeResendReady: 'You can ask for a new code now.', codeResent: 'A new code is on its way.',
    codeWrongNumber: 'Wrong number?', codeStillWaiting: 'Still no code? Check the number is right. Messages can take a few minutes, or you can try again later.',
    /* 3 name */
    nameTitle: 'What is your name?', nameLede: 'This is how you will appear to others.',
    nameFirst: 'First name', nameLast: 'Last name', namePreview: 'Others will see', nameFirstPlaceholder: 'Aso', nameLastPlaceholder: 'Karim',
    nameWrongNumber: 'Use a different number',
    /* 4 birthday */
    birthTitle: 'When were you born?', birthLede: 'We ask so that Nibras is safe for every age. Your birthday is not shown on your profile.',
    birthDay: 'Day', birthMonth: 'Month', birthYear: 'Year', birthGroup: 'Date of birth',
    birthDayPick: 'Day', birthMonthPick: 'Month', birthYearPick: 'Year',
    /* 5 username */
    userTitle: 'Choose a username', userLede: 'It is how people find and mention you. Letters, numbers, dots and underscores.',
    userLabel: 'Username', userPlaceholder: 'aso.karim',
    userChecking: 'Checking…', userAvailable: '@{name} is available. We will hold it for you for 10 minutes once you continue.',
    userNotAvailable: 'That username is not available.', userPaused: 'We could not check right now. You can still continue and we will check again.',
    userSuggestions: 'Suggestions', userUseSuggestion: 'Use @{name}',
    /* 6 password */
    pwTitle: 'Create a password', pwLede: 'This is the last step to create your account.',
    pwLabel: 'Password', pwShow: 'Show password', pwHide: 'Hide password', pwCaps: 'Caps Lock is on',
    pwHint: 'Use 8 or more characters. A short phrase you will remember works well.', pwGood: 'That works.',
    pwHold: '@{name} is held for you while you finish.', pwCreate: 'Create account', pwCreating: 'Creating your account…',
    /* blocked */
    blockedTitle: 'You can’t create an account yet.', blockedLede: 'Please come back another time.', blockedAction: 'Go to sign in',

    /* errors: api */
    'api.SIGNUP_COUNTRY_UNSUPPORTED': 'We can’t send codes to that country yet.',
    'api.SIGNUP_CODE_INVALID': 'That code is not right.',
    'api.SIGNUP_BLOCKED': 'You can’t create an account yet.',
    'api.SIGNUP_SESSION_EXPIRED': 'Your sign-up timed out. Please start again.',
    'api.SIGNUP_USERNAME_UNAVAILABLE': 'That username is not available. Please pick another one.',
    'api.SIGNUP_PHONE_TAKEN': 'That number already has an account. Please sign in instead.',
    'api.SIGNUP_STEP_ORDER': 'Something went out of order. We will take you to where you left off.',
    'api.SIGNUP_RATE_LIMITED': 'Too many tries. Please wait a little and try again.',
    'api.RATE_LIMITED': 'Too many tries. Please wait a little and try again.',
    'api.VALIDATION_FAILED': 'Please check what you typed and try again.',
    'api.NETWORK': 'We could not reach Nibras. Check your connection and try again.',
    'api.SERVER': 'Something went wrong on our side. Please try again in a moment.',
    'api.UNKNOWN': 'Something went wrong. Please try again.',
    codeAttempts: 'That code is not right. {n} tries left.', codeAttemptsOne: 'That code is not right. 1 try left.', codeAttemptsNone: 'That code is not right. Please ask for a new code.',
    retryIn: 'Try again in {when}.',
    /* errors: phone */
    'phone.invalid': 'That does not look like a phone number. Check the digits and the country.',
    'phone.not_mobile': 'Please enter a mobile number.',
    'phone.empty': 'Enter your phone number.',
    /* errors: rate-limit reasons */
    'rate.country': 'We can’t send codes to that country yet.',
    'rate.locked': 'Too many wrong codes. This number is paused for a while.',
    'rate.too_soon': 'Please wait a moment before asking for another code.',
    'rate.number_hour': 'Too many codes were sent to this number. Please try again later.',
    'rate.number_day': 'Too many codes were sent to this number today. Please try again tomorrow.',
    'rate.ip': 'Too many tries from this connection. Please try again later.',
    'rate.device': 'Too many tries from this device today. Please try again tomorrow.',
    'rate.country_budget': 'We can’t send more codes right now. Please try again later.',
    /* errors: name */
    ...nameStrings(),
    /* errors: birthday */
    'birth.invalid_date': 'That date does not exist. Check the day, month and year.',
    'birth.future': 'That date is in the future.',
    'birth.too_old': 'Please check the year.',
    'birth.too_young': 'You can’t create an account yet.',
    'birth.missing': 'Choose the day, month and year.',
    /* errors: username */
    'user.too_short': 'Use at least 3 characters.',
    'user.too_long': 'Use 30 characters or fewer.',
    'user.bad_char': 'Use only English letters, numbers, dots and underscores.',
    'user.bad_edge': 'A username can’t start or end with a dot or underscore.',
    'user.double_dot': 'A username can’t have two dots in a row.',
    'user.all_digits': 'Add some letters. A username can’t be only numbers.',
    'user.too_many_digits': 'Use fewer numbers. Six at most.',
    'user.reserved': 'That username is not available.',
    'user.empty': 'Choose a username.',
    'check.taken': 'That username is not available.',
    'check.reserved': 'That username is not available.',
    'check.held': 'That username is not available.',
    'check.invalid': 'That username can’t be used. Try letters, numbers, dots and underscores.',
    /* errors: password */
    'pw.too_short': 'Use at least 8 characters.',
    'pw.too_long': 'That is too long. Use 128 characters or fewer.',
    'pw.common': 'That password is too easy to guess. Try a longer phrase.',
    'pw.repeated': 'Try a mix, not one character repeated.',
    'pw.contains_identity': 'Leave your name, username and phone number out of your password.',
    'pw.empty': 'Choose a password.',
    /* errors: step machine */
    'flow.not_allowed': 'Something went out of order. We will take you to where you left off.',
    'flow.unknown_step': 'Something went wrong. Please start again.',
    'flow.required': 'This step is needed to create your account.',
  },
}

function nameStrings() {
  const text = {
    empty: 'Enter {what}.', too_long: 'Use 40 characters or fewer.', bad_char: 'Use letters only. Apostrophes and hyphens are fine.',
    no_letter: 'Use at least one letter.', bad_punctuation: 'Use at most two apostrophes or hyphens, and not at the start or end.',
    repeated: 'That has too many of the same letter in a row.', mixed_script: 'Use one alphabet in each word, not a mix.',
    blocked_word: 'That name can’t be used.',
  }
  const out = {}
  for (const part of ['first', 'last']) {
    const what = part === 'first' ? 'your first name' : 'your last name'
    for (const [code, t] of Object.entries(text)) out[`name.${part}:${code}`] = t.replace('{what}', what)
  }
  return out
}

/** Every key a group can produce, as the strings table spells it: ['api.SIGNUP_BLOCKED', 'phone.invalid', …]. */
export const signupKeysOf = (codes = SIGNUP_CODES) => Object.entries(codes).flatMap(([group, list]) => list.map(c => `${group}.${c}`))

/** The text for a key, with {name} placeholders filled. Unknown key → '' (never the raw key). */
export function signupText(key, vars, lang = 'en') {
  let s = SIGNUP_STRINGS[lang]?.[key] ?? SIGNUP_STRINGS.en[key]
  if (typeof s !== 'string') return ''
  if (vars) for (const k of Object.keys(vars)) s = s.replaceAll(`{${k}}`, String(vars[k]))
  return s
}

export function useSignupText() {
  const [lang, setLang] = React.useState(uiLang)
  React.useEffect(() => {
    const h = () => setLang(uiLang())
    window.addEventListener(UI_LANG_EVENT, h)
    return () => window.removeEventListener(UI_LANG_EVENT, h)
  }, [])
  return { t: React.useCallback((k, v) => signupText(k, v, lang), [lang]), lang }
}

/** "30 seconds", "5 minutes", "2 hours" — rounded up so the person never retries too early. */
export function waitText(ms) {
  const s = Math.max(1, Math.ceil((Number(ms) || 0) / 1000))
  if (s < 60) return `${s} ${s === 1 ? 'second' : 'seconds'}`
  const m = Math.ceil(s / 60)
  if (m < 90) return `${m} ${m === 1 ? 'minute' : 'minutes'}`
  const h = Math.ceil(m / 60)
  return `${h} ${h === 1 ? 'hour' : 'hours'}`
}

/** m:ss for the resend timer. */
export function clockText(ms) {
  const s = Math.max(0, Math.ceil((Number(ms) || 0) / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** The sentence for an error described by errorInfo() (src/lib/signupFlow.js). Always a friendly sentence, never a code. */
export function signupErrorText(info, t = signupText) {
  if (!info) return t('api.UNKNOWN')
  if (info.text) return info.text                       // a sentence that is already final (text moderation v2: the name refusal)
  let s = t(info.key) || t('api.UNKNOWN')
  if (info.key === 'api.SIGNUP_CODE_INVALID' && Number.isFinite(info.attemptsLeft)) {
    s = info.attemptsLeft <= 0 ? t('codeAttemptsNone') : info.attemptsLeft === 1 ? t('codeAttemptsOne') : t('codeAttempts', { n: info.attemptsLeft })
  }
  if (info.retryAfterMs > 0) s = `${s} ${t('retryIn', { when: waitText(info.retryAfterMs) })}`
  return s
}
