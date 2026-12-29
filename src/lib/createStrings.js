/* =========================================================
   Create flow, AppSheet and upload-progress copy — en · ar · ckb (Sorani) · kmr (Kurmanji).

   English is complete. Arabic, Sorani and Kurmanji are DRAFTS written by an engineer (needsNativeReview): every line
   must be proofread by a native speaker before it ships to those readers (spec §5.7, §9). A key a language lacks falls
   back to English, never to a raw key. Values are strings or CLDR plural tables { zero, one, two, few, many, other }
   (lib/plural.js); `{n}` / `{name}` placeholders are filled from the vars object.

   Keys that the brief names (create.post, job.preparing, job.err.tooLarge …) keep that meaning; dots become camelCase
   (createPost, jobPreparing, jobErrTooLarge) so the table stays a flat JS object.
   ========================================================= */
import React from 'react'
import { pickPlural } from './plural.js'
import { uiLang, UI_LANG_EVENT } from './uiLang.js'

export const CREATE_NEEDS_NATIVE_REVIEW = ['ar', 'ckb', 'kmr']

export const CREATE_STRINGS = {
  en: {
    // ---- AppSheet
    sheetClose: 'Close', sheetHandle: 'Drag to resize', sheetHandleHint: 'Activate to change the sheet height',
    sheetCollapsed: 'collapsed', sheetHalf: 'half height', sheetFull: 'expanded', sheetState: '{title}: {state}',
    sheetOpened: '{title} opened',
    // ---- Create hub
    createTitle: 'Create', createPost: 'Post', createPostHelp: 'Photos and videos with a caption',
    createReel: 'Reel', createReelHelp: 'A short vertical video', createStory: 'Story', createStoryHelp: 'Disappears after 24 hours',
    createResumeDraft: 'Resume draft', createResumeDraftHelp: { one: '{n} draft waiting', other: '{n} drafts waiting' },
    createUploads: 'Uploads', createUploadsHelp: 'See what is being published',
    // ---- Flow chrome
    stepOf: 'Step {n} of {total}', stepPick: 'Choose', stepEdit: 'Edit', stepLayout: 'Layout', stepDetails: 'Details',
    stepRecord: 'Record', stepCamera: 'Camera', stepAudience: 'Audience',
    back: 'Back', next: 'Next', share: 'Share', closeFlow: 'Close', saveDraft: 'Save draft', discard: 'Discard', keepEditing: 'Keep editing',
    discardTitle: 'Leave without sharing?', discardHelp: 'Save it as a draft to keep your work, or discard it.',
    draftSaved: 'Draft saved', draftDiscarded: 'Draft discarded', draftRestored: 'Continuing your draft',
    flowBusy: 'Finish or discard your current {kind} first.', continueDraftTitle: 'Continue your draft?',
    continueDraftHelp: 'You have an unfinished {kind}.', continueDraft: 'Continue', startNew: 'Start new',
    // ---- Picker
    pickTitle: 'Choose photos and videos', pickDrop: 'Drop photos and videos here', pickBrowse: 'Browse files',
    pickCamera: 'Camera', pickMax: 'You can add up to {n} items.', pickSkipped: '{name} was skipped: {reason}',
    pickBroken: 'This file could not be read.', pickUnsupported: 'This file type is not supported.',
    pickSelected: { zero: 'Nothing selected', one: '{n} selected', other: '{n} selected' },
    pickRemove: 'Remove {name}', pickOrder: 'Selected as number {n}', pickPreviewOf: 'Preview of {name}',
    pickRatio: 'Shape {ratio}', pickWillCompress: 'This video will be compressed before it is uploaded.',
    pickTooLong: 'This video is too long for the size limit.', pickNeedOne: 'Choose at least one photo or video.',
    pickCameraDenied: 'Camera access is off. Allow it in your browser settings to take photos here.',
    cameraSwitch: 'Switch camera',
    pickCameraUnavailable: 'Camera is not available on this device.',
    // ---- Edit / details
    editTitle: 'Edit', editMoveEarlier: 'Move earlier', editMoveLater: 'Move later',
    detailsCaption: 'Caption', detailsCaptionPlaceholder: 'Write a caption… use @ to mention and # for tags',
    detailsAlt: 'Alt text', detailsAltHint: 'Describe this for people who cannot see it. It also helps search.',
    detailsAudience: 'Audience', audPublic: 'Everyone', audFollowers: 'Followers', audOnlyMe: 'Only me', audClose: 'Close friends',
    detailsSettings: 'Settings', detailsNoComments: 'Turn off comments', detailsHideLikes: 'Hide like count', detailsAllowDownload: 'Allow download',
    detailsLayout: 'Layout', layoutOriginal: 'Original shape', layoutCarousel: 'Carousel', layoutGrid: 'Grid', layoutMosaic: 'Mosaic',
    layoutChange: 'Change layout', layoutSoon: 'Layout options arrive with the media layout update.',
    shareNeedsMedia: 'Add at least one photo or video to share.', shareNeedsCaption: 'Write a caption to share.',
    shareCaptionTooLong: 'The caption is too long.', shareWait: 'Wait for the files to finish checking.',
    // ---- Reel / story
    reelUpload: 'Upload a video', reelRecord: 'Record', reelStop: 'Stop', reelCover: 'Cover frame', reelCoverHelp: 'Choose the frame people see first.',
    reelTooLong: 'Reels can be up to {n} seconds.', reelTrimNote: 'Trim the clip in your device editor if it is too long.',
    reelRecordingDenied: 'Camera or microphone access is off.', reelNeedVideo: 'Choose or record a video.',
    storyTextCard: 'Text', storyPhotoVideo: 'Photo or video', storyReply: 'Who can reply', replyEveryone: 'Everyone', replyFriends: 'Friends', replyOff: 'Off',
    storyLifetime: 'Disappears after 24 hours', storyAudience: 'Who can see this story',
    storyNeedContent: 'Add a photo, a video or some text.',
    // ---- Job states (labels)
    jobDraft: 'Draft', jobPreparing: 'Preparing…', jobCompressing: 'Compressing…', jobUploading: 'Uploading', jobProcessing: 'Processing…',
    jobReview: 'Under review', jobPublished: 'Published', jobPaused: 'Paused', jobFailedRetry: 'Could not finish', jobFailedFinal: 'Could not be published',
    jobRejected: 'Not approved', jobCancelled: 'Cancelled', jobWaitingNetwork: 'Waiting for network', jobWaitingWifi: 'Waiting for Wi-Fi',
    jobPercent: '{n}%', jobItemsOf: '{done} of {total}',
    jobKindPost: 'Post', jobKindReel: 'Reel', jobKindStory: 'Story', jobKindHighlight: 'Highlight', jobKindAvatar: 'Profile photo',
    jobKindCover: 'Cover photo', jobKindChat: 'Attachment',
    // ---- Job messages
    jobToastPublished: '{kind} published', jobView: 'View', jobErrNetwork: 'No connection. Your upload will continue when you are back online.',
    jobErrTooLarge: 'This video is too long for the size limit.', jobErrFormat: 'This file type is not supported.',
    jobErrBusy: 'The server is busy. Try again in a little while.', jobReviewHint: 'Your {kind} is being checked. Only you can see it until it clears.',
    jobErrRejected: 'This {kind} was not approved.', jobErrRejectedCode: 'Reason code: {code}', jobErrGeneric: 'Something went wrong.',
    jobKeepOpen: 'Keep this tab open until it finishes.', jobKeepOpenWeb: 'Uploads on the web need this tab to stay open.',
    // ---- Actions
    retry: 'Retry', retryNow: 'Retry now', retryLater: 'Retry later', cancel: 'Cancel', pause: 'Pause', resume: 'Resume', trim: 'Trim', chooseAnother: 'Choose another',
    seeReason: 'See reason', appeal: 'Appeal', deleteItem: 'Delete', dismiss: 'Dismiss', clearFinished: 'Clear finished',
    // ---- ETA / tracker
    etaSeconds: { one: '{n} second left', other: '{n} seconds left' }, etaMinutes: { one: '{n} minute left', other: '{n} minutes left' },
    trackerRegion: 'Uploads', trackerMore: '+{n} more', trackerOpen: 'Open upload details',
    trackerAnnounce: '{kind}: {state}', trackerProgress: '{kind} {percent}%',
    // ---- Uploads / drafts pages
    uploadsTitle: 'Uploads', uploadsEmpty: 'Nothing is uploading', uploadsEmptySub: 'Posts, reels and stories you share appear here while they publish.',
    uploadsDetails: 'Upload details', uploadsItems: 'Items', uploadsSize: '{done} of {total}',
    uploadsLogoutTitle: 'Uploads are still running', uploadsLogoutHelp: 'Finish them before you sign out, or cancel them.',
    uploadsFinishFirst: 'Finish uploads', uploadsCancelAll: 'Cancel uploads and sign out',
    draftsTitle: 'Drafts', draftsEmpty: 'No drafts', draftsEmptySub: 'Save a draft when you close a post, reel or story.',
    draftsContinue: 'Continue', draftsMissing: { one: '{n} item is no longer available', other: '{n} items are no longer available' },
    draftsUpdated: 'Updated {when}',
  },
  ar: {
    sheetClose: 'إغلاق', sheetHandle: 'اسحب لتغيير الحجم', sheetHandleHint: 'فعّل لتغيير ارتفاع اللوحة',
    sheetCollapsed: 'مطوية', sheetHalf: 'نصف الارتفاع', sheetFull: 'موسّعة', sheetState: '{title}: {state}', sheetOpened: 'فُتحت {title}',
    createTitle: 'إنشاء', createPost: 'منشور', createPostHelp: 'صور وفيديوهات مع تعليق',
    createReel: 'ريل', createReelHelp: 'فيديو قصير بالطول', createStory: 'قصة', createStoryHelp: 'تختفي بعد ٢٤ ساعة',
    createResumeDraft: 'متابعة المسودة', createResumeDraftHelp: { zero: 'لا مسودات', one: 'مسودة واحدة', two: 'مسودتان', few: '{n} مسودات', many: '{n} مسودة', other: '{n} مسودة' },
    createUploads: 'الرفع', createUploadsHelp: 'تابع ما يجري نشره',
    stepOf: 'الخطوة {n} من {total}', stepPick: 'اختيار', stepEdit: 'تحرير', stepLayout: 'التخطيط', stepDetails: 'التفاصيل',
    stepRecord: 'تسجيل', stepCamera: 'الكاميرا', stepAudience: 'الجمهور',
    back: 'رجوع', next: 'التالي', share: 'مشاركة', closeFlow: 'إغلاق', saveDraft: 'حفظ كمسودة', discard: 'تجاهل', keepEditing: 'متابعة التحرير',
    discardTitle: 'المغادرة دون مشاركة؟', discardHelp: 'احفظه كمسودة للاحتفاظ بعملك، أو تجاهله.',
    draftSaved: 'تم حفظ المسودة', draftDiscarded: 'تم تجاهل المسودة', draftRestored: 'نتابع مسودتك',
    flowBusy: 'أنهِ {kind} الحالي أو تجاهله أولًا.',
    pickTitle: 'اختر صورًا وفيديوهات', pickDrop: 'أفلت الصور والفيديوهات هنا', pickBrowse: 'استعراض الملفات', pickCamera: 'الكاميرا',
    pickMax: 'يمكنك إضافة حتى {n} عناصر.', pickSkipped: 'تم تخطي {name}: {reason}', pickBroken: 'تعذّرت قراءة هذا الملف.', pickUnsupported: 'نوع الملف غير مدعوم.',
    pickSelected: { zero: 'لا شيء محدد', one: 'محدد واحد', two: 'محددان', few: '{n} محددة', many: '{n} محددًا', other: '{n} محدد' },
    pickRemove: 'إزالة {name}', pickOrder: 'محدد برقم {n}', pickRatio: 'الشكل {ratio}',
    pickWillCompress: 'سيُضغط هذا الفيديو قبل رفعه.', pickTooLong: 'هذا الفيديو أطول من حد الحجم.', pickNeedOne: 'اختر صورة أو فيديو واحدًا على الأقل.',
    detailsCaption: 'التعليق', detailsCaptionPlaceholder: 'اكتب تعليقًا… استخدم @ للإشارة و # للوسوم',
    detailsAlt: 'النص البديل', detailsAltHint: 'صِف هذا لمن لا يستطيعون رؤيته. يفيد أيضًا في البحث.',
    detailsAudience: 'الجمهور', audPublic: 'الجميع', audFollowers: 'المتابعون', audOnlyMe: 'أنا فقط', audClose: 'الأصدقاء المقرّبون',
    detailsSettings: 'الإعدادات', detailsNoComments: 'إيقاف التعليقات', detailsHideLikes: 'إخفاء عدد الإعجابات', detailsAllowDownload: 'السماح بالتنزيل',
    detailsLayout: 'التخطيط', layoutOriginal: 'الشكل الأصلي', layoutCarousel: 'شريط متحرك', layoutGrid: 'شبكة', layoutMosaic: 'فسيفساء',
    shareNeedsMedia: 'أضف صورة أو فيديو واحدًا على الأقل للمشاركة.', shareNeedsCaption: 'اكتب تعليقًا للمشاركة.', shareWait: 'انتظر حتى تنتهي مراجعة الملفات.',
    reelUpload: 'رفع فيديو', reelRecord: 'تسجيل', reelStop: 'إيقاف', reelCover: 'إطار الغلاف', reelCoverHelp: 'اختر الإطار الذي يراه الناس أولًا.',
    reelTooLong: 'يمكن أن يصل الريل إلى {n} ثانية.', reelNeedVideo: 'اختر فيديو أو سجّله.',
    trimToFit: 'قصّ ليناسب الحجم', trimToFitHelp: 'يُبقي أول {n} ثانية. يعيد ترميز الفيديو في متصفحك ويستغرق وقتًا مقاربًا لمدة الجزء المحفوظ، فأبقِ هذه الصفحة مفتوحة.', trimRunning: 'جارٍ القص', trimRunningHelp: 'نحتفظ بأول {n} ثانية. أبقِ هذه الصفحة مفتوحة.', trimCancel: 'إلغاء', trimFailed: 'تعذّر على المتصفح إنشاء نسخة جيدة. قصّ المقطع في محرر جهازك ثم اخترْه مجددًا.',
    profileViewLabel: 'عرض المنشورات', profileViewList: 'عرض قائمة', profileViewGrid: 'عرض شبكة', profileOpenPost: 'افتح المنشور',
    reelPreloading: 'جارٍ تجهيز الفيديو…', reelPreloadFailed: 'تعذّر تحميل هذا الفيديو. اخترْه من جهازك.', reelPreloadTooLarge: 'حجم هذا الفيديو أكبر من الحد. قصّه ثم اختره مجددًا.',
    storyTextCard: 'نص', storyPhotoVideo: 'صورة أو فيديو', storyReply: 'من يمكنه الرد', replyEveryone: 'الجميع', replyFriends: 'الأصدقاء', replyOff: 'متوقف',
    storyLifetime: 'تختفي بعد ٢٤ ساعة', storyAudience: 'من يمكنه رؤية هذه القصة', storyNeedContent: 'أضف صورة أو فيديو أو نصًا.',
    jobDraft: 'مسودة', jobPreparing: 'جارٍ التحضير…', jobCompressing: 'جارٍ الضغط…', jobUploading: 'جارٍ الرفع', jobProcessing: 'جارٍ المعالجة…',
    jobReview: 'قيد المراجعة', jobPublished: 'تم النشر', jobPaused: 'متوقف مؤقتًا', jobFailedRetry: 'تعذّر الإكمال', jobFailedFinal: 'تعذّر النشر',
    jobRejected: 'غير معتمد', jobCancelled: 'أُلغي', jobWaitingNetwork: 'بانتظار الشبكة', jobWaitingWifi: 'بانتظار الواي فاي',
    jobKindPost: 'المنشور', jobKindReel: 'الريل', jobKindStory: 'القصة', jobKindHighlight: 'التمييز', jobKindAvatar: 'صورة الملف', jobKindCover: 'صورة الغلاف', jobKindChat: 'المرفق',
    jobToastPublished: 'تم نشر {kind}', jobView: 'عرض',
    jobErrNetwork: 'لا يوجد اتصال. سيستمر الرفع عند عودتك إلى الإنترنت.', jobErrTooLarge: 'هذا الفيديو أطول من حد الحجم.', jobErrFormat: 'نوع الملف غير مدعوم.',
    jobErrBusy: 'الخادم مشغول. حاول مجددًا بعد قليل.', jobReviewHint: '{kind} قيد الفحص. لا يراه غيرك حتى تتم الموافقة.',
    jobErrRejected: 'لم تتم الموافقة على {kind}.', jobErrRejectedCode: 'رمز السبب: {code}', jobErrGeneric: 'حدث خطأ ما.',
    jobKeepOpen: 'أبقِ هذا التبويب مفتوحًا حتى ينتهي الرفع.', jobKeepOpenWeb: 'الرفع على الويب يتطلب بقاء هذا التبويب مفتوحًا.',
    retry: 'إعادة المحاولة', retryNow: 'أعد المحاولة الآن', retryLater: 'أعد المحاولة لاحقًا', cancel: 'إلغاء', pause: 'إيقاف مؤقت', resume: 'استئناف', trim: 'قص', chooseAnother: 'اختر غيره',
    seeReason: 'عرض السبب', appeal: 'اعتراض', deleteItem: 'حذف', dismiss: 'إخفاء', clearFinished: 'مسح المنتهية',
    etaSeconds: { zero: 'انتهى', one: 'ثانية واحدة متبقية', two: 'ثانيتان متبقيتان', few: '{n} ثوانٍ متبقية', many: '{n} ثانية متبقية', other: '{n} ثانية متبقية' },
    etaMinutes: { zero: 'انتهى', one: 'دقيقة واحدة متبقية', two: 'دقيقتان متبقيتان', few: '{n} دقائق متبقية', many: '{n} دقيقة متبقية', other: '{n} دقيقة متبقية' },
    trackerRegion: 'الرفع', trackerMore: '+{n} أخرى', trackerOpen: 'فتح تفاصيل الرفع',
    uploadsTitle: 'الرفع', uploadsEmpty: 'لا شيء قيد الرفع', uploadsEmptySub: 'تظهر هنا المنشورات والريلز والقصص التي تشاركها أثناء نشرها.',
    uploadsDetails: 'تفاصيل الرفع', uploadsItems: 'العناصر',
    uploadsLogoutTitle: 'ما زال الرفع جاريًا', uploadsLogoutHelp: 'أنهِه قبل تسجيل الخروج أو ألغِه.', uploadsFinishFirst: 'إنهاء الرفع', uploadsCancelAll: 'إلغاء الرفع وتسجيل الخروج',
    draftsTitle: 'المسودات', draftsEmpty: 'لا مسودات', draftsEmptySub: 'احفظ مسودة عند إغلاق منشور أو ريل أو قصة.', draftsContinue: 'متابعة',
  },
  ckb: {
    sheetClose: 'داخستن', sheetHandle: 'ڕایبکێشە بۆ گۆڕینی قەبارە', sheetHandleHint: 'چالاکی بکە بۆ گۆڕینی بەرزیی پەنجەرەکە',
    sheetCollapsed: 'پێچراوە', sheetHalf: 'نیوە بەرزی', sheetFull: 'فراوان', sheetState: '{title}: {state}', sheetOpened: '{title} کرایەوە',
    createTitle: 'دروستکردن', createPost: 'پۆست', createPostHelp: 'وێنە و ڤیدیۆ لەگەڵ ژێرنووس',
    createReel: 'ڕیل', createReelHelp: 'ڤیدیۆیەکی کورتی ستوونی', createStory: 'چیرۆک', createStoryHelp: 'دوای ٢٤ کاتژمێر نامێنێت',
    createResumeDraft: 'درێژەدان بە ڕەشنووس', createResumeDraftHelp: { one: '{n} ڕەشنووس چاوەڕێیە', other: '{n} ڕەشنووس چاوەڕێن' },
    createUploads: 'بارکردنەکان', createUploadsHelp: 'ببینە چی بڵاودەکرێتەوە',
    stepOf: 'هەنگاوی {n} لە {total}', stepPick: 'هەڵبژاردن', stepEdit: 'دەستکاری', stepLayout: 'ڕێکخستن', stepDetails: 'وردەکاری',
    stepRecord: 'تۆمارکردن', stepCamera: 'کامێرا', stepAudience: 'بینەران',
    back: 'گەڕانەوە', next: 'دواتر', share: 'هاوبەشکردن', closeFlow: 'داخستن', saveDraft: 'پاشەکەوتکردنی ڕەشنووس', discard: 'فڕێدان', keepEditing: 'بەردەوامبوون لە دەستکاری',
    discardTitle: 'بەبێ هاوبەشکردن بڕۆیت؟', discardHelp: 'وەک ڕەشنووس پاشەکەوتی بکە بۆ پاراستنی کارەکەت، یان فڕێی بدە.',
    draftSaved: 'ڕەشنووس پاشەکەوت کرا', draftDiscarded: 'ڕەشنووس فڕێدرا', draftRestored: 'بەردەوام دەبین لە ڕەشنووسەکەت',
    flowBusy: 'سەرەتا {kind}ی ئێستات تەواو بکە یان فڕێی بدە.',
    pickTitle: 'وێنە و ڤیدیۆ هەڵبژێرە', pickDrop: 'وێنە و ڤیدیۆ لێرە دابنێ', pickBrowse: 'گەڕان بە فایلەکاندا', pickCamera: 'کامێرا',
    pickMax: 'دەتوانیت تا {n} دانە زیاد بکەیت.', pickSkipped: '{name} بەجێهێڵرا: {reason}', pickBroken: 'ئەم فایلە نەخوێندرایەوە.', pickUnsupported: 'جۆری ئەم فایلە پشتگیری ناکرێت.',
    pickSelected: { zero: 'هیچ هەڵنەبژێردراوە', one: '{n} هەڵبژێردراو', other: '{n} هەڵبژێردراو' },
    pickRemove: 'لابردنی {name}', pickOrder: 'بە ژمارە {n} هەڵبژێردراوە', pickRatio: 'شێوە {ratio}',
    pickWillCompress: 'ئەم ڤیدیۆیە پێش بارکردن پەستێوراو دەکرێت.', pickTooLong: 'ئەم ڤیدیۆیە لە سنووری قەبارە درێژترە.', pickNeedOne: 'بەلایەنی کەمەوە وێنەیەک یان ڤیدیۆیەک هەڵبژێرە.',
    detailsCaption: 'ژێرنووس', detailsCaptionPlaceholder: 'ژێرنووسێک بنووسە… @ بۆ ئاماژە و # بۆ هاشتاگ',
    detailsAlt: 'دەقی جێگرەوە', detailsAltHint: 'ئەمە بۆ ئەو کەسانە ڕوون بکەرەوە کە نایبینن. یارمەتی گەڕانیش دەدات.',
    detailsAudience: 'بینەران', audPublic: 'هەمووان', audFollowers: 'شوێنکەوتووان', audOnlyMe: 'تەنها من', audClose: 'هاوڕێ نزیکەکان',
    detailsSettings: 'ڕێکخستنەکان', detailsNoComments: 'کۆمێنتەکان بکوژێنەوە', detailsHideLikes: 'ژمارەی لایک بشارەوە', detailsAllowDownload: 'ڕێگە بە داگرتن بدە',
    detailsLayout: 'ڕێکخستن', layoutOriginal: 'شێوەی ڕەسەن', layoutCarousel: 'کاروسێل', layoutGrid: 'تۆڕ', layoutMosaic: 'مۆزائیک',
    shareNeedsMedia: 'بۆ هاوبەشکردن بەلایەنی کەمەوە وێنەیەک یان ڤیدیۆیەک زیاد بکە.', shareNeedsCaption: 'بۆ هاوبەشکردن ژێرنووسێک بنووسە.', shareWait: 'چاوەڕێ بکە تا پشکنینی فایلەکان تەواو دەبێت.',
    reelUpload: 'ڤیدیۆیەک بار بکە', reelRecord: 'تۆمارکردن', reelStop: 'وەستان', reelCover: 'چوارچێوەی بەرگ', reelCoverHelp: 'ئەو چوارچێوەیە هەڵبژێرە کە خەڵک سەرەتا دەیبینن.',
    reelTooLong: 'ڕیل دەتوانێت تا {n} چرکە بێت.', reelNeedVideo: 'ڤیدیۆیەک هەڵبژێرە یان تۆماری بکە.',
    trimToFit: 'کورتی بکەرەوە بۆ گونجاندن', trimToFitHelp: 'یەکەم {n} چرکە دەهێڵێتەوە. ڤیدیۆکە لە وێبگەڕەکەتدا دووبارە کۆد دەکات و هێندەی بەشی هێڵراو دەخایەنێت، بۆیە ئەم پەڕەیە کراوە بهێڵەرەوە.', trimRunning: 'کورتکردنەوە', trimRunningHelp: 'یەکەم {n} چرکە دەهێڵرێتەوە. ئەم پەڕەیە کراوە بهێڵەرەوە.', trimCancel: 'هەڵوەشاندنەوە', trimFailed: 'وێبگەڕەکەت نەیتوانی کۆپییەکی باش دروست بکات. لە دەستکاریکەری ئامێرەکەتدا کورتی بکەرەوە و دووبارە هەڵیبژێرە.',
    profileViewLabel: 'شێوازی پۆستەکان', profileViewList: 'پیشاندانی لیست', profileViewGrid: 'پیشاندانی تۆڕ', profileOpenPost: 'پۆستەکە بکەرەوە',
    reelPreloading: 'ڤیدیۆکەت ئامادە دەکرێت…', reelPreloadFailed: 'نەتوانرا ئەو ڤیدیۆیە باربکرێت. لە ئامێرەکەتەوە هەڵیبژێرە.', reelPreloadTooLarge: 'ئەو ڤیدیۆیە لە سنوور گەورەترە. کورتی بکەرەوە و دووبارە هەڵیبژێرە.',
    storyTextCard: 'دەق', storyPhotoVideo: 'وێنە یان ڤیدیۆ', storyReply: 'کێ دەتوانێت وەڵام بداتەوە', replyEveryone: 'هەمووان', replyFriends: 'هاوڕێکان', replyOff: 'کوژاوە',
    storyLifetime: 'دوای ٢٤ کاتژمێر نامێنێت', storyAudience: 'کێ دەتوانێت ئەم چیرۆکە ببینێت', storyNeedContent: 'وێنە، ڤیدیۆ یان دەقێک زیاد بکە.',
    jobDraft: 'ڕەشنووس', jobPreparing: 'ئامادەکردن…', jobCompressing: 'پەستاندن…', jobUploading: 'بارکردن', jobProcessing: 'پرۆسێسکردن…',
    jobReview: 'لە پشکنیندایە', jobPublished: 'بڵاوکرایەوە', jobPaused: 'ڕاگیراوە', jobFailedRetry: 'تەواو نەبوو', jobFailedFinal: 'بڵاو نەکرایەوە',
    jobRejected: 'پەسەند نەکرا', jobCancelled: 'هەڵوەشێندرایەوە', jobWaitingNetwork: 'چاوەڕێی تۆڕ', jobWaitingWifi: 'چاوەڕێی وایفای',
    jobKindPost: 'پۆست', jobKindReel: 'ڕیل', jobKindStory: 'چیرۆک', jobKindHighlight: 'هایلایت', jobKindAvatar: 'وێنەی پڕۆفایل', jobKindCover: 'وێنەی بەرگ', jobKindChat: 'پاشکۆ',
    jobToastPublished: '{kind} بڵاوکرایەوە', jobView: 'بینین',
    jobErrNetwork: 'پەیوەندی نییە. کاتێک گەڕایتەوە سەر ئینتەرنێت بارکردنەکە بەردەوام دەبێت.', jobErrTooLarge: 'ئەم ڤیدیۆیە لە سنووری قەبارە درێژترە.', jobErrFormat: 'جۆری ئەم فایلە پشتگیری ناکرێت.',
    jobErrBusy: 'سێرڤەر سەرقاڵە. دوای کەمێک دووبارە هەوڵ بدەوە.', jobReviewHint: '{kind} دەپشکنرێت. تا پەسەند نەکرێت تەنها تۆ دەیبینیت.',
    jobErrRejected: '{kind} پەسەند نەکرا.', jobErrRejectedCode: 'کۆدی هۆکار: {code}', jobErrGeneric: 'کێشەیەک ڕوویدا.',
    jobKeepOpen: 'ئەم تابە بکراوە بهێڵەرەوە تا تەواو دەبێت.', jobKeepOpenWeb: 'بارکردن لەسەر وێب پێویستی بە کراوەیی ئەم تابە هەیە.',
    retry: 'دووبارە هەوڵبدەوە', retryNow: 'ئێستا دووبارە هەوڵ بدەوە', retryLater: 'دواتر دووبارە هەوڵ بدەوە', cancel: 'هەڵوەشاندنەوە', pause: 'ڕاگرتن', resume: 'بەردەوامبوون', trim: 'بڕین', chooseAnother: 'یەکێکی دیکە هەڵبژێرە',
    seeReason: 'بینینی هۆکار', appeal: 'ڕەخنە', deleteItem: 'سڕینەوە', dismiss: 'شاردنەوە', clearFinished: 'پاککردنەوەی تەواوبووەکان',
    etaSeconds: { one: '{n} چرکە ماوە', other: '{n} چرکە ماوە' }, etaMinutes: { one: '{n} خولەک ماوە', other: '{n} خولەک ماوە' },
    trackerRegion: 'بارکردنەکان', trackerMore: '+{n} زیاتر', trackerOpen: 'کردنەوەی وردەکاری بارکردن',
    uploadsTitle: 'بارکردنەکان', uploadsEmpty: 'هیچ شتێک بار ناکرێت', uploadsEmptySub: 'ئەو پۆست و ڕیل و چیرۆکانەی هاوبەشیان دەکەیت لێرە دەردەکەون تا بڵاودەبنەوە.',
    uploadsDetails: 'وردەکاری بارکردن', uploadsItems: 'ئایتمەکان',
    uploadsLogoutTitle: 'بارکردنەکان هێشتا بەردەوامن', uploadsLogoutHelp: 'پێش چوونەدەرەوە تەواویان بکە یان هەڵیانبوەشێنەوە.', uploadsFinishFirst: 'تەواوکردنی بارکردنەکان', uploadsCancelAll: 'هەڵوەشاندنەوەی بارکردنەکان و چوونەدەرەوە',
    draftsTitle: 'ڕەشنووسەکان', draftsEmpty: 'هیچ ڕەشنووسێک نییە', draftsEmptySub: 'کاتێک پۆست، ڕیل یان چیرۆکێک دادەخەیت ڕەشنووسێک پاشەکەوت بکە.', draftsContinue: 'بەردەوامبوون',
  },
  kmr: {
    sheetClose: 'Bigire', sheetHandle: 'Ji bo guherandina mezinahiyê bikişîne', sheetHandleHint: 'Ji bo guherandina bilindahiya panelê çalak bike',
    sheetCollapsed: 'hatiye pêçandin', sheetHalf: 'nîv bilindî', sheetFull: 'berfireh', sheetState: '{title}: {state}', sheetOpened: '{title} vebû',
    createTitle: 'Çêke', createPost: 'Post', createPostHelp: 'Wêne û vîdyo bi binnivîsê', createReel: 'Reel', createReelHelp: 'Vîdyoyeke kurt a vertîkal',
    createStory: 'Çîrok', createStoryHelp: 'Piştî 24 saetan winda dibe',
    createResumeDraft: 'Pêşnivîsê bidomîne', createResumeDraftHelp: { one: '{n} pêşnivîs li bendê ye', other: '{n} pêşnivîs li bendê ne' },
    createUploads: 'Barkirin', createUploadsHelp: 'Bibîne çi tê weşandin',
    stepOf: 'Gav {n} ji {total}', stepPick: 'Hilbijêre', stepEdit: 'Serrast bike', stepLayout: 'Çarçove', stepDetails: 'Hûrgilî', stepRecord: 'Tomar bike', stepCamera: 'Kamera', stepAudience: 'Temaşevan',
    back: 'Vegere', next: 'Pêş', share: 'Parve bike', closeFlow: 'Bigire', saveDraft: 'Pêşnivîsê tomar bike', discard: 'Biavêje', keepEditing: 'Serrastkirinê bidomîne',
    discardTitle: 'Bêyî parvekirinê derkevî?', discardHelp: 'Wekî pêşnivîs tomar bike da ku xebata te bimîne, an jî biavêje.',
    draftSaved: 'Pêşnivîs hate tomarkirin', draftDiscarded: 'Pêşnivîs hate avêtin', draftRestored: 'Pêşnivîsa te didomîne',
    flowBusy: 'Pêşî {kind} a heyî biqedîne an biavêje.',
    pickTitle: 'Wêne û vîdyoyan hilbijêre', pickDrop: 'Wêne û vîdyoyan li vir berde', pickBrowse: 'Pelan bibîne', pickCamera: 'Kamera',
    pickMax: 'Tu dikarî heta {n} tiştan zêde bikî.', pickSkipped: '{name} hate derbaskirin: {reason}', pickBroken: 'Ev pel nehat xwendin.', pickUnsupported: 'Cureyê vî pelî nayê piştgirîkirin.',
    pickSelected: { zero: 'Tiştek nehatiye hilbijartin', one: '{n} hilbijartî', other: '{n} hilbijartî' },
    pickRemove: '{name} rake', pickOrder: 'Bi hejmara {n} hatiye hilbijartin', pickRatio: 'Şikil {ratio}',
    pickWillCompress: 'Ev vîdyo berî barkirinê têê pêçandin.', pickTooLong: 'Ev vîdyo ji sînorê mezinahiyê dirêjtir e.', pickNeedOne: 'Herî kêm wêneyek an vîdyoyek hilbijêre.',
    detailsCaption: 'Binnivîs', detailsCaptionPlaceholder: 'Binnivîsekê binivîse… @ ji bo nîşankirinê û # ji bo etîketan',
    detailsAlt: 'Nivîsa alternatîf', detailsAltHint: 'Vê ji bo kesên ku nikarin bibînin vebêje. Ji bo lêgerînê jî alîkar e.',
    detailsAudience: 'Temaşevan', audPublic: 'Herkes', audFollowers: 'Şopîner', audOnlyMe: 'Tenê ez', audClose: 'Hevalên nêzîk',
    detailsSettings: 'Mîheng', detailsNoComments: 'Şîroveyan bigire', detailsHideLikes: 'Hejmara dilxweşiyê veşêre', detailsAllowDownload: 'Destûr bide daxistinê',
    detailsLayout: 'Çarçove', layoutOriginal: 'Şikla orîjînal', layoutCarousel: 'Karusel', layoutGrid: 'Tor', layoutMosaic: 'Mozaîk',
    shareNeedsMedia: 'Ji bo parvekirinê herî kêm wêneyek an vîdyoyek zêde bike.', shareNeedsCaption: 'Ji bo parvekirinê binnivîsekê binivîse.', shareWait: 'Bisekine heta kontrolkirina pelan biqede.',
    reelUpload: 'Vîdyoyekê bar bike', reelRecord: 'Tomar bike', reelStop: 'Bisekine', reelCover: 'Çarçoveya bergê', reelCoverHelp: 'Çarçoveya ku mirov pêşî dibînin hilbijêre.',
    reelTooLong: 'Reel dikare heta {n} çirkeyan be.', reelNeedVideo: 'Vîdyoyekê hilbijêre an tomar bike.',
    trimToFit: 'Ji bo mezinahiyê kurt bike', trimToFitHelp: '{n} çirkeyên pêşîn digire. Vîdyoyê di gerokê de ji nû ve kod dike û bi qasî beşa ku dimîne dem digire, ji ber vê rûpelê vekirî bihêle.', trimRunning: 'Kurtkirin', trimRunningHelp: '{n} çirkeyên pêşîn têne girtin. Vê rûpelê vekirî bihêle.', trimCancel: 'Betal bike', trimFailed: 'Gerokê nekarî kopiyeke baş çêbike. Klîpê di edîtora cîhaza xwe de kurt bike û dîsa hilbijêre.',
    profileViewLabel: 'Bi şêweya şandiyan', profileViewList: 'Dîmena lîsteyê', profileViewGrid: 'Dîmena torê', profileOpenPost: 'Şandiyê veke',
    reelPreloading: 'Vîdyoya te tê amadekirin…', reelPreloadFailed: 'Me nikaribû wê vîdyoyê bar bike. Ji cîhaza xwe hilbijêre.', reelPreloadTooLarge: 'Ew vîdyo ji sînorê mezinahiyê mezintir e. Kurt bike û dîsa hilbijêre.',
    storyTextCard: 'Nivîs', storyPhotoVideo: 'Wêne an vîdyo', storyReply: 'Kî dikare bersivê bide', replyEveryone: 'Herkes', replyFriends: 'Heval', replyOff: 'Girtî',
    storyLifetime: 'Piştî 24 saetan winda dibe', storyAudience: 'Kî dikare vê çîrokê bibîne', storyNeedContent: 'Wêne, vîdyo an nivîsekê zêde bike.',
    jobDraft: 'Pêşnivîs', jobPreparing: 'Tê amadekirin…', jobCompressing: 'Tê pêçandin…', jobUploading: 'Tê barkirin', jobProcessing: 'Tê pêvajoyê…',
    jobReview: 'Di bin kontrolê de ye', jobPublished: 'Hat weşandin', jobPaused: 'Rawestiyaye', jobFailedRetry: 'Neqediya', jobFailedFinal: 'Nehat weşandin',
    jobRejected: 'Nehat pejirandin', jobCancelled: 'Hate betalkirin', jobWaitingNetwork: 'Li benda torê', jobWaitingWifi: 'Li benda Wi-Fi',
    jobKindPost: 'Post', jobKindReel: 'Reel', jobKindStory: 'Çîrok', jobKindHighlight: 'Highlight', jobKindAvatar: 'Wêneya profîlê', jobKindCover: 'Wêneya bergê', jobKindChat: 'Pêvek',
    jobToastPublished: '{kind} hat weşandin', jobView: 'Bibîne',
    jobErrNetwork: 'Girêdan tune. Dema tu vegerî ser înternetê barkirin berdewam dike.', jobErrTooLarge: 'Ev vîdyo ji sînorê mezinahiyê dirêjtir e.', jobErrFormat: 'Cureyê vî pelî nayê piştgirîkirin.',
    jobErrBusy: 'Server mijûl e. Piştî demeke kurt dîsa biceribîne.', jobReviewHint: '{kind} tê kontrolkirin. Heta pejirandinê tenê tu dikarî bibînî.',
    jobErrRejected: '{kind} nehat pejirandin.', jobErrRejectedCode: 'Koda sedemê: {code}', jobErrGeneric: 'Tiştek xelet çû.',
    jobKeepOpen: 'Vê tabê vekirî bihêle heta biqede.', jobKeepOpenWeb: 'Barkirina li ser webê hewce dike ku ev tab vekirî bimîne.',
    retry: 'Dîsa biceribîne', retryNow: 'Niha dîsa biceribîne', retryLater: 'Paşê dîsa biceribîne', cancel: 'Betal bike', pause: 'Raweste', resume: 'Bidomîne', trim: 'Qut bike', chooseAnother: 'Yekî din hilbijêre',
    seeReason: 'Sedemê bibîne', appeal: 'Îtiraz', deleteItem: 'Jê bibe', dismiss: 'Veşêre', clearFinished: 'Yên qediyayî paqij bike',
    etaSeconds: { one: '{n} çirke maye', other: '{n} çirke mane' }, etaMinutes: { one: '{n} deqe maye', other: '{n} deqe mane' },
    trackerRegion: 'Barkirin', trackerMore: '+{n} zêdetir', trackerOpen: 'Hûrgiliyên barkirinê veke',
    uploadsTitle: 'Barkirin', uploadsEmpty: 'Tiştek nayê barkirin', uploadsEmptySub: 'Post, reel û çîrokên ku tu parve dikî heta weşandinê li vir xuya dibin.',
    uploadsDetails: 'Hûrgiliyên barkirinê', uploadsItems: 'Tişt',
    uploadsLogoutTitle: 'Barkirin hê didome', uploadsLogoutHelp: 'Berî derketinê wan biqedîne an betal bike.', uploadsFinishFirst: 'Barkirinan biqedîne', uploadsCancelAll: 'Barkirinan betal bike û derkeve',
    draftsTitle: 'Pêşnivîs', draftsEmpty: 'Pêşnivîs tune', draftsEmptySub: 'Dema post, reel an çîrokekê digirî pêşnivîsekê tomar bike.', draftsContinue: 'Bidomîne',
  },
}

/* ---- second block: the step screens (merged into the tables above) ---- */
const EXTRA = {
  en: {
    layoutMode: 'Layout', layoutFrame: 'Frame shape', frameFirst: 'First item', frameTallest: 'Tallest item', frameSquare: 'Square', frameLandscape: 'Landscape',
    layoutPreview: 'Preview', layoutNoneNeeded: 'Everything fits the feed as it is. Nothing will be cropped.',
    // the arrangement picker (English only for now — owner's rule 2026-12-26; same words as the mobile composer)
    arrColumns: 'Columns', arrRows: 'Rows', arrGrid: 'Grid', arrSlides: 'Slides',
    layoutFitNote: 'Fit shows the whole picture; the empty sides get a soft blurred copy.', layoutOutside: 'This one is outside the feed shape. It will be shown whole (Fit) unless you choose Fill.',
    fitLabel: 'Fit', fillLabel: 'Fill', fitHelp: 'Whole picture, nothing cut', fillHelp: 'Fills the frame; some edges are cut',
    editRotateLeft: 'Rotate left', editRotateRight: 'Rotate right', editFilter: 'Filter', editCrop: 'Crop', editApply: 'Applied', editWorking: 'Working…', editFilterOriginal: 'Original',
    editHint: 'Select an item to edit it. Drag to reorder, or use the move buttons.', editNone: 'Nothing to edit yet.',
    reelPick: 'Upload a video from your device', reelRecordHelp: 'Record with your camera', reelClipReady: 'Clip ready', reelLength: 'Length {n} s', reelOverLength: 'This clip is longer than {n} seconds.',
    reelCoverFrame: 'Cover at {n} s', reelCoverUse: 'Use this frame', reelTrimGuide: 'Trim the clip in your device editor, then choose it again.',
    trimToFit: 'Trim to fit', trimToFitHelp: 'Keeps the first {n} s. It re-encodes the video in your browser and takes about as long as the part it keeps, so keep this tab open.', trimRunning: 'Trimming', trimRunningHelp: 'Keeping the first {n} s. Keep this tab open.', trimCancel: 'Cancel', trimFailed: 'Your browser could not make a good copy. Trim the clip in your device editor, then choose it again.',
    profileViewLabel: 'Posts layout', profileViewList: 'List view', profileViewGrid: 'Grid view', profileOpenPost: 'Open post',
    reelPreloading: 'Getting your video ready…', reelPreloadFailed: 'We could not load that video. Choose it from your device instead.', reelPreloadTooLarge: 'That video is over the size limit. Trim it, then choose it again.',
    storyModeMedia: 'Photo or video', storyModeText: 'Text', storyTextPlaceholder: 'Write something…', storyBgColor: 'Background {n}', storyOpenEditor: 'Open the story editor',
    storyEditorHelp: 'Add text, stickers, a poll or drawings on top of your story.', storyEdited: 'Edited', storySummary: '{audience} can see it. {reply}. {life}.',
    storyReplyBy: 'Replies: {who}',
    removeAll: 'Remove', moveEarlier: 'Move earlier', moveLater: 'Move later', itemNumber: 'Item {n}',
    leaveFlowTitle: 'Leave without sharing?', draftsCount: { one: '{n} draft', other: '{n} drafts' }, draftsDeleteAll: 'Delete all drafts', draftsUntitled: 'Untitled',
    draftsItems: { one: '{n} item', other: '{n} items' }, draftsDelete: 'Delete draft',
    uploadsActive: 'In progress', uploadsFinished: 'Finished', uploadsWifiNote: 'Browsers cannot upload in the background. Keep this tab open until everything finishes.',
    createMore: 'Write a text post, voice note or question',
    kindPostLower: 'post', kindReelLower: 'reel', kindStoryLower: 'story',
    uploadsSavedData: 'Data saver is on: large uploads may be slower.',
  },
  ar: {
    layoutMode: 'التخطيط', layoutFrame: 'شكل الإطار', frameFirst: 'العنصر الأول', frameTallest: 'الأطول', frameSquare: 'مربع', frameLandscape: 'عرضي',
    layoutPreview: 'معاينة', layoutNoneNeeded: 'كل شيء يناسب الصفحة كما هو. لن يُقتطع أي شيء.',
    fitLabel: 'احتواء', fillLabel: 'ملء', fitHelp: 'الصورة كاملة دون اقتطاع', fillHelp: 'يملأ الإطار وقد تُقتطع بعض الأطراف',
    editRotateLeft: 'تدوير لليسار', editRotateRight: 'تدوير لليمين', editFilter: 'المرشّح', editCrop: 'اقتصاص', editWorking: 'جارٍ العمل…', editFilterOriginal: 'الأصل',
    reelPick: 'ارفع فيديو من جهازك', reelRecordHelp: 'سجّل بالكاميرا', reelClipReady: 'المقطع جاهز', reelLength: 'المدة {n} ث', reelOverLength: 'هذا المقطع أطول من {n} ثانية.',
    reelCoverFrame: 'الغلاف عند {n} ث', reelCoverUse: 'استخدم هذا الإطار',
    storyModeMedia: 'صورة أو فيديو', storyModeText: 'نص', storyTextPlaceholder: 'اكتب شيئًا…', storyOpenEditor: 'افتح محرر القصة',
    moveEarlier: 'قدّم', moveLater: 'أخّر', itemNumber: 'العنصر {n}',
    createMore: 'اكتب منشورًا نصيًا أو رسالة صوتية أو سؤالًا',
    draftsDeleteAll: 'حذف كل المسودات', draftsDelete: 'حذف المسودة', draftsItems: { zero: 'لا عناصر', one: 'عنصر واحد', two: 'عنصران', few: '{n} عناصر', many: '{n} عنصرًا', other: '{n} عنصر' },
    uploadsActive: 'قيد التنفيذ', uploadsFinished: 'المنتهية', uploadsWifiNote: 'لا تستطيع المتصفحات الرفع في الخلفية. أبقِ هذا التبويب مفتوحًا حتى ينتهي كل شيء.',
  },
  ckb: {
    layoutMode: 'ڕێکخستن', layoutFrame: 'شێوەی چوارچێوە', frameFirst: 'یەکەم ئایتم', frameTallest: 'درێژترین', frameSquare: 'چوارگۆشە', frameLandscape: 'ئاسۆیی',
    layoutPreview: 'پێشبینین', layoutNoneNeeded: 'هەموو شتێک وەک خۆی لە فید دەگونجێت. هیچ شتێک نابڕدرێت.',
    fitLabel: 'گونجاندن', fillLabel: 'پڕکردنەوە', fitHelp: 'وێنەکە بە تەواوی، هیچ نابڕدرێت', fillHelp: 'چوارچێوەکە پڕ دەکاتەوە؛ هەندێک لێوار دەبڕدرێت',
    editRotateLeft: 'سووڕاندن بۆ چەپ', editRotateRight: 'سووڕاندن بۆ ڕاست', editFilter: 'فلتەر', editCrop: 'بڕین', editWorking: 'کار دەکات…', editFilterOriginal: 'ڕەسەن',
    reelPick: 'ڤیدیۆیەک لە ئامێرەکەتەوە بار بکە', reelRecordHelp: 'بە کامێرا تۆمار بکە', reelClipReady: 'کلیپەکە ئامادەیە', reelLength: 'ماوە {n} چرکە', reelOverLength: 'ئەم کلیپە لە {n} چرکە درێژترە.',
    reelCoverFrame: 'بەرگ لە چرکەی {n}', reelCoverUse: 'ئەم چوارچێوەیە بەکاربهێنە',
    storyModeMedia: 'وێنە یان ڤیدیۆ', storyModeText: 'دەق', storyTextPlaceholder: 'شتێک بنووسە…', storyOpenEditor: 'دەستکاریکەری چیرۆک بکەرەوە',
    moveEarlier: 'پێشتر بیبە', moveLater: 'دواتر بیبە', itemNumber: 'ئایتمی {n}',
    createMore: 'پۆستی دەقی، نامەی دەنگی یان پرسیارێک بنووسە',
    draftsDeleteAll: 'سڕینەوەی هەموو ڕەشنووسەکان', draftsDelete: 'سڕینەوەی ڕەشنووس',
    uploadsActive: 'لە بەردەوامبووندایە', uploadsFinished: 'تەواوبووەکان', uploadsWifiNote: 'وێبگەڕەکان ناتوانن لە پاشبنەما بار بکەن. ئەم تابە بکراوە بهێڵەرەوە تا هەموو شتێک تەواو دەبێت.',
  },
  kmr: {
    layoutMode: 'Çarçove', layoutFrame: 'Şiklê çarçoveyê', frameFirst: 'Tiştê yekem', frameTallest: 'Yê herî dirêj', frameSquare: 'Çarçik', frameLandscape: 'Berfireh',
    layoutPreview: 'Pêşdîtin', layoutNoneNeeded: 'Her tişt wekî ku heye li ser rûpelê dimeşe. Tiştek nayê birîn.',
    fitLabel: 'Bi tevahî', fillLabel: 'Tije bike', fitHelp: 'Wêne bi tevahî, tiştek nayê birîn', fillHelp: 'Çarçoveyê tije dike; hin kenar têne birîn',
    editRotateLeft: 'Bizivirîne çepê', editRotateRight: 'Bizivirîne rastê', editFilter: 'Parzûn', editCrop: 'Bibire', editWorking: 'Dixebite…', editFilterOriginal: 'Orîjînal',
    reelPick: 'Vîdyoyekê ji cîhaza xwe bar bike', reelRecordHelp: 'Bi kamerayê tomar bike', reelClipReady: 'Klîp amade ye', reelLength: 'Dirêjî {n} çirke', reelOverLength: 'Ev klîp ji {n} çirkeyan dirêjtir e.',
    reelCoverFrame: 'Berg di çirkeya {n} de', reelCoverUse: 'Vê çarçoveyê bi kar bîne',
    storyModeMedia: 'Wêne an vîdyo', storyModeText: 'Nivîs', storyTextPlaceholder: 'Tiştekî binivîse…', storyOpenEditor: 'Edîtora çîrokê veke',
    moveEarlier: 'Pêştir bibe', moveLater: 'Paşê bibe', itemNumber: 'Tişta {n}',
    createMore: 'Postek nivîsî, peyama dengî an pirsek binivîse',
    draftsDeleteAll: 'Hemû pêşnivîsan jê bibe', draftsDelete: 'Pêşnivîsê jê bibe',
    uploadsActive: 'Di pêvajoyê de', uploadsFinished: 'Qediyayî', uploadsWifiNote: 'Gerok nikarin li paş bar bikin. Vê tabê vekirî bihêle heta her tişt biqede.',
  },
}
for (const lang of Object.keys(EXTRA)) Object.assign(CREATE_STRINGS[lang], EXTRA[lang])

/** One string for `lang`, with `{x}` placeholders filled and plural tables resolved by CLDR rules. */
export function createText(key, lang = 'en', vars = {}, n) {
  const table = CREATE_STRINGS[lang] || CREATE_STRINGS.en
  let v = table[key]
  if (v == null) v = CREATE_STRINGS.en[key]
  if (v == null) return ''
  if (typeof v === 'object') {
    const count = Number(n ?? vars.n ?? 0)
    v = (count === 0 && v.zero != null) ? v.zero : (pickPlural(v, lang in CREATE_STRINGS ? lang : 'en', count) ?? v.other ?? '')
  }
  return String(v).replace(/\{(\w+)\}/g, (_, k) => (vars[k] != null ? String(vars[k]) : ''))
}

/** Non-React callers (toasts in plain functions): the current UI language. */
export const ct = (key, vars, n) => createText(key, uiLang(), vars, n)

/** React: re-renders when the reader changes the UI language. */
export function useCreateText() {
  const [lang, setLang] = React.useState(uiLang)
  React.useEffect(() => {
    const on = () => setLang(uiLang())
    window.addEventListener(UI_LANG_EVENT, on)
    window.addEventListener('storage', on)
    return () => { window.removeEventListener(UI_LANG_EVENT, on); window.removeEventListener('storage', on) }
  }, [])
  const t = React.useCallback((key, vars = {}, n) => createText(key, lang, vars, n), [lang])
  return { t, lang }
}
