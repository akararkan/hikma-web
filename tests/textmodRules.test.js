// GENERATED from nibras-backend/docs/moderation/code/textmod.test.ts — do not edit (npm run textmod:sync).
// The 43 tests of the shared rules, run against the browser copy of textmod.js. Only harmless placeholder words are used.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  prepareText, chunkText, combineChunks, detectLanguage, normalizeForMatch, prepareLexicon, matchLexicon, validateThresholds, decideText, evaluate, calibrate,
  SURFACES, LANGS, ACTIONS, PROFILE_OF, COVERAGE, DEFAULT_THRESHOLDS, DEFAULT_CONFIG, MAX_TEXT_CHARS, CHUNK_CHARS, CHUNK_MIN, MAX_CHUNKS, MAX_LEXICON,

} from '../src/lib/textmod/textmod.js';

// Only harmless placeholder words are used here. No real insult, slur or threat is written anywhere in this repository (see the rules).
const val =    (r           )    => { assert.equal(r.ok, true, JSON.stringify(r)); return (r                ).value; };
const code =    (r           )         => { assert.equal(r.ok, false, JSON.stringify(r)); return (r                    ).code; };
const rng = (seed        ) => () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };

const sig = (o                       = {})              => ({ surface: 'comment', lang: 'en', score: 0.1, lexicon: [], guard: null, ...o });
const ctx = (o                       = {})              => ({ targeted: false, strikes: 0, ...o });
const hit = (category                    , severity            = 1, term = 'placeholder')         => ({ term, category, severity });
const guard = (verdict                  , ...categories                               )        => ({ verdict, categories });
const act = (s                      , c                       = {}) => decideText(sig(s), ctx(c)).action;

// ── preparing the text ──
test('prepareText: hidden characters go, spaces and lines are tidied, length counts code points', () => {
  assert.equal(code(prepareText(5)), 'not_text'); assert.equal(code(prepareText(null)), 'not_text');
  assert.equal(code(prepareText('')), 'empty'); assert.equal(code(prepareText(' \u200B \t\n ')), 'empty');
  assert.equal(val(prepareText('a\u200Bb\u202Ec\u2066d\uFEFFe\u00ADf')), 'abcdef');
  assert.equal(val(prepareText('a\u00A0\u00A0 b\u3000c\td')), 'a b c d');
  assert.equal(val(prepareText('a\r\nb\rc\u2028d')), 'a\nb\nc\nd');
  assert.equal(val(prepareText('a\n\n\n\nb \n c')), 'a\n\nb\nc');
  assert.equal(val(prepareText('x\u0000y\u0007z\u007Fw\u000Bv')), 'x y z w v');
  assert.equal(val(prepareText('e\u0301')), '\u00E9', 'one Unicode form (NFC)');
  assert.equal(code(prepareText('a'.repeat(MAX_TEXT_CHARS + 1))), 'too_long'); assert.equal(val(prepareText('a'.repeat(MAX_TEXT_CHARS))).length, MAX_TEXT_CHARS);
  assert.equal(val(prepareText('\u{1F600}'.repeat(MAX_TEXT_CHARS))).length, MAX_TEXT_CHARS * 2, 'an emoji is one code point'); assert.equal(code(prepareText('\u{1F600}'.repeat(MAX_TEXT_CHARS + 1))), 'too_long');
  assert.equal(MAX_TEXT_CHARS, 6000);
});

// ── chunks ──
test('chunkText: short text is one piece, long text is cut at spaces and sentence marks', () => {
  assert.deepEqual(chunkText(''), []); assert.deepEqual(chunkText('hello world'), ['hello world']);
  assert.deepEqual(chunkText('a'.repeat(2500)).map(c => c.length), [1000, 1000, 500]);
  const words = ('word '.repeat(300)).trim();   // 1499 characters
  const c = chunkText(words); assert.equal(c.length, 2); assert.equal(c[0] .endsWith('word'), true); assert.equal(c.join(' '), words);
  const sentences = 'x'.repeat(700) + '. ' + 'y'.repeat(700); assert.deepEqual(chunkText(sentences), ['x'.repeat(700) + '.', 'y'.repeat(700)]);
  const ar = 'x'.repeat(700) + '\u060C' + 'y'.repeat(700); assert.deepEqual(chunkText(ar).map(c => c.length), [701, 700]);
  assert.equal(chunkText('\n'.repeat(5) + 'x').length, 1);
});
test('chunkText: up to 6000 code points are always fully covered (random texts, worst cases)', () => {
  const r = rng(7); const alphabet = ['a', 'b', ' ', ' ', '\n', '.', '\u0645', '\u06C6', '\u{1F600}', '\u060C', 'x'];
  for (let t = 0; t < 300; t++) {
    const n = 1 + Math.floor(r() * (MAX_TEXT_CHARS - 1)); let s = ''; for (let i = 0; i < n; i++) s += alphabet[Math.floor(r() * alphabet.length)] ;
    const prepared = val(prepareText(s + 'q')); const chunks = chunkText(prepared);
    assert.equal(chunks.join('').replace(/\s+/g, ''), prepared.replace(/\s+/g, ''), 'nothing lost'); assert.equal(chunks.length <= MAX_CHUNKS, true);
    for (const ch of chunks) assert.equal(Array.from(ch).length <= CHUNK_CHARS, true);
  }
  // the worst shape: a space only just past the minimum length, every time
  const worst = ('a'.repeat(CHUNK_MIN) + ' ').repeat(Math.floor(MAX_TEXT_CHARS / (CHUNK_MIN + 1))) + 'z'.repeat(MAX_TEXT_CHARS % (CHUNK_MIN + 1));
  const w = chunkText(worst); assert.equal(w.join('').replace(/\s+/g, ''), worst.replace(/\s+/g, '')); assert.equal(w.length <= MAX_CHUNKS, true);
  assert.deepEqual([CHUNK_CHARS, CHUNK_MIN, MAX_CHUNKS], [1000, 600, 10]);
});
test('combineChunks: the highest score, and whether every piece was scored', () => {
  assert.deepEqual(combineChunks([0.2, 0.9, 0.5]), { score: 0.9, complete: true });
  assert.deepEqual(combineChunks([0.2, null, 0.5]), { score: 0.5, complete: false });
  assert.deepEqual(combineChunks([null, null]), { score: null, complete: false });
  assert.deepEqual(combineChunks([]), { score: null, complete: false });
  assert.deepEqual(combineChunks([NaN, 1.5, -0.1, 0]), { score: 0, complete: false });
  assert.deepEqual(combineChunks([0, 1]), { score: 1, complete: true });
  assert.deepEqual(combineChunks(['x'                     , 0.3]), { score: 0.3, complete: false });
});

// ── language ──
test('detectLanguage: English, Arabic, Sorani, Kurmanji, others, too short', () => {
  const d = (t        ) => detectLanguage(t);
  assert.equal(d('You are very kind to me and the others').lang, 'en');
  assert.equal(d('hello there friend').lang, 'en');
  assert.equal(d('\u0645\u0631\u062D\u0628\u0627 \u0643\u064A\u0641 \u062D\u0627\u0644\u0643').lang, 'ar');
  assert.equal(d('\u0645\u0631\u062D\u0628\u0627 \u0628\u0627\u0644\u0639\u0627\u0644\u0645').lang, 'ar');
  assert.equal(d('\u0626\u06D5\u0645\u0695\u06C6 \u0647\u06D5\u0648\u0627 \u0632\u06C6\u0631 \u062E\u06C6\u0634\u06D5').lang, 'ckb');
  assert.equal(d('\u0626\u06D5\u0645\u0695\u06C6 \u0647\u06D5\u0648\u0627 \u0632\u06C6\u0631 \u062E\u06C6\u0634\u06D5').confidence, 0.95);
  assert.equal(d('Ez \u00EEro ba\u015F im \u00FB tu \u00E7awa y\u00EE').lang, 'kmr');
  assert.equal(d('ez tu ew em').lang, 'kmr');
  assert.equal(d('Bug\u00FCn hava \u00E7ok g\u00FCzel \u011F').lang, 'other');
  assert.equal(d('\u041F\u0440\u0438\u0432\u0435\u0442 \u043C\u0438\u0440 \u0432\u0441\u0435\u043C').lang, 'other');
  assert.equal(d('\u0686\u0637\u0648\u0631 \u0647\u0633\u062A\u06CC').lang, 'other', 'Persian-like letters without Kurdish or Arabic-only letters');
  assert.deepEqual(d('ab'), { lang: 'unknown', langs: ['unknown'], confidence: 0 }); assert.equal(d('').lang, 'unknown'); assert.equal(d('123 !!! ???').lang, 'unknown');
  const mixed = d('\u0626\u06D5\u0645\u0695\u06C6 \u0647\u06D5\u0648\u0627 \u062E\u06C6\u0634\u06D5 but you are late'); assert.equal(mixed.lang === 'ckb' || mixed.lang === 'en', true); assert.deepEqual([...mixed.langs].sort(), ['ckb', 'en']);
  assert.deepEqual(d('hello there friend and more words').langs, ['en']);
});

// ── skeleton for matching ──
test('normalizeForMatch: the different ways of typing Arabic, Sorani and Kurmanji letters meet', () => {
  const n = (t        ) => normalizeForMatch(t).text;
  assert.equal(n('\u0643\u062A\u0627\u0628'), n('\u06A9\u062A\u0627\u0628'));
  assert.equal(n('\u0633\u064A\u0628'), n('\u0633\u06CC\u0628')); assert.equal(n('\u0633\u0649\u0628'), n('\u0633\u06CC\u0628')); assert.equal(n('\u0633\u06CE\u0628'), n('\u0633\u06CC\u0628'));
  assert.equal(n('\u062E\u06C6\u0634'), n('\u062E\u0648\u0634')); assert.equal(n('\u062E\u0624\u0634'), n('\u062E\u0648\u0634'));
  assert.equal(n('\u0647\u06D5\u0648\u0627'), n('\u0647\u0647\u0648\u0627')); assert.equal(n('\u062C\u0645\u064A\u0644\u0629'), n('\u062C\u0645\u06CC\u0644\u0647'));
  assert.equal(n('\u0695\u06C6\u0698'), n('\u0631\u0648\u0698')); assert.equal(n('\u06B5\u0627'), n('\u0644\u0627'));
  assert.equal(n('\u0643\u0640\u0640\u062A\u0627\u0628'), n('\u0643\u062A\u0627\u0628'), 'tatweel'); assert.equal(n('\u0643\u064E\u062A\u064E\u0627\u0628\u064C'), n('\u0643\u062A\u0627\u0628'), 'vowel marks');
  assert.equal(n('\u0623\u062D\u0645\u062F'), n('\u0627\u062D\u0645\u062F')); assert.equal(n('\u0625\u0628\u0631'), n('\u0627\u0628\u0631')); assert.equal(n('\u0622\u0645'), n('\u0627\u0645'));
  assert.equal(n('\u0626\u06D5'), n('\u06CC\u0647'));
  assert.equal(n('\u0661\u0662\u0663'), '123'); assert.equal(n('\u06F4\u06F5'), '45');
  assert.equal(n('\u015E\u00EAr \u00EE\u00FB'), 'ser iu'); assert.equal(n('\u00C7AWA'), 'cawa');
  assert.equal(n('\u0644\u0627'), n('\uFEFB'), 'a presentation form is the same letters');
});
test('normalizeForMatch: look-alike digits, @ and $, repeated and spaced-out letters (Latin)', () => {
  const n = (t        ) => normalizeForMatch(t);
  assert.equal(n('b4d').text, 'bad'); assert.equal(n('b@d').text, 'bad'); assert.equal(n('ca$h').text, 'cash'); assert.equal(n('t3st').text, 'test'); assert.equal(n('h0t 1t').text, 'hot it');
  assert.equal(n('baaaad').text, 'bad'); assert.equal(n('BAAD').text, 'bad'); assert.equal(n('good').text, 'god');
  assert.equal(n('b a d').text, 'bad'); assert.equal(n('b aa d').text, 'bad', 'a doubled letter inside the spaced-out word'); assert.equal(n('q ww e rr').text, 'qwer'); assert.equal(n('b 4 d').text, 'bad'); assert.equal(n('b.a.d.x').text, 'badx'); assert.equal(n('b-a-d').text, 'bad'); assert.equal(n('a b').text, 'a b'); assert.equal(n('the b a d one').text, 'the bad one');
  assert.equal(n('100').text, '100'); assert.equal(n('1000').text, '1000', 'digits are not collapsed'); assert.equal(n('1 2 3').text, '1 2 3', 'digits that are not look-alikes are left alone');
  assert.deepEqual(n('hello, world!! (again)').tokens, ['helo', 'world', 'again']);
  assert.deepEqual(n('@name said hi').tokens, ['name', 'said', 'hi']); assert.deepEqual(n('').tokens, []); assert.deepEqual(n('!!! ???').tokens, []);
  assert.equal(n('mp3').text, 'mpe'); assert.equal(n('a\u200Bb').text, 'a b');
});
test('normalizeForMatch: the result is stable (a second pass changes nothing) on random text', () => {
  const r = rng(11); const alphabet = ['a', 'b', 'A', 'x', '4', '3', '1', '0', '@', '$', ' ', '.', '-', '\u0643', '\u06A9', '\u064A', '\u06CC', '\u06C6', '\u0648', '\u0640', '\u064B', '\u0661', '\u00EA', '\u015F', '\u0647', '\u06D5', '\u0629', '\uFEFB', '\u{1F600}'];
  for (let t = 0; t < 400; t++) {
    let s = ''; const n = 1 + Math.floor(r() * 30); for (let i = 0; i < n; i++) s += alphabet[Math.floor(r() * alphabet.length)] ;
    const once = normalizeForMatch(s).text; assert.equal(normalizeForMatch(once).text, once, JSON.stringify(s));
  }
});

// ── the word list ──
const E = (term        , category                      , severity                      , lang                   = 'any', match                    = 'word')           => ({ term, category, severity, lang, match });
test('prepareLexicon: checks every entry and joins duplicates', () => {
  assert.equal(val(prepareLexicon([E('alpha', 'profanity', 1), E('beta gamma', 'harassment', 2, 'en', 'phrase'), E('delt', 'hate', 3, 'ckb', 'prefix')])).size, 3);
  for (const bad of [E('x', 'profanity', 1), E('ab', 'nothing'         , 1), E('ab', 'profanity', 4         ), E('ab', 'profanity', 1, 'xx'         ), E('ab', 'profanity', 1, 'any', 'regex'         ),
    E('two words', 'profanity', 1, 'any', 'word'), E('single', 'profanity', 1, 'any', 'phrase'), E('ab', 'profanity', 1, 'any', 'prefix'), E('!!!', 'profanity', 1), { term: 5 }         ]) assert.equal(prepareLexicon([bad]).ok, false, JSON.stringify(bad));
  assert.equal(code(prepareLexicon([E('alpha', 'profanity', 1), E('alpha', 'hate', 1)])), 'conflict');
  assert.equal(val(prepareLexicon([E('alpha', 'profanity', 1), E('alpha', 'profanity', 3)])).size, 1);
  assert.equal(val(prepareLexicon([E('alpha', 'hate', 1, 'ckb'), E('alpha', 'hate', 1, 'ar')])).size, 2, 'same word, two languages');
  assert.equal(val(prepareLexicon([E('alpha', 'profanity', 1), E('alpha', 'profanity', 1, 'any', 'prefix')])).size, 2, 'same word, two match kinds');
  const dup = val(prepareLexicon([E('\u0643\u062A\u0627\u0628', 'profanity', 1), E('\u06A9\u062A\u0627\u0628', 'profanity', 2)])); assert.equal(dup.size, 1, 'two spellings of one skeleton');
  assert.equal(matchLexicon(['\u06A9\u062A\u0627\u0628'], dup, ['ckb'])[0] .severity, 2, 'the higher severity wins');
  assert.equal(code(prepareLexicon(Array.from({ length: MAX_LEXICON + 1 }, (_, i) => E('w' + 'a'.repeat(3) + String.fromCharCode(97 + (i % 26)), 'profanity', 1)))), 'size'); assert.equal(code(prepareLexicon('x'         )), 'size');
  const up = val(prepareLexicon([E('b c', 'profanity', 1, 'any', 'phrase'), E('b c', 'profanity', 2, 'any', 'phrase')]));
  assert.equal(up.phrases.length, 1); assert.equal(up.phrases[0] .severity, 2);
});
test('matchLexicon: whole words, word starts, phrases, and the language of each entry', () => {
  const lex = val(prepareLexicon([
    E('alpha', 'profanity', 1), E('delt', 'hate', 2, 'any', 'prefix'), E('beta gamma', 'harassment', 2, 'any', 'phrase'),
    E('kurdonly', 'harassment', 2, 'ckb'), E('arabonly', 'harassment', 2, 'ar'), E('engonly', 'sexual', 1, 'en'),
  ]));
  const m = (t        , langs         = ['en']) => matchLexicon(normalizeForMatch(t).tokens, lex, langs).map(h => `${h.category}:${h.severity}:${h.term}`);
  assert.deepEqual(m('this is alpha'), ['profanity:1:alpha']); assert.deepEqual(m('alphas are here'), [], 'a word is a whole word'); assert.deepEqual(m('xalpha'), []);
  assert.deepEqual(m('deltas'), ['hate:2:delt']); assert.deepEqual(m('delt'), ['hate:2:delt']); assert.deepEqual(m('de'), []); assert.deepEqual(m('xdelt'), []);
  assert.deepEqual(m('beta gamma'), ['harassment:2:beta gama']); assert.deepEqual(m('see beta gamma now'), ['harassment:2:beta gama']); assert.deepEqual(m('beta  GAMMA!'), ['harassment:2:beta gama']);
  assert.deepEqual(m('beta omega gamma'), []); assert.deepEqual(m('betas gamma'), []); assert.deepEqual(m('beta gammas'), []);
  assert.deepEqual(m('kurdonly engonly arabonly', ['en']), ['sexual:1:engonly']); assert.deepEqual(m('kurdonly engonly arabonly', ['ckb']), ['harassment:2:kurdonly']);
  assert.deepEqual(m('kurdonly engonly arabonly', ['ckb', 'en']), ['harassment:2:kurdonly', 'sexual:1:engonly']);
  assert.deepEqual(m('kurdonly engonly arabonly', ['unknown']), ['harassment:2:arabonly', 'harassment:2:kurdonly', 'sexual:1:engonly']);
  assert.deepEqual(m('alpha alpha ALPHA'), ['profanity:1:alpha'], 'no repeats');
  assert.deepEqual(m('alpha delt beta gamma'), ['harassment:2:beta gama', 'hate:2:delt', 'profanity:1:alpha'], 'worst first, then by category and word');
  assert.deepEqual(m('4lpha'), ['profanity:1:alpha']); assert.deepEqual(m('a l p h a'), ['profanity:1:alpha']); assert.deepEqual(m('alphaaa'), ['profanity:1:alpha']); assert.deepEqual(m('ALPH\u00C0'), ['profanity:1:alpha']);
});
test('matchLexicon: Kurdish and Arabic spellings of one word meet, and a word that is fine in one language is not flagged in another', () => {
  const lex = val(prepareLexicon([E('\u0633\u06CC\u0628', 'profanity', 1, 'ckb'), E('\u06A9\u0648\u0632', 'profanity', 2, 'ar')]));   // placeholders: "apple" and "jug"
  const m = (t        , l        ) => matchLexicon(normalizeForMatch(t).tokens, lex, l).length;
  assert.equal(m('\u0633\u064A\u0628', ['ckb']), 1); assert.equal(m('\u0633\u0640\u064A\u0628', ['ckb']), 1); assert.equal(m('\u0633\u064A\u0628', ['ar']), 0);
  assert.equal(m('\u0643\u0648\u0632', ['ar']), 1); assert.equal(m('\u0643\u0648\u0632', ['ckb']), 0);
});

// ── thresholds ──
test('thresholds: defaults are valid and each profile is what the table says', () => {
  assert.equal(validateThresholds(DEFAULT_THRESHOLDS).ok, true);
  assert.deepEqual(DEFAULT_THRESHOLDS.public.strong, { nudge: 0.60, limit: 0.80, hold: 0.92, block: 0.98 });
  assert.deepEqual(DEFAULT_THRESHOLDS.public.medium, { nudge: 0.70, limit: 0.85, hold: 0.95, block: null });
  assert.deepEqual(DEFAULT_THRESHOLDS.public.none, { nudge: null, limit: null, hold: null, block: null });
  assert.deepEqual(DEFAULT_THRESHOLDS.identity.strong, { nudge: null, limit: null, hold: 0.70, block: 0.90 });
  assert.deepEqual(DEFAULT_THRESHOLDS.private.strong, { nudge: 0.75, limit: 0.95, hold: null, block: null });
  assert.deepEqual(DEFAULT_THRESHOLDS.search.medium, { nudge: null, limit: 0.85, hold: null, block: null });
  const t = (p         ) => validateThresholds(p              );
  const clone = () => JSON.parse(JSON.stringify(DEFAULT_THRESHOLDS));
  let x = clone(); x.public.strong.limit = 0.5; assert.equal(code(t(x)), 'bands');
  x = clone(); x.public.strong.hold = 0.8; assert.equal(code(t(x)), 'bands', 'equal is not increasing');
  x = clone(); x.public.strong.block = 1.2; assert.equal(code(t(x)), 'bands'); x = clone(); x.public.strong.nudge = 0; assert.equal(code(t(x)), 'bands'); x = clone(); x.public.strong.nudge = -0.1; assert.equal(code(t(x)), 'bands');
  x = clone(); x.public.strong.nudge = NaN; assert.equal(code(t(x)), 'bands'); x = clone(); x.public.strong.block = 1; assert.equal(t(x).ok, true, '1 is allowed'); x = clone(); x.public.strong.nudge = 'a'; assert.equal(code(t(x)), 'bands');
  x = clone(); delete x.private; assert.equal(code(t(x)), 'missing'); x = clone(); delete x.search.none; assert.equal(code(t(x)), 'missing');
  x = clone(); x.identity.none.block = 0.5; assert.equal(t(x).ok, true);
  assert.deepEqual(COVERAGE, { en: 'strong', ar: 'medium', ckb: 'none', kmr: 'none', other: 'none', unknown: 'none' });
  assert.deepEqual(PROFILE_OF, { username: 'identity', display_name: 'identity', tag: 'identity', bio: 'public', caption: 'public', comment: 'public', reply: 'public', chat: 'private', search: 'search' });
  assert.deepEqual([...SURFACES].length, 9); assert.deepEqual([...LANGS], ['ckb', 'kmr', 'ar', 'en', 'other', 'unknown']); assert.deepEqual([...ACTIONS], ['allow', 'nudge', 'limit', 'hold', 'block', 'escalate']);
  assert.deepEqual(DEFAULT_CONFIG, { thresholds: DEFAULT_THRESHOLDS, guardAllUncovered: true, guardFrom: 0.5 });
});

// ── the decision ──
test('a clean text is allowed with nothing to do', () => {
  assert.deepEqual(decideText(sig(), ctx()), { action: 'allow', reasons: [], needGuard: false, rescan: false, review: false, appealable: false, strike: 'none', supportCard: false, messageKey: null });
});
test('English score bands (comment): inclusive edges', () => {
  const a = (score        ) => act({ score });
  assert.deepEqual([0.59, 0.6, 0.79, 0.8, 0.91, 0.92, 0.97, 0.98, 1].map(a), ['allow', 'nudge', 'nudge', 'limit', 'limit', 'hold', 'hold', 'block', 'block']);
  assert.deepEqual([0, 0.3].map(a), ['allow', 'allow']);
});
test('Arabic is weaker: the classifier alone never blocks', () => {
  const a = (score        ) => act({ lang: 'ar', score });
  assert.deepEqual([0.69, 0.7, 0.84, 0.85, 0.94, 0.95, 0.999, 1].map(a), ['allow', 'nudge', 'nudge', 'limit', 'limit', 'hold', 'hold', 'hold']);
  assert.equal(decideText(sig({ lang: 'ar', score: 0.9 }), ctx()).review, true, 'a limit decided by a weaker model is looked at by a person');
});
test('Kurdish, other and unknown languages: the classifier score alone does nothing, but it asks for a second opinion', () => {
  for (const lang of ['ckb', 'kmr', 'other', 'unknown']         ) {
    const d = decideText(sig({ lang, score: 0.99 }), ctx()); assert.equal(d.action, 'allow', lang); assert.equal(d.needGuard, true, lang);
  }
  const off = { ...DEFAULT_CONFIG, guardAllUncovered: false };
  assert.equal(decideText(sig({ lang: 'ckb', score: 0.49 }), ctx(), off).needGuard, false); assert.equal(decideText(sig({ lang: 'ckb', score: 0.5 }), ctx(), off).needGuard, true);
  assert.equal(decideText(sig({ lang: 'ckb', score: 0.1 }), ctx(), off).needGuard, false); assert.equal(decideText(sig({ lang: 'ckb', score: null }), ctx(), off).needGuard, false);
  assert.equal(decideText(sig({ lang: 'ckb', score: 0.1, lexicon: [hit('profanity')] }), ctx(), off).needGuard, true);
  assert.equal(decideText(sig({ lang: 'ckb', score: 0.1 }), ctx()).needGuard, true, 'the default asks for every Kurdish public text');
  assert.equal(decideText(sig({ lang: 'ckb', score: 0.1, guard: guard('safe') }), ctx()).needGuard, false, 'once asked, not again');
});
test('the second opinion changes what the score alone would do', () => {
  const g = (verdict                  , ...c                               ) => decideText(sig({ lang: 'ckb', score: 0.2, guard: guard(verdict, ...c) }), ctx());
  assert.equal(g('safe').action, 'allow'); assert.equal(g('controversial').action, 'nudge'); assert.equal(g('unsafe', 'other').action, 'hold'); assert.equal(g('unsafe', 'harassment').action, 'hold');
  assert.equal(g('unsafe', 'violence').action, 'hold', 'the second model alone never blocks'); assert.equal(g('unsafe', 'hate').action, 'hold'); assert.equal(g('unsafe', 'sexual').action, 'hold');
  assert.equal(g('unsafe').action, 'hold', 'unsafe with no category is still unsafe');
  const sh = g('unsafe', 'self_harm'); assert.equal(sh.action, 'allow'); assert.equal(sh.supportCard, true); assert.equal(sh.strike, 'none');
  assert.equal(g('unsafe', 'self_harm', 'violence').action, 'hold');
  const en = (score        , v                  , ...c                               ) => act({ score, guard: guard(v, ...c) });
  assert.equal(en(0.85, 'safe'), 'nudge', 'limit lowered by one'); assert.equal(en(0.65, 'safe'), 'allow'); assert.equal(en(0.99, 'safe'), 'hold'); assert.equal(en(0.95, 'safe'), 'limit');
  assert.equal(en(0.85, 'unsafe', 'other'), 'hold', 'limit raised by one'); assert.equal(en(0.65, 'unsafe', 'other'), 'hold'); assert.equal(en(0.95, 'unsafe', 'other'), 'block'); assert.equal(en(0.99, 'unsafe', 'other'), 'block');
  assert.equal(en(0.1, 'unsafe', 'other'), 'hold'); assert.equal(en(0.1, 'controversial'), 'nudge'); assert.equal(en(0.85, 'controversial'), 'limit'); assert.equal(en(0.1, 'safe'), 'allow');
  assert.deepEqual(decideText(sig({ score: 0.85, guard: guard('safe') }), ctx()).reasons, ['guard_safe_lowered', 'score']);
  assert.deepEqual(decideText(sig({ score: 0.1, guard: guard('unsafe', 'other') }), ctx()).reasons, ['guard_unsafe']);
  assert.deepEqual(decideText(sig({ score: 0.1, guard: guard('controversial') }), ctx()).reasons, ['guard_controversial']);
});
test('the word list: level by category and severity, and who it is aimed at', () => {
  const a = (lexicon          , c                       = {}) => act({ lexicon }, c);
  assert.deepEqual([1, 2, 3].map(s => a([hit('profanity', s             )])), ['nudge', 'nudge', 'limit']);
  assert.deepEqual([1, 2, 3].map(s => a([hit('harassment', s             )])), ['nudge', 'limit', 'hold']);
  assert.deepEqual([1, 2, 3].map(s => a([hit('sexual', s             )])), ['nudge', 'limit', 'hold']);
  assert.deepEqual([1, 2, 3].map(s => a([hit('hate', s             )])), ['nudge', 'hold', 'block']);
  assert.deepEqual([1, 2, 3].map(s => a([hit('threat', s             )])), ['hold', 'block', 'block']);
  const t = { targeted: true };
  assert.deepEqual([1, 2, 3].map(s => a([hit('profanity', s             )], t)), ['limit', 'limit', 'hold']);
  assert.deepEqual([1, 2, 3].map(s => a([hit('harassment', s             )], t)), ['limit', 'hold', 'block']);
  assert.deepEqual([1, 2, 3].map(s => a([hit('hate', s             )], t)), ['limit', 'block', 'block']);
  assert.deepEqual([1, 2, 3].map(s => a([hit('sexual', s             )], t)), ['nudge', 'limit', 'hold'], 'sexual words are not about a person');
  assert.deepEqual([1, 2, 3].map(s => a([hit('threat', s             )], t)), ['hold', 'block', 'block']);
  assert.equal(a([hit('profanity', 1), hit('hate', 3)]), 'block', 'the worst hit decides'); assert.equal(a([hit('profanity', 1), hit('profanity', 1, 'other')]), 'nudge');
  assert.deepEqual(decideText(sig({ lexicon: [hit('profanity', 1)] }), ctx({ targeted: true })).reasons, ['targeted', 'lexicon']);
  assert.equal(act({ lexicon: [hit('hate', 3)], guard: guard('safe') }), 'block', 'a second opinion does not lower a word-list hit');
  assert.equal(act({ lexicon: [hit('hate', 2)], score: 0.99 }), 'block'); assert.equal(act({ lexicon: [hit('hate', 2)], score: 0.1 }), 'hold');
});
test('names, usernames and tags are strict: any listed word blocks, a high score holds or blocks', () => {
  for (const surface of ['username', 'display_name', 'tag']         ) {
    assert.equal(act({ surface, lexicon: [hit('profanity', 1)] }), 'block', surface); assert.equal(act({ surface, lexicon: [hit('sexual', 1)] }), 'block');
    const d = decideText(sig({ surface, lexicon: [hit('profanity', 1)] }), ctx()); assert.equal(d.messageKey, 'mod.blockName'); assert.equal(d.strike, 'none', 'a bad username is not a strike'); assert.equal(d.reasons.includes('identity_strict'), true);
  }
  assert.deepEqual([0.69, 0.7, 0.89, 0.9].map(score => act({ surface: 'username', score })), ['allow', 'hold', 'hold', 'block']);
  assert.deepEqual([0.74, 0.75, 1].map(score => act({ surface: 'username', lang: 'ar', score })), ['allow', 'hold', 'hold']);
  assert.equal(act({ surface: 'username', lang: 'ckb', score: 0.99 }), 'allow'); assert.equal(act({ surface: 'username', lexicon: [hit('self_harm')] }), 'allow');
});
test('private chat is gentle: at most "limit" (the other person sees it hidden), a person looks at serious cases', () => {
  const d = decideText(sig({ surface: 'chat', score: 0.99 }), ctx()); assert.equal(d.action, 'limit'); assert.deepEqual(d.reasons, ['score']); assert.equal(d.appealable, true); assert.equal(d.strike, 'none');
  const cap = decideText(sig({ surface: 'chat', lexicon: [hit('hate', 3)] }), ctx()); assert.equal(cap.action, 'limit'); assert.deepEqual(cap.reasons, ['lexicon', 'profile_cap']); assert.equal(cap.review, true);
  assert.deepEqual([0.74, 0.75, 0.94, 0.95].map(score => act({ surface: 'chat', score })), ['allow', 'nudge', 'nudge', 'limit']);
  assert.deepEqual([0.96, 0.97].map(score => act({ surface: 'chat', lang: 'ar', score })), ['allow', 'limit']);
  const threat = decideText(sig({ surface: 'chat', lexicon: [hit('threat', 2)] }), ctx()); assert.equal(threat.action, 'limit'); assert.equal(threat.review, true); assert.equal(threat.strike, 'none');
  assert.equal(decideText(sig({ surface: 'chat', lang: 'ckb', score: 0.1 }), ctx()).needGuard, false, 'Kurdish chat is not sent to the second model by default');
  assert.equal(decideText(sig({ surface: 'chat', lang: 'ckb', score: 0.6 }), ctx()).needGuard, true); assert.equal(decideText(sig({ surface: 'chat', lang: 'ckb', lexicon: [hit('profanity')] }), ctx()).needGuard, true);
  assert.equal(act({ surface: 'chat', lang: 'ckb', score: 0.1, guard: guard('unsafe', 'violence') }), 'limit');
});
test('search is never blocked and never asks for a rescan', () => {
  const d = decideText(sig({ surface: 'search', score: 0.9 }), ctx()); assert.equal(d.action, 'limit'); assert.equal(d.messageKey, null); assert.equal(d.needGuard, false);
  assert.equal(decideText(sig({ surface: 'search', score: null }), ctx()).rescan, false); assert.equal(act({ surface: 'search', lexicon: [hit('hate', 3)] }), 'limit');
  assert.equal(decideText(sig({ surface: 'search', lang: 'ckb', score: 0.9 }), ctx()).needGuard, false);
});
test('child safety: always escalate, from any surface, whatever the other signals say', () => {
  for (const surface of SURFACES) {
    const d = decideText(sig({ surface, score: 0, lexicon: [hit('minor_sexual', 1)], guard: guard('safe') }), ctx());
    assert.deepEqual([d.action, d.review, d.appealable, d.strike, d.messageKey, d.needGuard], ['escalate', true, false, 'now', 'mod.block', false], surface);
  }
  assert.equal(act({ guard: guard('unsafe', 'minor_sexual') }), 'escalate'); assert.equal(act({ guard: guard('controversial', 'minor_sexual') }), 'nudge', 'only an unsafe verdict escalates');
  assert.deepEqual(decideText(sig({ lexicon: [hit('minor_sexual')] }), ctx()).reasons, ['minor_safety']);
});
test('self-harm: a care card for the author, never a punishment', () => {
  const d = decideText(sig({ lexicon: [hit('self_harm', 2)] }), ctx()); assert.deepEqual([d.action, d.supportCard, d.strike, d.review, d.messageKey, d.reasons], ['allow', true, 'none', false, null, ['self_harm']]);
  const both = decideText(sig({ lexicon: [hit('self_harm', 3), hit('threat', 2)] }), ctx()); assert.equal(both.action, 'block'); assert.equal(both.supportCard, true);
  assert.equal(decideText(sig({ surface: 'chat', lexicon: [hit('self_harm')] }), ctx()).supportCard, true); assert.equal(decideText(sig({ surface: 'username', lexicon: [hit('self_harm')] }), ctx()).action, 'allow');
  assert.equal(decideText(sig({ score: 0.99, lexicon: [hit('self_harm')] }), ctx()).action, 'block', 'a hateful text is still blocked');
});
test('repeat offenders: three active strikes move a decision up one step, never past block', () => {
  const a = (strikes        , s                      ) => act(s, { strikes });
  assert.equal(a(2, { score: 0.65 }), 'nudge'); assert.equal(a(3, { score: 0.65 }), 'limit'); assert.equal(a(9, { score: 0.85 }), 'hold'); assert.equal(a(3, { score: 0.95 }), 'block'); assert.equal(a(3, { score: 0.99 }), 'block');
  assert.equal(a(3, { score: 0.1 }), 'allow', 'nothing to raise'); assert.equal(a(3, { surface: 'chat', score: 0.96 }), 'limit', 'the cap still holds');
  assert.deepEqual(decideText(sig({ score: 0.65 }), ctx({ strikes: 3 })).reasons, ['score', 'strikes']);
});
test('missing or broken signals fail open and ask for a later check', () => {
  const none = decideText(sig({ score: null }), ctx()); assert.deepEqual([none.action, none.rescan, none.reasons], ['allow', true, ['no_score']]);
  for (const bad of [NaN, Infinity, -0.1, 1.5, '0.9'                     ]) { const d = decideText(sig({ score: bad }), ctx()); assert.deepEqual([d.action, d.rescan, d.reasons], ['allow', true, ['bad_score']], String(bad)); }
  assert.equal(decideText(sig({ score: null, lexicon: [hit('hate', 3)] }), ctx()).action, 'block', 'the word list still works without the model');
  for (const s of [sig({ surface: 'post'            }), sig({ lang: 'fr'         })]) { const d = decideText(s, ctx()); assert.deepEqual([d.action, d.rescan, d.reasons], ['allow', true, ['invalid_input']]); }
  for (const strikes of [-1, 1.5, NaN]) assert.equal(decideText(sig({ score: 0.99 }), ctx({ strikes })).reasons[0], 'invalid_input');
});
test('when to ask for the second opinion (languages the model knows)', () => {
  const n = (s                      ) => decideText(sig(s), ctx()).needGuard;
  assert.equal(n({ score: 0.1 }), false); assert.equal(n({ score: 0.65 }), false); assert.equal(n({ score: 0.8 }), true); assert.equal(n({ score: 0.91 }), true); assert.equal(n({ score: 0.92 }), true); assert.equal(n({ score: 0.97 }), true); assert.equal(n({ score: 0.98 }), false);
  assert.equal(n({ score: 0.85, guard: guard('safe') }), false);
  assert.equal(n({ score: 0.1, lexicon: [hit('hate', 2)] }), true, 'the word list and the model disagree'); assert.equal(n({ score: 0.1, lexicon: [hit('hate', 3)] }), false, 'the word list is already at the top');
  assert.equal(n({ score: null, lexicon: [hit('hate', 2)] }), false); assert.equal(n({ score: 0.1, lexicon: [hit('profanity', 1)] }), false);
  assert.equal(n({ lang: 'ar', score: 0.86 }), true); assert.equal(n({ lang: 'ar', score: 0.99 }), true, 'the classifier alone cannot block Arabic, the second opinion can still raise it');
});
test('what a decision carries along: review, appeal, strike, message key', () => {
  const d = (s                      , c                       = {}) => { const x = decideText(sig(s), ctx(c)); return [x.action, x.review, x.appealable, x.strike, x.messageKey]; };
  assert.deepEqual(d({ score: 0.65 }), ['nudge', false, false, 'none', 'mod.nudge']);
  assert.deepEqual(d({ score: 0.85 }), ['limit', false, true, 'none', 'mod.limited']);
  assert.deepEqual(d({ lang: 'ar', score: 0.9 }), ['limit', true, true, 'none', 'mod.limited']);
  assert.deepEqual(d({ lexicon: [hit('hate', 2)] }), ['hold', true, true, 'after_review', 'mod.hold']);
  assert.deepEqual(d({ score: 0.99 }), ['block', true, true, 'after_review', 'mod.block']);
  assert.deepEqual(d({ lexicon: [hit('hate', 3)] }), ['block', true, true, 'now', 'mod.block']);
  assert.deepEqual(d({ lexicon: [hit('threat', 3)] }), ['block', true, true, 'now', 'mod.block']);
  assert.deepEqual(d({ lexicon: [hit('threat', 2)] }), ['block', true, true, 'after_review', 'mod.block'], 'only the top severity is a strike straight away');
  assert.deepEqual(d({ lexicon: [hit('harassment', 3)] }), ['hold', true, true, 'after_review', 'mod.hold']);
  assert.deepEqual(d({ lexicon: [hit('harassment', 2)] }), ['limit', false, true, 'none', 'mod.limited']);
  assert.deepEqual(d({ lexicon: [hit('harassment', 2), hit('hate', 2)] }), ['hold', true, true, 'after_review', 'mod.hold']);
  assert.deepEqual(d({ lexicon: [hit('profanity', 3)], lang: 'ckb' }), ['limit', true, true, 'none', 'mod.limited'], 'a limit in a language the model does not know is looked at');
  assert.deepEqual(d({ surface: 'username', lexicon: [hit('hate', 3)] }), ['block', true, true, 'none', 'mod.blockName']);
});
test('the whole path: prepare, find the language, normalize, match the list, decide', () => {
  const lex = val(prepareLexicon([E('alpha', 'harassment', 2, 'en'), E('\u0633\u06CC\u0628', 'harassment', 2, 'ckb')]));
  const run = (raw        , score               , c                       = {}) => {
    const text = val(prepareText(raw)); const det = detectLanguage(text); const norm = normalizeForMatch(text);
    return decideText({ surface: 'comment', lang: det.lang, score, lexicon: matchLexicon(norm.tokens, lex, det.langs), guard: null }, ctx(c));
  };
  assert.equal(run('you are alpha and the rest', 0.3).action, 'limit'); assert.equal(run('y\u200Bou are a l p h a to me', 0.3).action, 'limit', 'hidden and spaced letters do not help');
  assert.equal(run('you are alpha and the rest', 0.3, { targeted: true }).action, 'hold');
  assert.equal(run('you are kind and the best', 0.3).action, 'allow');
  const ck = run('\u0626\u06D5\u0645\u0695\u06C6 \u0633\u064A\u0628 \u0647\u06D5\u0648\u0627 \u062E\u06C6\u0634\u06D5', 0.99); assert.equal(ck.action, 'limit', 'the Kurdish word list works; the score alone would not'); assert.equal(ck.needGuard, true);
  assert.equal(run('\u0626\u06D5\u0645\u0695\u06C6 \u0647\u06D5\u0648\u0627 \u062E\u06C6\u0634\u06D5', 0.99).action, 'allow');
});

// ── measuring and calibrating ──
test('evaluate: counts and the usual rates', () => {
  const s = [{ score: 0.9, toxic: true }, { score: 0.8, toxic: true }, { score: 0.7, toxic: false }, { score: 0.4, toxic: true }, { score: 0.2, toxic: false }, { score: 0.1, toxic: false }];
  const e = evaluate(s, 0.7); assert.deepEqual([e.tp, e.fp, e.fn, e.tn], [2, 1, 1, 2]);
  assert.equal(e.precision, 2 / 3); assert.equal(e.recall, 2 / 3); assert.equal(e.fpr, 1 / 3); assert.ok(Math.abs(e.f1  - 2 / 3) < 1e-12);
  const all = evaluate(s, 0); assert.deepEqual([all.tp, all.fp, all.fn, all.tn], [3, 3, 0, 0]); assert.equal(all.fpr, 1);
  const none = evaluate(s, 1); assert.deepEqual([none.tp, none.fp], [0, 0]); assert.equal(none.precision, null); assert.equal(none.recall, 0); assert.equal(none.f1, null); assert.equal(none.fpr, 0);
  assert.deepEqual(evaluate([], 0.5), { tp: 0, fp: 0, fn: 0, tn: 0, precision: null, recall: null, f1: null, fpr: null });
  assert.equal(evaluate([{ score: 0.5, toxic: false }], 0.5).fp, 1, 'the threshold is inclusive');
  const harmless = evaluate([{ score: 0.1, toxic: false }, { score: 0.65, toxic: false }, { score: 0.2, toxic: false }, { score: 0.3, toxic: false }], 0.6); assert.equal(harmless.fpr, 0.25, 'the share of harmless texts flagged');
  assert.equal(evaluate([{ score: 0.5, toxic: true }], 0.9).f1, null); assert.equal(evaluate([{ score: 0.5, toxic: true }], 0.5).f1, 1);
});
test('calibrate: the lowest threshold that keeps the wanted precision', () => {
  const s = [0.95, 0.9, 0.85, 0.8, 0.7, 0.6, 0.5, 0.4].map((score, i) => ({ score, toxic: [true, true, true, false, true, false, true, false][i]  }));
  const r = val(calibrate(s, 0.8, 1)); assert.equal(r.threshold, 0.7); assert.equal(r.precision, 4 / 5); assert.equal(r.recall, 4 / 5); assert.equal(r.flagged, 5);
  assert.equal(val(calibrate(s, 1, 1)).threshold, 0.85); assert.equal(val(calibrate(s, 0.5, 1)).threshold, 0.4);
  assert.equal(val(calibrate(s, 0.8, 4)).threshold, 0.7); assert.equal(code(calibrate(s, 0.8, 5)), 'no_threshold'); assert.equal(code(calibrate(s, 1, 4)), 'no_threshold');
  const ties = [{ score: 0.9, toxic: true }, { score: 0.9, toxic: false }, { score: 0.5, toxic: true }, { score: 0.5, toxic: true }]; assert.equal(val(calibrate(ties, 0.5, 1)).threshold, 0.5); assert.equal(code(calibrate(ties, 1, 1)), 'no_threshold');
  assert.equal(code(calibrate([], 0.9, 1)), 'no_samples'); assert.equal(code(calibrate(s, 0, 1)), 'bad_target'); assert.equal(code(calibrate(s, 1.1, 1)), 'bad_target'); assert.equal(code(calibrate(s, 0.9, 0)), 'bad_target'); assert.equal(code(calibrate(s, 0.9, 1.5)), 'bad_target');
  assert.equal(code(calibrate([{ score: 1.2, toxic: true }], 0.9, 1)), 'bad_score'); assert.equal(code(calibrate([{ score: NaN, toxic: true }], 0.9, 1)), 'bad_score');
  assert.equal(val(calibrate([{ score: 0.3, toxic: true }], 1, 1)).threshold, 0.3); assert.equal(val(calibrate([{ score: 0.3, toxic: true }], 1, 1)).recall, 1);
});
test('calibrate agrees with trying every threshold by hand (random sets)', () => {
  const r = rng(5);
  for (let t = 0; t < 200; t++) {
    const n = 1 + Math.floor(r() * 25); const s = Array.from({ length: n }, () => ({ score: Math.floor(r() * 10) / 10, toxic: r() < 0.4 }));
    const target = [0.5, 0.7, 0.9, 1][Math.floor(r() * 4)] ; const minP = 1 + Math.floor(r() * 3);
    let expected                = null;
    for (const th of [...new Set(s.map(x => x.score))].sort((a, b) => a - b)) { const e = evaluate(s, th); if (e.precision !== null && e.precision >= target && e.tp >= minP) { expected = th; break; } }
    const got = calibrate(s, target, minP); assert.equal(got.ok ? got.value.threshold : null, expected, JSON.stringify({ s, target, minP }));
  }
});

// ───────────── every hidden character, every mark, every fold, one by one (so a shortened range is noticed) ─────────────
const range = (a        , b        )           => Array.from({ length: b - a + 1 }, (_, i) => a + i);
test('prepareText: each hidden character, control character, space and line break is handled on its own', () => {
  const hidden = [0x00AD, ...range(0x200B, 0x200F), 0x2060, ...range(0x202A, 0x202E), ...range(0x2066, 0x2069), 0xFEFF];
  for (const c of hidden) assert.equal(val(prepareText('a' + String.fromCodePoint(c) + 'b')), 'ab', 'U+' + c.toString(16));
  const controls = [...range(0x00, 0x08), 0x0B, 0x0C, ...range(0x0E, 0x1F), ...range(0x7F, 0x9F)].filter(c => c !== 0x85);
  for (const c of controls) assert.equal(val(prepareText('x' + String.fromCodePoint(c) + 'y')), 'x y', 'U+' + c.toString(16));
  const spaces = [0x09, 0x00A0, 0x1680, ...range(0x2000, 0x200A), 0x202F, 0x205F, 0x3000];
  for (const c of spaces) assert.equal(val(prepareText('a' + String.fromCodePoint(c).repeat(3) + 'b')), 'a b', 'U+' + c.toString(16));
  for (const c of [0x0A, 0x0D, 0x2028, 0x2029, 0x85]) assert.equal(val(prepareText('a' + String.fromCodePoint(c) + 'b')), 'a\nb', 'U+' + c.toString(16));
  assert.equal(val(prepareText('a\n\n\nb')), 'a\n\nb'); assert.equal(val(prepareText('a\n\nb')), 'a\n\nb'); assert.equal(val(prepareText('a\nb')), 'a\nb');
  assert.equal(val(prepareText('a')), 'a'); assert.equal(code(prepareText('\u0000')), 'empty');
  for (const c of [0x2010, 0x2061, 0x00A1, 0x0645]) assert.equal(val(prepareText('a' + String.fromCodePoint(c) + 'b')).length, 3, 'U+' + c.toString(16) + ' is kept');
});
test('chunkText: each sentence mark is a place to cut; long text stops at ten pieces; a lone space is not a piece', () => {
  for (const c of ['\n', ' ', '\u060C', '\u061B', '\u061F', '.', '!', '?', ':', ';', ',', '\u06D4']) {
    const t = 'x'.repeat(700) + c + 'y'.repeat(700); const p = chunkText(t);
    assert.deepEqual(p.map(x => x.replace(/\s/g, '').length), [c === ' ' || c === '\n' ? 700 : 701, 700], JSON.stringify(c));
  }
  assert.equal(chunkText('a'.repeat(20000)).length, 10); assert.equal(chunkText('a'.repeat(10000)).length, 10); assert.equal(chunkText('a'.repeat(9000)).length, 9);
  assert.deepEqual(chunkText('a'.repeat(1000) + ' ').length, 1, 'a piece with only a space is dropped');
  assert.deepEqual(chunkText('a'.repeat(700) + ' ' + 'b'.repeat(299)).map(c => c.length), [1000], 'a text of exactly 1000 is one piece');
  assert.equal(chunkText('a'.repeat(700) + ' ' + 'b'.repeat(300)).length, 2);
});
test('combineChunks: a score below 0 or above 1 is a failed piece, 0 and 1 are fine', () => {
  assert.deepEqual(combineChunks([-0.1]), { score: null, complete: false }); assert.deepEqual(combineChunks([1.5]), { score: null, complete: false });
  assert.deepEqual(combineChunks([0]), { score: 0, complete: true }); assert.deepEqual(combineChunks([1]), { score: 1, complete: true });
});
test('normalizeForMatch: every mark, every folded letter, every digit', () => {
  const n = (t        ) => normalizeForMatch(t).text;
  const marks = [...range(0x0300, 0x036F), 0x0640, ...range(0x064B, 0x065F), 0x0670, ...range(0x06D6, 0x06ED)];
  for (const c of marks) assert.equal(n('a' + String.fromCodePoint(c) + 'b'), 'ab', 'U+' + c.toString(16));
  for (const c of [0x0370, 0x0639, 0x06EE, 0x064A]) assert.notEqual(n('a' + String.fromCodePoint(c) + 'b'), 'ab', 'U+' + c.toString(16) + ' is a letter');
  const folds                     = [[0x064A, '\u06CC'], [0x0649, '\u06CC'], [0x06D0, '\u06CC'], [0x06CE, '\u06CC'], [0x0643, '\u06A9'], [0x0629, '\u0647'], [0x06D5, '\u0647'], [0x06BE, '\u0647'], [0x06C6, '\u0648'], [0x0624, '\u0648'], [0x06C7, '\u0648'], [0x0695, '\u0631'], [0x06B5, '\u0644'], [0x0671, '\u0627']];
  for (const [from, to] of folds) assert.equal(n('\u0633' + String.fromCodePoint(from) + '\u0628'), n('\u0633' + to + '\u0628'), 'U+' + from.toString(16));
  assert.equal(n('\u0660\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668\u0669'), '0123456789'); assert.equal(n('\u06F0\u06F1\u06F2\u06F3\u06F4\u06F5\u06F6\u06F7\u06F8\u06F9'), '0123456789');
  assert.equal(n('\u065F'), ''); assert.equal(n('\u0661'), '1'); assert.equal(n('\u06FA'), '\u06FA', 'one past the Persian digits is a letter');
  assert.equal(n('ca5h'), 'cash'); assert.equal(n('wai7'), 'wait'); assert.equal(n('b0at'), 'boat'); assert.equal(n('b1t'), 'bit');
  assert.equal(n('b4d'), 'bad');
  assert.deepEqual(normalizeForMatch('go@ home').tokens, ['go', 'home']); assert.deepEqual(normalizeForMatch('go$ home').tokens, ['go', 'home']); assert.deepEqual(normalizeForMatch('go @home').tokens, ['go', 'home']);
  assert.equal(n('a@b'), 'ab', 'the @ becomes a letter a, then repeated letters collapse'); assert.equal(n('x$y'), 'xsy');
  assert.equal(n('b a a d'), 'bad'); assert.equal(n('a a a'), 'a'); assert.equal(n('b a a a c'), 'bac');
  assert.equal(normalizeForMatch('\u{10430} \u{10431} \u{10432}').tokens.length, 1, 'a letter outside the basic plane is one letter, so spaced-out letters of any script are joined');
  assert.equal(normalizeForMatch('x yy z').text, 'xyz');
});

// ───────────── word list: every way two entries can meet ─────────────
test('prepareLexicon: size limits, short words and prefixes (counted in letters, not in UTF-16 units), bad entries', () => {
  assert.equal(MAX_LEXICON, 20000);
  assert.equal(val(prepareLexicon(Array.from({ length: MAX_LEXICON }, () => E('alpha', 'profanity', 1)))).size, 1); assert.equal(code(prepareLexicon(Array.from({ length: MAX_LEXICON + 1 }, () => E('alpha', 'profanity', 1)))), 'size');
  assert.equal(code(prepareLexicon([null         ])), 'entry'); assert.equal(code(prepareLexicon([{ ...E('alpha', 'profanity', 1), term: 5 }         ])), 'entry'); assert.equal(code(prepareLexicon([{ ...E('alpha', 'profanity', 1), lang: undefined }         ])), 'entry');
  assert.equal(code(prepareLexicon([{ ...E('alpha', 'profanity', 1), severity: 0 }         ])), 'entry'); assert.equal(val(prepareLexicon([E('alpha', 'profanity', 3)])).size, 1); assert.equal(code(prepareLexicon([{ ...E('alpha', 'profanity', 1), match: 'regex' }         ])), 'entry');
  assert.equal(val(prepareLexicon([E('ab', 'profanity', 1)])).size, 1, 'two letters are enough for a whole word'); assert.equal(code(prepareLexicon([E('a', 'profanity', 1)])), 'short_word');
  assert.equal(code(prepareLexicon([E('\u{10430}', 'profanity', 1)])), 'short_word', 'one letter outside the basic plane is still one letter');
  assert.equal(val(prepareLexicon([E('abc', 'hate', 1, 'any', 'prefix')])).size, 1, 'three letters are enough for a prefix'); assert.equal(code(prepareLexicon([E('ab', 'hate', 1, 'any', 'prefix')])), 'short_prefix');
  assert.equal(code(prepareLexicon([E('\u{10430}\u{10431}', 'hate', 1, 'any', 'prefix')])), 'short_prefix', 'two letters outside the basic plane are two letters');
  assert.equal(code(prepareLexicon([E('alpha beta', 'profanity', 1, 'any', 'phrase'), E('single', 'profanity', 1, 'any', 'phrase')])), 'tokens'); assert.equal(code(prepareLexicon([E('a b c', 'profanity', 1, 'any', 'phrase'), E('alpha', 'profanity', 1, 'any', 'phrase')])), 'tokens');
  assert.equal(val(prepareLexicon([E('alpha beta', 'profanity', 1, 'any', 'phrase')])).size, 1); assert.equal(val(prepareLexicon([E('alpha beta gamma', 'profanity', 1, 'any', 'phrase')])).size, 1);
  assert.equal(val(prepareLexicon([])).size, 0);
});
test('prepareLexicon: the same word for two languages, two match kinds, and upgrades of severity land in the right entry', () => {
  const m = (lex                                   , text        , langs        ) => matchLexicon(normalizeForMatch(text).tokens, val(lex), langs).map(h => h.severity);
  const words = prepareLexicon([E('alpha', 'hate', 1, 'ckb'), E('alpha', 'hate', 1, 'ar'), E('alpha', 'hate', 3, 'ar')]);
  assert.deepEqual(m(words, 'alpha', ['ar']), [3]); assert.deepEqual(m(words, 'alpha', ['ckb']), [1]); assert.deepEqual(m(words, 'alpha', ['ckb', 'ar']), [3, 1]);
  const phrases = prepareLexicon([E('b c', 'hate', 1, 'ckb', 'phrase'), E('b c', 'hate', 1, 'ar', 'phrase'), E('b c', 'hate', 3, 'ar', 'phrase')]);
  assert.deepEqual(m(phrases, 'b c', ['ar']), [3]); assert.deepEqual(m(phrases, 'b c', ['ckb']), [1]);
  const prefixes = prepareLexicon([E('delt', 'hate', 1, 'any', 'prefix'), E('delt', 'hate', 3, 'any', 'prefix')]); assert.deepEqual(m(prefixes, 'delta', ['en']), [3]);
  const prefixLang = prepareLexicon([E('delt', 'hate', 1, 'ckb', 'prefix'), E('delt', 'hate', 1, 'ar', 'prefix'), E('delt', 'hate', 3, 'ar', 'prefix')]); assert.deepEqual(m(prefixLang, 'delta', ['ar']), [3]); assert.deepEqual(m(prefixLang, 'delta', ['ckb']), [1]);
  const third = prepareLexicon([E('alpha', 'hate', 1), E('alpha', 'hate', 3), E('alpha', 'hate', 2)]); assert.deepEqual(m(third, 'alpha', ['en']), [3], 'a lower severity after a higher one does not win');
  const same = prepareLexicon([E('alpha', 'hate', 2), E('alpha', 'hate', 2)]); assert.deepEqual(m(same, 'alpha', ['en']), [2]);
  const kinds = prepareLexicon([E('alpha', 'hate', 1, 'any', 'word'), E('alpha', 'hate', 3, 'any', 'prefix')]); assert.deepEqual(m(kinds, 'alpha', ['en']), [3, 1]);
});
test('matchLexicon: prefix of exactly three letters, language of prefixes and phrases, phrase borders, hits that differ only in severity or category', () => {
  const m = (entries            , text        , langs         = ['en']) => matchLexicon(normalizeForMatch(text).tokens, val(prepareLexicon(entries)), langs).map(h => `${h.category}:${h.severity}`);
  const p3 = [E('abc', 'hate', 1, 'any', 'prefix')]; assert.deepEqual(m(p3, 'abcd'), ['hate:1']); assert.deepEqual(m(p3, 'abc'), ['hate:1']); assert.deepEqual(m(p3, 'ab'), []);
  assert.deepEqual(m([E('delt', 'hate', 1, 'ckb', 'prefix')], 'delta', ['en']), []); assert.deepEqual(m([E('delt', 'hate', 1, 'ckb', 'prefix')], 'delta', ['ckb']), ['hate:1']);
  assert.deepEqual(m([E('beta gamma', 'hate', 1, 'ckb', 'phrase')], 'beta gamma', ['en']), []); assert.deepEqual(m([E('beta gamma', 'hate', 1, 'ckb', 'phrase')], 'beta gamma', ['ckb']), ['hate:1']);
  assert.deepEqual(m([E('beta gamma', 'hate', 1, 'any', 'phrase')], 'xbeta gamma'), []); assert.deepEqual(m([E('beta gamma', 'hate', 1, 'any', 'phrase')], 'beta gammax'), []); assert.deepEqual(m([E('beta gamma', 'hate', 1, 'any', 'phrase')], 'beta gamma'), ['hate:1']);
  assert.deepEqual(m([E('alpha', 'hate', 1, 'ckb'), E('alpha', 'hate', 3, 'ar')], 'alpha', ['ckb', 'ar']), ['hate:3', 'hate:1'], 'the same word with two severities gives two hits, worst first');
  assert.deepEqual(m([E('alpha', 'hate', 2, 'ckb'), E('alpha', 'harassment', 2, 'ar')], 'alpha', ['ckb', 'ar']), ['harassment:2', 'hate:2'], 'the same word in two categories gives two hits');
  assert.deepEqual(m([E('alpha', 'hate', 2), E('alpha', 'hate', 2, 'any', 'prefix')], 'alpha'), ['hate:2'], 'a word and a prefix that find the same thing are one hit');
});

// ───────────── thresholds and decisions: the exact edges of every band, and the reasons written down ─────────────
test('thresholds: the whole default table, and a number that is a string is refused', () => {
  const B = (nudge               , limit               , hold               , block               ) => ({ nudge, limit, hold, block }); const NO = B(null, null, null, null);
  assert.deepEqual(DEFAULT_THRESHOLDS, {
    identity: { strong: B(null, null, 0.70, 0.90), medium: B(null, null, 0.75, null), none: NO },
    public: { strong: B(0.60, 0.80, 0.92, 0.98), medium: B(0.70, 0.85, 0.95, null), none: NO },
    private: { strong: B(0.75, 0.95, null, null), medium: B(null, 0.97, null, null), none: NO },
    search: { strong: B(null, 0.80, null, null), medium: B(null, 0.85, null, null), none: NO },
  });
  const x = JSON.parse(JSON.stringify(DEFAULT_THRESHOLDS)); x.public.strong.nudge = '0.5'; assert.equal(code(validateThresholds(x)), 'bands');
  assert.equal(validateThresholds({ ...DEFAULT_THRESHOLDS, search: undefined }         ).ok, false);
  const y = JSON.parse(JSON.stringify(DEFAULT_THRESHOLDS)); delete y.identity.medium; assert.equal(code(validateThresholds(y)), 'missing'); const z = JSON.parse(JSON.stringify(DEFAULT_THRESHOLDS)); z.private.none = null; assert.equal(code(validateThresholds(z)), 'missing');
  const w = JSON.parse(JSON.stringify(DEFAULT_THRESHOLDS)); w.search.strong.block = 0.5; assert.equal(code(validateThresholds(w)), 'bands'); const v = JSON.parse(JSON.stringify(DEFAULT_THRESHOLDS)); v.private.none.hold = 2; assert.equal(code(validateThresholds(v)), 'bands');
});
test('search and the other profiles: both sides of every edge', () => {
  assert.deepEqual([0.79, 0.8].map(score => act({ surface: 'search', score })), ['allow', 'limit']); assert.deepEqual([0.84, 0.85].map(score => act({ surface: 'search', lang: 'ar', score })), ['allow', 'limit']);
  assert.deepEqual([0.96, 0.97].map(score => act({ surface: 'chat', lang: 'ar', score })), ['allow', 'limit']);
  assert.deepEqual([0.89, 0.9].map(score => act({ surface: 'tag', score })), ['hold', 'block']); assert.deepEqual([0.74, 0.75].map(score => act({ surface: 'display_name', lang: 'ar', score })), ['allow', 'hold']);
  assert.deepEqual([0.69, 0.7].map(score => act({ surface: 'bio', lang: 'ar', score })), ['allow', 'nudge']); assert.deepEqual([0.94, 0.95].map(score => act({ surface: 'caption', lang: 'ar', score })), ['limit', 'hold']);
});
test('decision details: reasons, no extra noise, edge scores, and what each field says', () => {
  const r = (s                      , c                       = {}) => decideText(sig(s), ctx(c)).reasons;
  assert.deepEqual(r({ lexicon: [hit('threat', 2)] }), ['lexicon'], 'a block from the word list is not a "cap" in a public place'); assert.deepEqual(r({ lexicon: [hit('threat', 3)] }), ['lexicon']); assert.deepEqual(r({ lexicon: [hit('hate', 3)] }), ['lexicon']); assert.deepEqual(r({ lexicon: [hit('hate', 3)] }, { targeted: true }), ['lexicon']);
  assert.deepEqual(r({ lexicon: [hit('profanity', 1), hit('harassment', 1)] }, { targeted: true }), ['targeted', 'lexicon'], 'said once'); assert.deepEqual(r({ lexicon: [hit('sexual', 1)] }, { targeted: true }), ['lexicon']);
  assert.deepEqual(r({ score: 0.99 }, { strikes: 3 }), ['score']); assert.deepEqual(r({ score: 0.98 }), ['score']); assert.deepEqual(r({ score: 0.99, guard: guard('unsafe', 'other') }), ['guard_unsafe', 'score']);
  assert.deepEqual(r({ score: 0.1, guard: guard('safe') }), []); assert.deepEqual(r({ score: 0 }), []); assert.deepEqual(r({ score: 1 }), ['score']);
  assert.deepEqual(r({ lexicon: [hit('harassment', 2)], surface: 'chat' }), ['lexicon']); assert.deepEqual(r({ surface: 'chat', lexicon: [hit('threat', 3)] }), ['lexicon', 'profile_cap']);
  const zero = decideText(sig({ score: 0 }), ctx()); assert.deepEqual([zero.action, zero.rescan, zero.needGuard], ['allow', false, false]); const one = decideText(sig({ score: 1 }), ctx()); assert.deepEqual([one.action, one.rescan], ['block', false]);
  assert.equal(decideText(sig({ score: 0.5 }), ctx()).rescan, false);
  const m = decideText(sig({ score: null, lexicon: [hit('minor_sexual', 1)] }), ctx()); assert.deepEqual([m.reasons, m.rescan, m.supportCard], [['no_score', 'minor_safety'], false, false]);
  const ms = decideText(sig({ lexicon: [hit('minor_sexual', 1), hit('self_harm', 1)] }), ctx()); assert.deepEqual([ms.action, ms.supportCard, ms.reasons], ['escalate', true, ['self_harm', 'minor_safety']]);
  const mg = decideText(sig({ guard: guard('unsafe', 'minor_sexual', 'self_harm') }), ctx()); assert.deepEqual([mg.action, mg.supportCard], ['escalate', true]);
  assert.equal(decideText(sig({ guard: guard('unsafe', 'self_harm') }), ctx()).needGuard, false);
  assert.deepEqual(decideText(sig({ lexicon: [hit('hate', 1)], score: 0.85 }), ctx()).review, false, 'a mild word plus a score the model knows well needs no person');
  assert.deepEqual(decideText(sig({ lexicon: [hit('hate', 2)], score: 0.85 }), ctx()).review, true);
  assert.equal(decideText(sig({ lang: 'ar', score: 0.75 }), ctx()).review, false, 'a nudge is never reviewed'); assert.equal(decideText(sig({ lang: 'ckb', guard: guard('controversial') }), ctx()).review, false);
  assert.deepEqual(d2({ lexicon: [hit('harassment', 3)] }, { targeted: true }), ['block', true, true, 'after_review', 'mod.block'], 'only a top-severity threat or hate word is a strike straight away');
});
const d2 = (s                      , c                       = {}) => { const x = decideText(sig(s), ctx(c)); return [x.action, x.review, x.appealable, x.strike, x.messageKey]; };
test('when to ask for the second opinion: the remaining edges', () => {
  const n = (s                      , cfg = DEFAULT_CONFIG) => decideText(sig(s), ctx(), cfg).needGuard; const off = { ...DEFAULT_CONFIG, guardAllUncovered: false };
  assert.equal(n({ lang: 'ar', score: 0.1 }), false, 'Arabic is a language the model knows a little: only a high score asks'); assert.equal(n({ lang: 'ar', score: 0.1 }, off), false);
  assert.equal(n({ lang: 'ckb', lexicon: [hit('self_harm')], score: null }, off), false, 'a self-harm word alone does not ask the second model');
  assert.equal(n({ lang: 'ckb', lexicon: [hit('profanity')], score: null }, off), true);
  assert.equal(n({ score: 0.85, lexicon: [hit('hate', 3)] }), false, 'the word list already says block');
  assert.equal(n({ score: 0.1, lexicon: [hit('harassment', 2)] }), false, 'a "limit" from the word list alone is not a disagreement'); assert.equal(n({ score: 0.1, lexicon: [hit('harassment', 3)] }), true);
  assert.equal(n({ score: 0.65, lexicon: [hit('hate', 2)] }), true); assert.equal(n({ score: 0.85, lexicon: [hit('hate', 2)] }), true);
  assert.equal(n({ lang: 'ckb', score: 0.5 }, off), true); assert.equal(n({ lang: 'ckb', score: 0.4999 }, off), false); assert.equal(n({ lang: 'ckb', score: 0.7 }, { ...off, guardFrom: 0.8 }), false); assert.equal(n({ lang: 'ckb', score: 0.8 }, { ...off, guardFrom: 0.8 }), true);
});
test('evaluate and calibrate: remaining edges', () => {
  const none = evaluate([{ score: 0.9, toxic: false }, { score: 0.1, toxic: true }], 0.5); assert.deepEqual([none.tp, none.fp, none.fn, none.precision, none.recall, none.f1], [0, 1, 1, 0, 0, null]);
  assert.equal(evaluate([{ score: 0.5, toxic: true }, { score: 0.5, toxic: true }, { score: 0.1, toxic: false }], 0.5).fpr, 0);
  assert.equal(code(calibrate(5         , 0.9, 1)), 'no_samples'); assert.equal(code(calibrate(null         , 0.9, 1)), 'no_samples'); assert.equal(code(calibrate('x'         , 0.9, 1)), 'no_samples');
  assert.equal(code(calibrate([{ score: 0.5, toxic: true }], NaN, 1)), 'bad_target'); assert.equal(code(calibrate([{ score: 0.5, toxic: true }], 0.9, NaN)), 'bad_target');
  assert.equal(code(calibrate([{ score: '0.5'         , toxic: true }], 0.9, 1)), 'bad_score'); assert.equal(val(calibrate([{ score: 1, toxic: true }], 1, 1)).threshold, 1); assert.equal(val(calibrate([{ score: 0, toxic: true }], 1, 1)).threshold, 0);
  assert.equal(code(calibrate([{ score: 1.0000001, toxic: true }], 1, 1)), 'bad_score'); assert.equal(code(calibrate([{ score: -0.0000001, toxic: true }], 1, 1)), 'bad_score');
  const lowest = [{ score: 0.9, toxic: true }, { score: 0.8, toxic: true }, { score: 0.7, toxic: true }]; assert.equal(val(calibrate(lowest, 1, 1)).threshold, 0.7, 'the lowest threshold, not the first found'); assert.equal(val(calibrate(lowest, 1, 1)).recall, 1);
  assert.deepEqual(val(calibrate([{ score: 0.9, toxic: true }, { score: 0.8, toxic: false }, { score: 0.6, toxic: true }], 0.5, 1)), { threshold: 0.6, precision: 2 / 3, recall: 1, flagged: 3 });
  assert.equal(code(calibrate([{ score: 0.9, toxic: false }], 0.5, 1)), 'no_threshold');
});
