/* =========================================================
   Received attachments — file cards and signed-URL refresh.
   ---------------------------------------------------------
   · AttachmentFile — a document / audio-file card: type badge, the name with a MIDDLE ellipsis that never hides the
     extension, direction-safe (<bdi> + dir="auto"), size, and a click that asks the server for a FRESH short-lived
     signed URL (membership-checked) instead of trusting a stale link. A deleted or purged file says so in words and the
     caption stays: "File deleted" / "This file is no longer available".
   · FreshImage     — an <img> that, when its (signed) URL has expired, asks for a fresh one once before giving up.

   Non-media files are always DOWNLOADS (the server adds Content-Disposition: attachment + nosniff); HTML / SVG are never
   rendered inline anywhere in the app.
   ========================================================= */
import { openDocument } from '../DocumentReader.jsx'
import React from 'react'
import OptimizedImage from '../OptimizedImage.jsx'
import { Icon, MediaImage, showToast } from '../ui.jsx'
import { api, assetUrl } from '../../api/index.js'
import { familyOf, iconFor, badgeOf, fmtBytes } from '../../lib/fileMeta.js'
import { middleEllipsis, safeDisplayName, chatText, chatMediaErrorText } from '../../lib/chatMedia.js'
import { currentVideoLang } from '../../lib/videoLimit.js'

const lang = () => currentVideoLang()

/** A fresh signed URL for a message's media ref, or throws the ApiError (404 / 410 carry the reason). */
async function freshUrl(conversationId, storageKey) {
  const r = await api.chatMedia.urlForKey(conversationId, storageKey)
  return { ...r, url: assetUrl(r.url) }
}

/** The one sentence for "I could not get this file". */
function fileProblemText(e) {
  if (e?.status === 410 && e?.code === 'CHAT_ATTACHMENT_DELETED') return chatText('chat.attachment.deleted', {}, lang())
  if (e?.status === 410) return chatText('chat.attachment.unavailable', {}, lang())
  return chatMediaErrorText(e, lang()) || 'This file could not be opened.'
}

export function AttachmentFile({ media, conversationId }) {
  const [busy, setBusy] = React.useState(false)
  const [problem, setProblem] = React.useState(null)
  const name = safeDisplayName(media.fileName || 'file')
  const family = familyOf(name, media.mime)
  const canFetch = !!(conversationId && media.storageKey)

  const open = async (e) => {
    e?.preventDefault?.()
    if (busy) return
    if (!canFetch) {
      if (media.url && !openDocument({ url: media.url, name, mime: media.mime, size: media.bytes })) window.open(media.url, '_blank', 'noopener,noreferrer')
      return
    }
    setBusy(true); setProblem(null)
    try {
      const r = await freshUrl(conversationId, media.storageKey)
      /* A PDF the server lets open inline is read in the page (owner, 2026-12-27). */
      if (r.downloadOnly === false && openDocument({ url: r.url, name: r.fileName || name, mime: media.mime, size: media.bytes })) return
      const a = document.createElement('a')
      a.href = r.url
      a.rel = 'noopener noreferrer'
      if (r.downloadOnly !== false) a.download = r.fileName || name
      else a.target = '_blank'
      document.body.appendChild(a); a.click(); a.remove()
    } catch (err) {
      setProblem(fileProblemText(err))
      if (err?.status !== 410) showToast(fileProblemText(err))
    } finally { setBusy(false) }
  }

  return (
    <div className={'af' + (problem ? ' gone' : '')}>
      <button type="button" className="af-main" onClick={open} disabled={busy} aria-label={`${name}${media.bytes ? `, ${fmtBytes(media.bytes)}` : ''}. Download`}>
        <span className={`af-badge fam-${family}`} aria-hidden="true"><Icon name={iconFor(family)}/><small>{badgeOf(name, media.mime)}</small></span>
        <span className="af-text">
          <span className="af-name" dir="auto" title={name}><bdi>{middleEllipsis(name, 34)}</bdi></span>
          <span className="af-meta">{problem || (busy ? 'Preparing…' : fmtBytes(media.bytes))}</span>
        </span>
        <Icon name="download" className="sm af-dl"/>
      </button>
    </div>
  )
}

/** An image whose signed URL may have expired: one refresh, then the standard "unavailable" tile. */
export function FreshImage({ src, media, conversationId, alt = '', ...rest }) {
  const [state, setState] = React.useState({ src, tried: false })
  /* Optimized chat photo (presigned `opt*` variants + ThumbHash, backend §16). The variant URLs are signed per page and
     cannot be refreshed one by one, so an expired/failed variant drops to the original's refresh path below. */
  const [useVariants, setUseVariants] = React.useState(true)
  React.useEffect(() => { setState({ src, tried: false }); setUseVariants(true) }, [src])

  if (useVariants && media?.variants) {
    return (
      <OptimizedImage
        variants={media.variants} src={src || media.url || undefined} use="feed"
        width={media.width || undefined} height={media.height || undefined}
        thumbhash={media.thumbhash} dominantColor={media.dominantColor}
        alt={alt} sizes="(max-width: 720px) 70vw, 360px"
        onError={() => setUseVariants(false)}
        {...rest}
      />
    )
  }

  const onError = async () => {
    if (state.tried || !conversationId || !media?.storageKey) { setState(s => ({ ...s, src: null })); return }
    setState(s => ({ ...s, tried: true }))
    try {
      const r = await freshUrl(conversationId, media.storageKey)
      setState({ src: r.url, tried: true })
    } catch { setState({ src: null, tried: true }) }
  }

  if (!state.src) return <MediaImage src={null} alt={alt} {...rest}/>
  return <img src={state.src} alt={alt} onError={onError} {...rest}/>
}

export default AttachmentFile
