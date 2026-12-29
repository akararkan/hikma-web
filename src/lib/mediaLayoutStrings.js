/* =========================================================
   Full-size media + layout options — copy for en · ar · ckb (Sorani) · kmr (Kurmanji)
   (create-flow brief §6, §9). English is complete. The Arabic, Sorani and Kurmanji lines are DRAFTS
   (needsNativeReview): every one must be proofread by a native speaker before it ships to those readers.
   A key a language lacks falls back to English, never to the raw key. Values are strings or CLDR plural tables
   ({ one, two, few, many, other, zero }, see lib/plural.js); `{count}` drives plural choice, other `{x}` placeholders
   are inserted by name.
   ========================================================= */
import { pickPlural } from './plural.js'
import { uiLang } from './uiLang.js'

export const NEEDS_NATIVE_REVIEW = ['ar', 'ckb', 'kmr']

export const EN = {
  // — the layout sheet
  layoutTitle: 'Layout',
  layoutRow: 'Layout',
  layoutRowHint: 'Choose how this appears in the feed',
  originalShape: 'Original shape',
  originalShapeHelp: 'Shown exactly as it is. Nothing is cropped.',
  optFit: 'Fit',
  optFitHelp: 'The whole picture, with a soft blur on the empty sides. Nothing is cut.',
  optFill: 'Fill',
  optFillHelp: 'Crops to the nearest allowed shape. Drag to choose what stays in view.',
  optExpand: 'Expand',
  optExpandHelp: 'Shows a tall picture at full width up to a limit, with “See full image” below.',
  optPan: 'Pan',
  optPanHelp: 'Swipe sideways inside the card to see a very wide picture.',
  optSplit: 'Split into slides',
  optSplitHelp: 'Cuts a very tall or wide picture into equal slides.',
  modeCarousel: 'Carousel',
  modeCarouselHelp: 'One item at a time. Swipe sideways. Nothing is cropped.',
  modeGrid: 'Grid',
  modeGridHelp: 'Items side by side. Tap one to open it.',
  modeMosaic: 'Mosaic',
  modeMosaicHelp: 'The first four, with “+{count}” on the last tile.',
  frameFirst: 'First item',
  frameFirstHelp: 'Every slide uses the shape of the first item.',
  frameTallest: 'Tallest',
  frameTallestHelp: 'Every slide uses the shape of the tallest item.',
  frameSquare: 'Square',
  frameSquareHelp: 'Every slide sits in a 1:1 frame.',
  frameLandscape: 'Landscape',
  frameLandscapeHelp: 'Every slide sits in a wide 1.91:1 frame.',
  frameShape: 'Frame shape',
  perItem: 'This item',
  reset: 'Reset',
  apply: 'Use this layout',
  cancel: 'Cancel',
  previewFeed: 'Feed card',
  previewTile: 'Profile grid',
  previewViewer: 'Full viewer',
  previewLabel: 'Preview',
  optionsLabel: 'Layout options',
  optionSelected: '{name}, selected. {help}',
  optionNotSelected: '{name}. {help}',
  repositionHint: 'Drag to reposition. The arrow keys also work.',
  repositionLabel: 'Reposition the picture',
  tileAdjust: 'Adjust the grid thumbnail',
  tileAdjustHint: 'Only the thumbnail on your profile changes. The post stays whole.',
  tooSmall: 'This picture is small and may look blurry. It is never enlarged.',
  maxItems: { one: 'You can add up to {count} item.', other: 'You can add up to {count} items.' },
  // — items (multi-item edit)
  itemOf: 'Item {n} of {total}',
  remove: 'Remove',
  moveEarlier: 'Move earlier',
  moveLater: 'Move later',
  dragToReorder: 'Drag to reorder',
  altTextLabel: 'Alt text',
  altTextPlaceholder: 'Describe what is in this picture',
  altTextHint: 'Helps people who use a screen reader.',
  fitFillToggle: 'Show whole picture / fill the frame',
  // — the feed card
  seeFull: 'See full image',
  panHint: 'Swipe sideways to see the whole picture',
  panPosition: 'Position {n}%',
  moreItems: '+{count}',
  itemCounter: '{n} of {total}',
  slideLabel: 'Item {n} of {total}',
  carouselLabel: 'Photos and videos, {total} items',
  previousItem: 'Previous item',
  nextItem: 'Next item',
  openItem: 'Open item {n}',
  openFull: 'Open full size',
  imageFailed: 'This picture could not load. Tap to try again.',
  // — video
  play: 'Play',
  pause: 'Pause',
  mute: 'Mute',
  unmute: 'Turn sound on',
  duration: 'Duration {time}',
  videoProgress: 'Video progress',
  tallVideo: 'This video is tall.',
  shareAsReel: 'Share it as a Reel',
  watchFullScreen: 'Tap to watch full screen',
  processing: 'Optimizing video…',
  // — the full-screen viewer
  viewerLabel: 'Photo viewer',
  close: 'Close (Esc)',
  zoomIn: 'Zoom in',
  zoomOut: 'Zoom out',
  resetZoom: 'Reset zoom',
  showControls: 'Show controls',
  hideControls: 'Hide controls',
  showAlt: 'Show alt text',
  altTextTitle: 'Alt text',
  noAlt: 'No description was added.',
  download: 'Download',
  swipeHint: 'Swipe or use the arrow keys to see the next item',
}

export const DRAFTS = {
  ar: {
    layoutTitle: 'التخطيط', layoutRow: 'التخطيط', layoutRowHint: 'اختر كيف يظهر هذا في الصفحة الرئيسية',
    originalShape: 'الشكل الأصلي', originalShapeHelp: 'يظهر كما هو تمامًا. لا شيء يُقصّ.',
    optFit: 'احتواء', optFitHelp: 'الصورة كاملة مع تمويه ناعم على الجانبين الفارغين. لا شيء يُقطع.',
    optFill: 'ملء', optFillHelp: 'تُقصّ إلى أقرب شكل مسموح. اسحب لاختيار ما يبقى ظاهرًا.',
    optExpand: 'توسيع', optExpandHelp: 'تُعرض الصورة الطويلة بالعرض الكامل حتى حدّ معيّن، مع «عرض الصورة كاملة».',
    optPan: 'تحريك', optPanHelp: 'مرّر جانبيًا داخل البطاقة لرؤية الصورة العريضة جدًا.',
    modeCarousel: 'شريط متحرك', modeCarouselHelp: 'عنصر واحد في كل مرة. مرّر جانبيًا. لا شيء يُقصّ.',
    modeGrid: 'شبكة', modeGridHelp: 'العناصر جنبًا إلى جنب. اضغط على أحدها لفتحه.',
    modeMosaic: 'فسيفساء', modeMosaicHelp: 'أول أربعة عناصر، مع «+{count}» على البلاطة الأخيرة.',
    frameFirst: 'العنصر الأول', frameTallest: 'الأطول', frameSquare: 'مربع', frameLandscape: 'أفقي',
    frameShape: 'شكل الإطار', reset: 'إعادة ضبط', apply: 'استخدام هذا التخطيط', cancel: 'إلغاء',
    previewFeed: 'بطاقة الصفحة الرئيسية', previewTile: 'شبكة الملف الشخصي', previewViewer: 'العرض الكامل', previewLabel: 'معاينة',
    repositionHint: 'اسحب لإعادة التموضع. تعمل مفاتيح الأسهم أيضًا.',
    tooSmall: 'هذه الصورة صغيرة وقد تبدو غير واضحة. لا تتم تكبيرها أبدًا.',
    maxItems: { zero: 'لا يمكنك إضافة عناصر.', one: 'يمكنك إضافة عنصر واحد.', two: 'يمكنك إضافة عنصرين.', few: 'يمكنك إضافة حتى {count} عناصر.', many: 'يمكنك إضافة حتى {count} عنصرًا.', other: 'يمكنك إضافة حتى {count} عنصر.' },
    remove: 'إزالة', altTextLabel: 'النص البديل', altTextPlaceholder: 'صف ما في هذه الصورة', altTextHint: 'يساعد من يستخدمون قارئ الشاشة.',
    seeFull: 'عرض الصورة كاملة', panHint: 'مرّر جانبيًا لرؤية الصورة كاملة', itemCounter: '{n} من {total}',
    previousItem: 'العنصر السابق', nextItem: 'العنصر التالي', imageFailed: 'تعذّر تحميل هذه الصورة. اضغط للمحاولة مجددًا.',
    play: 'تشغيل', pause: 'إيقاف مؤقت', mute: 'كتم الصوت', unmute: 'تشغيل الصوت', tallVideo: 'هذا الفيديو طويل.', shareAsReel: 'شاركه كمقطع ريلز',
    close: 'إغلاق (Esc)', zoomIn: 'تكبير', zoomOut: 'تصغير', resetZoom: 'إعادة التكبير', showAlt: 'عرض النص البديل', download: 'تنزيل',
  },
  ckb: {
    layoutTitle: 'ڕێکخستن', layoutRow: 'ڕێکخستن', layoutRowHint: 'هەڵبژێرە چۆن لە فیدەکە دەردەکەوێت',
    originalShape: 'شێوەی ڕەسەن', originalShapeHelp: 'وەک خۆی نیشان دەدرێت. هیچ شتێک نابڕدرێت.',
    optFit: 'گونجاندن', optFitHelp: 'وێنەکە بە تەواوی، لەگەڵ ماتکردنێکی نەرم لە لایە بەتاڵەکان. هیچ شتێک نابڕدرێت.',
    optFill: 'پڕکردنەوە', optFillHelp: 'بۆ نزیکترین شێوەی ڕێپێدراو دەبڕدرێت. ڕایبکێشە بۆ هەڵبژاردنی ئەوەی دەمێنێتەوە.',
    optExpand: 'فراوانکردن', optExpandHelp: 'وێنەی بەرز بە پانی تەواو نیشان دەدرێت تا سنورێک، لەگەڵ «وێنەکە بە تەواوی ببینە».',
    optPan: 'گواستنەوە', optPanHelp: 'بە لایەکدا بیخشێنە لە ناو کارتەکە بۆ بینینی وێنەی زۆر پان.',
    modeCarousel: 'کاروسێل', modeCarouselHelp: 'یەک بڕگە لە هەر جارێکدا. بە لایەکدا بیخشێنە. هیچ شتێک نابڕدرێت.',
    modeGrid: 'تۆڕ', modeGridHelp: 'بڕگەکان تەنیشت یەک. دەستی لێبدە بۆ کردنەوە.',
    modeMosaic: 'مۆزائیک', modeMosaicHelp: 'یەکەم چوار بڕگە، لەگەڵ «+{count}» لەسەر دوایین خانە.',
    frameFirst: 'یەکەم بڕگە', frameTallest: 'بەرزترین', frameSquare: 'چوارگۆشە', frameLandscape: 'ئاسۆیی',
    frameShape: 'شێوەی چوارچێوە', reset: 'گەڕاندنەوە', apply: 'ئەم ڕێکخستنە بەکاربهێنە', cancel: 'هەڵوەشاندنەوە',
    previewFeed: 'کارتی فید', previewTile: 'تۆڕی پرۆفایل', previewViewer: 'بینەری تەواو', previewLabel: 'پێشبینین',
    repositionHint: 'ڕایبکێشە بۆ گۆڕینی شوێن. دوگمەی تیرەکانیش کار دەکەن.',
    tooSmall: 'ئەم وێنەیە بچووکە و لەوانەیە نادیار بێت. هەرگیز گەورە ناکرێت.',
    remove: 'لابردن', altTextLabel: 'دەقی جێگرەوە', altTextPlaceholder: 'باس لەوە بکە کە لەم وێنەیەدا هەیە', altTextHint: 'یارمەتی ئەو کەسانە دەدات کە خوێنەری شاشە بەکاردەهێنن.',
    seeFull: 'وێنەکە بە تەواوی ببینە', panHint: 'بە لایەکدا بیخشێنە بۆ بینینی هەموو وێنەکە', itemCounter: '{n} لە {total}',
    previousItem: 'بڕگەی پێشوو', nextItem: 'بڕگەی دواتر', imageFailed: 'ئەم وێنەیە بار نەبوو. دەست لێبدە بۆ هەوڵدانەوە.',
    play: 'لێدان', pause: 'وەستاندن', mute: 'بێدەنگکردن', unmute: 'دەنگ بکەرەوە', tallVideo: 'ئەم ڤیدیۆیە بەرزە.', shareAsReel: 'وەک ڕیل بڵاوی بکەرەوە',
    close: 'داخستن (Esc)', zoomIn: 'گەورەکردن', zoomOut: 'بچووککردن', resetZoom: 'گەڕاندنەوەی گەورەکردن', showAlt: 'دەقی جێگرەوە پیشان بدە', download: 'داگرتن',
  },
  kmr: {
    layoutTitle: 'Çêkirin', layoutRow: 'Çêkirin', layoutRowHint: 'Hilbijêre ka ev çawa di herikê de xuya dibe',
    originalShape: 'Şiklê eslî', originalShapeHelp: 'Wekî ku heye tê nîşandan. Tiştek nayê birîn.',
    optFit: 'Cihkirin', optFitHelp: 'Wêne bi tevahî, bi şêlandineke nerm li aliyên vala. Tiştek nayê birîn.',
    optFill: 'Tijîkirin', optFillHelp: 'Heta nêzîktirîn şiklê destûrdayî tê birîn. Bikişîne da ku hilbijêrî çi bimîne.',
    optExpand: 'Berfirehkirin', optExpandHelp: 'Wêneyê dirêj bi firehiya tam heta sînorekî tê nîşandan, bi «Wêneyê tev bibîne».',
    optPan: 'Livandin', optPanHelp: 'Di nav kartê de alîgir bikişîne da ku wêneyê pir fireh bibînî.',
    modeCarousel: 'Karûsel', modeCarouselHelp: 'Carekê yek tişt. Alîgir bikişîne. Tiştek nayê birîn.',
    modeGrid: 'Tor', modeGridHelp: 'Tişt li kêleka hev. Li yekê bitikîne da ku vebe.',
    modeMosaic: 'Mozaîk', modeMosaicHelp: 'Çar yekemîn, bi «+{count}» li ser kevira dawî.',
    frameFirst: 'Tişta yekem', frameTallest: 'Ya herî dirêj', frameSquare: 'Çargoşe', frameLandscape: 'Berfireh',
    frameShape: 'Şiklê çarçoveyê', reset: 'Vegerîne', apply: 'Vê çêkirinê bi kar bîne', cancel: 'Betal bike',
    previewFeed: 'Karta herikê', previewTile: 'Tora profîlê', previewViewer: 'Dîtina tam', previewLabel: 'Pêşdîtin',
    repositionHint: 'Bikişîne da ku cih biguherî. Bişkokên tîran jî dixebitin.',
    tooSmall: 'Ev wêne biçûk e û dibe ku nezelal xuya bike. Qet nayê mezinkirin.',
    remove: 'Rake', altTextLabel: 'Nivîsa alternatîf', altTextPlaceholder: 'Binivîse çi di vê wêneyê de ye', altTextHint: 'Alîkariya kesên xwendevana dîmenderê bi kar tînin dike.',
    seeFull: 'Wêneyê tev bibîne', panHint: 'Alîgir bikişîne da ku tevahiya wêneyê bibînî', itemCounter: '{n} ji {total}',
    previousItem: 'Tiştê berê', nextItem: 'Tiştê din', imageFailed: 'Ev wêne neket. Bitikîne da ku dîsa biceribînî.',
    play: 'Bilîze', pause: 'Raweste', mute: 'Dengê bigire', unmute: 'Deng vekir', tallVideo: 'Ev vîdyo dirêj e.', shareAsReel: 'Wekî Reel parve bike',
    close: 'Bigire (Esc)', zoomIn: 'Mezin bike', zoomOut: 'Biçûk bike', resetZoom: 'Mezinkirinê vegerîne', showAlt: 'Nivîsa alternatîf nîşan bide', download: 'Daxe',
  },
}

/** `ml('optFit')`, `ml('maxItems', { count: 10 })`. Falls back to English; never the raw key unless it truly doesn't exist. */
export function ml(key, params = {}, lang = null) {
  const l = lang || uiLang()
  let v = DRAFTS[l]?.[key]
  if (v == null) v = EN[key]
  if (v == null) return key
  if (v && typeof v === 'object') v = pickPlural(v, l, Number(params.count))
  return String(v).replace(/\{(\w+)\}/g, (_, name) => (name in params ? String(params[name] ?? '') : `{${name}}`))
}

/** Option key → its label/help string keys. */
export const OPTION_KEYS = {
  ORIGINAL: ['originalShape', 'originalShapeHelp'],
  FIT: ['optFit', 'optFitHelp'], FILL: ['optFill', 'optFillHelp'], EXPAND: ['optExpand', 'optExpandHelp'],
  PAN: ['optPan', 'optPanHelp'], SPLIT: ['optSplit', 'optSplitHelp'],
  CAROUSEL: ['modeCarousel', 'modeCarouselHelp'], GRID: ['modeGrid', 'modeGridHelp'], MOSAIC: ['modeMosaic', 'modeMosaicHelp'],
  FIRST: ['frameFirst', 'frameFirstHelp'], TALLEST: ['frameTallest', 'frameTallestHelp'],
  SQUARE: ['frameSquare', 'frameSquareHelp'], LANDSCAPE: ['frameLandscape', 'frameLandscapeHelp'],
}

export function optionCopy(option, params = {}) {
  const [name, help] = OPTION_KEYS[option] || [option, option]
  return { name: ml(name), help: ml(help, params) }
}
