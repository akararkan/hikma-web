/* The server's view of one group for ME: the settings document + `myPermissions` (GET …/group/settings). Re-read when
   the conversation, my role or the membership changes (stream events), so a freshly promoted admin sees their controls
   without a reload. For a DM it resolves immediately to "everything allowed" — there are no group rules to apply. */
import React from 'react'
import { api } from '../../api/index.js'
import { useChat } from '../../context/ChatContext.jsx'
import { permsOf } from '../../lib/chatGroups.js'

const OPEN = permsOf({ myRole: 'MEMBER', myPermissions: Object.fromEntries(
  ['sendMessages', 'sendMedia', 'sendLinks', 'createPolls'].map(k => [k, true])) })

export function useGroupSettings(convoId, isGroup) {
  const { subscribe } = useChat()
  const [state, setState] = React.useState({ loading: false, settings: null, perms: OPEN, raw: null, error: null })
  const alive = React.useRef(true)
  React.useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])

  const refresh = React.useCallback(async () => {
    if (!isGroup || !convoId) return
    try {
      const r = await api.chatGroups.settings(convoId)
      if (alive.current) setState({ loading: false, settings: r.settings, perms: r.perms, raw: r.raw, error: null })
    } catch (e) {
      // The v2 layer may be switched off (legacy rules): keep the permissive defaults, the server still enforces.
      if (alive.current) setState(s => ({ ...s, loading: false, error: e }))
    }
  }, [convoId, isGroup])

  React.useEffect(() => { setState({ loading: !!isGroup, settings: null, perms: OPEN, raw: null, error: null }); refresh() }, [refresh, isGroup])

  React.useEffect(() => subscribe?.((evt) => {
    if (evt?.conversationId !== convoId) return
    if (['conversation.updated', 'member.changed', 'member.added', 'member.removed', 'pin.changed'].includes(evt.type)) refresh()
  }), [subscribe, convoId, refresh])

  const update = React.useCallback(async (patch) => {
    const r = await api.chatGroups.updateSettings(convoId, patch)
    if (alive.current) setState({ loading: false, settings: r.settings, perms: r.perms, raw: r.raw, error: null })
    return r
  }, [convoId])

  return { ...state, refresh, update }
}

export default useGroupSettings
