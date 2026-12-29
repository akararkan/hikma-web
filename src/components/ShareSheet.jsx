/* =========================================================
   Share sheet — one beautiful, consistent share surface for
   posts · research · Q&A. Opened imperatively:

     openShare({ kind, id, title, count, onShared })

   On open it previews the real ShareLinkInfo (GET share-link,
   no counter bump): { shortUrl, canonicalUrl, token, shareCount }.
   The first explicit copy/share action records the share
   (POST → bumps shareCount, notifies the author, broadcasts)
   and reports the new count back through onShared(newCount).

   MODERATION. The optional note on a POST share is scored text
   (`share_caption`, CONTENT_ANNOTATION). It goes through
   submitOrRefuse, which 400s on ANY non-approved verdict — so a
   merely borderline note, or the classifier simply being
   unreachable, refuses here where a post would have been let
   through and held. That makes this surface noisier than most,
   and it is why the refusal is shown quietly beside the note
   rather than as a toast: nothing was persisted (no share
   counted, no note attached), the note is still in the box, and
   editing it is the whole recovery.
   ========================================================= */
/* eslint-disable react-refresh/only-export-components */
import React from 'react'
import { Icon, fmt, showToast } from './ui.jsx'
import { AppSheet } from './AppSheet.jsx'
import { ModerationAlert } from './Moderation.jsx'
import { isModerationError } from '../lib/moderation.js'
import { api } from '../api/index.js'
import { ShareV2, TYPE_OF_KIND, ShareAction, SHARE_TITLE } from './ShareSheetV2.jsx'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'

const PATH = { post: 'posts', research: 'research', question: 'qna' }
const SVC = {
  post:     { link: (id) => api.posts.shareLink(id),    record: (id, c) => api.posts.recordShare(id, c) },
  research: { link: (id) => api.research.shareLink(id), record: (id) => api.research.recordShare(id) },
  question: { link: (id) => api.qna.shareLink(id),      record: (id) => api.qna.recordShare(id) },
}

let openFn = null
let seq = 0

/** Open the share sheet. Falls back to a clipboard copy if no host is mounted.
 *  Pass `url` for surfaces whose response already carries a ready-to-share
 *  link — no share-link API is fetched and no share is recorded for those. */
export function openShare(opts = {}) {
  if (openFn) openFn({ id: ++seq, ...opts })
  else {
    const url = opts.url || `${window.location.origin}/${PATH[opts.kind] || 'posts'}/${opts.id}`
    navigator.clipboard?.writeText(url).then(() => showToast('Link copied')).catch(() => {})
  }
}

/** Guest mode mounts its own small share sheet in place of ShareHost (components/guest/GuestShare.jsx): same entry point, one door. */
export function registerShareHost(fn) {
  openFn = fn
  return () => { if (openFn === fn) openFn = null }
}

export function ShareHost() {
  const [sheet, setSheet] = React.useState(null)
  React.useEffect(() => { openFn = (s) => setSheet(s); return () => { openFn = null } }, [])
  const [legacy, setLegacy] = React.useState(null)           // sheet.id that fell back (an older server has no /share/options)
  const fallback = React.useCallback(() => setLegacy(sheet?.id ?? null), [sheet])
  if (!sheet) return null
  const v2 = !sheet.url && (sheet.contentType || TYPE_OF_KIND[sheet.kind]) && legacy !== sheet.id
  return v2
    ? <ShareV2 key={sheet.id} sheet={sheet} onClose={() => setSheet(null)} onFallback={fallback}/>
    : <ShareModal key={sheet.id} sheet={sheet} onClose={() => setSheet(null)}/>
}

function ShareModal({ sheet, onClose }) {
  const { kind, id, title, onShared } = sheet
  /* A DIRECT url arrives ready-made
     on the response — there is no share-link service to consult and no share
     counter to record for those surfaces. */
  const direct = sheet.url || null
  const svc = SVC[kind] || SVC.post
  const [info, setInfo] = React.useState(null)
  const [count, setCount] = React.useState(typeof sheet.count === 'number' ? sheet.count : null)
  const [caption, setCaption] = React.useState('')
  const recorded = React.useRef(false)
  const recording = React.useRef(false)          // one POST in flight at a time
  const [capErr, setCapErr] = React.useState(null)   // the note's own refusal, shown inline

  React.useEffect(() => {
    let alive = true
    if (!direct) {
      svc.link(id).then(r => { if (alive && r) { setInfo(r); if (typeof r.shareCount === 'number') setCount(r.shareCount) } }).catch(() => {})
    }
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => { alive = false; window.removeEventListener('keydown', onKey) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  const url = direct || info?.canonicalUrl || info?.shortUrl || `${window.location.origin}/${PATH[kind] || 'posts'}/${id}`
  const shown = direct || info?.shortUrl || url

  /* Record the share once per sheet (first explicit action), then sync the count.
     `recorded` is now set on SUCCESS only. It used to be set on the way in, which
     meant a refused note could never be recorded again even after the author
     fixed it — the sheet had quietly decided the share was done. A ref (not
     state) still guards the in-flight window so a double tap is one POST. */
  const record = () => {
    if (direct || recorded.current || recording.current) return
    recording.current = true
    setCapErr(null)
    svc.record(id, kind === 'post' ? (caption.trim() || undefined) : undefined)
      .then(r => {
        recorded.current = true
        const c = r?.shareCount
        if (typeof c === 'number') { setCount(c); onShared?.(c) }
        else setCount(n => { const nx = (n ?? 0) + 1; onShared?.(nx); return nx })
      })
      .catch(e => {
        /* Only a moderation refusal is worth the user's attention here: it is
           about text they wrote and can fix. Every other failure is a counter
           that did not tick while the link copied perfectly well — staying
           silent about that is the older, correct behaviour. */
        if (isModerationError(e)) setCapErr(e)
      })
      .finally(() => { recording.current = false })
  }

  const copy = () => { navigator.clipboard?.writeText(url).then(() => showToast('Link copied')).catch(() => {}); record() }
  const nativeShare = () => {
    record()
    if (typeof navigator !== 'undefined' && navigator.share) navigator.share({ title: title || 'Nibras', url }).catch(() => {})
    else copy()
  }
  const social = (href) => { record(); window.open(href, '_blank', 'noopener,noreferrer') }

  const enc = encodeURIComponent(url)
  const encT = encodeURIComponent(title || 'Shared from Nibras')
  const SOCIAL = [
    { key: 'wa', label: 'WhatsApp', icon: 'message', href: `https://wa.me/?text=${encT}%20${enc}` },
    { key: 'tg', label: 'Telegram', icon: 'send',    href: `https://t.me/share/url?url=${enc}&text=${encT}` },
    { key: 'x',  label: 'X',        icon: 'share',   href: `https://twitter.com/intent/tweet?url=${enc}&text=${encT}` },
    { key: 'em', label: 'Email',    icon: 'at',      href: `mailto:?subject=${encT}&body=${enc}` },
  ]
  const canNative = typeof navigator !== 'undefined' && !!navigator.share

  return (
    <AppSheet name="share" title="Share" detents={['half', 'full']} initialDetent="half" onClose={onClose}>
      <div className="nb flex flex-col gap-3 text-start">
        {title && <p className={SHARE_TITLE} dir="auto">{title}</p>}
        {count != null && (
          <div className="inline-flex w-fit items-center gap-1.5 rounded-pill bg-muted px-2.5 py-1 text-footnote font-medium tabular-nums text-muted-foreground [&_.ico]:size-3.5">
            <Icon name="share"/>{fmt(count)} share{count === 1 ? '' : 's'}
          </div>
        )}

        {kind === 'post' && (
          <Textarea className="min-h-16 rounded-lg max-sm:text-base" placeholder="Add a note (optional)…" aria-label="Add a note (optional)" value={caption}
            onChange={e => { setCaption(e.target.value); if (capErr) setCapErr(null) }}/>
        )}
        {/* The refusal sits with the note it is about, and the note stays put.
            The second line is mechanics, not a hint: the copy the user just
            asked for DID happen, and only the recorded share went with it. */}
        {capErr && (
          <>
            <ModerationAlert error={capErr} onDismiss={() => setCapErr(null)}/>
            <p className="text-xs leading-normal text-muted-foreground">
              The link itself is fine. Only the note was refused, so nothing was attached and this share was not counted — edit the note and share again.
            </p>
          </>
        )}

        <div className="flex flex-wrap gap-x-1 gap-y-2" role="group" aria-label="Share to">
          <ShareAction icon="link" label="Copy link" onClick={copy}/>
          {canNative && <ShareAction icon="share" label="Share…" onClick={nativeShare}/>}
          {SOCIAL.map(s => <ShareAction key={s.key} icon={s.icon} label={s.label} onClick={() => social(s.href)}/>)}
        </div>

        <div className="flex items-center gap-2 rounded-pill bg-muted py-1 pe-1 ps-4 focus-within:ring-2 focus-within:ring-ring">
          <input readOnly value={shown} onFocus={e => e.target.select()} aria-label="Share link" dir="ltr"
            className="min-w-0 flex-1 appearance-none border-0 bg-transparent text-sm text-muted-foreground shadow-none outline-none max-sm:text-base"/>
          <Button type="button" size="sm" className="h-9 flex-none max-sm:h-11 max-sm:px-4 [&_.ico]:size-4" onClick={copy}><Icon name="check"/>Copy</Button>
        </div>
      </div>
    </AppSheet>
  )
}
