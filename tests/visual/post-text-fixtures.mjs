/* =========================================================
   Post-text fixtures — LAYOUT TESTING ONLY.

   Every name, handle, place and sentence below is invented. Nothing here is
   real user data and nothing here is interface copy.

   The Arabic, Sorani and Kurmanji paragraphs exist to exercise wrapping,
   direction and glyph coverage. They have NOT been proofread by a native
   speaker and must not be reused as UI text.

   Pure data: imported by the browser lab (post-card-lab.jsx) and by
   `node --test` (tests/postText.test.js), so it must stay free of DOM/React.
   ========================================================= */

const rep = (s, n) => Array.from({ length: n }, () => s).join('')

/* 220 URL-safe characters after the origin: one unbroken run with no hyphen or space to break at. */
const URL_TAIL = rep('segment0123456789abcdefghijklmnopqrstuvwxyz', 6).slice(0, 220)
export const LONG_URL = 'https://example.com/' + URL_TAIL

/* One 120-character "word": no break opportunity at all. */
export const LONG_WORD = rep('Pneumonoultramicroscopic', 5).slice(0, 120)

/* The family emoji is 7 code points / 11 UTF-16 units joined by ZWJ — one visible symbol. */
const FAMILY = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}\u200D\u{1F466}'

const ARABIC =
  'المعرفة تنمو حين نتشاركها مع الآخرين. في هذه المكتبة الصغيرة يجتمع الطلاب كل مساء ليقرؤوا معًا ويتبادلوا الملاحظات حول الكتب التي أحبّوها. ' +
  'يبدأ اللقاء بسؤال بسيط، ثم يتحوّل إلى حوار طويل هادئ يشارك فيه الجميع. لا أحد يستعجل، ولا أحد يُقاطع، فالوقت هنا للإصغاء قبل الكلام. ' +
  'وفي نهاية الأمسية يكتب كل واحد منهم سطرًا واحدًا عمّا تعلّمه، ثم يعلّقون الأوراق على الجدار ليقرأها من يأتي بعدهم في اليوم التالي.'

/* Sorani uses its own letters: ک ی ە ێ ۆ ڕ ڵ ڤ (not the Arabic ك ي ه). */
const SORANI =
  'زانست کاتێک گەشە دەکات کە لەگەڵ کەسانی تر هاوبەشی بکەین. لەم کتێبخانە بچووکەدا خوێندکاران هەموو ئێوارەیەک کۆدەبنەوە بۆ ئەوەی پێکەوە بخوێننەوە و تێبینییەکانیان بگۆڕنەوە. ' +
  'دانیشتنەکە بە پرسیارێکی سادە دەست پێدەکات و دواتر دەبێتە گفتوگۆیەکی درێژ و هێمن کە هەمووان تێیدا بەشدار دەبن. ڕۆژێکی نوێ و دڵێکی گەورە، ڤیان و هیوا. ' +
  'لە کۆتایی ئێوارەکەدا هەر یەکێکیان دێڕێک دەنووسێت دەربارەی ئەوەی فێری بووە، پاشان پەڕەکان بە دیوارەکەوە هەڵدەواسن بۆ ئەوانەی سبەی دێن.'

/* Kurmanji is written in Latin letters with ç ş ê î û. */
const KURMANJI =
  'Zanîn dema ku em wê bi kesên din re parve dikin mezin dibe. Li vê pirtûkxaneya biçûk xwendekar her êvar tên cem hev da ku bi hev re bixwînin û têbiniyên xwe biguherînin. ' +
  'Civîn bi pirseke hêsan dest pê dike û paşê dibe axaftineke dirêj û aram ku her kes tê de beşdar dibe. Roja nû, dilê mezin, çiya û şev, hêvî û jiyan.'

const LONG_PROSE =
  'Knowledge grows when it is shared. Every evening the students meet in the small library to read together and trade notes on the books they loved. ' +
  'The session starts with one plain question and slowly turns into a long, quiet conversation that everyone joins. Nobody hurries and nobody interrupts, ' +
  'because this hour is for listening before speaking. At the end of the evening each of them writes a single line about what they learned, and the pages ' +
  'are pinned to the wall for whoever comes the next day. Over the months the wall has become its own kind of book: uneven, handwritten, full of small ' +
  'corrections, and far more honest than anything printed. Visitors often stop in front of it longer than they stop in front of the shelves, reading one ' +
  'line after another, and many of them leave a line of their own before they go.'

/** The ten fixtures of the brief (§7.8) plus Kurmanji. Order is the render order in the lab. */
export const TEXT_FIXTURES = [
  { id: 'short', body: 'A short note about tonight’s reading circle.' },
  { id: 'long_prose', body: LONG_PROSE },
  { id: 'long_url', body: 'Notes from the session are here: ' + LONG_URL },
  { id: 'long_word', body: LONG_WORD },
  /* A link that sits BELOW the clamp: it is still in the tab order, so focusing it has to open the text. */
  { id: 'link_below_fold', body: LONG_PROSE + '\n\nSource: ' + LONG_URL },
  /* One very long Arabic hashtag (underscores and a ZWNJ inside), after a short Arabic lead-in. */
  { id: 'hashtags_rtl', body: 'ملاحظات اليوم #' + rep('حلقة_القراءة_المسائية_في_المكتبة_', 4) + 'كتاب\u200Cها' },
  { id: 'arabic', body: ARABIC },
  { id: 'sorani', body: SORANI },
  { id: 'mixed_rtl_ltr_url', body: 'Tonight’s reading list is at ' + LONG_URL + '\n\n' + ARABIC },
  { id: 'emoji_zwj', body: rep(FAMILY, 40) },
  { id: 'many_lines', body: Array.from({ length: 14 }, (_, i) => `Line ${i + 1} of fourteen`).join('\n') },
  { id: 'kurmanji', body: KURMANJI },
]

/** Header / chrome stress values: everything around the body that can also be too long. */
export const STRESS = {
  longName: 'Professor Aurelian Maximilian Featherstonehaugh-Montgomery of the Evening Reading Circle',
  longNameUnbroken: rep('Featherstonehaugh', 5),
  longNameRtl: 'الأستاذ الدكتور عبد الرحمن بن عبد العزيز المكتبي صاحب حلقة القراءة المسائية',
  longHandle: rep('evening.reading.circle_', 3) + 'official',
  longLocation: 'The Small Library at the End of the Long Corridor, Second Floor, Old Science Building, University Quarter',
  bigCount: 12345678,
}

/** Characters every Sorani face must be able to draw (brief §0.6). */
export const SORANI_REQUIRED = ['ڕ', 'ڵ', 'ێ', 'ۆ', 'ە', 'ڤ']
export { ARABIC, SORANI, KURMANJI, LONG_PROSE, FAMILY }
