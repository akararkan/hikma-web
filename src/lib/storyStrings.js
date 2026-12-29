/* =========================================================
   Story player copy — en · ar · ckb (Sorani) · kmr (Kurmanji).
   English is complete. Arabic, Sorani and Kurmanji are DRAFTS written by an engineer (needsNativeReview): proofread by a
   native speaker before they ship. A key a language lacks falls back to English, never to a raw key.
   `{n}` / `{name}` placeholders are filled from the vars object.
   ========================================================= */
import React from 'react'
import { uiLang, UI_LANG_EVENT } from './uiLang.js'

export const STORY_NEEDS_NATIVE_REVIEW = ['ar', 'ckb', 'kmr']

export const STORY_STRINGS = {
  en: {
    storiesBy: 'Stories by {name}', storyOf: 'Story {n} of {total}', yourStory: 'Your story', close: 'Close', more: 'More options',
    prevStory: 'Previous story', nextStory: 'Next story', prevAuthor: 'Stories by {name}', nextAuthor: 'Stories by {name}',
    pause: 'Pause', play: 'Play', mute: 'Mute', unmute: 'Turn sound on', viewProfile: 'View {name}’s profile',
    closeFriends: 'Close friends', seenBy: 'Seen by {n}', onlyYou: 'Only you can see this story until it clears.',
    processing: 'Processing — it will appear for others when it is ready.', loading: 'Loading story…', buffering: 'Buffering',
    authorFailed: 'These stories couldn’t be loaded.', frameFailed: 'This story couldn’t be loaded.', retry: 'Try again', skip: 'Skip',
    storyOptions: 'Story options', keysHint: '← → people · Space pause · M sound · Esc close',
    replyTo: 'Reply to {name}…', sendReply: 'Send reply', loveStory: 'Love this story', removeReaction: 'Remove reaction', quickReactions: 'Quick reactions',
    replySent: 'Reply sent', replyFailed: 'Could not send', repliesOff: 'Replies are turned off for this story', repliesFriends: 'Only friends can reply to this story',
    insights: 'Insights', addHighlight: 'Add to highlight', storyPrivacy: 'Story privacy', copyLink: 'Copy link', linkCopied: 'Link copied', linkFailed: 'Could not copy the link',
    muteStories: 'Mute {name}’s stories', mutedToast: 'Stories muted — they won’t show in your tray', hideStory: 'Hide this story', hiddenToast: 'Story hidden on this device',
    report: 'Report', deleteStory: 'Delete story', storyDeleted: 'Story deleted', reactFailed: 'Could not react',
    storyCard: 'Story', storyGone: 'This story is no longer available', viewStory: 'View story',
  },
  ar: {
    storiesBy: 'قصص {name}', storyOf: 'القصة {n} من {total}', yourStory: 'قصتك', close: 'إغلاق', more: 'المزيد',
    prevStory: 'القصة السابقة', nextStory: 'القصة التالية', prevAuthor: 'قصص {name}', nextAuthor: 'قصص {name}',
    pause: 'إيقاف مؤقت', play: 'تشغيل', mute: 'كتم الصوت', unmute: 'تشغيل الصوت', viewProfile: 'عرض ملف {name}',
    closeFriends: 'الأصدقاء المقرّبون', seenBy: 'شاهدها {n}', onlyYou: 'أنت وحدك ترى هذه القصة حتى تُراجَع.',
    processing: 'قيد المعالجة — ستظهر للآخرين عندما تصبح جاهزة.', loading: 'جارٍ تحميل القصة…', buffering: 'جارٍ التحميل',
    authorFailed: 'تعذّر تحميل هذه القصص.', frameFailed: 'تعذّر تحميل هذه القصة.', retry: 'حاول مرة أخرى', skip: 'تخطّي',
    storyOptions: 'خيارات القصة', keysHint: '← → الأشخاص · مسافة إيقاف · M الصوت · Esc إغلاق',
    replyTo: 'الرد على {name}…', sendReply: 'إرسال الرد', loveStory: 'أعجبتني القصة', removeReaction: 'إزالة التفاعل', quickReactions: 'تفاعلات سريعة',
    replySent: 'تم إرسال الرد', replyFailed: 'تعذّر الإرسال', repliesOff: 'الردود متوقفة لهذه القصة', repliesFriends: 'الأصدقاء فقط يمكنهم الرد على هذه القصة',
    insights: 'الإحصاءات', addHighlight: 'إضافة إلى المميّز', storyPrivacy: 'خصوصية القصة', copyLink: 'نسخ الرابط', linkCopied: 'تم نسخ الرابط', linkFailed: 'تعذّر نسخ الرابط',
    muteStories: 'كتم قصص {name}', mutedToast: 'تم كتم القصص — لن تظهر في شريطك', hideStory: 'إخفاء هذه القصة', hiddenToast: 'أُخفيت القصة على هذا الجهاز',
    report: 'إبلاغ', deleteStory: 'حذف القصة', storyDeleted: 'تم حذف القصة', reactFailed: 'تعذّر التفاعل',
    storyCard: 'قصة', storyGone: 'هذه القصة لم تعد متاحة', viewStory: 'عرض القصة',
  },
  ckb: {
    storiesBy: 'چیرۆکەکانی {name}', storyOf: 'چیرۆکی {n} لە {total}', yourStory: 'چیرۆکەکەت', close: 'داخستن', more: 'زیاتر',
    prevStory: 'چیرۆکی پێشوو', nextStory: 'چیرۆکی دواتر', prevAuthor: 'چیرۆکەکانی {name}', nextAuthor: 'چیرۆکەکانی {name}',
    pause: 'وەستاندنی کاتی', play: 'لێدان', mute: 'بێدەنگکردن', unmute: 'دەنگ بکەرەوە', viewProfile: 'پرۆفایلی {name} ببینە',
    closeFriends: 'هاوڕێ نزیکەکان', seenBy: 'بینراوە لەلایەن {n}', onlyYou: 'تەنها تۆ ئەم چیرۆکە دەبینیت تا پشکنین تەواو دەبێت.',
    processing: 'لە پرۆسێسکردندایە — کاتێک ئامادە بوو بۆ ئەوانی تر دەردەکەوێت.', loading: 'چیرۆکەکە بار دەکرێت…', buffering: 'بارکردن',
    authorFailed: 'ئەم چیرۆکانە بار نەکران.', frameFailed: 'ئەم چیرۆکە بار نەکرا.', retry: 'دووبارە هەوڵبدەرەوە', skip: 'تێپەڕێنە',
    storyOptions: 'هەڵبژاردەکانی چیرۆک', keysHint: '← → کەسەکان · بۆشایی وەستان · M دەنگ · Esc داخستن',
    replyTo: 'وەڵامی {name} بدەرەوە…', sendReply: 'ناردنی وەڵام', loveStory: 'ئەم چیرۆکەم بەدڵە', removeReaction: 'لابردنی کاردانەوە', quickReactions: 'کاردانەوەی خێرا',
    replySent: 'وەڵام نێردرا', replyFailed: 'نەنێردرا', repliesOff: 'وەڵامدانەوە بۆ ئەم چیرۆکە ناچالاکە', repliesFriends: 'تەنها هاوڕێکان دەتوانن وەڵامی ئەم چیرۆکە بدەنەوە',
    insights: 'ئامارەکان', addHighlight: 'زیادکردن بۆ هایلایت', storyPrivacy: 'تایبەتمەندی چیرۆک', copyLink: 'کۆپیکردنی بەستەر', linkCopied: 'بەستەر کۆپی کرا', linkFailed: 'بەستەرەکە کۆپی نەکرا',
    muteStories: 'بێدەنگکردنی چیرۆکەکانی {name}', mutedToast: 'چیرۆکەکان بێدەنگ کران — لە ریزەکەتدا نابینرێن', hideStory: 'شاردنەوەی ئەم چیرۆکە', hiddenToast: 'چیرۆکەکە لەم ئامێرەدا شاردرایەوە',
    report: 'ڕاپۆرت', deleteStory: 'سڕینەوەی چیرۆک', storyDeleted: 'چیرۆکەکە سڕایەوە', reactFailed: 'کاردانەوە نەکرا',
    storyCard: 'چیرۆک', storyGone: 'ئەم چیرۆکە چیتر بەردەست نییە', viewStory: 'بینینی چیرۆک',
  },
  kmr: {
    storiesBy: 'Çîrokên {name}', storyOf: 'Çîroka {n} ji {total}', yourStory: 'Çîroka te', close: 'Bigire', more: 'Zêdetir',
    prevStory: 'Çîroka berê', nextStory: 'Çîroka din', prevAuthor: 'Çîrokên {name}', nextAuthor: 'Çîrokên {name}',
    pause: 'Rawestîne', play: 'Bilîze', mute: 'Deng bigire', unmute: 'Deng vekir', viewProfile: 'Profîla {name} bibîne',
    closeFriends: 'Hevalên nêzîk', seenBy: '{n} dît', onlyYou: 'Tenê tu vê çîrokê dibînî heta ku were kontrolkirin.',
    processing: 'Tê pêvajokirin — gava amade be ji yên din re xuya dibe.', loading: 'Çîrok tê barkirin…', buffering: 'Tê barkirin',
    authorFailed: 'Ev çîrok nehatin barkirin.', frameFailed: 'Ev çîrok nehat barkirin.', retry: 'Dîsa biceribîne', skip: 'Derbas bike',
    storyOptions: 'Vebijarkên çîrokê', keysHint: '← → kes · Space rawestîne · M deng · Esc bigire',
    replyTo: 'Bersiva {name} bide…', sendReply: 'Bersivê bişîne', loveStory: 'Ev çîrok ji min re xweş e', removeReaction: 'Reaksiyonê rake', quickReactions: 'Reaksiyonên bilez',
    replySent: 'Bersiv hat şandin', replyFailed: 'Nehat şandin', repliesOff: 'Bersiv ji bo vê çîrokê girtî ne', repliesFriends: 'Tenê heval dikarin bersiva vê çîrokê bidin',
    insights: 'Statîstîk', addHighlight: 'Li hilbijarteyan zêde bike', storyPrivacy: 'Nepeniya çîrokê', copyLink: 'Girêdanê kopî bike', linkCopied: 'Girêdan hat kopîkirin', linkFailed: 'Girêdan nehat kopîkirin',
    muteStories: 'Çîrokên {name} bêdeng bike', mutedToast: 'Çîrok hatin bêdengkirin — di rêza te de nayên xuyakirin', hideStory: 'Vê çîrokê veşêre', hiddenToast: 'Çîrok li ser vî amûrî hat veşartin',
    report: 'Ragihîne', deleteStory: 'Çîrokê jê bibe', storyDeleted: 'Çîrok hat jêbirin', reactFailed: 'Reaksiyon nehat kirin',
    storyCard: 'Çîrok', storyGone: 'Ev çîrok êdî ne berdest e', viewStory: 'Çîrokê bibîne',
  },
}

export function storyTextFor(key, lang = 'en', vars = {}) {
  const table = STORY_STRINGS[lang] || STORY_STRINGS.en
  let v = table[key]
  if (v == null) v = STORY_STRINGS.en[key]
  if (v == null) return ''
  return String(v).replace(/\{(\w+)\}/g, (_, k) => (vars[k] != null ? String(vars[k]) : ''))
}

export const storyText = (key, vars) => storyTextFor(key, uiLang(), vars)

/** Re-renders the caller when the UI language changes. */
export function useStoryText() {
  const [lang, setLang] = React.useState(uiLang)
  React.useEffect(() => {
    const on = () => setLang(uiLang())
    window.addEventListener(UI_LANG_EVENT, on)
    return () => window.removeEventListener(UI_LANG_EVENT, on)
  }, [])
  return React.useCallback((key, vars) => storyTextFor(key, lang, vars), [lang])
}
