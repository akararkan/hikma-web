/* The phone-number parser the sign-up screens use: libphonenumber-js (approved 2026-12-29) behind signup-core's NumberParser, with the
   built-in parser as the fallback if the library throws. Kept apart from signupFlow.js so the ~135 KB of metadata loads only with the pages
   that read a phone number (the main bundle does not carry it).
   'libphonenumber-js/mobile' is the smallest metadata set that tells MOBILE from FIXED_LINE_OR_MOBILE ('min' has no type data; 'max' adds landline
   patterns the adapter does not need). Nothing here logs a number. */
import { parsePhoneNumberFromString } from 'libphonenumber-js/mobile'
import { libphoneNumberParser } from './signup/index.js'
import { readPhone as readPhoneWith } from './signupFlow.js'

export const parseNumber = libphoneNumberParser({ parsePhoneNumberFromString })

/** Same answer shape as signupFlow.readPhone, checked with libphonenumber. */
export const readPhone = (raw, region) => readPhoneWith(raw, region, parseNumber)
