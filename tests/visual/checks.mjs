/* In-page diagnostics, serialised into the page with Runtime.evaluate.
   Spec §5.1 overflow · §5.2 stacking/clipping · §5.3 undefined variables · §5.4 CLS ·
   §5.6 fonts · §9 accessibility subset (no axe available) · §4.3 Arabic-script typography ·
   brand rule: no yellow/amber in computed colours. App-agnostic. */

/* Runs BEFORE app scripts (Page.addScriptToEvaluateOnNewDocument). */
export function preludeSource({ storage = {}, freezeTime = '2026-12-20T09:00:00Z', disableAnimations = true, maskSelectors = [] } = {}) {
  return `(() => {
    try { const s = ${JSON.stringify(storage)}; for (const k in s) { if (s[k] === null) localStorage.removeItem(k); else localStorage.setItem(k, s[k]) } } catch (e) {}
    window.__cls = 0; window.__clsSources = [];
    try { new PerformanceObserver((l) => { for (const e of l.getEntries()) { if (!e.hadRecentInput) { window.__cls += e.value;
      for (const s of (e.sources || [])) { const n = s.node; if (n && n.nodeType === 1 && window.__clsSources.length < 12) window.__clsSources.push({ v: +e.value.toFixed(4), node: (n.tagName||'').toLowerCase() + (n.id?'#'+n.id:'') + (n.className && typeof n.className==='string' ? '.'+n.className.trim().split(/\\s+/).slice(0,3).join('.') : '') }) } } } }).observe({ type: 'layout-shift', buffered: true }) } catch (e) {}
    ${freezeTime ? `(() => { const T = Date.parse(${JSON.stringify(freezeTime)}); const RD = Date; const off = T - RD.now();
      class FD extends RD { constructor(...a) { if (a.length === 0) super(RD.now() + off); else super(...a) } static now() { return RD.now() + off } }
      FD.UTC = RD.UTC; FD.parse = RD.parse; window.Date = FD })();` : ''}
    const css = ${JSON.stringify((disableAnimations ? '*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important;scroll-behavior:auto!important}' : '') + (maskSelectors.length ? maskSelectors.join(',') + '{visibility:hidden!important}' : ''))};
    if (css) { const add = () => { const st = document.createElement('style'); st.setAttribute('data-visual-test', ''); st.textContent = css; (document.head || document.documentElement).appendChild(st) };
      if (document.head) add(); else document.addEventListener('DOMContentLoaded', add, { once: true }) }
  })()`
}

/* The diagnostics themselves. Returns a JSON-safe report. */
export function diagnosticsSource(opts = {}) {
  const fn = function (opts) {
    const root = document.documentElement
    const vw = root.clientWidth, vh = window.innerHeight
    const desc = (el) => { if (!el || el.nodeType !== 1) return String(el); const c = typeof el.className === 'string' ? el.className.trim().split(/\s+/).slice(0, 3).join('.') : ''; return el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (c ? '.' + c : '') }
    const visible = (el) => { if (el.checkVisibility && !el.checkVisibility({ contentVisibilityAuto: true, opacityProperty: true, visibilityProperty: true })) return false; const s = getComputedStyle(el); if (s.display === 'none' || s.visibility === 'hidden' || +s.opacity === 0) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 }
    const parseRGB = (c) => { const m = String(c).match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 } }
    const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4) }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
    const ratio = (a, b) => { const l1 = lum(a), l2 = lum(b); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05) }
    const blend = (top, bot) => ({ r: top.r * top.a + bot.r * (1 - top.a), g: top.g * top.a + bot.g * (1 - top.a), b: top.b * top.a + bot.b * (1 - top.a), a: 1 })
    const ARABIC = /[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/
    const isYellowish = (c) => { if (!c || c.a < 0.25) return false; const r = c.r / 255, g = c.g / 255, b = c.b / 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b); const l = (mx + mn) / 2, d = mx - mn; if (d < 0.08) return false; const s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn); let h; if (mx === r) h = ((g - b) / d) % 6; else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4; h *= 60; if (h < 0) h += 360; return h >= 30 && h <= 68 && s > 0.35 && l > 0.15 && l < 0.95 }
    const all = [...document.querySelectorAll('body *')]
    const out = { url: location.pathname + location.search, viewport: { w: vw, h: vh }, dir: root.dir || getComputedStyle(root).direction, lang: root.lang, theme: root.getAttribute('data-theme') || 'light' }

    // §5.1 horizontal overflow
    out.hScroll = root.scrollWidth > root.clientWidth + 1
    out.scrollWidth = root.scrollWidth
    const offenders = []
    for (const el of all) {
      if (offenders.length >= 25) break
      const r = el.getBoundingClientRect(); if (r.width === 0 && r.height === 0) continue
      if (r.right > vw + 1 || r.left < -1) {
        // ignore content clipped by an ancestor that clips (intentional carousels / off-canvas)
        let clipped = false
        // inside a fixed/off-canvas layer → cannot create page scroll; reported separately as offCanvas
        let fixedAnc = null; for (let n = el; n && n !== document.body; n = n.parentElement) { if (getComputedStyle(n).position === 'fixed') { fixedAnc = n; break } }
        if (fixedAnc) continue
        for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) { const s = getComputedStyle(n); if (/(hidden|clip|auto|scroll)/.test(s.overflowX)) { const pr = n.getBoundingClientRect(); if (pr.right <= vw + 1 && pr.left >= -1) { clipped = true; break } } }
        const s = getComputedStyle(el)
        if (!clipped && s.visibility !== 'hidden' && s.display !== 'none' && s.position !== 'fixed') offenders.push({ el: desc(el), left: Math.round(r.left), right: Math.round(r.right), w: Math.round(r.width) })
      }
    }
    out.overflowOffenders = offenders

    // fixed layers (portaled menus, sheets, toasts, FABs) partially cut off by the viewport edge
    const clippedFixed = [], offCanvasFocusable = []
    for (const el of all) {
      if (clippedFixed.length >= 15) break
      const s = getComputedStyle(el); if (s.position !== 'fixed' || !visible(el)) continue
      const r = el.getBoundingClientRect(); if (r.width < 8 || r.height < 8) continue
      const inter = r.right > 0 && r.left < vw && r.bottom > 0 && r.top < vh
      const beyond = r.left < -1 || r.right > vw + 1 || r.bottom > vh + 1 || r.top < -1
      if (inter && beyond && (r.left < -1 || r.right > vw + 1)) clippedFixed.push({ el: desc(el), left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom) })
      if (!inter) { const f = el.querySelector('a[href],button:not([disabled]),input,select,textarea,[tabindex]:not([tabindex="-1"])'); if (f && !el.closest('[inert],[aria-hidden="true"]') && getComputedStyle(el).visibility !== 'hidden') offCanvasFocusable.push(desc(el)) }
    }
    out.clippedFixed = clippedFixed; out.offCanvasFocusable = offCanvasFocusable.slice(0, 10)

    // §5.3 undefined variables (used anywhere but resolve to empty on :root and on the element that uses them is too costly — root check like the spec)
    const used = new Set()
    const walk = (rules) => { for (const r of rules) { if (r.cssRules) walk(r.cssRules); if (r.cssText) for (const m of r.cssText.matchAll(/var\(\s*(--[\w-]+)\s*\)/g)) used.add(m[1]) } }
    for (const sh of document.styleSheets) { try { walk(sh.cssRules) } catch (e) { /* cross-origin */ } }
    const rs = getComputedStyle(root)
    /* A var() can legitimately be defined on a component scope or inline (style="--i:3"). Report:
       undefinedVars   = used but declared NOWHERE (no rule, no inline style) and not resolvable on :root → real missing token
       rootUnresolved  = not on :root but declared somewhere (informational; check theme scopes) */
    const declared = new Set()
    const walkDecl = (rules) => { for (const r of rules) { if (r.cssRules) walkDecl(r.cssRules); if (r.style) for (let i = 0; i < r.style.length; i++) { const n = r.style[i]; if (n.startsWith('--')) declared.add(n) } } }
    for (const sh of document.styleSheets) { try { walkDecl(sh.cssRules) } catch (e) { /* cross-origin */ } }
    for (const el of document.querySelectorAll('[style*="--"]')) for (let i = 0; i < el.style.length; i++) { const n = el.style[i]; if (n.startsWith('--')) declared.add(n) }
    const unresolved = [...used].filter(n => rs.getPropertyValue(n).trim() === '')
    out.undefinedVars = unresolved.filter(n => !declared.has(n)).sort()
    out.rootUnresolved = unresolved.filter(n => declared.has(n)).sort()

    // §5.4 CLS
    out.cls = +(window.__cls || 0).toFixed(4); out.clsSources = window.__clsSources || []

    // §5.6 fonts
    const fams = new Set(); for (const el of all.slice(0, 4000)) { if (el.childNodes.length && [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) fams.add(getComputedStyle(el).fontFamily) }
    out.fonts = { status: document.fonts.status, loaded: [...document.fonts].filter(f => f.status === 'loaded').map(f => `${f.family} ${f.weight} ${f.style}`).slice(0, 40), families: [...fams].slice(0, 20) }
    const firstFam = (ff) => ff.split(',')[0].trim().replace(/^["']|["']$/g, '')
    out.fontCoverage = [...fams].slice(0, 12).map(ff => { const f = firstFam(ff); return { family: f, sorani: document.fonts.check(`16px "${f}"`, 'ڕڵێۆەڤژگپچکی'), kurmanji: document.fonts.check(`16px "${f}"`, 'çêîûşÇÊÎÛŞ'), arabic: document.fonts.check(`16px "${f}"`, 'العربية') } })

    // sample nodes for the real rendered-font check (CSS.getPlatformFontsForNode, done by the runner)
    { let ar = 0, lx = 0, tagged = 0
      for (const el of all) { if (tagged >= 12) break; const t = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim(); if (!t || !visible(el)) continue
        const kind = ARABIC.test(t) ? 'arabic' : /[çêîûşÇÊÎÛŞ]/.test(t) ? 'latinext' : (tagged < 4 ? 'latin' : null)
        if (!kind || (kind === 'arabic' && ar >= 6) || (kind === 'latinext' && lx >= 4)) continue
        if (kind === 'arabic') ar++; if (kind === 'latinext') lx++
        el.setAttribute('data-vt-font', kind + '|' + getComputedStyle(el).fontFamily.split(',')[0].replace(/["']/g, '').trim() + '|' + getComputedStyle(el).fontWeight); tagged++ } }

    // §4.3 Arabic-script typography + contrast + yellow, over text-bearing elements
    const arabicIssues = [], lowContrast = [], yellow = []
    const effBg = (el) => { let c = { r: 255, g: 255, b: 255, a: 0 }; const layers = []; for (let n = el; n; n = n.parentElement) { const s = getComputedStyle(n); if (s.backgroundImage && s.backgroundImage !== 'none') return null; const b = parseRGB(s.backgroundColor); if (b && b.a > 0) { layers.push(b); if (b.a >= 1) break } } let base = { r: 255, g: 255, b: 255, a: 1 }; if (document.documentElement.getAttribute('data-theme') === 'dark' && !layers.some(l => l.a >= 1)) base = { r: 0, g: 0, b: 0, a: 1 }; for (let i = layers.length - 1; i >= 0; i--) base = blend(layers[i], base); return base }
    let scanned = 0
    for (const el of all) {
      if (scanned > 3000) break
      const t = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim(); if (!t) continue
      if (!visible(el)) continue
      const r = el.getBoundingClientRect(); if (r.bottom < 0 || r.top > root.scrollHeight) continue
      scanned++
      const s = getComputedStyle(el)
      if (ARABIC.test(t)) {
        const ls = parseFloat(s.letterSpacing); if (ls && Math.abs(ls) > 0.01) arabicIssues.push({ el: desc(el), issue: 'letter-spacing ' + s.letterSpacing, text: t.slice(0, 30) })
        if (s.textTransform === 'uppercase') arabicIssues.push({ el: desc(el), issue: 'text-transform uppercase', text: t.slice(0, 30) })
        const lh = s.lineHeight === 'normal' ? 1.2 : parseFloat(s.lineHeight) / parseFloat(s.fontSize)
        if (t.length > 60 && lh < 1.5) arabicIssues.push({ el: desc(el), issue: 'line-height ' + lh.toFixed(2), text: t.slice(0, 30) })
        if ((s.fontStyle === 'italic' || s.fontStyle.startsWith('oblique')) && s.fontSynthesisStyle !== 'none') arabicIssues.push({ el: desc(el), issue: 'italic on Arabic script', text: t.slice(0, 30) })
      }
      let overMedia = false
      for (let n = el, k = 0; n && k < 4 && !overMedia; n = n.parentElement, k++) {
        const p = n.parentElement; if (!p) break
        for (const m of p.children) { if (m === n || m.contains(el)) continue
          const ms = getComputedStyle(m); const media = /^(IMG|VIDEO|CANVAS|SVG|PICTURE)$/i.test(m.tagName) || ((ms.position === 'absolute' || ms.position === 'fixed') && (ms.backgroundImage !== 'none' || (parseRGB(ms.backgroundColor) || { a: 0 }).a > 0.5))
          if (media) { const mr = m.getBoundingClientRect(); if (mr.width * mr.height > r.width * r.height * 2) { overMedia = true; break } } } }
      const fg = parseRGB(s.color); const bg = overMedia ? null : effBg(el)
      if (fg && bg && lowContrast.length < 40) {
        const c = ratio(blend(fg, bg), bg); const size = parseFloat(s.fontSize); const bold = +s.fontWeight >= 700
        const large = size >= 24 || (bold && size >= 18.66)
        const disabled = el.closest('[disabled],[aria-disabled="true"]')
        if (!disabled && c < (large ? 3 : 4.5)) lowContrast.push({ el: desc(el), ratio: +c.toFixed(2), fg: s.color, bg: `rgb(${Math.round(bg.r)},${Math.round(bg.g)},${Math.round(bg.b)})`, text: t.slice(0, 30) })
      }
      for (const [prop, val] of [['color', s.color], ['background', s.backgroundColor], ['border', s.borderTopColor]]) { const c = parseRGB(val); if (prop === 'border' && parseFloat(s.borderTopWidth) === 0) continue; if (isYellowish(c) && yellow.length < 20) yellow.push({ el: desc(el), prop, value: val, text: t.slice(0, 24) }) }
    }
    // yellow on non-text UI too (badges, icons via fill/stroke, backgrounds)
    for (const el of all) { if (yellow.length >= 20) break; if (!visible(el)) continue; const s = getComputedStyle(el); for (const [prop, val] of [['background', s.backgroundColor], ['fill', s.fill], ['stroke', s.stroke], ['outline', s.outlineStyle !== 'none' ? s.outlineColor : '']]) { const c = parseRGB(val); if (isYellowish(c)) { yellow.push({ el: desc(el), prop, value: val }); break } } }
    out.arabicTypography = arabicIssues.slice(0, 30); out.lowContrast = lowContrast; out.yellow = yellow

    // §9 names, alt, target size
    const interactive = [...document.querySelectorAll('a[href],button,input,select,textarea,[role=button],[role=link],[role=tab],[role=menuitem],[role=switch],[role=checkbox],[tabindex]:not([tabindex="-1"])')].filter(visible)
    const nameOf = (el) => (el.getAttribute('aria-label') || (el.getAttribute('aria-labelledby') && document.getElementById(el.getAttribute('aria-labelledby'))?.textContent) || el.textContent || el.getAttribute('title') || el.getAttribute('alt') || (el.labels && el.labels[0]?.textContent) || el.getAttribute('placeholder') || el.querySelector?.('img[alt]')?.getAttribute('alt') || '').trim()
    out.unnamed = interactive.filter(el => el.type !== 'hidden' && !el.closest('[aria-hidden="true"]') && !nameOf(el)).slice(0, 30).map(desc)
    out.imgNoAlt = [...document.querySelectorAll('img')].filter(i => visible(i) && !i.hasAttribute('alt')).slice(0, 20).map(i => desc(i) + ' ' + (i.getAttribute('src') || '').slice(0, 50))
    out.smallTargets = interactive.filter(el => { const r = el.getBoundingClientRect(); if (el.tagName === 'A' && getComputedStyle(el).display === 'inline') return false; return r.width < 24 || r.height < 24 }).slice(0, 30).map(el => { const r = el.getBoundingClientRect(); return desc(el) + ` ${Math.round(r.width)}x${Math.round(r.height)}` })
    out.interactiveCount = interactive.length

    // hit targets: is each key control actually the topmost element at its centre?
    const covered = []
    for (const el of interactive.slice(0, 250)) {
      const r = el.getBoundingClientRect(); if (r.top < 0 || r.bottom > vh || r.left < 0 || r.right > vw) continue
      const x = r.left + r.width / 2, y = r.top + r.height / 2
      const top = document.elementFromPoint(x, y)
      if (top && top !== el && !el.contains(top) && !top.contains(el) && !(top.closest('label') && top.closest('label').contains(el))) {
        const ts = getComputedStyle(top); if (ts.pointerEvents === 'none') continue
        covered.push({ el: desc(el), by: desc(top) })
      }
      if (covered.length >= 20) break
    }
    out.coveredControls = covered

    // z-index inventory actually in use
    const zs = {}; for (const el of all) { const s = getComputedStyle(el); if (s.position !== 'static' && s.zIndex !== 'auto') { zs[s.zIndex] = (zs[s.zIndex] || 0) + 1 } }
    out.zIndexInUse = zs

    // §5.2 helpers exposed for targeted investigation
    window.__stackingChain = (el) => { const chain = []; for (let n = el; n && n.nodeType === 1; n = n.parentElement) { const s = getComputedStyle(n); const why = []; if (s.position === 'fixed' || s.position === 'sticky') why.push('position:' + s.position); if (s.position !== 'static' && s.zIndex !== 'auto') why.push('z-index:' + s.zIndex); const p = n.parentElement && getComputedStyle(n.parentElement); if (p && /flex|grid/.test(p.display) && s.zIndex !== 'auto') why.push('flex/grid z:' + s.zIndex); if (+s.opacity < 1) why.push('opacity:' + s.opacity); if (s.transform !== 'none') why.push('transform'); if (s.filter !== 'none') why.push('filter'); if (s.backdropFilter && s.backdropFilter !== 'none') why.push('backdrop-filter'); if (s.isolation === 'isolate') why.push('isolation'); if (/transform|opacity|filter/.test(s.willChange)) why.push('will-change'); if (/layout|paint|strict|content/.test(s.contain)) why.push('contain:' + s.contain); if (why.length) chain.push(desc(n) + ' [' + why.join(', ') + ']') } return chain }
    window.__clippers = (el) => { const o = []; for (let n = el.parentElement; n; n = n.parentElement) { const s = getComputedStyle(n); if (/hidden|clip|auto|scroll/.test(s.overflowX + ' ' + s.overflowY)) o.push(desc(n) + ' ' + s.overflowX + '/' + s.overflowY) } return o }
    return out
  }
  return `(${fn.toString()})(${JSON.stringify(opts)})`
}

/* Keyboard focus sweep: Tab through up to N stops; for each, check a visible indicator
   (outline/box-shadow/border change vs unfocused) and that it is not covered by sticky/fixed bars. */
export function focusProbeSource() {
  return `(() => {
    const el = document.activeElement; if (!el || el === document.body) return null
    const s = getComputedStyle(el); const r = el.getBoundingClientRect()
    const desc = el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\\s+/).slice(0,2).join('.') : '')
    const ring = (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || (s.boxShadow && s.boxShadow !== 'none')
    let obscured = false
    if (r.width && r.height && r.top >= 0 && r.bottom <= innerHeight) { const t = document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(r.height / 2, 6)); obscured = !!(t && t !== el && !el.contains(t) && !t.contains(el) && ['fixed','sticky'].includes(getComputedStyle(t.closest('*')).position) ) ; if (t && !obscured) { for (let n = t; n; n = n.parentElement) { const p = getComputedStyle(n).position; if ((p === 'fixed' || p === 'sticky') && !n.contains(el)) { obscured = true; break } } } }
    return { el: desc, ring, obscured, offscreen: r.bottom < 0 || r.top > innerHeight }
  })()`
}
