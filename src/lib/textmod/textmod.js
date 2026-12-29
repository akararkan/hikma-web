/* eslint-disable */
/* GENERATED from nibras-backend/docs/moderation/code/textmod.ts — do not edit.
   Regenerate with: npm run textmod:sync   (npm run textmod:check fails when this copy is stale)
   Only the TypeScript types were erased: the source uses no Node API, so it is browser-safe as it is.
   The browser only PRECHECKS (prepareText, SURFACES, MAX_TEXT_CHARS); the decision stays on the server. */
// textmod.ts — what to do with a piece of user text. Pure functions: no network, no storage, no model, no clock.
// The model (a multilingual toxicity classifier) gives a score. A word list gives hits. A second-opinion model may give a verdict.
// This file turns those signals into ONE decision. The Spring Boot port must match golden.json.
// Words: nudge = warn before posting (the person may still post). limit = published but hidden behind "show anyway". hold = not published until a person reviews it.
// block = not published, the person may edit and send again. escalate = block plus an urgent human review (child safety).

const ok =    (value   )            => ({ ok: true, value });
const fail = (code        )                => ({ ok: false, code });

export const SURFACES = ['username', 'display_name', 'tag', 'bio', 'caption', 'comment', 'reply', 'chat', 'search']         ;

export const LANGS = ['ckb', 'kmr', 'ar', 'en', 'other', 'unknown']         ;

export const PROFILE_OF                                     = {
  username: 'identity', display_name: 'identity', tag: 'identity',
  bio: 'public', caption: 'public', comment: 'public', reply: 'public',
  chat: 'private', search: 'search',
};
export const ACTIONS = ['allow', 'nudge', 'limit', 'hold', 'block', 'escalate']         ;

// ───────────────────────── 1. prepare the text ─────────────────────────
export const MAX_TEXT_CHARS = 6000;
const INVISIBLE_RE = /[\u00AD\u200B-\u200F\u2060\u202A-\u202E\u2066-\u2069\uFEFF]/g;
const CTRL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g;
const SPACE_RE = /[ \t\u00A0\u1680\u2002-\u200A\u202F\u205F\u3000]+/g;
/** Clean what the model sees: one Unicode form, no hidden characters (they split words and dodge filters), tidy spaces. Counts code points, not UTF-16 units. */
export function prepareText(raw         )                 {
  if (typeof raw !== 'string') return fail('not_text');
  let s = raw.normalize('NFC').replace(/\r\n?|\u2028|\u2029|\u0085/g, '\n').replace(INVISIBLE_RE, '').replace(CTRL_RE, ' ').replace(SPACE_RE, ' ');
  s = s.replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (s.length === 0) return fail('empty');
  if (Array.from(s).length > MAX_TEXT_CHARS) return fail('too_long');
  return ok(s);
}

export const CHUNK_CHARS = 1000, CHUNK_MIN = 600, MAX_CHUNKS = 10;
const BREAKS = new Set(['\n', ' ', '\u060C', '\u061B', '\u061F', '.', '!', '?', ':', ';', ',', '\u06D4']);
/** Pieces of at most 1000 code points, cut after a space or sentence mark when there is one. Up to 6000 code points are always covered (the model reads a limited length). */
export function chunkText(text        )           {
  const cp = Array.from(text); const out           = []; let i = 0;
  while (i < cp.length && out.length < MAX_CHUNKS) {
    let end = Math.min(i + CHUNK_CHARS, cp.length);
    if (end < cp.length) {
      let j = end;
      while (j > i + CHUNK_MIN && !BREAKS.has(cp[j - 1] )) j--;
      if (j > i + CHUNK_MIN) end = j;
    }
    const piece = cp.slice(i, end).join('').trim();
    if (piece) out.push(piece);
    i = end;
  }
  return out;
}

/** One score for the whole text: the highest piece. If a piece failed (null or not a number from 0 to 1) the score is from the others and `complete` is false. */
export function combineChunks(scores                            )                                              {
  let best                = null; let complete = scores.length > 0;
  for (const s of scores) {
    if (typeof s !== 'number' || !Number.isFinite(s) || s < 0 || s > 1) { complete = false; continue; }
    if (best === null || s > best) best = s;
  }
  return { score: best, complete };
}

// ───────────────────────── 2. language (a cheap rule-based guess) ─────────────────────────

const KURDISH_ONLY = new Set([0x0695, 0x06B5, 0x06C6, 0x06CE, 0x06D5, 0x06A4]);           // ڕ ڵ ۆ ێ ە ڤ
const PERSIAN_LIKE = new Set([0x067E, 0x0686, 0x0698, 0x06AF, 0x06A9, 0x06CC]);           // پ چ ژ گ ک ی
const ARABIC_ONLY = new Set([0x064A, 0x0643, 0x0629, 0x0649]);                              // ي ك ة ى
const KMR_WORDS = new Set(['\u00FB', 'ez', 'tu', 'ew', 'em', 'h\u00FBn', 'ji', 'di', 'bi', 'li', 'ne', 'ku', 'ev', 'na', 'er\u00EA', 'b\u00EA', 'j\u00EE', '\u00E7i', 'k\u00EE', '\u00E7awa', 'ba\u015F', 'spas']);
const EN_WORDS = new Set(['the', 'and', 'is', 'you', 'are', 'to', 'of', 'a', 'in', 'that', 'it', 'for', 'i', 'not', 'with', 'this', 'be', 'on', 'my', 'me', 'your', 'what', 'do', 'have']);
const isArabicScript = (c        ) => (c >= 0x0600 && c <= 0x06FF) || (c >= 0x0750 && c <= 0x077F) || (c >= 0xFB50 && c <= 0xFDFF) || (c >= 0xFE70 && c <= 0xFEFF);
const isLatinLetter = (c        ) => (c >= 0x41 && c <= 0x5A) || (c >= 0x61 && c <= 0x7A) || (c >= 0xC0 && c <= 0x24F && c !== 0xD7 && c !== 0xF7);
const LETTER_RE = /^\p{L}$/u;

/** Which language is this? Only for choosing word lists and thresholds. Replace or back it with a real language-ID model if one covers Sorani and Kurmanji (Phase 0). */
export function detectLanguage(text        )           {
  let arabic = 0, latin = 0, other = 0, kurdish = 0, persian = 0, arabicOnly = 0, turkish = 0, kmrLetters = 0;
  for (const ch of text) {
    const c = ch.codePointAt(0) ;
    if (isArabicScript(c)) {
      if (!LETTER_RE.test(ch)) continue;
      arabic++; if (KURDISH_ONLY.has(c)) kurdish++; else if (PERSIAN_LIKE.has(c)) persian++; else if (ARABIC_ONLY.has(c)) arabicOnly++;
    } else if (isLatinLetter(c)) {
      latin++;
      if (c === 0x11F || c === 0x131 || c === 0xF6 || c === 0xFC || c === 0x130 || c === 0xD6 || c === 0xDC || c === 0x11E) turkish++;
      if (c === 0xEA || c === 0xEE || c === 0xFB || c === 0xCA || c === 0xCE || c === 0xDB) kmrLetters++;
    } else if (LETTER_RE.test(ch)) other++;
  }
  const total = arabic + latin + other;
  if (total < 3) return { lang: 'unknown', langs: ['unknown'], confidence: 0 };
  const parts                                            = [];
  if (arabic > 0) {
    if (kurdish >= 1) parts.push({ lang: 'ckb', n: arabic, conf: kurdish >= 3 ? 0.95 : 0.8 });
    else if (arabicOnly >= 1 && persian === 0) parts.push({ lang: 'ar', n: arabic, conf: 0.85 });
    else if (persian >= 1) parts.push({ lang: 'other', n: arabic, conf: 0.5 });
    else parts.push({ lang: 'ar', n: arabic, conf: 0.6 });
  }
  if (latin > 0) {
    const words = text.toLowerCase().split(/[^\p{L}]+/u).filter(Boolean);
    let kmr = 0, en = 0;
    for (const w of words) { if (KMR_WORDS.has(w)) kmr++; if (EN_WORDS.has(w)) en++; }
    if (turkish >= 1 && kmrLetters === 0) parts.push({ lang: 'other', n: latin, conf: 0.6 });
    else if (kmr > en || (kmrLetters >= 1 && en === 0)) parts.push({ lang: 'kmr', n: latin, conf: kmr >= 2 ? 0.85 : 0.65 });
    else parts.push({ lang: 'en', n: latin, conf: en >= 2 ? 0.9 : 0.6 });
  }
  if (other > 0) parts.push({ lang: 'other', n: other, conf: 0.8 });
  parts.sort((a, b) => b.n - a.n);
  const main = parts[0] ;
  const langs         = [];
  for (const p of parts) if (p.n / total >= 0.25 && !langs.includes(p.lang)) langs.push(p.lang);
  if (!langs.includes(main.lang)) langs.unshift(main.lang);
  return { lang: main.lang, langs, confidence: main.conf };
}

// ───────────────────────── 3. word list ─────────────────────────
const MARKS_RE = /[\u0300-\u036F\u0640\u064B-\u065F\u0670\u06D6-\u06ED]/g;
const FOLD = new Map                ([
  [0x064A, '\u06CC'], [0x0649, '\u06CC'], [0x06D0, '\u06CC'], [0x06CE, '\u06CC'],   // ي ى ې ێ -> ی
  [0x0643, '\u06A9'],                                                               // ك -> ک
  [0x0629, '\u0647'], [0x06D5, '\u0647'], [0x06BE, '\u0647'],                       // ة ە ھ -> ه
  [0x06C6, '\u0648'], [0x06C7, '\u0648'],                                            // ۆ ۇ -> و  (ؤ and the hamza letters are already handled by NFKD + mark removal)
  [0x0695, '\u0631'], [0x06B5, '\u0644'], [0x0671, '\u0627'],                       // ڕ -> ر, ڵ -> ل, ٱ -> ا
]);
const LEET = new Map                ([['0', 'o'], ['1', 'i'], ['3', 'e'], ['4', 'a'], ['5', 's'], ['7', 't']]);
const foldChars = (s        )         => {
  let out = '';
  for (const ch of s) {
    const c = ch.codePointAt(0) ;
    if (c >= 0x0660 && c <= 0x0669) out += String.fromCharCode(48 + c - 0x0660);
    else if (c >= 0x06F0 && c <= 0x06F9) out += String.fromCharCode(48 + c - 0x06F0);
    else out += FOLD.get(c) ?? ch;
  }
  return out;
};
const singleLetterOrLeet = (t        ) => Array.from(t).length === 1 && (/^\p{L}$/u.test(t) || LEET.has(t));
const collapseRuns = (t        )         => {
  let out = ''; let prev = '';
  for (const ch of t) { if (ch !== prev || /^\p{N}$/u.test(ch)) out += ch; prev = ch; }
  return out;
};
const latinLeet = (t        )         => /[a-z]/.test(t) ? Array.from(t).map(ch => LEET.get(ch) ?? ch).join('') : t;
const cleanToken = (t        )         => collapseRuns(latinLeet(t));
/** A "skeleton" for matching: same letter for the different ways people type Arabic, Sorani and Kurmanji letters, no accents or tatweel, digits as ASCII,
 *  look-alike digits and @ $ in Latin words, repeated letters collapsed, spaced-out letters joined (q w e r). Apply it to BOTH the word list and the text.
 *  Every token is cleaned BEFORE the spaced-out letters are joined and again after, so a doubled letter inside a spaced-out word ("q ww e rr") cannot slip through and a second call changes nothing. */
export function normalizeForMatch(text        )                                     {
  let s = text.normalize('NFKD').replace(MARKS_RE, '').toLowerCase();
  s = foldChars(s);
  s = s.replace(/([a-z0-9])@(?=[a-z0-9])/g, (_m, a        ) => a + 'a').replace(/([a-z0-9])\$(?=[a-z0-9])/g, (_m, a        ) => a + 's');
  const raw = s.split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(cleanToken);
  const tokens           = [];
  for (let i = 0; i < raw.length;) {
    let j = i; while (j < raw.length && singleLetterOrLeet(raw[j] )) j++;
    if (j - i >= 3) { tokens.push(cleanToken(raw.slice(i, j).join(''))); i = j; } else { tokens.push(raw[i] ); i++; }
  }
  return { text: tokens.join(' '), tokens };
}

export const LEX_CATEGORIES                         = ['threat', 'hate', 'harassment', 'sexual', 'profanity', 'self_harm', 'minor_sexual'];

export const MAX_LEXICON = 20000;
/** Check and normalize the word list. Same term + same match + same language with another category is a mistake and refused. The same with another severity keeps the higher one. */
export function prepareLexicon(entries                     )                          {
  if (!Array.isArray(entries) || entries.length > MAX_LEXICON) return fail('size');
  const words = new Map                    (), prefixes = new Map                    (); const phrases                                 = [];
  const seen = new Map                  ();
  for (const e of entries) {
    if (!e || typeof e.term !== 'string' || !(LANGS                     ).concat('any').includes(e.lang) || !LEX_CATEGORIES.includes(e.category) || ![1, 2, 3].includes(e.severity) || !['word', 'prefix', 'phrase'].includes(e.match)) return fail('entry');
    const { tokens, text } = normalizeForMatch(e.term);
    if (e.match === 'phrase' ? tokens.length < 2 : tokens.length !== 1) return fail('tokens');
    if (e.match === 'prefix' && Array.from(text).length < 3) return fail('short_prefix');
    if (e.match === 'word' && Array.from(text).length < 2) return fail('short_word');
    const id = `${e.match}|${e.lang}|${text}`; const old = seen.get(id);
    const norm           = { ...e, term: text };
    if (old) {
      if (old.category !== e.category) return fail('conflict');
      if (old.severity >= e.severity) continue;
      const list = (e.match === 'word' ? words : prefixes).get(text);
      if (e.match === 'phrase') { phrases[phrases.findIndex(p => p.key === text && p.lang === e.lang)] = { ...norm, key: text }; seen.set(id, norm); continue; }
      if (list) list[list.findIndex(x => x.lang === e.lang)] = norm;
      seen.set(id, norm); continue;
    }
    seen.set(id, norm);
    if (e.match === 'phrase') phrases.push({ ...norm, key: text });
    else { const m = e.match === 'word' ? words : prefixes; const l = m.get(text); if (l) l.push(norm); else m.set(text, [norm]); }
  }
  return ok({ words, prefixes, phrases, size: seen.size });
}

const worse = (a        , b        ) => a.severity !== b.severity ? b.severity - a.severity : a.category < b.category ? -1 : a.category > b.category ? 1 : a.term < b.term ? -1 : a.term > b.term ? 1 : 0;
/** Which listed words are in the text. Entries for other languages are ignored (a word can be rude in Arabic and ordinary in Kurdish). Sorted, worst first, no repeats. */
export function matchLexicon(tokens                   , lex                 , langs                 )           {
  const applies = (e          ) => e.lang === 'any' || langs.includes(e.lang) || langs.includes('unknown');
  const found = new Map                ();
  const add = (e          ) => { found.set(`${e.category}|${e.severity}|${e.term}`, { term: e.term, category: e.category, severity: e.severity }); };
  for (const t of tokens) {
    for (const e of lex.words.get(t) ?? []) if (applies(e)) add(e);
    const cp = Array.from(t);
    for (let k = 3; k <= cp.length; k++) for (const e of lex.prefixes.get(cp.slice(0, k).join('')) ?? []) if (applies(e)) add(e);
  }
  const hay = ' ' + tokens.join(' ') + ' ';
  for (const p of lex.phrases) if (applies(p) && hay.includes(' ' + p.key + ' ')) add(p);
  return Array.from(found.values()).sort(worse);
}

// ───────────────────────── 4. the decision ─────────────────────────

/** How well the classifier knows each language, from its model card: English strong, Arabic medium (F1 about 0.66 to 0.78), Kurdish not listed at all. */
export const COVERAGE                                   = { en: 'strong', ar: 'medium', ckb: 'none', kmr: 'none', other: 'none', unknown: 'none' };

const B = (nudge               , limit               , hold               , block               )        => ({ nudge, limit, hold, block });
const NO = B(null, null, null, null);
/** Starting numbers only. Calibrate each language on your own labelled set (Section 5.6 and `calibrate`). */
export const DEFAULT_THRESHOLDS             = {
  identity: { strong: B(null, null, 0.70, 0.90), medium: B(null, null, 0.75, null), none: NO },
  public: { strong: B(0.60, 0.80, 0.92, 0.98), medium: B(0.70, 0.85, 0.95, null), none: NO },
  private: { strong: B(0.75, 0.95, null, null), medium: B(null, 0.97, null, null), none: NO },
  search: { strong: B(null, 0.80, null, null), medium: B(null, 0.85, null, null), none: NO },
};
export function validateThresholds(t            )                     {
  for (const p of ['identity', 'public', 'private', 'search']         ) for (const c of ['strong', 'medium', 'none']         ) {
    const b = t?.[p]?.[c]; if (!b) return fail('missing');
    let prev = 0;
    for (const v of [b.nudge, b.limit, b.hold, b.block]) {
      if (v === null) continue;
      if (typeof v !== 'number' || !(v <= 1) || v <= prev) return fail('bands');
      prev = v;
    }
  }
  return ok(t);
}

export const DEFAULT_CONFIG             = { thresholds: DEFAULT_THRESHOLDS, guardAllUncovered: true, guardFrom: 0.5 };

const NUDGE = 1, LIMIT = 2, HOLD = 3, BLOCK = 4, ESCALATE = 5;
const LEX_LEVEL                                                                                                                 = {
  threat: [HOLD, BLOCK, BLOCK], hate: [NUDGE, HOLD, BLOCK], harassment: [NUDGE, LIMIT, HOLD], sexual: [NUDGE, LIMIT, HOLD], profanity: [NUDGE, NUDGE, LIMIT],
};
const TARGET_UP = new Set             (['harassment', 'profanity', 'hate']);
const PROFILE_CAP                                    = { identity: BLOCK, public: BLOCK, private: LIMIT, search: LIMIT };

const levelFromScore = (score               , b       )         => {
  if (score === null) return 0;
  if (b.block !== null && score >= b.block) return BLOCK;
  if (b.hold !== null && score >= b.hold) return HOLD;
  if (b.limit !== null && score >= b.limit) return LIMIT;
  if (b.nudge !== null && score >= b.nudge) return NUDGE;
  return 0;
};

/** One decision. Fail open: a wrong or missing signal never blocks anybody (the text is allowed and checked again later), except what the word list or the guard clearly says. */
export function decideText(sig             , ctx             , cfg             = DEFAULT_CONFIG)               {
  const quiet = (reasons          )               => ({ action: 'allow', reasons, needGuard: false, rescan: true, review: false, appealable: false, strike: 'none', supportCard: false, messageKey: null });
  if (!(SURFACES                     ).includes(sig.surface) || !(LANGS                     ).includes(sig.lang) || !Number.isInteger(ctx.strikes) || ctx.strikes < 0) return quiet(['invalid_input']);
  const profile = PROFILE_OF[sig.surface], cov = COVERAGE[sig.lang], bands = cfg.thresholds[profile][cov];
  const reasons           = []; let rescan = false;
  let score                = sig.score;
  if (score !== null && (!Number.isFinite(score) || score < 0 || score > 1)) { score = null; reasons.push('bad_score'); rescan = true; }
  else if (score === null) { reasons.push('no_score'); rescan = true; }
  if (profile === 'search') rescan = false;
  const guard = sig.guard;
  const guardCats = guard ? guard.categories.filter(c => c !== 'self_harm') : [];
  let supportCard = sig.lexicon.some(h => h.category === 'self_harm') || (guard?.categories.includes('self_harm') ?? false);
  if (supportCard) reasons.push('self_harm');

  // child safety: always the strongest answer
  if (sig.lexicon.some(h => h.category === 'minor_sexual') || (guard?.verdict === 'unsafe' && guard.categories.includes('minor_sexual'))) {
    return { action: 'escalate', reasons: [...reasons, 'minor_safety'], needGuard: false, rescan: false, review: true, appealable: false, strike: 'now', supportCard, messageKey: 'mod.block' };
  }

  // the word list
  let lexLevel = 0; let lexSerious = false; let sev3 = false;
  for (const h of sig.lexicon) {
    if (h.category === 'self_harm' || h.category === 'minor_sexual') continue;
    let l = LEX_LEVEL[h.category][h.severity - 1] ;
    if (ctx.targeted && TARGET_UP.has(h.category) && l < BLOCK) { l += 1; if (!reasons.includes('targeted')) reasons.push('targeted'); }
    if (l > lexLevel) lexLevel = l;
    if (h.severity >= 2 && (h.category === 'threat' || h.category === 'hate')) lexSerious = true;
    if (h.severity === 3 && (h.category === 'threat' || h.category === 'hate')) sev3 = true;
  }
  if (lexLevel > 0) reasons.push('lexicon');
  if (profile === 'identity' && sig.lexicon.some(h => h.category !== 'self_harm' && h.category !== 'minor_sexual')) {
    if (lexLevel < BLOCK) lexLevel = BLOCK;
    reasons.push('identity_strict');
  }

  // the model score, then the second opinion
  let scoreLevel = levelFromScore(score, bands);
  let guardFloor = 0;
  if (guard) {
    if (guard.verdict === 'safe') { if (scoreLevel > 0) { scoreLevel -= 1; reasons.push('guard_safe_lowered'); } }
    else if (guard.verdict === 'unsafe' && !(guard.categories.length > 0 && guardCats.length === 0)) {
      guardFloor = HOLD;   // the second model alone never blocks: it sends the text to a person
      if (scoreLevel > 0 && scoreLevel < BLOCK) scoreLevel += 1;
      reasons.push('guard_unsafe');
    } else if (guard.verdict === 'controversial') { guardFloor = NUDGE; reasons.push('guard_controversial'); }
  }
  if (scoreLevel > 0) reasons.push('score');

  let level = Math.max(lexLevel, scoreLevel, guardFloor);
  if (ctx.strikes >= 3 && level >= NUDGE && level < BLOCK) { level += 1; reasons.push('strikes'); }
  const cap = PROFILE_CAP[profile];
  if (level > cap) { level = cap; reasons.push('profile_cap'); }
  const action = ACTIONS[level] ;

  // should the second-opinion model be asked?
  let needGuard = false;
  if (guard === null && profile !== 'search') {
    const realHits = sig.lexicon.some(h => h.category !== 'self_harm');
    if (cov === 'none') needGuard = (cfg.guardAllUncovered && profile !== 'private') || realHits || (score !== null && score >= cfg.guardFrom);
    else needGuard = (scoreLevel >= LIMIT && scoreLevel <= HOLD && lexLevel < BLOCK) || (lexLevel >= HOLD && lexLevel < BLOCK && score !== null && scoreLevel < LIMIT);
  }
  const review = level >= HOLD || (level >= LIMIT && (cov !== 'strong' || lexSerious));
  const strike                         = level >= BLOCK && profile !== 'identity' ? (sev3 ? 'now' : 'after_review') : level === HOLD ? 'after_review' : 'none';
  const messageKey = profile === 'search' || level === 0 ? null : level === NUDGE ? 'mod.nudge' : level === LIMIT ? 'mod.limited' : level === HOLD ? 'mod.hold' : profile === 'identity' ? 'mod.blockName' : 'mod.block';
  return { action, reasons, needGuard, rescan, review, appealable: level >= LIMIT, strike, supportCard, messageKey };
}

// ───────────────────────── 5. measuring and calibrating (offline, on your own labelled set) ─────────────────────────

const ratio = (a        , b        )                => (b === 0 ? null : a / b);
/** Flag everything with score at or above the threshold, and count. `fpr` is the share of harmless texts that were flagged. */
export function evaluate(samples                   , threshold        )             {
  let tp = 0, fp = 0, fn = 0, tn = 0;
  for (const s of samples) { const flag = s.score >= threshold; if (flag && s.toxic) tp++; else if (flag) fp++; else if (s.toxic) fn++; else tn++; }
  const precision = ratio(tp, tp + fp), recall = ratio(tp, tp + fn);
  const f1 = precision === null || recall === null || precision + recall === 0 ? null : (2 * precision * recall) / (precision + recall);
  return { tp, fp, fn, tn, precision, recall, f1, fpr: ratio(fp, fp + tn) };
}
/** The LOWEST threshold that still reaches the wanted precision with at least `minPositives` correct flags. Lower means more caught. */
export function calibrate(samples                   , targetPrecision        , minPositives        )                                                                                           {
  if (!Array.isArray(samples) || samples.length === 0) return fail('no_samples');
  if (!(targetPrecision > 0 && targetPrecision <= 1) || !Number.isInteger(minPositives) || minPositives < 1) return fail('bad_target');
  if (samples.some(s => typeof s.score !== 'number' || !(s.score >= 0 && s.score <= 1))) return fail('bad_score');
  const sorted = [...samples].sort((a, b) => b.score - a.score);
  const totalToxic = sorted.filter(s => s.toxic).length;
  let tp = 0, fp = 0, best                                                                                          = null;
  for (let i = 0; i < sorted.length;) {
    const v = sorted[i] .score;
    while (i < sorted.length && sorted[i] .score === v) { if (sorted[i] .toxic) tp++; else fp++; i++; }
    const precision = tp / (tp + fp);
    if (precision >= targetPrecision && tp >= minPositives) best = { threshold: v, precision, recall: ratio(tp, totalToxic), flagged: tp + fp };
  }
  return best ? ok(best) : fail('no_threshold');
}
