/* =========================================================
   Your activity: Select mode (docs/activity-manage BRIEF 4.3, E4, E5). A reducer, so node --test drives it.

   state = { on, keys, capped }
     on      Select mode is open (rows show a checkbox)
     keys    the picked row keys, in the order picked
     capped  the last try went over the limit: the screen says "You can select up to 100 at a time"

   Rules: at most MAX_SELECT keys (the server takes 100 per request); Select all takes the rows on this screen only and stops at
   the limit; a tab change closes the mode and drops the picks (E4); rows that arrive later are never picked for the person
   (E5): what is sent is exactly `pickedRows(state, rows)`: the picked keys that are still in the list.
   ========================================================= */
export const MAX_SELECT = 100

export const initialSelection = () => ({ on: false, keys: [], capped: false })

/** actions: enter | exit | tab | toggle {key} | all {keys} | none | reconcile {keys} | uncap */
export function selectionReducer(state, action) {
  switch (action.type) {
    case 'enter': return { on: true, keys: [], capped: false }
    case 'exit': case 'tab': return initialSelection()
    case 'uncap': return state.capped ? { ...state, capped: false } : state
    case 'toggle': {
      if (!state.on) return state
      if (state.keys.includes(action.key)) return { ...state, keys: state.keys.filter(k => k !== action.key), capped: false }
      if (state.keys.length >= MAX_SELECT) return { ...state, capped: true }
      return { ...state, keys: [...state.keys, action.key], capped: false }
    }
    case 'all': {
      if (!state.on) return state
      const have = new Set(state.keys)
      const keys = state.keys.slice()
      let capped = false
      for (const k of action.keys) {
        if (have.has(k)) continue
        if (keys.length >= MAX_SELECT) { capped = true; break }
        keys.push(k); have.add(k)
      }
      return { ...state, keys, capped }
    }
    case 'none': return state.keys.length || state.capped ? { ...state, keys: [], capped: false } : state
    case 'reconcile': {
      const live = new Set(action.keys)
      const keys = state.keys.filter(k => live.has(k))
      return keys.length === state.keys.length ? state : { ...state, keys }
    }
    default: return state
  }
}

/** Is every row on screen picked? (With more than MAX_SELECT rows on screen this is never true: Select all stops at the limit.) */
export const allPicked = (state, rowKeys) => rowKeys.length > 0 && rowKeys.every(k => state.keys.includes(k))

/** The rows to act on: picked AND still in the list, in list order. Nothing the person did not pick is ever included. */
export function pickedRows(state, rows) {
  const picked = new Set(state.keys)
  return rows.filter(r => picked.has(r.key))
}
