/* =========================================================
   Post extras — the typed message payloads
   ---------------------------------------------------------
   Four message types carry a structured payload instead of (or
   alongside) text — POLL, LOCATION, CONTACT and VIDEO_NOTE.
   All of that is here so MessageBubble stays a bubble.
   ========================================================= */
import React from 'react'
import { Icon, showToast } from '../ui.jsx'
import { api } from '../../api/index.js'
import { chatError } from './chatErrors.js'

/** 1 234 → "1.2k". Counts only; never used on an id. */
function nfmt(n) {
  const v = Number(n) || 0
  if (v < 1000) return String(v)
  if (v < 1000000) return `${(v / 1000).toFixed(v < 10000 ? 1 : 0).replace('.0', '')}k`
  return `${(v / 1000000).toFixed(1).replace('.0', '')}M`
}

/* ---------------------------------------------------------
   POLL — including quiz mode.
   --------------------------------------------------------- */
/** A coarse clock for countdowns: re-renders every `ms` while mounted, never reads Date.now() during render. */
function useNow(ms = 30_000) {
  const [now, setNow] = React.useState(() => Date.now())
  React.useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(t)
  }, [ms])
  return now
}

/** "Closes in 3 h" / "Closes in 12 min" / "Closed". */
function closesText(closesAt, now) {
  const left = Date.parse(closesAt) - now
  if (!(left > 0)) return 'Closed'
  const min = Math.ceil(left / 60_000)
  if (min < 60) return `Closes in ${min} min`
  const h = Math.round(min / 60)
  return h < 48 ? `Closes in ${h} h` : `Closes in ${Math.round(h / 24)} days`
}

export function PollCard({ msg, poll, canClose, onPoll }) {
  const [busy, setBusy] = React.useState(false)
  const [voters, setVoters] = React.useState(null)       // { '0': [{fullName,…}], … } for a named poll
  const now = useNow()
  if (!poll) return null

  const multi = poll.allowsMultipleAnswers
  /* A poll with a deadline is closed for voting once it passes — the server pushes nothing at that moment, so the
     client compares clocks itself. */
  const expired = !!poll.closesAt && Date.parse(poll.closesAt) <= now
  const closed = poll.closed || expired
  const locked = closed || (poll.quiz && poll.voted)

  const showVoters = async () => {
    if (voters) { setVoters(null); return }
    try { setVoters(await api.chatGroups.pollVoters(msg.id)) }
    catch (e) { showToast(chatError(e, 'Could not load the voters')) }
  }

  /* Quiz answers are FINAL — the API refuses a change or a retract — so the
     options stop being buttons the moment one is picked, rather than staying
     clickable and 400ing. An ordinary poll can always be changed. */
  const vote = async (index) => {
    if (locked || busy) return
    setBusy(true)
    try {
      const next = multi
        ? await api.chat.messages.vote(msg.id, toggleIndex(poll.myVotes, index))
        : await api.chat.messages.vote(msg.id, [index])
      onPoll?.(msg.id, next)
    } catch (e) {
      showToast(chatError(e, 'Could not record your vote'))
    } finally { setBusy(false) }
  }

  const retract = async () => {
    if (busy) return
    setBusy(true)
    try { onPoll?.(msg.id, await api.chat.messages.retractVote(msg.id)) }
    catch (e) { showToast(chatError(e, 'Could not retract your vote')) }
    finally { setBusy(false) }
  }

  const close = async () => {
    if (busy) return
    setBusy(true)
    try { onPoll?.(msg.id, await api.chat.messages.closePoll(msg.id)); showToast('Poll closed') }
    catch (e) { showToast(chatError(e, 'Could not close the poll')) }
    finally { setBusy(false) }
  }

  return (
    <div className={'ch-poll' + (poll.quiz ? ' quiz' : '') + (closed ? ' closed' : '')}>
      <div className="ch-poll-head">
        <span className="ch-poll-kind">
          <Icon name={poll.quiz ? 'award' : 'qna'} className="xs"/>
          {poll.quiz ? 'Quiz' : poll.anonymous ? 'Anonymous poll' : 'Poll'}
          {multi && ' · pick several'}
        </span>
        {closed && <span className="ch-poll-closed">Closed</span>}
      </div>

      <div className="ch-poll-q" dir="auto">{poll.question}</div>

      <div className="ch-poll-opts" role={poll.quiz ? 'radiogroup' : 'group'} aria-label={poll.question}>
        {poll.options.map(o => {
          /* Correctness is only knowable once the server has revealed it —
             before that `correctOptionIndex` is withheld, so no option may be
             marked either way or the quiz answers itself. */
          const right = poll.quiz && poll.revealed && poll.correctOptionIndex === o.index
          const wrong = poll.quiz && poll.revealed && o.mine && !right
          return (
            <button
              key={o.index}
              type="button"
              className={'ch-poll-opt' + (o.mine ? ' mine' : '') + (right ? ' right' : '') + (wrong ? ' wrong' : '')}
              style={{ '--pct': `${poll.revealed || closed ? o.pct : 0}%` }}
              disabled={locked || busy}
              aria-pressed={o.mine}
              onClick={() => vote(o.index)}
            >
              <span className="ch-poll-fill" aria-hidden="true"/>
              <span className="ch-poll-mark" aria-hidden="true">
                {right ? <Icon name="check" className="xs"/>
                  : wrong ? <Icon name="close" className="xs"/>
                  : o.mine ? <Icon name="check" className="xs"/> : null}
              </span>
              <span className="ch-poll-text" dir="auto">{o.text}</span>
              {/* The split stays hidden until the viewer has answered — seeing
                  it first is what biases a poll. A closed poll shows it to
                  everyone, voted or not. */}
              {(poll.voted || closed) && <span className="ch-poll-pct">{o.pct}%</span>}
            </button>
          )
        })}
      </div>

      {poll.quiz && poll.revealed && poll.explanation && (
        <p className="ch-poll-why" dir="auto">{poll.explanation}</p>
      )}

      <div className="ch-poll-foot">
        <span>{nfmt(poll.totalVoters)} {poll.totalVoters === 1 ? 'vote' : 'votes'}
          {poll.closesAt && !poll.closed && <> · {closesText(poll.closesAt, now)}</>}
        </span>
        {!poll.anonymous && poll.totalVoters > 0 && (
          <button className="ch-poll-act" onClick={showVoters} aria-expanded={!!voters}>{voters ? 'Hide voters' : 'Who voted'}</button>
        )}
        {!closed && poll.voted && !poll.quiz && (
          <button className="ch-poll-act" disabled={busy} onClick={retract}>Retract</button>
        )}
        {!closed && canClose && (
          <button className="ch-poll-act" disabled={busy} onClick={close}>Close poll</button>
        )}
      </div>
      {voters && (
        <div className="ch-poll-voters">
          {poll.options.map(o => (
            <div key={o.index} className="ch-poll-voter-row">
              <b dir="auto"><bdi>{o.text}</bdi></b>
              <span dir="auto">{(voters[String(o.index)] || []).map(v => v.fullName || v.username).join(', ') || '—'}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/** Multi-answer toggle: add the index, or drop it if it was already picked. */
function toggleIndex(mine = [], index) {
  const set = new Set(mine)
  if (set.has(index)) set.delete(index); else set.add(index)
  // The API needs at least one index — un-picking the last one is a retract,
  // and sending an empty array would 400. Keep it selected instead.
  return set.size ? [...set] : [index]
}

/* ---------------------------------------------------------
   LOCATION — a static map is out of scope (no tile key), so the
   card is honest about being a link rather than faking a map
   image that would never load.
   --------------------------------------------------------- */
export function LocationCard({ location }) {
  if (!location) return null
  const { latitude, longitude, name, address, live } = location
  const href = `https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=16/${latitude}/${longitude}`
  return (
    <a className={'ch-loc' + (live ? ' live' : '')} href={href} target="_blank" rel="noopener noreferrer">
      <span className="ch-loc-pin" aria-hidden="true"><Icon name="pin"/></span>
      <span className="ch-loc-body">
        <span className="ch-loc-name" dir="auto">{name || 'Shared location'}</span>
        {address && <span className="ch-loc-addr" dir="auto">{address}</span>}
        <span className="ch-loc-co">
          {Number(latitude).toFixed(4)}, {Number(longitude).toFixed(4)}
        </span>
      </span>
      {live && <span className="ch-loc-live">Live</span>}
      <Icon name="external" className="xs ch-loc-out"/>
    </a>
  )
}

/* ---------------------------------------------------------
   CONTACT — `userId` is set when the contact is someone on the
   platform, which is the only case where "View profile" leads
   anywhere, so it is the only case that offers it.
   --------------------------------------------------------- */
export function ContactCard({ contact, onOpenProfile }) {
  if (!contact) return null
  return (
    <div className="ch-contact">
      <span className="ch-contact-av" aria-hidden="true"><Icon name="user"/></span>
      <span className="ch-contact-body">
        <span className="ch-contact-name" dir="auto">{contact.fullName}</span>
        {contact.phone && <a className="ch-contact-tel" href={`tel:${contact.phone}`}>{contact.phone}</a>}
      </span>
      {contact.userId && (
        <button className="ch-contact-act" onClick={() => onOpenProfile?.(contact.userId)}>
          Profile
        </button>
      )}
    </div>
  )
}

/* ---------------------------------------------------------
   VIDEO_NOTE — a circular video. Same media row as everything
   else on the wire (`kind: "VIDEO_NOTE"`); the difference is
   entirely presentational, so it gets its own small player
   rather than a flag threaded through the album grid.
   --------------------------------------------------------- */
export function VideoNote({ media }) {
  const ref = React.useRef(null)
  const [playing, setPlaying] = React.useState(false)

  const toggle = () => {
    const el = ref.current
    if (!el) return
    if (el.paused) { el.play().catch(() => {}); setPlaying(true) }
    else { el.pause(); setPlaying(false) }
  }

  return (
    <button type="button" className={'ch-vnote' + (playing ? ' playing' : '')} onClick={toggle}
      aria-label={playing ? 'Pause the video note' : 'Play the video note'}>
      <video ref={ref} src={media.url} poster={media.thumbnailUrl || undefined}
        playsInline preload="metadata" onEnded={() => setPlaying(false)}/>
      {!playing && <span className="ch-vnote-play" aria-hidden="true"><Icon name="play"/></span>}
    </button>
  )
}
