/* Test matrix (spec §2). Viewports in CSS px. */
export const VIEWPORTS = {
  'phone-320': { w: 320, h: 568, mobile: true, dpr: 2 },
  'phone-360': { w: 360, h: 640, mobile: true, dpr: 2 },
  'phone-375': { w: 375, h: 667, mobile: true, dpr: 2 },
  'phone-390': { w: 390, h: 844, mobile: true, dpr: 2 },
  'phone-412': { w: 412, h: 915, mobile: true, dpr: 2 },
  'phone-430': { w: 430, h: 932, mobile: true, dpr: 2 },
  'phone-land-667': { w: 667, h: 375, mobile: true, dpr: 2 },
  'phone-land-844': { w: 844, h: 390, mobile: true, dpr: 2 },
  'tablet-600': { w: 600, h: 960, mobile: true, dpr: 2 },
  'tablet-768': { w: 768, h: 1024, mobile: true, dpr: 2 },
  'tablet-820': { w: 820, h: 1180, mobile: true, dpr: 2 },
  'tablet-1024': { w: 1024, h: 1366, mobile: true, dpr: 2 },
  'laptop-1280': { w: 1280, h: 720, mobile: false, dpr: 1 },
  'laptop-1366': { w: 1366, h: 768, mobile: false, dpr: 1 },
  'desktop-1440': { w: 1440, h: 900, mobile: false, dpr: 1 },
  'desktop-1920': { w: 1920, h: 1080, mobile: false, dpr: 1 },
  'wide-2560': { w: 2560, h: 1440, mobile: false, dpr: 1 },
  'ultrawide-3440': { w: 3440, h: 1440, mobile: false, dpr: 1 },
}
export const GROUP_REPRESENTATIVES = ['phone-320', 'phone-390', 'phone-430', 'phone-land-667', 'tablet-768', 'tablet-1024', 'laptop-1366', 'desktop-1440', 'wide-2560']
export const TIER2_VIEWPORTS = ['phone-360', 'tablet-768', 'desktop-1440']
export const TIER3_VIEWPORTS = ['phone-375', 'desktop-1440']
export const THEMES = ['light', 'dark']
export const LANGS = { en: 'ltr', ckb: 'rtl', ar: 'rtl', kmr: 'ltr' }
