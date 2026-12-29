/* DeadFrame — a story frame whose picture stopped resolving (rejected / still quarantined): the quiet tile with the
   moderation line for the owner, instead of a black card. Stories paint their picture as a CSS background, which has no
   error event, so the url is probed once off-DOM (the browser already has it cached when it loads). */
import MediaDead from './MediaDead.jsx'
import { useImageDead } from './useImageDead.js'

export default function DeadFrame({ url, enabled = true }) {
  const dead = useImageDead(enabled ? url : null)
  if (!dead) return null
  return <div className="rv-dead"><MediaDead src={url} tone="overlay" label="Story unavailable"/></div>
}
