import { Icon } from './ui.jsx'
import { readInPage } from './DocumentReader.jsx'
import { fmtBytes, familyOf, badgeOf, iconFor } from '../lib/fileMeta.js'

/**
 * THE shared generic-attachment renderer — one look for a non-visual file
 * everywhere it appears (chat bubble, post card, composer trays, Q&A/research
 * attachments): type icon + extension badge, filename, size.
 *
 * Three modes, by props:
 *  - `href`            → link chip. PDFs open in a tab (the media proxy serves
 *                        the right Content-Type so the browser previews them);
 *                        everything else downloads.
 *  - `progress` (0..1) → uploading chip: live bar + optional Cancel.
 *  - neither           → staged-preview chip with optional Remove.
 */
export default function FileChip({
  name, size, mime, href,
  progress = null, onCancel, onRemove,
  className = '',
}) {
  const family = familyOf(name, mime)
  const badge = badgeOf(name, mime)
  const pct = progress == null ? null : Math.max(0, Math.min(100, Math.round(progress * 100)))

  const body = (
    <>
      <span className={`fchip-ico fam-${family}`} aria-hidden="true">
        <Icon name={iconFor(family)} />
        <span className="fchip-badge">{badge}</span>
      </span>
      <span className="fchip-body">
        <span className="fchip-name" title={name || ''}>{name || 'Attachment'}</span>
        <span className="fchip-meta">
          {fmtBytes(size)}
          {pct != null && <span className="fchip-pct"> · {pct}%</span>}
        </span>
        {pct != null && (
          <span className="fchip-prog" role="progressbar"
                aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
            <span className="fchip-prog-fill" style={{ width: `${pct}%` }} />
          </span>
        )}
      </span>
    </>
  )

  if (href && progress == null) {
    return (
      <a
        className={`fchip ${className}`}
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        /* PDFs read in the page (DocumentReader); the rest save to disk. */
        download={family === 'pdf' ? undefined : (name || true)}
        onClick={(e) => { e.stopPropagation(); readInPage(e, { url: href, name, mime, size }) }}
      >
        {body}
        <Icon name="download" className="sm" />
      </a>
    )
  }

  return (
    <div className={`fchip ${className}`}>
      {body}
      {onCancel && (
        <button type="button" className="fchip-x" onClick={onCancel} aria-label="Cancel upload">
          <Icon name="trash" className="sm" />
        </button>
      )}
      {!onCancel && onRemove && (
        <button type="button" className="fchip-x" onClick={onRemove} aria-label="Remove attachment">
          <Icon name="trash" className="sm" />
        </button>
      )}
    </div>
  )
}
