/* =========================================================
   layoutMessages — the chat grouping function (spec §16.1).
   Pure and shared in LOGIC with the mobile app
   (nibras-mobile/src/features/chat/layoutMessages.ts): same inputs, same rows.
   Time zones are handled by the injected `dayKey`.

   Two messages are one visual group when ALL hold: same sender · both user
   messages (not system events) · same local calendar day · gap <= groupGapMs.
   Input must be sorted oldest first. Output has one row per message.
   ========================================================= */

/** @typedef {'user'|'system'} MessageKind */
/** @typedef {'single'|'first'|'middle'|'last'} Position */

export const GROUP_GAP_MS = 5 * 60 * 1000

function continues(prev, cur, o) {
  return (
    prev !== undefined &&
    prev.kind === 'user' &&
    cur.kind === 'user' &&
    prev.senderId === cur.senderId &&
    o.dayKey(prev.createdAt) === o.dayKey(cur.createdAt) &&
    cur.createdAt - prev.createdAt <= o.groupGapMs
  )
}

/**
 * @param {ReadonlyArray<{id:string,senderId:string,createdAt:number,kind:MessageKind}>} messages oldest first
 * @param {{meId:string,isGroup:boolean,groupGapMs:number,dayKey:(ms:number)=>string}} o
 */
export function layoutMessages(messages, o) {
  return messages.map((cur, i) => {
    const prev = messages[i - 1]
    const next = messages[i + 1]
    const joinsPrev = continues(prev, cur, o)
    const joinsNext = next !== undefined && continues(cur, next, o)

    /** @type {Position} */
    let position = 'single'
    if (joinsPrev && joinsNext) position = 'middle'
    else if (joinsPrev) position = 'last'
    else if (joinsNext) position = 'first'

    const received = cur.kind === 'user' && cur.senderId !== o.meId
    const isGroupStart = position === 'first' || position === 'single'
    const isGroupEnd = position === 'last' || position === 'single'

    return {
      message: cur,
      position,
      showDateSeparator: prev === undefined || o.dayKey(prev.createdAt) !== o.dayKey(cur.createdAt),
      showSenderName: o.isGroup && received && isGroupStart,
      showAvatar: o.isGroup && received && isGroupEnd,
      showTime: cur.kind === 'user' && isGroupEnd,
    }
  })
}

/** Local calendar day of a timestamp, e.g. "2026-12-22" — the default `dayKey`. */
export function localDayKey(epochMs) {
  const d = new Date(epochMs)
  if (Number.isNaN(d.getTime())) return ''
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}
