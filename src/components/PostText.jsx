/* =========================================================
   PostText — a post, comment or quoted body that always stays inside its box.

   · The clamp is VISUAL ONLY (CSS line clamp). The whole text stays in the page, so a screen reader reads all of
     it, find-in-page finds it and copying a post copies every word.
   · "See more" is offered only when the text is REALLY cut — measured (scrollHeight vs clientHeight), never
     guessed from a character count: the same three sentences fit on a desktop column and are cut on a phone.
   · It re-measures when the box resizes (ResizeObserver) and when fonts finish loading, because a late web font
     re-wraps the lines.
   · A link that sits in the hidden part is still in the tab order. When focus lands on one, the text opens, so
     focus is never on something the reader cannot see. The same happens when the browser scrolls the clipped box
     itself (a find-in-page match in the hidden part): the text opens instead of showing its middle.
   · Links are worded without their scheme and cut by CSS (an ellipsis on a one-line box), so they cannot push the
     card wider and the full address is still what gets copied. `title` and `href` carry the whole address.

   Renders the text block and (when needed) its toggle as siblings. The CALLER owns the wrapper — its padding, its
   font and its `dir="auto"`; the clamped block itself has no padding, which is what keeps a sliver of the next
   line from showing under the last visible one.

   Layout contract: docs/WEB_TEXT_SAFE.md.   Styles: styles/post-card.css (.post-text*).
   ========================================================= */
import React from 'react'
import { TagLink, MentionLink } from './ui.jsx'
import { normalizePostText, tokenizePostText, CLAMP_LINES } from '../lib/postText.js'
import { usePostText } from '../lib/postStrings.js'

/* Layout must be read before paint (no flash of a wrong "See more"); on a server there is no layout to read. */
const useIsoLayoutEffect = typeof window !== 'undefined' ? React.useLayoutEffect : React.useEffect

/** The segments of a body as elements. */
function renderPostTokens(text) {
  return tokenizePostText(text).map((s, i) => {
    if (s.type === 'hashtag') return <TagLink key={i} tag={s.value}/>
    if (s.type === 'mention') return <MentionLink key={i} handle={s.value}/>
    if (s.type === 'url') {
      return (
        /* ugc + nofollow: the address was typed by a user. noopener/noreferrer: the opened page gets no handle on this one. */
        <a key={i} className="post-link" href={s.href} title={s.href} target="_blank" rel="noopener noreferrer nofollow ugc"
          onClick={(e) => e.stopPropagation()}>
          <bdi dir="ltr">{s.label}</bdi>
        </a>
      )
    }
    return <React.Fragment key={i}>{s.value}</React.Fragment>
  })
}

/**
 * @param {object}  p
 * @param {string}  p.text
 * @param {number} [p.lines]   visible lines before the cut; 0 = never clamp (a post's own page)
 * @param {boolean}[p.toggle]  false = clamp without a "See more" (a quoted post: the whole quote opens the original)
 * @param {string} [p.className]
 * @param {() => void} [p.onExpand]
 */
export function PostText({ text, lines = CLAMP_LINES.post, toggle = true, className = '', onExpand }) {
  const t = usePostText()
  const ref = React.useRef(null)
  const id = React.useId()
  const shown = React.useMemo(() => normalizePostText(text), [text])
  const parts = React.useMemo(() => renderPostTokens(shown), [shown])

  /* A feed list recycles its rows: the same instance can be handed the next post's text, and an opened body must
     not stay open onto it. Both flags therefore belong to the text they were measured for. */
  const [state, setState] = React.useState({ for: shown, expanded: false, cut: false })
  if (state.for !== shown) setState({ for: shown, expanded: false, cut: false })
  const expanded = state.for === shown && state.expanded
  const cut = state.for === shown && state.cut
  const clamped = lines > 0 && !expanded

  const measure = React.useCallback(() => {
    const el = ref.current
    if (!el || !clamped) return
    /* No box yet (the card is still skipped by content-visibility, or hidden): there is nothing to compare. The
       ResizeObserver below calls back the moment the box exists. */
    if (el.clientHeight === 0) return
    const isCut = el.scrollHeight - el.clientHeight > 1
    setState(s => (s.for === shown && s.cut !== isCut ? { ...s, cut: isCut } : s))
  }, [clamped, shown])

  useIsoLayoutEffect(() => {
    measure()
    const el = ref.current
    if (!el) return undefined
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    ro?.observe(el)
    const fonts = typeof document !== 'undefined' ? document.fonts : null
    fonts?.ready?.then(measure).catch(() => {})
    fonts?.addEventListener?.('loadingdone', measure)
    return () => { ro?.disconnect(); fonts?.removeEventListener?.('loadingdone', measure) }
  }, [measure, lines])

  const open = () => { setState(s => ({ ...s, expanded: true })); onExpand?.() }
  const flip = () => { if (expanded) setState(s => ({ ...s, expanded: false })); else open() }

  /* Focus reached a link the clamp is hiding (keyboard Tab): show the text rather than leave focus out of sight.
     The browser has usually already scrolled the clipped box to bring the link into view by the time this runs, so
     the link's place is worked out in the box's own content coordinates (scrollTop added back), not on screen. */
  const onFocus = (e) => {
    const el = ref.current
    if (!el || !clamped || e.target === el) return
    const bottom = e.target.getBoundingClientRect().bottom - el.getBoundingClientRect().top + el.scrollTop
    if (el.scrollTop > 0 || bottom > el.clientHeight + 1) { el.scrollTop = 0; open() }
  }

  /* A clamped box hides its overflow, but the browser can still scroll it — to a find-in-page match, to a focused
     link, while a selection is dragged. A box left scrolled would show the middle of the text with the top cut off,
     so that is read as what it is: the reader wants the hidden part. Open the text. */
  const onScroll = () => {
    const el = ref.current
    if (el && clamped && el.scrollTop > 0) { el.scrollTop = 0; open() }
  }

  if (!shown) return null
  return (
    <>
      <div
        ref={ref} id={id} data-post-text=""
        className={'post-text' + (clamped ? ' post-text--clamped' : '') + (className ? ' ' + className : '')}
        style={clamped ? { '--post-text-lines': lines } : undefined}
        onFocus={onFocus} onScroll={onScroll}
      >{parts}</div>
      {toggle && lines > 0 && (cut || expanded) && (
        <button type="button" className="post-text__more" data-post-text-toggle="" aria-expanded={expanded} aria-controls={id} onClick={flip}>
          {expanded ? t('less') : t('more')}
        </button>
      )}
    </>
  )
}

export default PostText
