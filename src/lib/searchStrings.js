/* =========================================================
   searchStrings — the words of search, tags and the composer's tag help.

   English is complete and built in. Arabic, Sorani (ckb) and Kurmanji (kmr) carry the product team's DRAFT strings from
   backend docs/search/TAG_SEARCH.md §11 — EVERY one of them still needs a native proofreader, and so does the plural
   handling of "{count}" lines. A key without a draft in the reader's language falls back to English, never to a guess.

   Language: the web has no UI-language setting yet (the app's own text is English). Search follows the same choice the
   friend-activity lines use — Settings → Privacy → Activity sharing, then the browser language — so a reader who picked
   Sorani there gets Sorani here.

   Names, tags and queries are wrapped in bidi isolates (U+2068/2069) when interpolated, so a Latin tag inside an Arabic
   sentence cannot reorder the words around it.
   ========================================================= */
import React from 'react'
import { isolate } from './searchText.js'
import { uiLang, hasUiLangChoice, browserLang, UI_LANG_EVENT } from './uiLang.js'
import { pickPlural } from './plural.js'

export const EN = {
  'search.placeholder': 'Search people, tags and videos',
  'search.title': 'Search',
  'search.tab.top': 'Top',
  'search.tab.reels': 'Reels',
  'search.tab.posts': 'Posts',
  'search.tab.people': 'People',
  'search.tab.tags': 'Tags',
  'search.tab.questions': 'Questions',
  'search.tab.research': 'Research',
  'search.tab.sounds': 'Sounds',
  'search.tabs.label': 'Result types',
  'search.recent': 'Recent searches',
  'search.clear_history': 'Clear history',
  'search.remove_recent': 'Remove {query} from recent searches',
  'search.trending': 'Trending',
  'search.trending_searches': 'Trending searches',
  'search.empty': 'Nothing found. Try another word or one of these tags.',
  'search.empty_title': 'No results',
  'search.start': 'Search for people, tags, reels and posts.',
  'search.showing_for': 'Showing results for {query}',
  'search.search_instead': 'Search instead for {query}',
  'search.related': 'Related searches',
  'search.related_tags': 'Related tags',
  'search.matched.caption': 'Matches the caption',
  'search.matched.tags': 'Matches a tag',
  'search.matched.ocr': 'Matches text on screen',
  'search.matched.speech': 'Matches what is said',
  'search.matched.alt': 'Matches the description',
  'search.matched.place': 'Matches the place',
  'search.friend_liked': 'A friend liked this',
  'search.friend_liked_many': { one: '{count} friend liked this', other: '{count} friends liked this' },
  'search.filters': 'Filters',
  'search.filter.time': 'Posted',
  'search.filter.time.any': 'Any time',
  'search.filter.time.24h': 'Last 24 hours',
  'search.filter.time.7d': 'Last 7 days',
  'search.filter.time.30d': 'Last 30 days',
  'search.filter.language': 'Language',
  'search.filter.language.any': 'Any language',
  'search.filter.language.ar': 'Arabic',
  'search.filter.language.ckb': 'Sorani Kurdish',
  'search.filter.language.kmr': 'Kurmanji Kurdish',
  'search.filter.language.en': 'English',
  'search.filter.sort': 'Sort by',
  'search.filter.sort.relevance': 'Relevance',
  'search.filter.sort.newest': 'Newest',
  'search.filter.sort.most_liked': 'Most liked',
  'search.load_more': 'Load more',
  'search.loading': 'Searching…',
  'search.degraded': 'Search is running in a simpler mode right now — some results may be missing.',
  'search.gate_down': 'We could not check these results right now. Please try again in a moment.',
  'search.unavailable': 'Search is unavailable right now. Please try again later.',
  'search.people': 'People',
  'search.people_match.handle': 'Matches the username',
  'search.more_here': 'Also in Nibras',
  'search.suggest.label': 'Search suggestions',
  'search.suggest.search_for': 'Search for {query}',
  'search.suggest.tag': 'Tag',
  'search.suggest.person': 'Person',
  'search.suggest.query': 'Search',
  'search.suggest.recent': 'Recent',
  'search.suggest.posts_count': { one: '{count} post', other: '{count} posts' },
  'search.suggest.none': 'No suggestions — press Enter to search.',
  'search.settings.title': 'Search',
  'search.settings.sub': 'Your recent searches and how results are tailored to you. Your searches are never shown to other people.',
  'search.settings.history': 'Save my searches',
  'search.settings.history_desc': 'Keep a list of what you search for so it can be suggested next time.',
  'search.settings.personalize': 'Personalize results',
  'search.settings.personalize_desc': 'Use your language, the tags you follow and your interests to order results that already match.',
  'search.settings.hide_me': "Don't show me in search",
  'search.settings.hide_me_desc': 'Your account and posts will not appear in search results or suggestions.',
  'search.settings.history_list': 'Your recent searches',
  'search.settings.history_empty': 'No saved searches.',
  'search.settings.clear': 'Clear all',
  'search.support.title': 'Support is available',
  'search.support.generic': 'If you are going through something difficult, you do not have to face it alone.',
  'tag.page.posts': { one: '{count} post', other: '{count} posts' },
  'tag.page.title': '#{tag} on Nibras',
  'tag.page.recent_activity': 'Active now',
  'tag.tab.top': 'Top',
  'tag.tab.recent': 'Recent',
  'tag.tab.qna': 'Questions & research',
  'tag.filter.all': 'All',
  'tag.filter.reels': 'Reels',
  'tag.filter.photos': 'Photos',
  'tag.filter.posts': 'Posts',
  'tag.follow': 'Follow tag',
  'tag.unfollow': 'Following',
  'tag.follow_hint': 'Following a tag tailors your search results. It is not shown to other people.',
  'tag.status.restricted': 'This tag is limited',
  'tag.status.hidden': 'This tag is hidden',
  'tag.status.banned': "This tag can't be used",
  'tag.status.pending': 'This tag is being reviewed',
  'tag.not_found': 'This tag isn’t available.',
  'tag.empty': 'Nothing is tagged #{tag} yet.',
  'tag.related': 'Related tags',
  'tag.back': 'Back',
  'tag.description': 'About this tag',
  'tags.hint.specific': 'Specific tags work better than many generic ones',
  'tags.suggest.label': 'Tag suggestions',
  'tags.auto.title': 'Suggested tags',
  'tags.auto.add': 'Add #{tag}',
  'tags.count': '{count} of {max} tags',
  'tags.too_many': 'Only the first {max} tags are kept, and the first 5 matter most.',
  'tags.warn.restricted': '#{tag} is limited: it can be found by exact search but will not be promoted.',
  'tags.warn.banned': '#{tag} can’t be used and will be removed from your post.',
  'tags.warn.pending': '#{tag} is being reviewed: it can be found by exact search but won’t be suggested yet.',
  'tags.warn.hidden': '#{tag} is hidden and won’t show as a tag.',
  'error.search.rate_limited': 'Too many searches. Please wait a moment.',
  'error.search.too_deep': 'That is as far as search goes. Try a more specific search.',
  'error.search.generic': 'We couldn’t search just now. Please try again.',
}

/** DRAFTS (backend docs/search/TAG_SEARCH.md §11) — need native proofreading. Missing keys fall back to English. */
export const DRAFTS = {
  ar: {
    'search.placeholder': 'ابحث عن أشخاص ووسوم وفيديوهات',
    'search.tab.top': 'الأبرز', 'search.tab.reels': 'ريلز', 'search.tab.posts': 'المنشورات', 'search.tab.people': 'الأشخاص', 'search.tab.tags': 'الوسوم',
    'search.recent': 'عمليات البحث الأخيرة', 'search.clear_history': 'مسح السجل', 'search.trending': 'الرائج',
    'search.empty': 'لا توجد نتائج. جرّب كلمة أخرى أو أحد هذه الوسوم.',
    'search.showing_for': 'عرض نتائج {query}', 'search.search_instead': 'ابحث بدلاً من ذلك عن {query}', 'search.related': 'عمليات بحث ذات صلة',
    'search.matched.caption': 'يطابق الوصف', 'search.matched.tags': 'يطابق وسماً', 'search.matched.ocr': 'يطابق نصاً على الشاشة', 'search.matched.speech': 'يطابق ما يُقال',
    'search.friend_liked': 'أعجب هذا صديقاً',
    'search.settings.history': 'احفظ عمليات بحثي', 'search.settings.personalize': 'خصّص النتائج', 'search.settings.hide_me': 'لا تُظهرني في البحث',
    // Arabic counted nouns take six forms (CLDR zero · one · two · few · many · other) — DRAFTS, need native review.
    'tag.page.posts': { zero: 'لا منشورات', one: 'منشور واحد', two: 'منشوران', few: '{count} منشورات', many: '{count} منشورًا', other: '{count} منشور' },
    'search.suggest.posts_count': { zero: 'لا منشورات', one: 'منشور واحد', two: 'منشوران', few: '{count} منشورات', many: '{count} منشورًا', other: '{count} منشور' },
    'search.friend_liked_many': { one: 'أعجب هذا صديقٌ واحد', two: 'أعجب هذا صديقان', few: 'أعجب هذا {count} أصدقاء', many: 'أعجب هذا {count} صديقًا', other: 'أعجب هذا {count} صديق' },
    'tag.follow': 'متابعة الوسم', 'tag.unfollow': 'تتابعه',
    'tag.status.restricted': 'هذا الوسم محدود', 'tag.status.banned': 'لا يمكن استخدام هذا الوسم',
    'tags.hint.specific': 'الوسوم المحددة أفضل من كثرة الوسوم العامة',
    'error.search.rate_limited': 'عدد كبير من عمليات البحث. يرجى الانتظار قليلاً.',
  },
  ckb: {
    'search.placeholder': 'بگەڕێ بۆ کەس و هاشتاگ و ڤیدیۆ',
    'search.tab.top': 'باشترین', 'search.tab.reels': 'ڕیڵز', 'search.tab.posts': 'پۆستەکان', 'search.tab.people': 'خەڵک', 'search.tab.tags': 'هاشتاگەکان',
    'search.recent': 'گەڕانە دوایینەکان', 'search.clear_history': 'سڕینەوەی مێژوو', 'search.trending': 'باو',
    'search.empty': 'هیچ نەدۆزرایەوە. وشەیەکی تر یان یەکێک لەم هاشتاگانە تاقی بکەرەوە.',
    'search.showing_for': 'ئەنجامەکان بۆ {query} پیشان دەدرێن', 'search.search_instead': 'لەجیاتی ئەوە بگەڕێ بۆ {query}', 'search.related': 'گەڕانی پەیوەندیدار',
    'search.matched.caption': 'لەگەڵ وەسفەکە دەگونجێت', 'search.matched.tags': 'لەگەڵ هاشتاگێک دەگونجێت', 'search.matched.ocr': 'لەگەڵ دەقی سەر شاشە دەگونجێت', 'search.matched.speech': 'لەگەڵ ئەوەی دەوترێت دەگونجێت',
    'search.friend_liked': 'هاوڕێیەک ئەمەی بەدڵ بوو',
    'search.settings.history': 'گەڕانەکانم هەڵبگرە', 'search.settings.personalize': 'ئەنجامەکان بۆ من تایبەت بکە', 'search.settings.hide_me': 'من لە گەڕان پیشان مەدە',
    'tag.page.posts': '{count} پۆست', 'tag.follow': 'شوێنکەوتنی هاشتاگ', 'tag.unfollow': 'شوێنکەوتووی',
    'tag.status.restricted': 'ئەم هاشتاگە سنووردارە', 'tag.status.banned': 'ئەم هاشتاگە بەکارناهێنرێت',
    'tags.hint.specific': 'هاشتاگی دیاریکراو باشترە لە زۆری هاشتاگی گشتی',
    'error.search.rate_limited': 'گەڕانی زۆر. تکایە کەمێک چاوەڕێ بکە.',
  },
  kmr: {
    'search.placeholder': 'Li mirov, nîşan û vîdyoyan bigere',
    'search.tab.top': 'Çêtirîn', 'search.tab.reels': 'Reels', 'search.tab.posts': 'Şandî', 'search.tab.people': 'Mirov', 'search.tab.tags': 'Nîşan',
    'search.recent': 'Lêgerînên dawî', 'search.clear_history': 'Dîrokê paqij bike', 'search.trending': 'Trend',
    'search.empty': 'Tiştek nehat dîtin. Peyveke din an yek ji van nîşanan biceribîne.',
    'search.showing_for': 'Encamên ji bo {query} tên nîşandan', 'search.search_instead': 'Li şûna wê li {query} bigere', 'search.related': 'Lêgerînên têkildar',
    'search.matched.caption': 'Bi hênkirinê re li hev tê', 'search.matched.tags': 'Bi nîşanekê re li hev tê', 'search.matched.ocr': 'Bi nivîsa li ser ekranê re li hev tê', 'search.matched.speech': 'Bi tiştê tê gotin re li hev tê',
    'search.friend_liked': 'Heval ji vê hez kir',
    'search.settings.history': 'Lêgerînên min tomar bike', 'search.settings.personalize': 'Encaman ji bo min taybet bike', 'search.settings.hide_me': 'Min di lêgerînê de nîşan nede',
    'tag.page.posts': '{count} şandî', 'tag.follow': 'Nîşanê bişopîne', 'tag.unfollow': 'Tê şopandin',
    'tag.status.restricted': 'Ev nîşan sînordar e', 'tag.status.banned': 'Ev nîşan nayê bikaranîn',
    'tags.hint.specific': 'Nîşanên taybet ji gelek nîşanên giştî çêtir in',
    'error.search.rate_limited': 'Pir lêgerîn. Ji kerema xwe hinekî bisekine.',
  },
}


/**
 * Translate `key` into `lang` ('en' | 'ar' | 'ckb' | 'kmr'). `{name}` placeholders are filled from `params`; every
 * interpolated value is isolated for bidi safety, except `count`, which is digits. A value written as an object is a
 * plural table (`one`/`other`, …) chosen by `params.count`.
 */
export function ts(key, params = {}, lang = 'en') {
  let v = DRAFTS[lang]?.[key]
  if (v == null) v = EN[key]
  if (v == null) return key
  if (v && typeof v === 'object') v = pickPlural(v, lang, Number(params.count))
  return String(v).replace(/\{(\w+)\}/g, (_, name) => {
    if (!(name in params)) return `{${name}}`
    // `countText` lets a caller show "12.4K" while `count` still drives plural selection.
    const val = String(name === 'count' && params.countText != null ? params.countText : (params[name] ?? ''))
    return name === 'count' || name === 'max' ? val : isolate(val)
  })
}

/* Same preference as lib/feedText.js: the reader's Activity-sharing language pick, else the app's UI language. */
const PREF_KEY = 'ika:feed-lang'
/** The reader's language for search. */
export function searchLang() {
  try {
    const pref = typeof localStorage !== 'undefined' ? localStorage.getItem(PREF_KEY) : null
    if (pref && ['en', 'ar', 'ckb', 'kmr'].includes(pref)) return pref
    return hasUiLangChoice() ? uiLang() : browserLang()
  } catch { return 'en' }
}

/** `t(key, params)` bound to the reader's language; re-renders when they change the preference. */
export function useSearchText() {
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
  const t = React.useCallback((key, params) => ts(key, params, lang), [lang])
  return { t, lang }
}
