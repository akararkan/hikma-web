/* =========================================================
   ChatLimited — a limited chat message for its RECIPIENT: a blurred placeholder with Show (BRIEF 4.3, 4.6).
   The bubble keeps its round shape (owner rule 2026-12-26: chat bubbles are round; the brief's "no border radius" is stale).

   The words are NOT in this placeholder: the blur is drawn from bars, so a screen reader and a copy-paste get "Message hidden. This may be
   hurtful." and nothing else until Show. Show is local to the bubble (leaving the chat forgets it). Report stays in the bubble's own menu.
   For the SENDER the message is normal; ChatSenderNote is the quiet line under it (limited: "Hidden behind a warning for others";
   nudge: "That may have sounded hurtful.").
   ========================================================= */
import { useTextmodText } from '../../lib/textmodStrings.js'

export function ChatLimited({ onShow }) {
  const { t } = useTextmodText()
  return (
    <span className="ch-text ch-limited" data-limited="">
      <span className="ch-limited-bars" aria-hidden="true"><i/><i/><i/></span>
      <span className="ch-limited-label">{t('ui.limitedMessage')}</span>
      <button type="button" className="ch-limited-show" aria-expanded="false" onClick={(e) => { e.stopPropagation(); onShow() }}>{t('mod.show')}</button>
    </span>
  )
}

/** The quiet line under the SENDER's own bubble. `kind`: 'limited' | 'nudge'. No colour, no icon, never red. */
export function ChatSenderNote({ kind }) {
  const { t } = useTextmodText()
  return <div className="ch-modnote" data-mod-note={kind} role="note">{kind === 'limited' ? t('mod.limited') : t('mod.nudgeSent')}</div>
}
