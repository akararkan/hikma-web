/* The owner's two guest switches (docs/guest/BRIEF.md 5.2), as pure functions so the rules can be tested without a screen.

   Wire (GET / PUT /api/v1/settings/discovery): `guestVisible` and `searchIndexable` next to the older flags. PUT is a partial update:
   send only the key that changed. The server reports `searchIndexable` as false while `guestVisible` is false (derived, never stored).
   A private account is never shown to people who aren't signed in, so both switches are shown off and disabled for it.

   Nothing here logs, and nothing here keeps anything: it takes the server's answer and says what the card shows. */

export const GUEST_KEYS = ['guestVisible', 'searchIndexable']

/** What the two rows show. `privateAccount` is true / false, or undefined while it is still unknown (shown as not private). */
export function ownerSwitchView({ data, privateAccount }) {
  const priv = privateAccount === true
  const guestOn = !priv && data?.guestVisible !== false
  const searchOn = guestOn && data?.searchIndexable !== false
  return {
    guestOn,
    searchOn,
    guestDisabled: priv,
    searchDisabled: priv || !guestOn,
    /** Which sentence goes under the rows: the private line, the "turn on the first switch" line, or nothing. */
    note: priv ? 'private' : (!guestOn ? 'needsGuest' : ''),
  }
}

/** The partial body of one switch. Only the changed key is sent. */
export function switchPatch(key, value) {
  if (!GUEST_KEYS.includes(key)) throw new Error(`unknown guest switch: ${key}`)
  return { [key]: !!value }
}

/** The optimistic state after a tap, before the server answers. Turning the first switch off shows the second one off too, as the server will. */
export function applyOptimistic(data, patch) {
  const next = { ...(data || {}), ...patch }
  if (next.guestVisible === false) next.searchIndexable = false
  return next
}

/** True when the tap should do nothing (the row is disabled for this account). */
export function tapIgnored(key, view) {
  return key === 'guestVisible' ? view.guestDisabled : view.searchDisabled
}
