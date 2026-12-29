/* =========================================================
   ModeratedText — the one wrapper a text surface needs: <ModeratedText item={comment}>…the text…</ModeratedText>.
   Reads the flags the adapters carry (api/adapters.js modFlags): `limited` → LimitedText (collapsed for readers, a note for the author),
   `held` → HeldNote (the author's own "Under review"). Both absent (every older server, every clean item) → the children, unchanged.
   `own` is true when the screen already knows the item is the viewer's (the server also says so with `limitedNote`).
   ========================================================= */
import { LimitedText } from './LimitedText.jsx'
import { HeldNote } from './HeldNote.jsx'

export function ModeratedText({ item, own = false, className = '', children }) {
  if (!item || (!item.limited && !item.held)) return <>{children}</>
  return (
    <>
      <LimitedText limited={!!item.limited && !item.held} own={own || item.limitedNote === true} decisionId={item.decisionId || null} className={className}>{children}</LimitedText>
      {item.held && <HeldNote/>}
    </>
  )
}

export default ModeratedText
