/* =========================================================
   Save to a collection (spec §5.6 P2, REELS_VIEWER.md v2 extras §B). Opened by right-click / long-press on Save or
   from More. Lists the reader's collections (GET /me/collections; when that is not deployed, the names this browser
   has used before), marks the one the reel is in, creates a new one inline, and saves or moves the reel with
   PUT /reels/{id}/save { collection }. "Remove from saved" unsaves.
   ========================================================= */
import React from 'react'
import { Icon, showToast } from '../ui.jsx'
import { api } from '../../api/index.js'
import { reelText, reelErrorText } from '../../lib/reelFormat.js'
import { cleanCollectionName, COLLECTION_NAME_MAX } from '../../lib/reelExtras.js'
import { loadCollections, rememberCollectionName } from '../../lib/reelCollections.js'
import { ReelSheet } from './ReelSheets.jsx'

export function ReelCollectionSheet({ reel, lang, onClose, onSaved, onUnsave }) {
  const T = (k, v) => reelText(k, lang, v)
  const [rows, setRows] = React.useState(null)
  const [server, setServer] = React.useState(false)
  const [draft, setDraft] = React.useState('')
  const [creating, setCreating] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const current = reel.saved ? (reel.savedCollection ?? null) : undefined

  React.useEffect(() => {
    let alive = true
    loadCollections().then(r => { if (alive) { setRows(r.rows); setServer(r.server) } })
    return () => { alive = false }
  }, [])

  const saveInto = async (name) => {
    if (busy) return
    setBusy(true)
    try {
      // Already saved in a named collection and "All saved" picked: move it back (FINAL §B `_all`); a PUT /save with
      // no collection would leave it where it is. Saving into / moving to a named collection never unsaves it.
      if (!name && reel.saved && reel.savedCollection) {
        await api.savedCollections.moveItem('_all', reel.id)
        onSaved?.(null, null)
        showToast(T('movedTo', { name: T('allSaved') }))
        onClose()
        return
      }
      const r = await api.reelsViewer.setSave(reel.id, true, undefined, name || undefined)
      rememberCollectionName(name)
      onSaved?.(name || null, typeof r?.saves === 'number' ? r.saves : null)
      showToast(name ? T(reel.saved ? 'movedTo' : 'savedTo', { name }) : 'Saved')
      onClose()
    } catch (e) { showToast(reelErrorText(e, lang, reelText('saveFailed', lang)), 'err') }
    finally { setBusy(false) }
  }

  const create = async (e) => {
    e?.preventDefault?.()
    const name = cleanCollectionName(draft)
    if (!name) { showToast(T('err_COLLECTION_NAME_INVALID'), 'err'); return }
    if (server) {
      try { await api.savedCollections.create(name) }
      catch (err) { if (err?.code !== 'COLLECTION_EXISTS') { showToast(reelErrorText(err, lang, 'Could not create the collection'), 'err'); return } }
    }
    setDraft(''); setCreating(false)
    saveInto(name)
  }

  return (
    <ReelSheet title={T('saveToCollection')} onClose={onClose}>
      {rows == null ? <p className="rvs-note">…</p> : (
        <ul className="rvcol" role="listbox" aria-label={T('collections')}>
          {rows.map(r => {
            const on = current !== undefined && (current ?? null) === (r.name ?? null)
            const label = r.name == null ? T('allSaved') : r.name
            return (
              <li key={r.name == null ? '#all' : r.name}>
                <button type="button" role="option" aria-selected={on} className={'rvcol-row' + (on ? ' on' : '')} disabled={busy}
                  onClick={() => (on ? onClose() : saveInto(r.name))}>
                  <span className="rvcol-cover" aria-hidden="true" style={r.coverUrl ? { backgroundImage: `url(${r.coverUrl})` } : undefined}>
                    {!r.coverUrl && <Icon name="bookmark" className="sm"/>}
                  </span>
                  <span className="rvcol-nm"><bdi dir="auto">{label}</bdi>
                    {typeof r.count === 'number' && <small>{reelText('itemsCount', lang, { n: r.count }, r.count)}</small>}
                  </span>
                  {on && <Icon name="check" className="sm"/>}
                </button>
              </li>
            )
          })}
        </ul>
      )}
      {creating ? (
        <form className="rvcol-new" onSubmit={create}>
          <label className="sr-only" htmlFor="rvcol-name">{T('collectionName')}</label>
          <input id="rvcol-name" className="input" autoFocus value={draft} maxLength={COLLECTION_NAME_MAX * 2} dir="auto"
            placeholder={T('collectionName')} onChange={e => setDraft(e.target.value)}
            onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setCreating(false) } }}/>
          <button type="submit" className="btn btn-primary" disabled={!cleanCollectionName(draft) || busy}>{T('create')}</button>
        </form>
      ) : (
        <button type="button" className="rvs-item" onClick={() => setCreating(true)}><Icon name="plus" className="sm"/><span className="rvs-l">{T('newCollection')}</span></button>
      )}
      {reel.saved && (
        <button type="button" className="rvs-item danger" disabled={busy} onClick={() => { onClose(); onUnsave?.() }}>
          <Icon name="trash" className="sm"/><span className="rvs-l">{T('removeFromSaved')}</span>
        </button>
      )}
    </ReelSheet>
  )
}
