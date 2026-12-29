/* =========================================================
   HashtagAssist — tag help around a caption field (spec §4.7).

   Wrap the caption <textarea>/<MentionBox>:

       <HashtagAssist value={text} onChange={editText}>
         <MentionBox as="textarea" value={text} onChange={…}/>
       </HashtagAssist>

   · Typing "#" opens a suggestion list with post counts (GET /api/v1/tags/suggest) — prefix, fuzzy and alias aware,
     language-aware (Arabic, Sorani, Kurmanji). ↑/↓/Enter/Tab pick, Esc closes; picking inserts "#tag ".
   · Auto-tag chips for the draft caption (POST /api/v1/tags/auto-suggest, debounced): tap one to append its hashtag.
     Suggestions only — nothing is added unless the author taps.
   · A gentle hint (specific tags beat many generic ones), a "n of 30" counter once there are tags, and state warnings
     BEFORE posting (POST /api/v1/tags/check): restricted, under review, hidden or banned tags are named, in red only for
     banned. Colours: Oxford blue family and red; never yellow.
   · Everything is best-effort: if the tag service is down the field behaves exactly as before.

   Mentions keep working untouched — this component only reacts when the caret is inside a "#word".
   ========================================================= */
import React from 'react'
import { api } from '../../api/index.js'
import { Icon } from '../ui.jsx'
import { activeHashQuery, insertTagAt, appendTag, extractTagKeys, formatCount, MAX_TAGS_PER_ITEM } from '../../lib/searchText.js'
import { useSearchText } from '../../lib/searchStrings.js'

const AUTO_MIN_CHARS = 12
const AUTO_DEBOUNCE = 700
const SUGGEST_DEBOUNCE = 150
const CHECK_DEBOUNCE = 600

export function HashtagAssist({ value, onChange, children, enabled = true, showAuto = true }) {
  const { t, lang } = useSearchText()
  const wrapRef = React.useRef(null)
  const fieldRef = React.useRef(null)
  const valueRef = React.useRef(value)
  React.useEffect(() => { valueRef.current = value }, [value])

  const [range, setRange] = React.useState(null)         // {start,end,query} of the "#word" at the caret
  const [items, setItems] = React.useState([])
  const [active, setActive] = React.useState(0)
  const [auto, setAuto] = React.useState([])
  const [states, setStates] = React.useState({})         // key → status
  const rangeRef = React.useRef(null)
  const itemsRef = React.useRef([])
  const activeRef = React.useRef(0)
  React.useEffect(() => { rangeRef.current = range; itemsRef.current = items; activeRef.current = active })

  const keys = React.useMemo(() => extractTagKeys(value), [value])

  /* ---- track the caret's "#word" ---- */
  const refresh = React.useCallback(() => {
    const el = fieldRef.current
    if (!el) return
    const caret = el.selectionStart ?? el.value.length
    const r = activeHashQuery(el.value, caret)
    setRange(prev => (prev && r && prev.start === r.start && prev.query === r.query ? prev : r))
  }, [])

  const pick = React.useCallback((item) => {
    const r = rangeRef.current
    const el = fieldRef.current
    if (!r || !el) return
    const { value: next, caret } = insertTagAt(valueRef.current, r, item.key)
    onChange(next)
    setRange(null); setItems([])
    requestAnimationFrame(() => { try { el.focus(); el.setSelectionRange(caret, caret) } catch { /* noop */ } })
  }, [onChange])

  /* The field is inside the child (MentionBox forwards nothing we can hook), so find it and listen natively. */
  React.useEffect(() => {
    if (!enabled) return undefined
    const el = wrapRef.current?.querySelector('textarea, input[type="text"], input:not([type])')
    if (!el) return undefined
    fieldRef.current = el
    const onKeyDown = (e) => {
      if (!rangeRef.current || !itemsRef.current.length) return
      if (e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); setActive(i => (i + 1) % itemsRef.current.length) }
      else if (e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); setActive(i => (i - 1 + itemsRef.current.length) % itemsRef.current.length) }
      else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); pick(itemsRef.current[activeRef.current] || itemsRef.current[0]) }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setRange(null) }
    }
    const events = ['input', 'click', 'keyup', 'focus']
    events.forEach(ev => el.addEventListener(ev, refresh))
    el.addEventListener('keydown', onKeyDown)
    const onBlur = () => setTimeout(() => setRange(null), 150)   // after a click on the list has been handled
    el.addEventListener('blur', onBlur)
    return () => { events.forEach(ev => el.removeEventListener(ev, refresh)); el.removeEventListener('keydown', onKeyDown); el.removeEventListener('blur', onBlur) }
  }, [enabled, refresh, pick])

  /* ---- "#" suggestions ---- */
  React.useEffect(() => {
    if (!enabled || !range) { setItems([]); return undefined }
    const ctl = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const rows = await api.tagsV2.suggest(range.query, { limit: 6, signal: ctl.signal })
        if (!ctl.signal.aborted) { setItems(rows || []); setActive(0) }
      } catch { if (!ctl.signal.aborted) setItems([]) }
    }, range.query ? SUGGEST_DEBOUNCE : 0)
    return () => { clearTimeout(timer); ctl.abort() }
  }, [enabled, range])

  /* ---- auto-tag suggestions for the draft ---- */
  React.useEffect(() => {
    if (!enabled || !showAuto || (value || '').trim().length < AUTO_MIN_CHARS) { setAuto([]); return undefined }
    const ctl = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const res = await api.tagsV2.autoSuggest(value, { signal: ctl.signal })
        if (ctl.signal.aborted) return
        const have = new Set(extractTagKeys(value).map(k => k.replace(/‌/g, '').toLowerCase()))
        setAuto((res?.suggestions || []).filter(s => !have.has(String(s.key).replace(/‌/g, '').toLowerCase())).slice(0, 6))
      } catch { if (!ctl.signal.aborted) setAuto([]) }
    }, AUTO_DEBOUNCE)
    return () => { clearTimeout(timer); ctl.abort() }
  }, [enabled, showAuto, value])

  /* ---- tag state warnings before posting ---- */
  React.useEffect(() => {
    if (!enabled || !keys.length) { setStates({}); return undefined }
    const ctl = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const res = await api.tagsV2.check({ tags: keys }, { signal: ctl.signal })
        if (!ctl.signal.aborted) setStates(res?.tags || {})
      } catch { if (!ctl.signal.aborted) setStates({}) }
    }, CHECK_DEBOUNCE)
    return () => { clearTimeout(timer); ctl.abort() }
  }, [enabled, keys])

  const warnings = Object.entries(states).filter(([, s]) => s && s !== 'ACTIVE')
  const open = enabled && range && items.length > 0

  return (
    <div className="tc-wrap" ref={wrapRef}>
      {children}
      {open && (
        <ul className="tc-pop" role="listbox" aria-label={t('tags.suggest.label')}>
          {items.map((it, i) => (
            <li key={it.key} role="option" aria-selected={i === active} className={'tc-opt' + (i === active ? ' on' : '')}
              onMouseDown={e => e.preventDefault()} onMouseEnter={() => setActive(i)} onClick={() => pick(it)}>
              <Icon name="hash" className="xs"/>
              <b dir="auto">{String(it.displayName || it.key).replace(/^#/, '')}</b>
              {it.postCount > 0 && <small>{formatCount(it.postCount, lang)}</small>}
            </li>
          ))}
        </ul>
      )}

      {enabled && showAuto && auto.length > 0 && (
        <div className="tc-auto" role="group" aria-label={t('tags.auto.title')}>
          <span className="tc-auto-label">{t('tags.auto.title')}</span>
          {auto.map(s => (
            <button key={s.key} type="button" className="tc-auto-chip" onClick={() => onChange(appendTag(valueRef.current, s.key))}
              title={`${Math.round((s.confidence || 0) * 100)}%`}>
              <Icon name="hash" className="xs"/><span dir="auto">{t('tags.auto.add', { tag: String(s.displayName || s.key).replace(/^#/, '') })}</span>
            </button>
          ))}
        </div>
      )}

      {enabled && keys.length > 0 && (
        <p className="tc-hint">
          {t('tags.hint.specific')}
          <span className="tc-count">{t('tags.count', { count: Math.min(keys.length, MAX_TAGS_PER_ITEM), max: MAX_TAGS_PER_ITEM })}</span>
        </p>
      )}
      {enabled && keys.length > MAX_TAGS_PER_ITEM && <p className="tc-warn"><Icon name="info" className="xs"/>{t('tags.too_many', { max: MAX_TAGS_PER_ITEM })}</p>}
      {enabled && warnings.map(([k, s]) => (
        <p key={k} className={'tc-warn' + (s === 'BANNED' ? ' is-danger' : '')} role="status">
          <Icon name={s === 'BANNED' ? 'alert' : 'info'} className="xs"/>
          {t(`tags.warn.${s === 'PENDING_REVIEW' ? 'pending' : s.toLowerCase()}`, { tag: k })}
        </p>
      ))}
    </div>
  )
}
