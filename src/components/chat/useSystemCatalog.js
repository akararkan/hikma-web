/* The group system-message catalog for the reader's language (GET /api/v1/chat/i18n/groups?lang=), loaded once and
   shared. Returns `null` until it arrives; callers fall back to the server's English `body`. */
import React from 'react'
import { api } from '../../api/index.js'
import { currentVideoLang } from '../../lib/videoLimit.js'

export function useSystemCatalog(enabled) {
  const [strings, setStrings] = React.useState(null)
  React.useEffect(() => {
    if (!enabled) return undefined
    let alive = true
    api.chatGroups.catalog(currentVideoLang()).then(s => { if (alive && s && Object.keys(s).length) setStrings(s) })
    return () => { alive = false }
  }, [enabled])
  return strings
}

export default useSystemCatalog
