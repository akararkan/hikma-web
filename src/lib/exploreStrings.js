/* =========================================================
   exploreStrings — the words of the Explore page.

   English is complete and built in. Arabic, Sorani (ckb) and Kurmanji (kmr) are DRAFTS from the product team's
   vocabulary in lib/searchStrings.js / lib/createStrings.js — every one needs a native proofreader. A key without a
   draft in the reader's language falls back to English, never to a guess. Same language choice as search
   (Activity-sharing language, else the UI language, else the browser's).

   Names, handles and tags are wrapped in bidi isolates when interpolated, so a Latin handle inside an Arabic sentence
   cannot reorder the words around it.
   ========================================================= */
import React from 'react'
import { isolate } from './searchText.js'
import { searchLang } from './searchStrings.js'
import { UI_LANG_EVENT } from './uiLang.js'
import { pickPlural } from './plural.js'

export const EN = {
  'explore.title': 'Explore',
  'explore.search.placeholder': 'Search people, tags, reels and posts',
  'explore.search.label': 'Search Nibras',
  'explore.topics.label': 'Topics',
  'explore.topics.all': 'All',
  'explore.topics.prev': 'Scroll topics back',
  'explore.topics.next': 'Scroll topics forward',
  'explore.grid.label': 'Discover',
  'explore.trending.title': 'Trending now',
  'explore.trending.uses': '{count} uses',
  'explore.people.title': 'People to follow',
  'explore.people.see_all': 'See all',
  'explore.reels.title': 'Popular reels',
  'explore.reels.see_all': 'Watch reels',
  'explore.cards.title': 'Questions and research',
  'explore.cards.question': 'Question',
  'explore.cards.research': 'Research',
  'explore.cards.answers': { one: '{count} answer', other: '{count} answers' },
  'explore.caught_up': 'You are all caught up',
  'explore.caught_up.hint': 'Pick another topic, or search for something new.',
  'explore.loading_more': 'Loading more',
  'explore.empty.title': 'Nothing to show here yet',
  'explore.empty.hint': 'Try another topic, or come back a little later.',
  'explore.error.title': 'Explore could not load',
  'explore.error.hint': 'Check your connection and try again.',
  'explore.offline': 'You are offline. Showing what was loaded before.',
  'explore.retry': 'Try again',
  'explore.degraded': 'Some of Explore is unavailable right now.',
  'explore.tile.open': 'Open',
  'explore.tile.featured': 'Featured',
  'explore.label.reel': 'Reel by {who}',
  'explore.label.video': 'Video by {who}',
  'explore.label.album': 'Photos by {who}',
  'explore.label.photo': 'Photo by {who}',
  'explore.label.views': '{n} views',
  'explore.label.likes': '{n} likes',
  'explore.label.items': '{n} photos',
  'explore.stat.views': '{n} views',
  'explore.stat.likes': '{n} likes',
  'explore.stat.comments': '{n} comments',
  'explore.sound.title': 'Trending sounds',
}

export const DRAFTS = {
  ar: {
    'explore.title': 'استكشف',
    'explore.search.placeholder': 'ابحث عن أشخاص ووسوم وريلز ومنشورات',
    'explore.search.label': 'ابحث في نبراس',
    'explore.topics.label': 'المواضيع',
    'explore.topics.all': 'الكل',
    'explore.topics.prev': 'تمرير المواضيع للخلف',
    'explore.topics.next': 'تمرير المواضيع للأمام',
    'explore.grid.label': 'اكتشف',
    'explore.trending.title': 'الأكثر رواجًا الآن',
    'explore.trending.uses': '{count} استخدام',
    'explore.people.title': 'أشخاص قد تتابعهم',
    'explore.people.see_all': 'عرض الكل',
    'explore.reels.title': 'ريلز شائعة',
    'explore.reels.see_all': 'شاهد الريلز',
    'explore.cards.title': 'أسئلة وأبحاث',
    'explore.cards.question': 'سؤال',
    'explore.cards.research': 'بحث',
    'explore.cards.answers': { zero: '{count} إجابة', one: 'إجابة واحدة', two: 'إجابتان', few: '{count} إجابات', many: '{count} إجابة', other: '{count} إجابة' },
    'explore.caught_up': 'لقد شاهدت كل شيء',
    'explore.caught_up.hint': 'اختر موضوعًا آخر أو ابحث عن شيء جديد.',
    'explore.loading_more': 'جارٍ تحميل المزيد',
    'explore.empty.title': 'لا شيء لعرضه هنا بعد',
    'explore.empty.hint': 'جرّب موضوعًا آخر أو عد لاحقًا.',
    'explore.error.title': 'تعذّر تحميل صفحة الاستكشاف',
    'explore.error.hint': 'تحقق من اتصالك وحاول مرة أخرى.',
    'explore.offline': 'أنت غير متصل. نعرض ما تم تحميله سابقًا.',
    'explore.degraded': 'بعض أجزاء الاستكشاف غير متاحة حاليًا.',
    'explore.tile.featured': 'مميّز',
    'explore.sound.title': 'أصوات رائجة',
    'explore.retry': 'حاول مرة أخرى',
    'explore.label.reel': 'ريل من {who}',
    'explore.label.video': 'فيديو من {who}',
    'explore.label.album': 'صور من {who}',
    'explore.label.photo': 'صورة من {who}',
    'explore.label.views': '{n} مشاهدة',
    'explore.label.likes': '{n} إعجاب',
    'explore.label.items': '{n} صور',
    'explore.stat.views': '{n} مشاهدة',
    'explore.stat.likes': '{n} إعجاب',
    'explore.stat.comments': '{n} تعليق',
    'explore.tile.open': 'افتح',
  },
  ckb: {
    'explore.title': 'گەڕان و دۆزینەوە',
    'explore.search.placeholder': 'بگەڕێ بۆ کەس و هاشتاگ و ڕیلز و پۆست',
    'explore.search.label': 'لە نەبراس بگەڕێ',
    'explore.topics.label': 'بابەتەکان',
    'explore.topics.all': 'هەموو',
    'explore.trending.title': 'ئێستا باوە',
    'explore.people.title': 'کەسانێک بۆ شوێنکەوتن',
    'explore.people.see_all': 'هەمووی ببینە',
    'explore.reels.title': 'ڕیلزی بەناوبانگ',
    'explore.reels.see_all': 'ڕیلز ببینە',
    'explore.cards.title': 'پرسیار و توێژینەوە',
    'explore.cards.question': 'پرسیار',
    'explore.cards.research': 'توێژینەوە',
    'explore.caught_up': 'هەموو شتێکت بینی',
    'explore.caught_up.hint': 'بابەتێکی تر هەڵبژێرە یان شتێکی نوێ بگەڕێ.',
    'explore.loading_more': 'زیاتر بار دەکرێت',
    'explore.empty.title': 'هێشتا هیچ شتێک نییە',
    'explore.empty.hint': 'بابەتێکی تر تاقی بکەرەوە یان دواتر بگەڕێوە.',
    'explore.error.title': 'نەتوانرا بار بکرێت',
    'explore.error.hint': 'پەیوەندییەکەت بپشکنە و دووبارە هەوڵ بدەرەوە.',
    'explore.retry': 'دووبارە هەوڵ بدەرەوە',
    'explore.offline': 'پەیوەندیت نییە. ئەوەی پێشتر بار کرابوو پیشان دەدرێت.',
    'explore.degraded': 'بەشێک لە دۆزینەوە ئێستا بەردەست نییە.',
    'explore.tile.featured': 'تایبەت',
    'explore.sound.title': 'دەنگە باوەکان',
    'explore.label.reel': 'ڕیل لەلایەن {who}',
    'explore.label.video': 'ڤیدیۆ لەلایەن {who}',
    'explore.label.album': 'وێنەکان لەلایەن {who}',
    'explore.label.photo': 'وێنە لەلایەن {who}',
    'explore.label.views': '{n} بینین',
    'explore.label.likes': '{n} بەدڵ',
    'explore.topics.prev': 'بابەتەکان بۆ دواوە بجوڵێنە',
    'explore.topics.next': 'بابەتەکان بۆ پێشەوە بجوڵێنە',
    'explore.grid.label': 'دۆزینەوە',
    'explore.trending.uses': '{count} جار بەکارهێنراوە',
    'explore.cards.answers': { one: '{count} وەڵام', other: '{count} وەڵام' },
    'explore.tile.open': 'کردنەوە',
    'explore.label.items': '{n} وێنە',
    'explore.stat.views': '{n} بینین',
    'explore.stat.likes': '{n} بەدڵ',
    'explore.stat.comments': '{n} کۆمێنت',
  },
  kmr: {
    'explore.title': 'Vekolîn',
    'explore.search.placeholder': 'Li mirov, nîşan, reels û şandiyan bigere',
    'explore.search.label': 'Li Nibras bigere',
    'explore.topics.label': 'Mijar',
    'explore.topics.all': 'Hemû',
    'explore.trending.title': 'Niha trend e',
    'explore.people.title': 'Kesên ji bo şopandinê',
    'explore.people.see_all': 'Hemûyan bibîne',
    'explore.reels.title': 'Reelsên populer',
    'explore.reels.see_all': 'Reelsan temaşe bike',
    'explore.cards.title': 'Pirs û lêkolîn',
    'explore.cards.question': 'Pirs',
    'explore.cards.research': 'Lêkolîn',
    'explore.caught_up': 'Te hemû tişt dît',
    'explore.caught_up.hint': 'Mijarek din hilbijêre an li tiştekî nû bigere.',
    'explore.loading_more': 'Zêdetir tê barkirin',
    'explore.empty.title': 'Hê tiştek li vir tune',
    'explore.empty.hint': 'Mijarek din biceribîne an paşê vegere.',
    'explore.error.title': 'Vekolîn nehat barkirin',
    'explore.error.hint': 'Girêdana xwe kontrol bike û dîsa biceribîne.',
    'explore.retry': 'Dîsa biceribîne',
    'explore.offline': 'Tu ne girêdayî yî. Tiştê berê hatiye barkirin tê nîşandan.',
    'explore.degraded': 'Beşek ji Vekolînê niha ne berdest e.',
    'explore.tile.featured': 'Taybet',
    'explore.sound.title': 'Dengên trend',
    'explore.label.reel': 'Reel ji {who}',
    'explore.label.video': 'Vîdyo ji {who}',
    'explore.label.album': 'Wêne ji {who}',
    'explore.label.photo': 'Wêne ji {who}',
    'explore.label.views': '{n} temaşe',
    'explore.label.likes': '{n} hezkirin',
    'explore.topics.prev': 'Mijaran paş ve bikişîne',
    'explore.topics.next': 'Mijaran pêş ve bikişîne',
    'explore.grid.label': 'Vekolîn',
    'explore.trending.uses': '{count} car hate bikaranîn',
    'explore.cards.answers': { one: '{count} bersiv', other: '{count} bersiv' },
    'explore.tile.open': 'Veke',
    'explore.label.items': '{n} wêne',
    'explore.stat.views': '{n} temaşe',
    'explore.stat.likes': '{n} hezkirin',
    'explore.stat.comments': '{n} şîrove',
  },
}

/** Translate `key` into `lang`. Placeholders are isolated (bidi-safe) except `count` / `n`, which are digits. */
export function tx(key, params = {}, lang = 'en') {
  let v = DRAFTS[lang]?.[key]
  if (v == null) v = EN[key]
  if (v == null) return key
  if (v && typeof v === 'object') v = pickPlural(v, lang, Number(params.count))
  return String(v).replace(/\{(\w+)\}/g, (_, name) => {
    if (!(name in params)) return `{${name}}`
    const val = String(params[name] ?? '')
    return name === 'count' || name === 'n' ? val : isolate(val)
  })
}

/** `t(key, params)` bound to the reader's language; re-renders when they change it. */
export function useExploreText() {
  const [lang, setLang] = React.useState(searchLang)
  React.useEffect(() => {
    const on = () => setLang(searchLang())
    window.addEventListener('ika:feed-lang-changed', on)
    window.addEventListener(UI_LANG_EVENT, on)
    window.addEventListener('storage', on)
    return () => {
      window.removeEventListener('ika:feed-lang-changed', on)
      window.removeEventListener(UI_LANG_EVENT, on)
      window.removeEventListener('storage', on)
    }
  }, [])
  const t = React.useCallback((key, params) => tx(key, params, lang), [lang])
  return { t, lang }
}
