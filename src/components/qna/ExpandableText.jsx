/* ExpandableText — clamps long content to N lines and offers "See more" / "See less".
   The toggle only appears when the content really overflows (measured, re-measured on resize), so short answers carry no
   extra control and no layout shift. Children are rendered as given (links, emphasis, bidi blocks stay intact). */
import React from 'react'
import { cn } from '@/lib/utils'
import { useQnaText } from '../../lib/qnaStrings.js'

export function ExpandableText({ lines = 8, className = '', children, moreLabel: moreIn, lessLabel: lessIn, ...rest }) {
  const { t } = useQnaText()
  const moreLabel = moreIn ?? t('card.see_more'), lessLabel = lessIn ?? t('card.see_less')
  const ref = React.useRef(null)
  const [open, setOpen] = React.useState(false)
  const [clamped, setClamped] = React.useState(false)

  React.useEffect(() => {
    const el = ref.current
    if (!el) return undefined
    const measure = () => { if (!open) setClamped(el.scrollHeight > el.clientHeight + 1) }
    measure()
    if (typeof ResizeObserver === 'undefined') return undefined
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [open, children])

  return (
    <>
      <div ref={ref} className={cn(!open && 'overflow-hidden [-webkit-box-orient:vertical] [-webkit-line-clamp:var(--xb-lines,8)] [display:-webkit-box]', className)} style={{ '--xb-lines': lines }} {...rest}>{children}</div>
      {(clamped || open) && (
        <button type="button" aria-expanded={open} onClick={() => setOpen(o => !o)}
          className="nb mt-1 inline-flex min-h-11 items-center rounded-sm text-sm font-semibold text-link outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-8">{open ? lessLabel : moreLabel}</button>
      )}
    </>
  )
}
