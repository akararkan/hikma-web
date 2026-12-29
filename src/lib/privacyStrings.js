/* =========================================================
   Private accounts & follow requests — web copy in en · ar · ckb (Sorani) · kmr (Kurmanji).

   English is complete. Arabic, Sorani and Kurmanji are DRAFTS (needsNativeReview) — every line must be proofread by a
   native speaker before it ships to those readers. A key a language lacks falls back to English, never to the raw key.
   Values are strings or CLDR plural tables { zero, one, two, few, many, other } (lib/plural.js); `{n}` and `{name}`
   style placeholders are filled from the vars object.
   ========================================================= */
import React from 'react'
import { pickPlural } from './plural.js'
import { uiLang, UI_LANG_EVENT } from './uiLang.js'

export const PRIVACY_NEEDS_NATIVE_REVIEW = ['ar', 'ckb', 'kmr']

export const PRIVACY_STRINGS = {
  en: {
    follow: 'Follow', followBack: 'Follow back', requested: 'Requested', following: 'Following', friends: 'Friends',
    unfollow: 'Unfollow', cancelRequest: 'Cancel request', cancelRequestTitle: 'Cancel follow request?',
    cancelRequestMsg: "{handle} won't see your request any more.", cancelRequestMsgAnon: "They won't see your request any more.",
    requestSent: 'Follow request sent', requestCancelled: 'Request cancelled', unfollowed: 'Unfollowed', followingNow: 'Following',
    rateLimited: 'Too many follow requests — try again later', updateFailed: 'Could not update following',
    privateAccount: 'Private account', privatePill: 'Private', privateLock: 'Private account',
    lockedTitle: 'This account is private',
    lockedPending: "Your follow request is pending. You'll see their posts, reels and stories once they approve it.",
    lockedFollow: 'Follow this account to see their posts, reels and stories. Research papers stay public.',
    listsLocked: 'This account is private',
    // settings
    cardSub: 'Choose who can see your posts, reels and stories.',
    privateToggleDesc: 'Only approved followers see your posts, reels, stories, reposts and follower lists. Your name, photo and bio stay visible. Research papers and Q&A stay public.',
    autoApprove: 'Approve pending requests when I go public',
    autoApproveDesc: 'If you switch back to public, people waiting for approval become followers.',
    goPublicTitle: 'Switch to public?',
    goPublicMsgPending: { one: 'Anyone will be able to see your posts, reels and stories, and your {n} pending request will be approved.', other: 'Anyone will be able to see your posts, reels and stories, and your {n} pending requests will be approved.' },
    goPublicMsg: 'Anyone will be able to see your posts, reels and stories and follow you without asking.',
    goPublicConfirm: 'Switch to public',
    goPrivateTitle: 'Make your account private?',
    goPrivateMsg: 'Only people you approve will see your posts, reels, stories and follower lists. Your current followers stay. Research papers and Q&A remain public.',
    goPrivateConfirm: 'Make private',
    approvedOnSwitch: { one: '{n} pending request approved', other: '{n} pending requests approved' },
    requestsRow: 'Follow requests', open: 'Open',
    waiting: { zero: 'No pending requests', one: '{n} waiting for your approval', other: '{n} waiting for your approval' },
    // requests page
    requestsTitle: 'Follow requests', tabRequests: 'Requests', tabSent: 'Sent',
    requestsSubIn: 'People who asked to follow your private account. Declining is silent.',
    requestsSubSent: 'Requests you sent to private accounts.',
    approve: 'Approve', decline: 'Decline', approveAll: 'Approve all',
    approveAllTitle: 'Approve all requests?',
    approveAllMsg: 'Everyone waiting will become a follower and see your posts, reels and stories.',
    approvedCount: { zero: 'No requests approved', one: '{n} request approved', other: '{n} requests approved' },
    approved: 'Approved', declined: 'Declined', noLongerPending: 'No longer pending',
    emptyIn: 'No follow requests', emptyInSub: 'When your account is private, new followers appear here for approval.',
    emptySent: 'No pending requests', emptySentSub: 'Requests you send to private accounts appear here until they answer.',
    loadMore: 'Load more', back: 'Back', loading: 'Loading…',
    // notifications / nav
    requestsEntrySub: 'Approve or decline people who want to follow you',
    requestsBadge: { one: '{n} follow request', other: '{n} follow requests' },
    // remove follower
    removeFollowerDone: 'Removed {handle} from your followers',
  },
  ar: {
    follow: 'متابعة', followBack: 'متابعة بالمثل', requested: 'تم الطلب', following: 'تتابعه', friends: 'أصدقاء',
    unfollow: 'إلغاء المتابعة', cancelRequest: 'إلغاء الطلب', cancelRequestTitle: 'إلغاء طلب المتابعة؟',
    cancelRequestMsg: 'لن يرى {handle} طلبك بعد الآن.', cancelRequestMsgAnon: 'لن يروا طلبك بعد الآن.',
    requestSent: 'أُرسل طلب المتابعة', requestCancelled: 'أُلغي الطلب', unfollowed: 'أُلغيت المتابعة', followingNow: 'تتابعه الآن',
    rateLimited: 'طلبات متابعة كثيرة — حاول لاحقًا', updateFailed: 'تعذّر تحديث المتابعة',
    privateAccount: 'حساب خاص', privatePill: 'خاص', privateLock: 'حساب خاص',
    lockedTitle: 'هذا الحساب خاص',
    lockedPending: 'طلب متابعتك قيد الانتظار. سترى منشوراته ومقاطعه وقصصه بعد الموافقة.',
    lockedFollow: 'تابع هذا الحساب لترى منشوراته ومقاطعه وقصصه. تبقى الأبحاث عامة.',
    listsLocked: 'هذا الحساب خاص',
    cardSub: 'اختر من يمكنه رؤية منشوراتك ومقاطعك وقصصك.',
    privateToggleDesc: 'المتابعون الموافق عليهم فقط يرون منشوراتك ومقاطعك وقصصك وإعادات نشرك وقوائم متابعيك. يبقى اسمك وصورتك ونبذتك ظاهرة. تبقى الأبحاث والأسئلة عامة.',
    autoApprove: 'الموافقة على الطلبات المعلّقة عند التحويل إلى عام',
    autoApproveDesc: 'إذا عدت إلى حساب عام، يصبح المنتظرون متابعين.',
    goPublicTitle: 'التحويل إلى حساب عام؟',
    goPublicMsgPending: { zero: 'سيتمكن الجميع من رؤية منشوراتك ومقاطعك وقصصك.', one: 'سيتمكن الجميع من رؤية منشوراتك ومقاطعك وقصصك، وستتم الموافقة على طلب واحد معلّق.', two: 'سيتمكن الجميع من رؤية منشوراتك ومقاطعك وقصصك، وستتم الموافقة على طلبين معلّقين.', few: 'سيتمكن الجميع من رؤية منشوراتك ومقاطعك وقصصك، وستتم الموافقة على {n} طلبات معلّقة.', many: 'سيتمكن الجميع من رؤية منشوراتك ومقاطعك وقصصك، وستتم الموافقة على {n} طلبًا معلّقًا.', other: 'سيتمكن الجميع من رؤية منشوراتك ومقاطعك وقصصك، وستتم الموافقة على {n} طلب معلّق.' },
    goPublicMsg: 'سيتمكن الجميع من رؤية منشوراتك ومقاطعك وقصصك ومتابعتك دون طلب.',
    goPublicConfirm: 'التحويل إلى عام',
    goPrivateTitle: 'جعل حسابك خاصًا؟',
    goPrivateMsg: 'فقط من توافق عليهم سيرون منشوراتك ومقاطعك وقصصك وقوائم متابعيك. يبقى متابعوك الحاليون. تبقى الأبحاث والأسئلة عامة.',
    goPrivateConfirm: 'جعله خاصًا',
    approvedOnSwitch: { zero: 'لم تتم الموافقة على أي طلب', one: 'تمت الموافقة على طلب واحد', two: 'تمت الموافقة على طلبين', few: 'تمت الموافقة على {n} طلبات', many: 'تمت الموافقة على {n} طلبًا', other: 'تمت الموافقة على {n} طلب' },
    requestsRow: 'طلبات المتابعة', open: 'فتح',
    waiting: { zero: 'لا طلبات معلّقة', one: 'طلب واحد بانتظار موافقتك', two: 'طلبان بانتظار موافقتك', few: '{n} طلبات بانتظار موافقتك', many: '{n} طلبًا بانتظار موافقتك', other: '{n} طلب بانتظار موافقتك' },
    requestsTitle: 'طلبات المتابعة', tabRequests: 'الطلبات', tabSent: 'المُرسلة',
    requestsSubIn: 'أشخاص طلبوا متابعة حسابك الخاص. الرفض لا يُبلَّغ.',
    requestsSubSent: 'طلبات أرسلتها إلى حسابات خاصة.',
    approve: 'موافقة', decline: 'رفض', approveAll: 'الموافقة على الكل',
    approveAllTitle: 'الموافقة على كل الطلبات؟',
    approveAllMsg: 'سيصبح كل المنتظرين متابعين ويرون منشوراتك ومقاطعك وقصصك.',
    approvedCount: { zero: 'لم تتم الموافقة على أي طلب', one: 'تمت الموافقة على طلب واحد', two: 'تمت الموافقة على طلبين', few: 'تمت الموافقة على {n} طلبات', many: 'تمت الموافقة على {n} طلبًا', other: 'تمت الموافقة على {n} طلب' },
    approved: 'تمت الموافقة', declined: 'تم الرفض', noLongerPending: 'لم يعد معلّقًا',
    emptyIn: 'لا طلبات متابعة', emptyInSub: 'عندما يكون حسابك خاصًا، يظهر المتابعون الجدد هنا للموافقة.',
    emptySent: 'لا طلبات معلّقة', emptySentSub: 'تظهر هنا الطلبات التي ترسلها إلى حسابات خاصة حتى يتم الرد.',
    loadMore: 'تحميل المزيد', back: 'رجوع', loading: 'جارٍ التحميل…',
    requestsEntrySub: 'وافق على من يريد متابعتك أو ارفضه',
    requestsBadge: { zero: 'لا طلبات متابعة', one: 'طلب متابعة واحد', two: 'طلبا متابعة', few: '{n} طلبات متابعة', many: '{n} طلب متابعة', other: '{n} طلب متابعة' },
    removeFollowerDone: 'أُزيل {handle} من متابعيك',
  },
  ckb: {
    follow: 'فۆڵۆو', followBack: 'فۆڵۆوکردنەوە', requested: 'داواکراوە', following: 'فۆڵۆوت کردووە', friends: 'هاوڕێ',
    unfollow: 'لابردنی فۆڵۆو', cancelRequest: 'هەڵوەشاندنەوەی داواکاری', cancelRequestTitle: 'داواکاری فۆڵۆو هەڵبوەشێنرێتەوە؟',
    cancelRequestMsg: '{handle} چیتر داواکارییەکەت نابینێت.', cancelRequestMsgAnon: 'چیتر داواکارییەکەت نابینن.',
    requestSent: 'داواکاری فۆڵۆو نێردرا', requestCancelled: 'داواکاری هەڵوەشێنرایەوە', unfollowed: 'فۆڵۆو لابرا', followingNow: 'ئێستا فۆڵۆوت کردووە',
    rateLimited: 'داواکاری فۆڵۆوی زۆر — دواتر هەوڵ بدەرەوە', updateFailed: 'نەتوانرا فۆڵۆو نوێ بکرێتەوە',
    privateAccount: 'هەژماری تایبەت', privatePill: 'تایبەت', privateLock: 'هەژماری تایبەت',
    lockedTitle: 'ئەم هەژمارە تایبەتە',
    lockedPending: 'داواکاری فۆڵۆوەکەت چاوەڕێیە. دوای ڕەزامەندی پۆست و ڕیڵ و ستۆرییەکانی دەبینیت.',
    lockedFollow: 'ئەم هەژمارە فۆڵۆو بکە بۆ بینینی پۆست و ڕیڵ و ستۆرییەکانی. توێژینەوەکان گشتی دەمێننەوە.',
    listsLocked: 'ئەم هەژمارە تایبەتە',
    cardSub: 'هەڵبژێرە کێ دەتوانێت پۆست و ڕیڵ و ستۆرییەکانت ببینێت.',
    privateToggleDesc: 'تەنها فۆڵۆوەرە پەسەندکراوەکان پۆست و ڕیڵ و ستۆری و دووبارە بڵاوکراوە و لیستی فۆڵۆوەرەکانت دەبینن. ناو و وێنە و بایۆکەت دیار دەمێنن. توێژینەوە و پرسیار و وەڵامەکان گشتی دەمێننەوە.',
    autoApprove: 'پەسەندکردنی داواکارییە چاوەڕێکان کاتێک گشتی دەبمەوە',
    autoApproveDesc: 'ئەگەر بگەڕێیتەوە بۆ گشتی، ئەوانەی چاوەڕێن دەبنە فۆڵۆوەر.',
    goPublicTitle: 'بگۆڕدرێت بۆ گشتی؟',
    goPublicMsgPending: { one: 'هەموو کەس دەتوانێت پۆست و ڕیڵ و ستۆرییەکانت ببینێت، و {n} داواکاری چاوەڕێ پەسەند دەکرێت.', other: 'هەموو کەس دەتوانێت پۆست و ڕیڵ و ستۆرییەکانت ببینێت، و {n} داواکاری چاوەڕێ پەسەند دەکرێن.' },
    goPublicMsg: 'هەموو کەس دەتوانێت پۆست و ڕیڵ و ستۆرییەکانت ببینێت و بەبێ پرسیار فۆڵۆوت بکات.',
    goPublicConfirm: 'گۆڕین بۆ گشتی',
    goPrivateTitle: 'هەژمارەکەت تایبەت بکرێت؟',
    goPrivateMsg: 'تەنها ئەوانەی پەسەندیان دەکەیت پۆست و ڕیڵ و ستۆری و لیستی فۆڵۆوەرەکانت دەبینن. فۆڵۆوەرە ئێستاییەکانت دەمێننەوە. توێژینەوە و پرسیار و وەڵامەکان گشتی دەمێننەوە.',
    goPrivateConfirm: 'تایبەتی بکە',
    approvedOnSwitch: { one: '{n} داواکاری چاوەڕێ پەسەند کرا', other: '{n} داواکاری چاوەڕێ پەسەند کران' },
    requestsRow: 'داواکارییەکانی فۆڵۆو', open: 'کردنەوە',
    waiting: { zero: 'هیچ داواکارییەکی چاوەڕێ نییە', one: '{n} چاوەڕێی ڕەزامەندیتە', other: '{n} چاوەڕێی ڕەزامەندیتن' },
    requestsTitle: 'داواکارییەکانی فۆڵۆو', tabRequests: 'داواکارییەکان', tabSent: 'نێردراوەکان',
    requestsSubIn: 'ئەو کەسانەی داوایان کردووە هەژمارە تایبەتەکەت فۆڵۆو بکەن. ڕەتکردنەوە بێدەنگە.',
    requestsSubSent: 'ئەو داواکاریانەی بۆ هەژمارە تایبەتەکانت ناردووە.',
    approve: 'پەسەندکردن', decline: 'ڕەتکردنەوە', approveAll: 'پەسەندکردنی هەموو',
    approveAllTitle: 'هەموو داواکارییەکان پەسەند بکرێن؟',
    approveAllMsg: 'هەموو چاوەڕێکان دەبنە فۆڵۆوەر و پۆست و ڕیڵ و ستۆرییەکانت دەبینن.',
    approvedCount: { zero: 'هیچ داواکارییەک پەسەند نەکرا', one: '{n} داواکاری پەسەند کرا', other: '{n} داواکاری پەسەند کران' },
    approved: 'پەسەند کرا', declined: 'ڕەت کرایەوە', noLongerPending: 'چیتر چاوەڕێ نییە',
    emptyIn: 'هیچ داواکاری فۆڵۆوێک نییە', emptyInSub: 'کاتێک هەژمارەکەت تایبەتە، فۆڵۆوەرە نوێیەکان لێرە بۆ پەسەندکردن دەردەکەون.',
    emptySent: 'هیچ داواکارییەکی چاوەڕێ نییە', emptySentSub: 'داواکارییەکانت بۆ هەژمارە تایبەتەکان لێرە دەردەکەون تا وەڵام دەدەنەوە.',
    loadMore: 'زیاتر', back: 'گەڕانەوە', loading: 'بار دەکرێت…',
    requestsEntrySub: 'ئەوانەی دەیانەوێت فۆڵۆوت بکەن پەسەند یان ڕەت بکەرەوە',
    requestsBadge: { one: '{n} داواکاری فۆڵۆو', other: '{n} داواکاری فۆڵۆو' },
    removeFollowerDone: '{handle} لە فۆڵۆوەرەکانت لابرا',
  },
  kmr: {
    follow: 'Bişopîne', followBack: 'Tu jî bişopîne', requested: 'Hat xwestin', following: 'Dişopînî', friends: 'Heval',
    unfollow: 'Şopandinê rawestîne', cancelRequest: 'Daxwazê betal bike', cancelRequestTitle: 'Daxwaza şopandinê betal bikî?',
    cancelRequestMsg: '{handle} êdî daxwaza te nabîne.', cancelRequestMsgAnon: 'Êdî daxwaza te nabînin.',
    requestSent: 'Daxwaza şopandinê hat şandin', requestCancelled: 'Daxwaz hat betalkirin', unfollowed: 'Şopandin hat rawestandin', followingNow: 'Niha dişopînî',
    rateLimited: 'Gelek daxwazên şopandinê — paşê dîsa biceribîne', updateFailed: 'Şopandin nehat nûkirin',
    privateAccount: 'Hesabê taybet', privatePill: 'Taybet', privateLock: 'Hesabê taybet',
    lockedTitle: 'Ev hesab taybet e',
    lockedPending: 'Daxwaza te ya şopandinê li bendê ye. Piştî pejirandinê tu ê şandî, reel û çîrokên wan bibînî.',
    lockedFollow: 'Vî hesabî bişopîne da ku şandî, reel û çîrokên wî bibînî. Lêkolîn giştî dimînin.',
    listsLocked: 'Ev hesab taybet e',
    cardSub: 'Hilbijêre kî dikare şandî, reel û çîrokên te bibîne.',
    privateToggleDesc: 'Tenê şopînerên pejirandî şandî, reel, çîrok, ji nû ve weşandin û lîsteyên şopînerên te dibînin. Nav, wêne û biyografiya te xuya dimînin. Lêkolîn û pirs û bersiv giştî dimînin.',
    autoApprove: 'Dema ku giştî bibim daxwazên li bendê bipejirîne',
    autoApproveDesc: 'Heke tu vegerî giştî, kesên li bendê dibin şopîner.',
    goPublicTitle: 'Bibe giştî?',
    goPublicMsgPending: { one: 'Her kes dikare şandî, reel û çîrokên te bibîne, û {n} daxwaza li bendê dê were pejirandin.', other: 'Her kes dikare şandî, reel û çîrokên te bibîne, û {n} daxwazên li bendê dê werin pejirandin.' },
    goPublicMsg: 'Her kes dikare şandî, reel û çîrokên te bibîne û bêyî pirsînê te bişopîne.',
    goPublicConfirm: 'Bike giştî',
    goPrivateTitle: 'Hesabê xwe taybet bikî?',
    goPrivateMsg: 'Tenê kesên ku tu dipejirînî dê şandî, reel, çîrok û lîsteyên şopînerên te bibînin. Şopînerên te yên niha dimînin. Lêkolîn û pirs û bersiv giştî dimînin.',
    goPrivateConfirm: 'Taybet bike',
    approvedOnSwitch: { one: '{n} daxwaza li bendê hat pejirandin', other: '{n} daxwazên li bendê hatin pejirandin' },
    requestsRow: 'Daxwazên şopandinê', open: 'Veke',
    waiting: { zero: 'Tu daxwaz li bendê nîne', one: '{n} li benda pejirandina te ye', other: '{n} li benda pejirandina te ne' },
    requestsTitle: 'Daxwazên şopandinê', tabRequests: 'Daxwaz', tabSent: 'Şandî',
    requestsSubIn: 'Kesên ku xwestin hesabê te yê taybet bişopînin. Redkirin bêdeng e.',
    requestsSubSent: 'Daxwazên ku te ji hesabên taybet re şandine.',
    approve: 'Bipejirîne', decline: 'Red bike', approveAll: 'Hemûyan bipejirîne',
    approveAllTitle: 'Hemû daxwazan bipejirînî?',
    approveAllMsg: 'Her kesê li bendê dê bibe şopîner û şandî, reel û çîrokên te bibîne.',
    approvedCount: { zero: 'Tu daxwaz nehat pejirandin', one: '{n} daxwaz hat pejirandin', other: '{n} daxwaz hatin pejirandin' },
    approved: 'Hat pejirandin', declined: 'Hat redkirin', noLongerPending: 'Êdî ne li bendê ye',
    emptyIn: 'Tu daxwaza şopandinê tune', emptyInSub: 'Dema hesabê te taybet be, şopînerên nû li vir ji bo pejirandinê xuya dibin.',
    emptySent: 'Tu daxwaz li bendê nîne', emptySentSub: 'Daxwazên ku tu ji hesabên taybet re dişînî heta bersivê li vir xuya dibin.',
    loadMore: 'Zêdetir bar bike', back: 'Vegere', loading: 'Tê barkirin…',
    requestsEntrySub: 'Kesên ku dixwazin te bişopînin bipejirîne an red bike',
    requestsBadge: { one: '{n} daxwaza şopandinê', other: '{n} daxwazên şopandinê' },
    removeFollowerDone: '{handle} ji şopînerên te hat rakirin',
  },
}

/** One string for `lang`, with `{x}` placeholders filled and plural tables resolved by CLDR rules. */
export function privacyText(key, lang = 'en', vars = {}, n) {
  const table = PRIVACY_STRINGS[lang] || PRIVACY_STRINGS.en
  let v = table[key]
  if (v == null) v = PRIVACY_STRINGS.en[key]
  if (v == null) return ''
  if (typeof v === 'object') {
    const count = Number(n ?? vars.n ?? 0)
    v = (count === 0 && v.zero != null) ? v.zero : (pickPlural(v, lang in PRIVACY_STRINGS ? lang : 'en', count) ?? v.other ?? '')
  }
  return String(v).replace(/\{(\w+)\}/g, (_, k) => (vars[k] != null ? String(vars[k]) : ''))
}

/** Non-React callers (toasts in plain functions): the current UI language. */
export const pt = (key, vars, n) => privacyText(key, uiLang(), vars, n)

/** React: re-renders when the reader changes the UI language. */
export function usePrivacyText() {
  const [lang, setLang] = React.useState(uiLang)
  React.useEffect(() => {
    const on = () => setLang(uiLang())
    window.addEventListener(UI_LANG_EVENT, on)
    window.addEventListener('storage', on)
    return () => { window.removeEventListener(UI_LANG_EVENT, on); window.removeEventListener('storage', on) }
  }, [])
  const t = React.useCallback((key, vars = {}, n) => privacyText(key, lang, vars, n), [lang])
  return { t, lang }
}
