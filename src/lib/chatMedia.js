/* =========================================================
   Chat attachments — the pure half.
   ---------------------------------------------------------
   Limits, kind detection, file-name display, error copy and waveform
   decoding for the chat media pipeline (backend docs/chat/CHAT_MEDIA_LOCATION.md).
   The server re-checks every rule; this file exists so a doomed file is
   refused BEFORE a byte is uploaded and so the same sentence is used in every
   surface. No DOM, no network, no React — unit-tested with `node --test`.

   Every Arabic / Sorani / Kurmanji string below is a DRAFT from the backend's
   strings sheet and needs native proofreading before release. A key with no
   reviewed translation falls back to English, never to a guess.
   ========================================================= */
import { kindOf, extOf, BLOCKED_EXTENSIONS, fmtBytes } from './fileMeta.js'
import { getVideoMaxBytes } from './videoLimit.js'
import { pickPlural } from './plural.js'

const MiB = 1024 * 1024

/** Mirrors nibras.chat.media.limits.* (server authoritative; GET the settings to confirm). */
export const CHAT_LIMITS = {
  voiceMaxSeconds: 900,          // 15 minutes
  voiceMinMs: 1000,              // shorter than 1 s is discarded
  voiceCountdownSeconds: 30,     // countdown shown for the last 30 s
  maxAttachments: 10,
  maxPhotos: 10,
  photoBytes: 26_214_400,        // 25 MB before processing
  fileBytes: 50 * MiB,           // documents and other files
  audioBytes: 50 * MiB,          // audio FILES (music, recordings), not voice messages
  captionChars: 1024,
  nameChars: 120,
}

/** The five kinds the declare endpoint accepts. */
export const ATTACHMENT_KINDS = ['IMAGE', 'VIDEO', 'VOICE', 'AUDIO_FILE', 'FILE']

/**
 * Which declare-kind a picked file is. `voice` is set by the recorder (a file the person RECORDED is a voice message,
 * an audio file they PICKED is an AUDIO_FILE — the spec keeps the two apart).
 */
export function attachmentKindOf(file, { voice = false } = {}) {
  if (voice) return 'VOICE'
  const mime = String(file?.type || '').toLowerCase()
  // HEIC/HEIF is not decodable by most browsers and the image pipeline refuses it: it is converted before it gets here.
  if (mime === 'image/svg+xml') return 'FILE'                 // SVG is download-only, never rendered inline
  const k = kindOf(file)
  if (k === 'IMAGE') return 'IMAGE'
  if (k === 'VIDEO') return 'VIDEO'
  if (k === 'AUDIO' || mime.startsWith('audio/')) return 'AUDIO_FILE'
  return 'FILE'
}

/** Cap in bytes for one declared kind. */
export function capForKind(kind) {
  switch (kind) {
    case 'IMAGE': return CHAT_LIMITS.photoBytes
    case 'VIDEO': return getVideoMaxBytes()
    case 'AUDIO_FILE': return CHAT_LIMITS.audioBytes
    case 'VOICE': return CHAT_LIMITS.audioBytes
    default: return CHAT_LIMITS.fileBytes
  }
}

/**
 * Split picked files into the ones that may go and the ones that may not, with a reason CODE (not a sentence) so the
 * caller picks the language. `already` = attachments already in the tray.
 * Codes: EMPTY · BLOCKED_TYPE · TOO_LARGE · TOO_MANY · TOO_MANY_PHOTOS.
 */
export function checkSelection(files, { already = [] } = {}) {
  const ok = []
  const errors = []
  const have = already.slice()
  for (const file of Array.from(files || [])) {
    if (!file) continue
    if (!file.size) { errors.push({ file, code: 'EMPTY' }); continue }
    const ext = extOf(file.name)
    if (ext && BLOCKED_EXTENSIONS.has(ext)) { errors.push({ file, code: 'BLOCKED_TYPE', params: { ext } }); continue }
    const kind = attachmentKindOf(file)
    const cap = capForKind(kind)
    if (file.size > cap) {
      errors.push({ file, code: kind === 'VIDEO' ? 'VIDEO_TOO_LARGE' : 'TOO_LARGE', params: { maxBytes: cap, receivedBytes: file.size } })
      continue
    }
    if (have.length >= CHAT_LIMITS.maxAttachments) { errors.push({ file, code: 'TOO_MANY', params: { n: CHAT_LIMITS.maxAttachments } }); continue }
    if (kind === 'IMAGE' && have.filter(f => attachmentKindOf(f) === 'IMAGE').length >= CHAT_LIMITS.maxPhotos) {
      errors.push({ file, code: 'TOO_MANY_PHOTOS', params: { n: CHAT_LIMITS.maxPhotos } })
      continue
    }
    ok.push(file)
    have.push(file)
  }
  return { ok, errors }
}

/** True when the same file (name + size + mtime) was selected twice — warn, don't forbid. */
export function isDuplicateSelection(file, tray = []) {
  return tray.some(f => f.name === file.name && f.size === file.size && f.lastModified === file.lastModified)
}

/* ---------------------------------------------------------
   File names
   --------------------------------------------------------- */

/** Directional / invisible characters attackers use to disguise an extension. The server strips them; so does the display. */
const HIDDEN_DIRECTION = new RegExp('[\\u202A-\\u202E\\u2066-\\u2069\\u200E\\u200F\\u061C\\u200B\\u2060\\uFEFF]', 'g')
const CONTROL = new RegExp('[' + String.fromCharCode(0) + '-' + String.fromCharCode(31) + String.fromCharCode(127) + ']', 'g')

/** A safe name to SHOW: no hidden direction characters, no controls, no path separators, ZWNJ kept (Persian/Kurdish). */
export function safeDisplayName(name, max = CHAT_LIMITS.nameChars) {
  let s = String(name ?? '').replace(HIDDEN_DIRECTION, '').replace(CONTROL, '')
  s = s.split(/[\\/]/).pop() || ''
  s = s.replace(/^[.\s]+|[\s.]+$/g, '')
  if (!s) return 'file'
  const cps = Array.from(s)
  if (cps.length <= max) return s
  const dot = s.lastIndexOf('.')
  const ext = dot > 0 && s.length - dot <= 12 ? s.slice(dot) : ''
  const base = Array.from(ext ? s.slice(0, dot) : s)
  return base.slice(0, Math.max(1, max - Array.from(ext).length)).join('') + ext
}

/**
 * Middle-ellipsis that NEVER hides the extension: "very-long-na…me.pdf". `max` counts code points.
 * Direction is the caller's job (render it inside dir="auto" or an isolate).
 */
export function middleEllipsis(name, max = 28) {
  const s = safeDisplayName(name)
  const cps = Array.from(s)
  if (cps.length <= max) return s
  const dot = s.lastIndexOf('.')
  const ext = dot > 0 && s.length - dot <= 12 ? s.slice(dot) : ''
  const extLen = Array.from(ext).length
  const room = Math.max(3, max - extLen - 1)
  const base = Array.from(ext ? s.slice(0, dot) : s)
  const head = Math.ceil(room * 0.6)
  const tail = Math.max(1, room - head)
  return base.slice(0, head).join('') + '…' + base.slice(Math.max(head, base.length - tail)).join('') + ext
}

/** Wrap an inserted name/number in a Unicode isolate so mixed-script text cannot reorder its neighbours. */
export function isolate(text) {
  return `\u2068${String(text ?? '')}\u2069`
}

/* ---------------------------------------------------------
   Voice
   --------------------------------------------------------- */

/** The recording container, in the order that picks each browser's known-good one (the ORDER is load-bearing). */
export const RECORDER_MIMES = [
  'audio/ogg;codecs=opus', 'audio/webm;codecs=opus', 'audio/webm',
  'audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/ogg',
]
export function pickRecorderMime(isSupported) {
  if (typeof isSupported !== 'function') return ''
  return RECORDER_MIMES.find(t => { try { return isSupported(t) } catch { return false } }) || ''
}

/** File extension for a recorder mime. */
export function extForMime(mime) {
  const m = String(mime || '')
  if (m.includes('mp4')) return 'm4a'
  if (m.includes('ogg')) return 'ogg'
  return 'webm'
}

/** Seconds left before the recording limit, or null while the countdown should stay hidden. */
export function voiceCountdown(elapsedSeconds, max = CHAT_LIMITS.voiceMaxSeconds, window = CHAT_LIMITS.voiceCountdownSeconds) {
  const left = max - elapsedSeconds
  return left <= window && left >= 0 ? left : null
}

/** What to do with a finished recording: discard it, warn it is silent, or let it through. */
export function judgeRecording({ durationMs, peak }) {
  if (durationMs < CHAT_LIMITS.voiceMinMs) return 'TOO_SHORT'
  if (peak != null && peak < 6) return 'NO_SOUND'                 // the server's own threshold on a 0..255 scale
  return 'OK'
}

/** base64 waveform (64 bytes, 0..255) → Uint8Array. Never throws. */
export function decodeWaveform(b64) {
  try {
    if (!b64) return new Uint8Array(0)
    const bin = atob(b64)
    const out = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
    return out
  } catch { return new Uint8Array(0) }
}

/** Resample a waveform to exactly `n` bars in 0..1 (max-pooling so peaks survive). */
export function waveformBars(bytes, n = 40) {
  const src = bytes instanceof Uint8Array ? bytes : new Uint8Array(0)
  if (!src.length) return Array.from({ length: n }, () => 0.15)
  const out = []
  for (let i = 0; i < n; i++) {
    const a = Math.floor((i * src.length) / n)
    const b = Math.max(a + 1, Math.floor(((i + 1) * src.length) / n))
    let peak = 0
    for (let j = a; j < b && j < src.length; j++) peak = Math.max(peak, src[j])
    out.push(Math.max(0.06, peak / 255))
  }
  return out
}

/** Screen-reader label: "Voice message, 0:42, from Sara". */
export function voiceAriaLabel(durationMs, senderName) {
  const total = Math.max(0, Math.round((Number(durationMs) || 0) / 1000))
  const t = `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
  return senderName ? `Voice message, ${t}, from ${senderName}` : `Voice message, ${t}`
}

/* ---------------------------------------------------------
   Attachment state
   --------------------------------------------------------- */

/** Terminal states: nothing more will change. */
export function isFinalState(state) { return state === 'READY' || state === 'FAILED' || state === 'BLOCKED' || state === 'DELETED' }

/** Seconds between status polls while an attachment is PROCESSING (SSE normally beats the poll). */
export function pollDelayMs(attempt) { return Math.min(4000, 700 + attempt * 400) }

/* ---------------------------------------------------------
   Error copy (drafts — native proofreading needed)
   --------------------------------------------------------- */
export const CHAT_STRINGS = {
  'chat.feature.disabled': {
    en: 'This feature is not available right now.', ar: 'هذه الميزة غير متاحة حاليًا.',
    ckb: 'ئەم تایبەتمەندییە لە ئێستادا بەردەست نییە.', kmr: 'Ev taybetmendî niha ne berdest e.' },
  'chat.upload.type_blocked': {
    en: "This file type can't be sent.", ar: 'لا يمكن إرسال هذا النوع من الملفات.',
    ckb: 'ناتوانرێت ئەم جۆرە فایلە بنێردرێت.', kmr: 'Ev cureyê pelê nayê şandin.' },
  'chat.upload.too_large': {
    en: 'This file is too large. The maximum size is {mb} MB.', ar: 'هذا الملف كبير جدًا. الحد الأقصى {mb} ميغابايت.',
    ckb: 'ئەم فایلە زۆر گەورەیە. زۆرترین قەبارە {mb} مێگابایتە.', kmr: 'Ev pel pir mezin e. Mezinahiya herî zêde {mb} MB ye.' },
  'chat.upload.quota': {
    en: 'Your daily upload limit has been reached.', ar: 'بلغتَ حدّ الرفع اليومي.',
    ckb: 'گەیشتیتە سنووری ڕۆژانەی بارکردن.', kmr: 'Te sînorê barkirina rojane temam kir.' },
  'chat.upload.too_many': {
    en: { one: 'You can send only {n} attachment at once.', other: 'You can send up to {n} attachments at once.' }, ar: { one: 'يمكنك إرسال مرفق واحد فقط دفعة واحدة.', two: 'يمكنك إرسال مرفقين فقط دفعة واحدة.', few: 'يمكنك إرسال حتى {n} مرفقات دفعة واحدة.', many: 'يمكنك إرسال حتى {n} مرفقًا دفعة واحدة.', other: 'يمكنك إرسال حتى {n} مرفق دفعة واحدة.' },
    ckb: 'دەتوانیت تا {n} پاشکۆ بە یەکجار بنێریت.', kmr: 'Tu dikarî heta {n} pêvekan bi carekê bişînî.' },
  'chat.upload.too_many_photos': {
    en: { one: 'You can send only {n} photo at once.', other: 'You can send up to {n} photos at once.' }, ar: { one: 'يمكنك إرسال صورة واحدة فقط دفعة واحدة.', two: 'يمكنك إرسال صورتين فقط دفعة واحدة.', few: 'يمكنك إرسال حتى {n} صور دفعة واحدة.', many: 'يمكنك إرسال حتى {n} صورة دفعة واحدة.', other: 'يمكنك إرسال حتى {n} صورة دفعة واحدة.' },
    ckb: 'دەتوانیت تا {n} وێنە بە یەکجار بنێریت.', kmr: 'Tu dikarî heta {n} wêneyan bi carekê bişînî.' },
  'chat.upload.caption_too_long': {
    en: 'The caption is too long (max {n} characters).', ar: { few: 'التعليق طويل جدًا (الحد الأقصى {n} أحرف).', many: 'التعليق طويل جدًا (الحد الأقصى {n} حرفًا).', other: 'التعليق طويل جدًا (الحد الأقصى {n} حرف).' },
    ckb: 'سەردێڕەکە زۆر درێژە (زۆرترین {n} پیت).', kmr: 'Binnivîs pir dirêj e (herî zêde {n} tîp).' },
  'chat.upload.not_ready': {
    en: 'An attachment is not ready to send.', ar: 'أحد المرفقات غير جاهز للإرسال.',
    ckb: 'یەکێک لە پاشکۆکان ئامادە نییە بۆ ناردن.', kmr: 'Yek ji pêvekan ji bo şandinê ne amade ye.' },
  'chat.upload.cant_send': {
    en: "This file can't be sent.", ar: 'لا يمكن إرسال هذا الملف.',
    ckb: 'ناتوانرێت ئەم فایلە بنێردرێت.', kmr: 'Ev pel nayê şandin.' },
  'chat.upload.sending': { en: 'Sending…', ar: 'جارٍ الإرسال…', ckb: 'دەنێردرێت…', kmr: 'Tê şandin…' },
  'chat.upload.retry': { en: 'Retry', ar: 'إعادة المحاولة', ckb: 'دووبارە هەوڵبدەرەوە', kmr: 'Dîsa biceribîne' },
  'chat.attachment.deleted': { en: 'File deleted', ar: 'تم حذف الملف', ckb: 'فایلەکە سڕایەوە', kmr: 'Pel hat jêbirin' },
  'chat.attachment.unavailable': {
    en: 'This file is no longer available.', ar: 'لم يعد هذا الملف متاحًا.',
    ckb: 'ئەم فایلە چیتر بەردەست نییە.', kmr: 'Ev pel êdî berdest nîne.' },
  'chat.voice.deleted': { en: 'Voice message deleted', ar: 'تم حذف الرسالة الصوتية', ckb: 'پەیامی دەنگی سڕایەوە', kmr: 'Peyama dengî hat jêbirin' },
  'chat.voice.too_long': {
    en: { one: 'The recording is longer than {n} minute.', other: 'The recording is longer than {n} minutes.' }, ar: { one: 'التسجيل أطول من دقيقة واحدة.', two: 'التسجيل أطول من دقيقتين.', few: 'التسجيل أطول من {n} دقائق.', many: 'التسجيل أطول من {n} دقيقة.', other: 'التسجيل أطول من {n} دقيقة.' },
    ckb: 'تۆمارکردنەکە لە {n} خولەک درێژترە.', kmr: 'Tomar ji {n} xulekan dirêjtir e.' },
  'chat.voice.too_short': {
    en: 'Hold the button longer to record.', ar: 'اضغط مطوّلًا على الزر للتسجيل.',
    ckb: 'دوگمەکە زیاتر بگرە بۆ تۆمارکردن.', kmr: 'Ji bo tomarkirinê bişkojkê dirêjtir bigire.' },
  'chat.voice.no_sound': {
    en: 'No sound recorded. Try again?', ar: 'لم يُسجَّل أي صوت. أتريد المحاولة مجددًا؟',
    ckb: 'هیچ دەنگێک تۆمار نەکرا. دووبارە هەوڵ دەدەیت؟', kmr: 'Deng nehat tomarkirin. Dîsa biceribînî?' },
  'chat.voice.mic_permission': {
    en: 'Allow microphone access to record voice messages.', ar: 'اسمح بالوصول إلى الميكروفون لتسجيل الرسائل الصوتية.',
    ckb: 'ڕێگە بدە بە دەستگەیشتن بە مایکرۆفۆن بۆ تۆمارکردنی پەیامی دەنگی.', kmr: 'Ji bo tomarkirina peyamên dengî destûra mîkrofonê bide.' },
  'chat.location.invalid': { en: 'That location is not valid.', ar: 'هذا الموقع غير صالح.', ckb: 'ئەم شوێنە دروست نییە.', kmr: 'Ev cih ne derbasdar e.' },
  'chat.location.mocked': {
    en: "A spoofed location can't be shared.", ar: 'لا يمكن مشاركة موقع مزيّف.',
    ckb: 'ناتوانرێت شوێنی ساختە هاوبەش بکرێت.', kmr: 'Cihê sexte nayê parvekirin.' },
  'chat.location.approximate': { en: 'Approximate location', ar: 'موقع تقريبي', ckb: 'شوێنی نزیکەیی', kmr: 'Cihê nêzîk' },
  'chat.location.unverified': { en: 'Unverified', ar: 'غير موثّق', ckb: 'پشتڕاستنەکراو', kmr: 'Nehatiye pejirandin' },
  'chat.location.open_in_maps': { en: 'Open in maps', ar: 'فتح في الخرائط', ckb: 'لە نەخشەکاندا بیکەرەوە', kmr: 'Di nexşeyê de veke' },
  'chat.location.copy': { en: 'Copy coordinates', ar: 'نسخ الإحداثيات', ckb: 'هاوتەریبەکان لەبەر بگرەوە', kmr: 'Koordînatan kopî bike' },
  'chat.live.not_allowed': {
    en: 'Live location needs an accepted chat.', ar: 'الموقع المباشر يتطلب محادثة مقبولة.',
    ckb: 'شوێنی ڕاستەوخۆ پێویستی بە چاتێکی قبوڵکراوە.', kmr: 'Cihê zindî pêdivî bi sohbeteke pejirandî heye.' },
  'chat.live.group_too_large': {
    en: 'Live location is not available in groups this large.', ar: 'الموقع المباشر غير متاح في المجموعات بهذا الحجم.',
    ckb: 'شوێنی ڕاستەوخۆ لە گرووپی ئەوەندە گەورەدا بەردەست نییە.', kmr: 'Cihê zindî di komên ewqas mezin de nayê bikaranîn.' },
  'chat.live.duration_invalid': {
    en: 'Choose 15 minutes, 1 hour or 8 hours.', ar: 'اختر 15 دقيقة أو ساعة أو 8 ساعات.',
    ckb: '١٥ خولەک، ١ کاتژمێر یان ٨ کاتژمێر هەڵبژێرە.', kmr: '15 xulek, 1 saet an 8 saetan hilbijêre.' },
  'chat.live.already_active': {
    en: 'You are already sharing your live location here.', ar: 'أنت تشارك موقعك المباشر هنا بالفعل.',
    ckb: 'تۆ پێشتر شوێنی ڕاستەوخۆت لێرە هاوبەش دەکەیت.', kmr: 'Te berê cihê xwe yê zindî li vir parve kiriye.' },
  'chat.live.too_many': {
    en: 'You are sharing your live location in too many chats.', ar: 'تشارك موقعك المباشر في محادثات كثيرة.',
    ckb: 'شوێنی ڕاستەوخۆت لە چاتی زۆردا هاوبەش دەکەیت.', kmr: 'Tu cihê xwe yê zindî di gelek sohbetan de parve dikî.' },
  'chat.live.too_fast': {
    en: 'Location updates are too frequent.', ar: 'تحديثات الموقع متكررة جدًا.',
    ckb: 'نوێکردنەوەی شوێن زۆر زوو زوو دەبێت.', kmr: 'Nûvekirinên cih pir tên.' },
  'chat.live.ended': { en: 'Live location ended', ar: 'انتهى الموقع المباشر', ckb: 'شوێنی ڕاستەوخۆ کۆتایی هات', kmr: 'Cihê zindî xilas bû' },
  'chat.live.sharing_until': {
    en: 'Sharing live location until {time}', ar: 'تشارك موقعك المباشر حتى {time}',
    ckb: 'شوێنی ڕاستەوخۆ هاوبەش دەکەیت تا {time}', kmr: 'Cihê zindî heta {time} tê parvekirin' },
  'chat.live.stop_all': { en: 'Stop all', ar: 'إيقاف الكل', ckb: 'هەموو بوەستێنە', kmr: 'Hemûyan bisekinîne' },
  'chat.live.not_forwardable': {
    en: "A live location can't be forwarded.", ar: 'لا يمكن إعادة توجيه الموقع المباشر.',
    ckb: 'شوێنی ڕاستەوخۆ ناتوانرێت ئاڕاستە بکرێتەوە.', kmr: 'Cihê zindî nayê şandin ji nû ve.' },
  'chat.settings.blur_unknown': {
    en: "Blur media from people I don't follow", ar: 'تمويه وسائط من لا أتابعهم',
    ckb: 'وێنە و ڤیدیۆی ئەو کەسانەی شوێنیان ناکەوم تەمومژاوی بکە', kmr: 'Medyaya ji kesên ku ez naşopînim bijîqîn' },
}

/**
 * Resolve a key to the reader's language; `{x}` placeholders are filled from `params`. English is the fallback.
 * A language entry may be a CLDR plural table (`{ one, two, few, many, other }`, lib/plural.js) chosen by `params.n`
 * — Arabic counted nouns change form with the number (DRAFTS, need native review).
 */
export function chatText(key, params = {}, lang = 'en') {
  const row = CHAT_STRINGS[key]
  const pickedLang = row && row[lang] ? lang : 'en'
  const entry = row ? (row[lang] || row.en) : null
  const raw = String((entry != null ? pickPlural(entry, pickedLang, Number(params.n)) : null) ?? key)
  return raw.replace(/\{(\w+)\}/g, (_, k) => (params[k] != null ? String(params[k]) : `{${k}}`))
}

/** Server errorCode → i18n key (the codes in the backend's error table that need a sentence). */
const ERROR_KEYS = {
  CHAT_FEATURE_DISABLED: 'chat.feature.disabled',
  FILE_TYPE_BLOCKED: 'chat.upload.type_blocked', FILE_EXECUTABLE: 'chat.upload.type_blocked',
  FILE_CONTENT_MISMATCH: 'chat.upload.type_blocked', FILE_TYPE_UNSUPPORTED: 'chat.upload.type_blocked',
  CHAT_FILE_TOO_LARGE: 'chat.upload.too_large', CHAT_QUOTA_EXCEEDED: 'chat.upload.quota',
  CHAT_TOO_MANY_ATTACHMENTS: 'chat.upload.too_many', CHAT_TOO_MANY_PHOTOS: 'chat.upload.too_many_photos',
  CHAT_CAPTION_TOO_LONG: 'chat.upload.caption_too_long', CHAT_ATTACHMENT_NOT_READY: 'chat.upload.not_ready',
  CHAT_ATTACHMENT_DELETED: 'chat.attachment.deleted', CHAT_ATTACHMENT_UNAVAILABLE: 'chat.attachment.unavailable',
  VOICE_TOO_LONG: 'chat.voice.too_long', VOICE_TOO_SHORT: 'chat.voice.too_short',
  LOCATION_INVALID_COORDINATES: 'chat.location.invalid', LOCATION_INVALID_ACCURACY: 'chat.location.invalid',
  LOCATION_MOCKED: 'chat.location.mocked',
  LIVE_LOCATION_NOT_ALLOWED: 'chat.live.not_allowed', LIVE_LOCATION_GROUP_TOO_LARGE: 'chat.live.group_too_large',
  LIVE_LOCATION_DURATION_INVALID: 'chat.live.duration_invalid', LIVE_LOCATION_ALREADY_ACTIVE: 'chat.live.already_active',
  LIVE_LOCATION_TOO_MANY: 'chat.live.too_many', LIVE_LOCATION_TOO_FAST: 'chat.live.too_fast',
  LIVE_LOCATION_ENDED: 'chat.live.ended', LIVE_LOCATION_NOT_FORWARDABLE: 'chat.live.not_forwardable',
}

/** The localized sentence for a chat media/location error, or null when the code is not one of ours. */
export function chatMediaErrorText(err, lang = 'en') {
  const code = err?.code || err?.errorCode
  const key = ERROR_KEYS[code]
  if (!key) return null
  const d = err?.details || {}
  const mb = d.maxBytes ? Math.round((d.maxBytes / MiB) * 10) / 10 : undefined
  return chatText(key, { mb, n: d.n ?? d.max ?? '' }, lang)
}

/** A client-side selection problem (checkSelection code) → sentence. */
export function selectionErrorText(problem, lang = 'en') {
  const name = safeDisplayName(problem?.file?.name || '')
  const p = problem?.params || {}
  switch (problem?.code) {
    case 'BLOCKED_TYPE': return `${name}: ${chatText('chat.upload.type_blocked', {}, lang)}`
    case 'VIDEO_TOO_LARGE':
    case 'TOO_LARGE': return `${name}: ${chatText('chat.upload.too_large', { mb: Math.round((p.maxBytes / MiB) * 10) / 10 }, lang)}`
    case 'TOO_MANY': return chatText('chat.upload.too_many', { n: p.n }, lang)
    case 'TOO_MANY_PHOTOS': return chatText('chat.upload.too_many_photos', { n: p.n }, lang)
    case 'EMPTY': return `${name}: ${chatText('chat.upload.cant_send', {}, lang)}`
    default: return `${name}: ${chatText('chat.upload.cant_send', {}, lang)}`
  }
}

/** "2.4 MB · 0:42" style meta line for a file card. */
export function fileMetaLine(media) {
  const parts = []
  if (media?.bytes) parts.push(fmtBytes(media.bytes))
  return parts.join(' · ')
}
