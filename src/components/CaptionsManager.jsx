/* =========================================================
   CaptionsManager — the owner's caption tracks for one video (backend docs/media/VIDEO_COMPRESSION.md "Captions").

   Upload a .vtt per language (Sorani, Kurmanji, Arabic, English), replace or remove it. The server validates the file
   (CAPTION_EMPTY | CAPTION_NOT_WEBVTT | CAPTION_NO_CUES | CAPTION_UNSAFE | CAPTION_TOO_LARGE …) and keeps it private
   with the video's own visibility. No speech recognition exists — captions are written by people.
   ========================================================= */
import React from 'react'
import { Icon, showToast } from './ui.jsx'
import { api } from '../api/index.js'

const CAPTION_LANGS = [
  ['ckb', 'کوردی (سۆرانی)'],
  ['kmr', 'Kurdî (Kurmancî)'],
  ['ar', 'العربية'],
  ['en', 'English'],
]

const ERRORS = {
  CAPTION_EMPTY: 'That file is empty.',
  CAPTION_NOT_WEBVTT: 'That is not a WebVTT (.vtt) file.',
  CAPTION_NO_CUES: 'The file has no captions in it.',
  CAPTION_UNSAFE: 'Captions can only contain text and simple formatting — no links or code.',
  CAPTION_TOO_LARGE: 'That caption file is too large.',
  CAPTION_LANGUAGE_UNSUPPORTED: 'That language is not supported for captions.',
  CAPTION_NOT_OWNER: 'Only the person who posted the video can change its captions.',
}
const errText = (e) => ERRORS[e?.code] || e?.message || "Couldn't save the captions."

export function CaptionsManager({ videoId }) {
  const [rows, setRows] = React.useState(null)
  const [lang, setLang] = React.useState('ckb')
  const [busy, setBusy] = React.useState(false)
  const fileRef = React.useRef(null)

  const load = React.useCallback(async () => {
    /* 404: a legacy video the new pipeline never enrolled (captions hang off media_videos rows). */
    try { setRows(await api.media.captions(videoId)) } catch (e) { setRows(e?.status === 404 ? 'unsupported' : []) }
  }, [videoId])
  React.useEffect(() => { load() }, [load])

  const onFile = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (!/\.vtt$/i.test(file.name) && file.type !== 'text/vtt') { showToast('Choose a .vtt caption file.', 'err'); return }
    setBusy(true)
    try {
      const label = CAPTION_LANGS.find(([k]) => k === lang)?.[1]
      await api.media.uploadCaption(videoId, lang, file, label)
      showToast('Captions saved')
      await load()
    } catch (err) { showToast(errText(err), 'err') }
    finally { setBusy(false) }
  }
  const remove = async (l) => {
    setBusy(true)
    try { await api.media.deleteCaption(videoId, l); await load() }
    catch (err) { showToast(errText(err), 'err') }
    finally { setBusy(false) }
  }

  if (rows === 'unsupported') return null
  return (
    <section className="card card-pad cap-mgr" aria-label="Video captions">
      <h3 className="title"><Icon name="doc" className="sm"/>Captions</h3>
      <p className="cap-sub">Add captions so more people can follow your video. Upload a WebVTT (.vtt) file per language.</p>
      {rows == null ? <p className="cap-sub">Loading…</p> : rows.length ? (
        <ul className="cap-list">
          {rows.map(r => (
            <li key={r.language}>
              <span dir="auto">{r.label}</span>
              <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => remove(r.language)}>Remove</button>
            </li>
          ))}
        </ul>
      ) : <p className="cap-sub">No captions yet.</p>}
      <div className="cap-add">
        <select className="ci-select" aria-label="Caption language" value={lang} onChange={(e) => setLang(e.target.value)} disabled={busy}>
          {CAPTION_LANGS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => fileRef.current?.click()}>
          {busy ? 'Saving…' : 'Upload .vtt'}
        </button>
        <input ref={fileRef} type="file" accept=".vtt,text/vtt" hidden onChange={onFile}/>
      </div>
    </section>
  )
}

export default CaptionsManager
