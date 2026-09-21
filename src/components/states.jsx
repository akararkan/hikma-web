/* =========================================================
   Tiny shared state components — loader, empty, error.
   Warm Archive: quiet warm-paper empty states, navy medallion
   icon, gentle loader bar. Visuals live in
   styles/warm/core.css (.t-loader / .t-empty / .t-error).
   ========================================================= */
import { Icon } from './ui.jsx'

export function Loader({ label = 'Loading…' }) {
  return (
    /* role=status: the label is real text, but without the role a screen
       reader is never told the region is busy. */
    <div className="card card-pad t-loader" role="status">
      {label}
      <span className="t-loader-bar" aria-hidden="true"/>
    </div>
  )
}

/** Full-viewport branded hold. Normally invisible — the index.html boot splash
 *  sits above it — it only shows if the splash's failsafe fired while auth
 *  state is still resolving, so it mirrors the splash instead of the old raw
 *  "Loading…" text. Token-driven, so dark mode is automatic. */
export function BootScreen() {
  return (
    <div className="boot-screen">
      <img className="bt-logo" src="/ika-logo.png" alt="" aria-hidden="true"
        onError={(e) => { e.currentTarget.style.display = 'none' }}/>
      <span className="sr-only">Loading…</span>
    </div>
  )
}

export function EmptyState({ icon = 'feed', title = 'Nothing here yet', sub, action }) {
  return (
    <div className="card t-empty">
      <div className="t-empty-ic">
        <Icon name={icon} className="lg"/>
      </div>
      <div className="t-empty-title">{title}</div>
      {sub && <p className="t-empty-sub">{sub}</p>}
      {/* An empty state that only DESCRIBES the way out ("use the pencil
          above") makes the reader hunt for a 32px icon button. Offering the
          action here is the designed version: icon, message, and the door. */}
      {action && (
        <button type="button" className="btn btn-primary t-empty-act" onClick={action.onClick}>
          {action.icon && <Icon name={action.icon} className="xs"/>}
          {action.label}
        </button>
      )}
    </div>
  )
}

export function ErrorState({ message = 'Something went wrong', onRetry, actionLabel = 'Try again', traceId }) {
  return (
    <div className="card t-error">
      <p>{message}</p>
      {/* Every error envelope carries a traceId and the server logged a
          matching line before answering — quoting it turns "it broke" into a
          greppable incident (error guide §1.1 rule 3). */}
      {traceId && <p className="muted text-xs" style={{ marginTop: 6 }}>Ref: <code>{traceId}</code></p>}
      {/* `actionLabel` exists because callers reuse onRetry for actions that
          are NOT retries (walking back to a listing) — a button that says
          "Try again" and navigates away is a small betrayal. */}
      {onRetry && <button className="btn btn-secondary btn-sm mt-12" onClick={onRetry}><Icon name="settings" className="xs"/>{actionLabel}</button>}
    </div>
  )
}

/** Inline caveat on a SUCCESSFUL response (error guide §3): some 200 bodies
 *  carry `note` / `warning` fields that are part of the API contract — a
 *  capped listing, a series that starts at collector deployment, a degraded
 *  source. Render them next to the data they qualify; silently dropping one
 *  turns an honest partial answer into a lie. `warning` outranks `note`. */
export function ResponseCaveat({ note, warning }) {
  if (!warning && !note) return null
  return (
    <>
      {warning && (
        <p className="rc-warn" role="alert">
          <Icon name="alert" className="xs"/><span>{warning}</span>
        </p>
      )}
      {note && (
        <p className="rc-note">
          <Icon name="info" className="xs"/><span>{note}</span>
        </p>
      )}
    </>
  )
}

/** Toast host — driven by showToast() in ui.jsx. Mount once in the layout.
 *  All three glyphs are rendered and CSS reveals the one matching the tone
 *  class, so a failure never ships with a checkmark. The node is only
 *  opacity-0 (never display:none), so it stays in the accessibility tree and
 *  the text swap is what fires the live-region announcement. */
export function ToastHost() {
  return (
    <div id="toast" className="toast" role="status" aria-live="polite" aria-atomic="true">
      <span className="tic ok" aria-hidden="true"><Icon name="check" className="sm"/></span>
      <span className="tic warn" aria-hidden="true"><Icon name="alert" className="sm"/></span>
      <span className="tic err" aria-hidden="true"><Icon name="close" className="sm"/></span>
      <span className="tmsg"/>
    </div>
  )
}
