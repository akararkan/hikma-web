/* =========================================================
   LightCardMenu — the ⋯ menu on the light feed cards (research, question).

   Since BF2 the feed-feedback model covers research papers and questions too (`contentType` on
   POST /feed/feedback, GET /feed/items/{id}/why-seeing-this?type=…), so the menu offers the same controls as a post:
     · Hide — stored on the account (HIDE, scope POST), with Undo;
     · Not interested · Show fewer — they teach the ranking; Undo reverses what they taught;
     · Why am I seeing this? — the shared explanation dialog;
     · Copy link · Report.
   ========================================================= */
import { showToast } from '../ui.jsx'
import { openReport } from '../ReportDialog.jsx'
import { api, errorText } from '../../api/index.js'
import { openWhySeeing, showFeedUndo } from './feedDialogBus.js'
import { CardMenu, CardMenuItem, CardMenuSeparator } from './CardMenu.jsx'

export function LightCardMenu({ kind, id, path, onHide, owner = false }) {
  const label = kind === 'RESEARCH' ? 'publication' : 'question'
  const surface = kind === 'RESEARCH' ? 'RESEARCH' : 'QUESTIONS'
  /* Server-backed feedback with Undo. `hideCard` removes the card now (HIDE / NOT_INTERESTED). */
  const teach = async (fbKind, message, { hideCard = false, reason } = {}) => {
    try {
      const res = await api.feed.feedback({ postId: id, kind: fbKind, scope: 'POST', reason, surface, contentType: kind })
      if (hideCard) onHide?.()
      showFeedUndo(message, async () => {
        if (res?.feedbackId) await api.feed.undoFeedback(res.feedbackId)
      })
    } catch (e) { showToast(errorText(e), 'err') }
  }

  return (
    /* the card itself is one big link: nothing in the menu may reach its click handler */
    <span className="inline-flex flex-none" onClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}>
      <CardMenu label={`${kind === 'RESEARCH' ? 'Publication' : 'Question'} options`}>
        {!owner && (
          <>
            <CardMenuItem icon="eyeoff" onSelect={() => teach('HIDE', `Hidden — you won't see this ${label} again`, { hideCard: true })}>Hide</CardMenuItem>
            <CardMenuItem icon="close" onSelect={() => teach('NOT_INTERESTED', "Got it — you'll see less like this", { hideCard: true, reason: 'OTHER' })}>Not interested</CardMenuItem>
            <CardMenuItem icon="minus" onSelect={() => teach('SHOW_FEWER', `We'll show fewer ${label}s like this`)}>Show fewer like this</CardMenuItem>
            <CardMenuItem icon="info" onSelect={() => openWhySeeing({ postId: id, contentType: kind, onFeedback: (k) => { if (k !== 'SHOW_FEWER') onHide?.() } })}>Why am I seeing this?</CardMenuItem>
            <CardMenuSeparator/>
          </>
        )}
        {owner && onHide && (
          <CardMenuItem icon="eyeoff" title="Removes it from this feed until you reload" onSelect={() => onHide()}>Hide from this feed</CardMenuItem>
        )}
        <CardMenuItem icon="link" onSelect={() => {
          navigator.clipboard?.writeText(`${window.location.origin}${path}`).catch(() => {})
          showToast('Link copied')
        }}>Copy link</CardMenuItem>
        {!owner && (
          <CardMenuItem icon="flag" onSelect={() => openReport({ targetType: kind, targetId: id, targetLabel: `this ${label}` })}>Report {label}</CardMenuItem>
        )}
      </CardMenu>
    </span>
  )
}

export default LightCardMenu
