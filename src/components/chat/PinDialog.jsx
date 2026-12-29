/* Pin a message in a group: choose how long it stays (until unpinned · 24 hours · 7 days · 30 days). The server allows at
   most three pins and answers 400 PIN_LIMIT beyond that. */
import React from 'react'
import { Icon } from '../ui.jsx'
import { PIN_EXPIRY_PRESETS } from '../../lib/chatGroups.js'

export function PinDialog({ onClose, onPick }) {
  const [hours, setHours] = React.useState(0)
  React.useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose?.() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="ch-modal-overlay" role="dialog" aria-modal="true" aria-label="Pin message" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.() }}>
      <div className="ch-modal fm-modal">
        <div className="ch-modal-head"><h3><Icon name="pin" className="sm"/>Pin this message</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="close" className="sm"/></button></div>
        <div className="ch-modal-body fm-modal-body fm-form">
          <div className="ls-durs" role="radiogroup" aria-label="How long">
            {PIN_EXPIRY_PRESETS.map(p => (
              <button key={p.hours} type="button" role="radio" aria-checked={hours === p.hours} className={'ls-dur' + (hours === p.hours ? ' on' : '')} onClick={() => setHours(p.hours)}>{p.label}</button>
            ))}
          </div>
          <p className="ci-note">Up to 3 messages can be pinned at once.</p>
          <div className="fm-actions"><button className="btn" onClick={onClose}>Cancel</button>
            <button className="btn btn-primary" onClick={() => onPick(hours)}>Pin</button></div>
        </div>
      </div>
    </div>
  )
}

export default PinDialog
