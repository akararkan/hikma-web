/* =========================================================
   Link previews in a bubble (spec §5).
   ---------------------------------------------------------
   The SERVER fetches the page (SSRF-guarded: http/https only, private/loopback/link-local addresses refused, redirects /
   size / time limited, title + description + image only) — this component only asks and draws what comes back.

   Rules honoured here:
   · off when the person turned "Link previews" off (chat preference);
   · never in a Message Request — the server answers 204 there and nothing is drawn;
   · asked LAZILY, when the bubble scrolls into view, once per URL per page load (in-memory cache);
   · the preview image is a plain <img> of a third-party host: opening the thread reveals the reader's IP to that site,
     so the image is only loaded when the person has link previews enabled, and it carries referrerpolicy="no-referrer".
   ========================================================= */
import React from 'react'
import { Icon } from '../ui.jsx'
import { api } from '../../api/index.js'
import { useChatPrefs } from './useChatPrefs.js'

const URL_RE = /\bhttps?:\/\/[^\s<>"')\]]+/i
const cache = new Map()                          // `${conversationId}|${url}` → Promise<preview|null>

/** The first http(s) URL in a message body, or null. Trailing punctuation is trimmed. */
function firstUrl(body) {
  const m = URL_RE.exec(String(body || ''))
  return m ? m[0].replace(/[.,;:!?]+$/, '') : null
}

function load(conversationId, url) {
  const k = `${conversationId}|${url}`
  if (!cache.has(k)) {
    cache.set(k, api.chatMedia.linkPreview(conversationId, url).catch(() => null))
  }
  return cache.get(k)
}

export function LinkPreviewCard({ conversationId, body, enabled = true }) {
  const { prefs } = useChatPrefs()
  const url = React.useMemo(() => firstUrl(body), [body])
  const on = enabled && prefs.linkPreviews !== false
  const [data, setData] = React.useState(null)
  const [seen, setSeen] = React.useState(false)
  const host = React.useRef(null)

  React.useEffect(() => {
    if (!on || !url || !host.current) return undefined
    const io = new IntersectionObserver((entries) => { if (entries.some(e => e.isIntersecting)) { setSeen(true); io.disconnect() } }, { rootMargin: '200px' })
    io.observe(host.current)
    return () => io.disconnect()
  }, [on, url])

  React.useEffect(() => {
    if (!on || !url || !seen || !conversationId) return undefined
    let alive = true
    load(conversationId, url).then(p => { if (alive) setData(p) })
    return () => { alive = false }
  }, [on, url, seen, conversationId])

  if (!on || !url) return null
  return (
    <div ref={host}>
      {data && (data.title || data.description) && (
        <a className="lp" href={url} target="_blank" rel="noopener noreferrer nofollow">
          {data.imageUrl && <img className="lp-img" src={data.imageUrl} alt="" loading="lazy" referrerPolicy="no-referrer"/>}
          <span className="lp-body">
            {data.siteName && <span className="lp-site" dir="auto"><bdi>{data.siteName}</bdi></span>}
            {data.title && <span className="lp-title" dir="auto"><bdi>{data.title}</bdi></span>}
            {data.description && <span className="lp-desc" dir="auto"><bdi>{data.description}</bdi></span>}
          </span>
          <Icon name="external" className="xs lp-out"/>
        </a>
      )}
    </div>
  )
}

export default LinkPreviewCard
