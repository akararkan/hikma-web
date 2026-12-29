/* =========================================================
   Search privacy — Settings → Privacy.   (docs/search/TAG_SEARCH.md §7 settings/history, spec §13)

   · Save my searches (history): off → the server deletes the saved list and stops recording it.
   · Personalize results: uses your language, the tags you follow and your interests to ORDER results that already
     match — it never hides the best answer. Off → the same results for everyone who types the same words.
   · Don't show me in search: your account and posts leave search results and suggestions right away.
   · Your recent searches, viewable and clearable (one, or all).
   Search queries are never shown to other people and are kept for a limited time on the server.
   ========================================================= */
import React from 'react'
import { Button } from '@/components/ui/button'
import { api, errorText } from '../../api/index.js'
import { showToast } from '../ui.jsx'
import { SetCard, ToggleRow, SubHead, Skeleton, ErrorState, ACTIONS, useWriteStatus } from './shared.jsx'
import { useSearchText } from '../../lib/searchStrings.js'

export function SearchPrivacyCard() {
  const { t } = useSearchText()
  const [data, setData] = React.useState(null)
  const [history, setHistory] = React.useState(null)
  const [error, setError] = React.useState(false)
  const [tick, setTick] = React.useState(0)
  const { statusOf, track } = useWriteStatus()

  React.useEffect(() => {
    let alive = true
    setError(false)
    api.searchV2.settings().then(d => { if (alive) setData(d) }).catch(() => { if (alive) setError(true) })
    api.searchV2.history({ limit: 20 }).then(h => { if (alive) setHistory(Array.isArray(h) ? h : []) }).catch(() => { if (alive) setHistory([]) })
    return () => { alive = false }
  }, [tick])

  /* Optimistic, like the other privacy toggles: the switch moves now, the server's merged answer becomes the truth,
     and a failed write puts it back. */
  const write = async (key, patch) => {
    const previous = data
    setData(d => ({ ...d, ...patch }))
    try {
      const merged = await track(key, api.searchV2.saveSettings(patch))
      if (merged) setData(merged)
      if (key === 'historyEnabled' && patch.historyEnabled === false) setHistory([])      // the server deleted it
    } catch (e) {
      setData(previous)
      showToast(errorText(e), 'err')
    }
  }

  const clearOne = async (q) => {
    const prev = history
    setHistory(h => (h || []).filter(x => x.query !== q))
    try { await api.searchV2.clearHistory(q) } catch (e) { setHistory(prev); showToast(errorText(e), 'err') }
  }
  const clearAll = async () => {
    const prev = history
    setHistory([])
    try { await api.searchV2.clearHistory() } catch (e) { setHistory(prev); showToast(errorText(e), 'err') }
  }

  return (
    <SetCard id="search-privacy" icon="search" title={t('search.settings.title')} sub={t('search.settings.sub')}>
      {error ? <ErrorState message="Could not load search settings" onRetry={() => setTick(n => n + 1)}/>
        : !data ? <Skeleton rows={4}/>
          : (
            <>
              <ToggleRow title={t('search.settings.history')} desc={t('search.settings.history_desc')} on={data.historyEnabled !== false}
                status={statusOf('historyEnabled')} onToggle={() => write('historyEnabled', { historyEnabled: data.historyEnabled === false })}/>
              <ToggleRow title={t('search.settings.personalize')} desc={t('search.settings.personalize_desc')} on={data.personalizationEnabled !== false}
                status={statusOf('personalizationEnabled')} onToggle={() => write('personalizationEnabled', { personalizationEnabled: data.personalizationEnabled === false })}/>
              <ToggleRow title={t('search.settings.hide_me')} desc={t('search.settings.hide_me_desc')} on={!!data.hiddenFromSearch}
                status={statusOf('hiddenFromSearch')} onToggle={() => write('hiddenFromSearch', { hiddenFromSearch: !data.hiddenFromSearch })}/>

              <SubHead>{t('search.settings.history_list')}</SubHead>
              {history && history.length > 0 ? (
                <>
                  <ul className="as-muted">
                    {history.map(h => (
                      <li key={h.query}>
                        <span dir="auto">{h.query}</span>
                        <Button type="button" size="sm" variant="outline" onClick={() => clearOne(h.query)} aria-label={t('search.remove_recent', { query: h.query })}>Remove</Button>
                      </li>
                    ))}
                  </ul>
                  <div className={ACTIONS}><Button type="button" size="sm" variant="outline" onClick={clearAll}>{t('search.settings.clear')}</Button></div>
                </>
              ) : <p className="py-3 text-sm text-muted-foreground">{t('search.settings.history_empty')}</p>}
            </>
          )}
    </SetCard>
  )
}
