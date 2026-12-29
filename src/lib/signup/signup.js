/* GENERATED from nibras-mobile/packages/signup-core/src/signup.ts — do not edit.
   Regenerate with: npm run signup:sync   (npm run signup:check fails when this copy is stale) */
/* eslint-disable no-misleading-character-class -- the rules list invisible format characters (zero-width joiner and others) on purpose */
// signup.ts — the rules for creating an account: names, username, birthday, password, interests, signup steps, OTP limits.
// Pure functions. No database, no network, no clock (the caller passes "now" and "today"). The Spring Boot port must match golden.json.
const ok = (value) => ({ ok: true, value });
const fail = (code) => ({ ok: false, code });
// ───────────────────────── names ─────────────────────────
export const NAME = { maxChars: 40, maxPunct: 2, maxRun: 3 };
const CONTROL = /[\p{Cc}\p{Zl}\p{Zp}]/gu;
// soft hyphen, tatweel (ـ), zero-width space, zero-width joiner, LRM/RLM, bidi overrides and isolates, word joiner and invisible operators, BOM.
// NOT removed: U+200C (zero-width non-joiner). Kurdish, Persian and Arabic spelling needs it inside words.
const INVISIBLE = /[\u00AD\u0640\u200B\u200D\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/gu;
/** NFC, control and invisible characters removed, spaces collapsed, ZWNJ trimmed at word edges. */
export function normalizeName(raw) {
    const s = raw.normalize('NFC').replace(CONTROL, ' ').replace(INVISIBLE, '');
    return s.split(/\s+/u)
        .map(w => w.replace(/^\u200C+|\u200C+$/gu, '').replace(/\u200C{2,}/gu, '\u200C'))
        .filter(w => w.length > 0)
        .join(' ');
}
const SCRIPTS = [
    ['Latin', /\p{Script=Latin}/u], ['Arabic', /\p{Script=Arabic}/u], ['Cyrillic', /\p{Script=Cyrillic}/u], ['Greek', /\p{Script=Greek}/u],
    ['Hebrew', /\p{Script=Hebrew}/u], ['Armenian', /\p{Script=Armenian}/u], ['Georgian', /\p{Script=Georgian}/u], ['Devanagari', /\p{Script=Devanagari}/u],
    ['Han', /\p{Script=Han}/u], ['Hiragana', /\p{Script=Hiragana}/u], ['Katakana', /\p{Script=Katakana}/u], ['Hangul', /\p{Script=Hangul}/u], ['Thai', /\p{Script=Thai}/u],
];
function scriptOf(ch) { for (const [n, re] of SCRIPTS)
    if (re.test(ch))
        return n; return 'Other'; }
const NAME_CHARS = /^[\p{L}\p{M}\u200C '’-]+$/u;
const PUNCT = /['’-]/gu;
/** One name part (first or last). `code` explains a refusal. A blocked word must already be in nameSearchKey form. */
export function validateNamePart(raw, opts = {}) {
    const value = normalizeName(raw);
    if (value.length === 0)
        return fail('empty');
    if (Array.from(value).length > NAME.maxChars)
        return fail('too_long');
    if (!NAME_CHARS.test(value))
        return fail('bad_char'); // digits, emoji, @ / : . and symbols all land here
    if (!/\p{L}/u.test(value))
        return fail('no_letter');
    if ((value.match(PUNCT) ?? []).length > NAME.maxPunct || /(^|\s)['’-]|['’-](\s|$)/u.test(value))
        return fail('bad_punctuation');
    if (new RegExp(`(.)\\1{${NAME.maxRun},}`, 'u').test(value))
        return fail('repeated');
    for (const word of value.split(' ')) { // one script per word stops look-alike letters (a Cyrillic "а" inside Latin text)
        const scripts = new Set(Array.from(word).filter(c => /\p{L}/u.test(c)).map(scriptOf));
        if (scripts.size > 1)
            return fail('mixed_script');
    }
    if (opts.blockedWords && value.split(' ').some(w => opts.blockedWords.has(nameSearchKey(w))))
        return fail('blocked_word');
    return ok(value);
}
/** First name is required. Last name is optional unless `requireLast`. Codes look like "first:too_long". */
export function validateNames(first, last, opts = {}) {
    const f = validateNamePart(first, opts);
    if (!f.ok)
        return fail(`first:${f.code}`);
    const hasLast = last !== null && last !== undefined && normalizeName(last).length > 0;
    if (!hasLast)
        return opts.requireLast ? fail('last:empty') : ok({ first: f.value, last: null, full: f.value });
    const l = validateNamePart(last, opts);
    if (!l.ok)
        return fail(`last:${l.code}`);
    return ok({ first: f.value, last: l.value, full: `${f.value} ${l.value}` });
}
// Letters people mix up when typing on an Arabic keyboard. Everything folds to the Arabic-keyboard letter.
const KEY_MAP = {
    'ی': 'ي', 'ى': 'ي', 'ێ': 'ي', 'ئ': '', 'ء': '', 'ک': 'ك', 'گ': 'ك', 'ڭ': 'ك', 'پ': 'ب', 'چ': 'ج', 'ژ': 'ز', 'ڤ': 'ف', 'ڕ': 'ر', 'ڵ': 'ل', 'ۆ': 'و', 'ؤ': 'و',
    'ە': 'ه', 'ة': 'ه', 'ۀ': 'ه', 'ھ': 'ه', 'ہ': 'ه', 'ں': 'ن', 'أ': 'ا', 'إ': 'ا', 'آ': 'ا', 'ٱ': 'ا',
    'ı': 'i', 'ł': 'l', 'ø': 'o', 'đ': 'd', 'ð': 'd', 'ß': 'ss', 'æ': 'ae', 'œ': 'oe', 'þ': 'th',
};
const DIGITS = { '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9', '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4', '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9' };
/** A search key for finding people by name: same key for ك/ک, ي/ی, ە/ه, accents, case, digits in any script. NOT for display. */
export function nameSearchKey(raw) {
    let s = raw.normalize('NFKC').toLowerCase().replace(/\u0640/gu, '');
    let out = '';
    for (const ch of s)
        out += KEY_MAP[ch] ?? DIGITS[ch] ?? ch;
    s = out.normalize('NFD').replace(/\p{M}/gu, '').replace(/[\u200C\u200D]/gu, '');
    return s.replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/gu, ' ').trim();
}
// ───────────────────────── username ─────────────────────────
export const USERNAME = { min: 3, max: 30, maxDigits: 6 };
export function normalizeUsername(raw) {
    return raw.normalize('NFKC').trim().replace(/^@/u, '').toLowerCase();
}
// Words nobody may take. Route words must match the real web router (Phase 0 collects them). The brand name is NOT blocked as a prefix:
// "Nibras" is also an ordinary given name, so only the exact brand handles are reserved.
export const RESERVED_USERNAMES = [
    'admin', 'administrator', 'root', 'support', 'help', 'helpdesk', 'security', 'official', 'verified', 'staff', 'team', 'moderator', 'mod', 'system',
    'null', 'undefined', 'api', 'www', 'mail', 'info', 'contact', 'abuse', 'press', 'legal', 'privacy', 'terms', 'login', 'logout', 'signup', 'register',
    'settings', 'explore', 'search', 'reels', 'stories', 'story', 'chat', 'messages', 'notifications', 'activity', 'anonymous', 'everyone', 'here', 'me', 'you',
    'user', 'users', 'profile', 'home', 'feed', 'tags', 'tag', 'hashtag', 'hashtags', 'create', 'new', 'edit', 'delete', 'post', 'posts',
    'nibras', 'nibrasapp', 'nibrasofficial', 'nibrassupport', 'nibrasteam', 'nibrashelp', 'nibrassecurity',
    // the real web routes and static paths (Phase 0, 2026-12-29: App.jsx, backend link landings, public/)
    'policies', 'p', 'r', 'u', 'q', 't', 'join', 'dev', 'unavailable', 'people', 'qr', 'uploads', 'assets', 'favicon', 'ika', 'qna', 'research',
    'saved', 'download', 'app', 'share', 'about', 'verify', 'auth', 'health', 'actuator', 'onboarding', 'signin', 'guidelines', 'follow-requests',
];
/** Look-alike folding: a.d.m.i.n, adm1n, admln, rn/m all reduce to the same skeleton. */
export function usernameSkeleton(key) {
    return key.replace(/[._]/gu, '')
        .replace(/[01345789i]/gu, c => ({ '0': 'o', '1': 'l', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b', '9': 'g', i: 'l' }[c]))
        .replace(/rn/gu, 'm').replace(/vv/gu, 'w');
}
const RESERVED_SKELETONS = new Set(RESERVED_USERNAMES.map(usernameSkeleton));
export const isReservedUsername = (key) => RESERVED_SKELETONS.has(usernameSkeleton(key));
/** Latin letters, digits, dot and underscore only. Arabic-script usernames are not allowed (look-alike letters make them unsafe to compare). */
export function validateUsername(raw, reserved = isReservedUsername) {
    const key = normalizeUsername(raw);
    const n = Array.from(key).length;
    if (n < USERNAME.min)
        return fail('too_short');
    if (n > USERNAME.max)
        return fail('too_long');
    if (!/^[a-z0-9._]+$/u.test(key))
        return fail('bad_char');
    if (/^[._]|[._]$/u.test(key))
        return fail('bad_edge');
    if (/\.\./u.test(key))
        return fail('double_dot');
    if (/^[0-9]+$/u.test(key.replace(/[._]/gu, '')))
        return fail('all_digits');
    if ((key.match(/[0-9]/gu) ?? []).length > USERNAME.maxDigits)
        return fail('too_many_digits'); // 7 or more digits looks like a phone number
    if (reserved(key))
        return fail('reserved');
    return ok(key);
}
// Sorani/Arabic letters → Latin, best effort. Short vowels are not written, so the result is only a starting point: the user always edits it.
const TRANSLIT = {
    'ئ': '', 'ء': '', 'ا': 'a', 'آ': 'a', 'أ': 'a', 'إ': 'a', 'ب': 'b', 'پ': 'p', 'ت': 't', 'ث': 's', 'ج': 'j', 'چ': 'ch', 'ح': 'h', 'خ': 'kh', 'د': 'd', 'ذ': 'z',
    'ر': 'r', 'ڕ': 'r', 'ز': 'z', 'ژ': 'zh', 'س': 's', 'ش': 'sh', 'ص': 's', 'ض': 'd', 'ط': 't', 'ظ': 'z', 'ع': 'a', 'غ': 'gh', 'ف': 'f', 'ڤ': 'v', 'ق': 'q',
    'ک': 'k', 'ك': 'k', 'گ': 'g', 'ل': 'l', 'ڵ': 'l', 'م': 'm', 'ن': 'n', 'ه': 'h', 'ە': 'e', 'ة': 'a', 'و': 'w', 'ۆ': 'o', 'ۊ': 'u', 'ؤ': 'w',
    'ی': 'i', 'ي': 'i', 'ى': 'a', 'ێ': 'e',
};
/** Words of a name as lowercase a-z0-9 pieces. Latin accents are stripped. Arabic script goes through TRANSLIT. Other scripts are dropped. */
export function latinParts(name) {
    const parts = [];
    for (const word of normalizeName(name).split(' ')) {
        let w = '';
        for (const ch of word.toLowerCase()) {
            if (DIGITS[ch])
                w += DIGITS[ch];
            else if (TRANSLIT[ch] !== undefined)
                w += TRANSLIT[ch];
            else if (KEY_MAP[ch] && /^[a-z]+$/u.test(KEY_MAP[ch]))
                w += KEY_MAP[ch];
            else
                w += ch.normalize('NFD').replace(/[^a-z0-9]/gu, '');
        }
        if (w)
            parts.push(w);
    }
    return parts;
}
/** A tiny seeded random generator (mulberry32). Tests and golden.json use it so results repeat. */
export function seededRandom(seed) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6D2B79F5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
/** Candidate usernames in priority order: plain forms first, then forms with 2 or 3 digits. All valid. The caller removes taken ones with ONE database query. */
export function usernameCandidates(first, last, rng, count = 30) {
    const f = latinParts(first).join('');
    const l = last ? latinParts(last).join('') : '';
    const bases = [];
    if (f && l)
        bases.push(`${f}.${l}`, `${f}${l}`, `${f}_${l}`, `${f[0]}.${l}`, `${l}.${f}`, f);
    else if (f || l)
        bases.push(f || l);
    if (bases.length === 0)
        bases.push('user');
    const out = [];
    const seen = new Set();
    const add = (s) => {
        const k = normalizeUsername(s);
        if (!seen.has(k) && validateUsername(k).ok) {
            seen.add(k);
            out.push(k);
        }
    };
    bases.forEach(add);
    const favourites = bases.slice(0, 3);
    for (let guard = 0; out.length < count && guard < count * 25; guard++) {
        const digits = rng() < 0.7 ? 2 : 3;
        const lo = 10 ** (digits - 1);
        const n = lo + Math.floor(rng() * 9 * lo);
        const base = favourites[Math.floor(rng() * favourites.length)].slice(0, USERNAME.max - digits).replace(/[._]+$/u, '');
        add(`${base}${n}`);
    }
    if (out.length === 0)
        add(`user${100000 + Math.floor(rng() * 900000)}`);
    return out;
}
export function pickAvailable(candidates, taken, max = 6) {
    return candidates.filter(c => !taken.has(c)).slice(0, max);
}
export function parseIsoDate(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(s);
    if (!m)
        return null;
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const dim = [31, (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1];
    if (y < 1 || mo < 1 || mo > 12 || d < 1 || d > (dim ?? 0))
        return null;
    return { y, m: mo, d };
}
/** Whole years. A 29 February birthday counts from 1 March in other years (the cautious reading for an age gate). */
export function ageOn(birth, today) {
    const b = parseIsoDate(birth), t = parseIsoDate(today);
    if (!b || !t)
        return null;
    return t.y - b.y - (t.m < b.m || (t.m === b.m && t.d < b.d) ? 1 : 0);
}
export const AGE = { min: 13, adult: 18, max: 120 };
export function checkBirthDate(birth, today, rules = {}) {
    const b = parseIsoDate(birth);
    if (!b)
        return fail('invalid_date');
    const age = ageOn(birth, today);
    if (age === null)
        return fail('invalid_date');
    if (age < 0)
        return fail('future');
    if (age < (rules.min ?? AGE.min))
        return fail('too_young');
    if (age > AGE.max)
        return fail('too_old');
    return ok({ age, ageGroup: age >= AGE.adult ? 'adult' : 'minor' });
}
// ───────────────────────── password ─────────────────────────
export const PASSWORD = { min: 8, max: 128 };
/** Normalise before hashing and before comparing (NFKC), so the same password typed on two keyboards matches. */
export const normalizePassword = (pw) => pw.normalize('NFKC');
/** Length and "is it guessable" checks only. No forced symbols or digits. Long passwords and spaces are welcome. */
export function validatePassword(pw, ctx = {}) {
    const p = normalizePassword(pw);
    const n = Array.from(p).length;
    if (n < PASSWORD.min)
        return fail('too_short');
    if (n > PASSWORD.max)
        return fail('too_long');
    const lower = p.toLowerCase();
    if (ctx.common?.has(lower))
        return fail('common');
    if (new Set(Array.from(p)).size === 1)
        return fail('repeated');
    const parts = [ctx.username ?? '', ...(ctx.names ?? [])].map(x => x.toLowerCase()).filter(x => x.length >= 4);
    if (parts.some(x => lower === x || lower.includes(x)))
        return fail('contains_identity');
    const digits = (ctx.phoneDigits ?? '').replace(/\D/gu, '');
    if (digits.length >= 7 && lower.replace(/\D/gu, '').includes(digits.slice(-7)))
        return fail('contains_identity');
    return ok(true);
}
// ───────────────────────── interests ─────────────────────────
export const INTEREST_RULES = { min: 3, max: 10, maxLess: 10 };
/** `selected`: topics the person wants to see. `lessOf`: topics to show less. Duplicates are dropped, order is kept. */
export function validateInterests(selected, lessOf, catalog, rules = INTEREST_RULES) {
    const uniq = (xs) => [...new Set(xs)];
    const s = uniq(selected), l = uniq(lessOf);
    if ([...s, ...l].some(x => !catalog.has(x)))
        return fail('unknown_topic');
    if (s.some(x => l.includes(x)))
        return fail('conflict');
    if (s.length < rules.min)
        return fail('too_few');
    if (s.length > rules.max)
        return fail('too_many');
    if (l.length > rules.maxLess)
        return fail('too_many_less');
    return ok({ selected: s, lessOf: l });
}
/** Starting point for a NEW account's feed: what they picked, what they do, who they follow, what is popular, and some variety.
 *  The numbers are tunable defaults, not measured results. Test them with your own data. All parts are 0 or more and add up to 1. */
export function coldStartMix(signals, hasInterests, followCount) {
    const s = Number.isFinite(signals) ? Math.max(0, signals) : 0;
    const t = Math.min(s, 60) / 60;
    const declared = hasInterests ? 0.4 * (1 - t) : 0;
    const learned = 0.5 * t;
    const following = followCount > 0 ? 0.2 : 0;
    const popular = 0.3 * (1 - t) + 0.05 * t + (hasInterests ? 0 : 0.4 * (1 - t));
    const explore = 0.1;
    const sum = declared + learned + following + popular + explore;
    return { declared: declared / sum, learned: learned / sum, following: following / sum, popular: popular / sum, explore: explore / sum };
}
/** "identity" steps happen before the account exists. The account is created when "secure" is done. "personalize" steps come after and can be skipped. */
export const STEPS = [
    { id: 'phone', phase: 'identity', required: true },
    { id: 'otp', phase: 'identity', required: true },
    { id: 'name', phase: 'identity', required: true },
    { id: 'birthday', phase: 'identity', required: true },
    { id: 'username', phase: 'identity', required: true },
    { id: 'secure', phase: 'identity', required: true },
    { id: 'interests', phase: 'personalize', required: false },
    { id: 'avatar', phase: 'personalize', required: false },
    { id: 'contacts', phase: 'personalize', required: false },
    { id: 'follow', phase: 'personalize', required: false },
    { id: 'notifications', phase: 'personalize', required: false },
];
export const START = { done: [], skipped: [], blocked: null };
const indexOf = (id) => STEPS.findIndex(s => s.id === id);
export const accountExists = (s) => s.done.includes('secure');
export function nextStep(s) {
    if (s.blocked)
        return 'blocked';
    for (const st of STEPS)
        if (!s.done.includes(st.id) && !s.skipped.includes(st.id))
            return st.id;
    return 'finished';
}
/** You may enter a step when every REQUIRED step before it is done. After the account exists you cannot go back into identity steps. */
export function canEnter(s, step) {
    if (s.blocked)
        return false;
    const i = indexOf(step);
    if (i < 0)
        return false;
    if (STEPS[i].phase === 'identity' && accountExists(s))
        return false;
    return STEPS.slice(0, i).every(p => !p.required || s.done.includes(p.id));
}
export function completeStep(s, step) {
    if (!canEnter(s, step))
        return fail('not_allowed');
    return ok({ ...s, done: s.done.includes(step) ? s.done : [...s.done, step], skipped: s.skipped.filter(x => x !== step) });
}
export function skipStep(s, step) {
    const def = STEPS[indexOf(step)];
    if (!def)
        return fail('unknown_step');
    if (def.required)
        return fail('required');
    if (!canEnter(s, step))
        return fail('not_allowed');
    return ok({ ...s, skipped: s.skipped.includes(step) ? s.skipped : [...s.skipped, step] });
}
export const blockUnderage = (s) => ({ ...s, blocked: 'underage' });
export function progress(s) {
    const done = STEPS.filter(st => s.done.includes(st.id) || s.skipped.includes(st.id)).length;
    return { done, total: STEPS.length, percent: Math.round((100 * done) / STEPS.length) };
}
// ───────────────────────── OTP sending limits ─────────────────────────
// Attackers use sign-up forms to make you pay for SMS ("SMS pumping"). Limit per number, per IP, per device and per country.
export const OTP = {
    codeLength: 6, ttlMs: 5 * 60_000, maxAttemptsPerCode: 5,
    perNumberPerHour: 3, perNumberPerDay: 10, perIpPerHour: 10, perDevicePerDay: 5,
    resendDelaysMs: [30_000, 60_000, 120_000, 300_000],
    lockAfterFailuresPerHour: 10, lockMs: 30 * 60_000,
};
export function decideOtpSend(c) {
    if (!c.countryAllowed)
        return { allow: false, why: 'country' };
    if (c.lockedUntilMs !== null && c.nowMs < c.lockedUntilMs)
        return { allow: false, why: 'locked', retryAfterMs: c.lockedUntilMs - c.nowMs };
    if (c.failedVerifiesLastHour >= OTP.lockAfterFailuresPerHour)
        return { allow: false, why: 'locked', retryAfterMs: OTP.lockMs };
    if (c.lastSendToNumberMs !== null && c.sendsToNumberInSession > 0) {
        const delay = OTP.resendDelaysMs[Math.min(c.sendsToNumberInSession, OTP.resendDelaysMs.length) - 1];
        const wait = delay - (c.nowMs - c.lastSendToNumberMs);
        if (wait > 0)
            return { allow: false, why: 'too_soon', retryAfterMs: wait };
    }
    if (c.sendsToNumberLastHour >= OTP.perNumberPerHour)
        return { allow: false, why: 'number_hour' };
    if (c.sendsToNumberLast24h >= OTP.perNumberPerDay)
        return { allow: false, why: 'number_day' };
    if (c.sendsFromIpLastHour >= OTP.perIpPerHour)
        return { allow: false, why: 'ip' };
    if (c.sendsFromDeviceLast24h >= OTP.perDevicePerDay)
        return { allow: false, why: 'device' };
    if (c.countryDailyBudgetLeft <= 0)
        return { allow: false, why: 'country_budget' };
    return { allow: true };
}
