/* The one search-feedback batcher of the tab (POST /api/v1/search/feedback), shared by the results page
   (impressions, clicks) and the viewers (watch-complete, save, share, follow after a search click).
   Flushed on pagehide / tab hide with fetch keepalive. Logic lives in lib/searchText.js → createFeedbackBatcher. */
import { api } from '../api/index.js'
import { createFeedbackBatcher } from './searchText.js'

let batcher = null

export function searchFeedbackQueue() {
  if (!batcher) {
    batcher = createFeedbackBatcher({ send: (events, { beacon } = {}) => api.searchV2.feedback(events, { beacon }) })
    if (typeof window !== 'undefined') {
      const flush = () => batcher?.flush({ beacon: true })
      window.addEventListener('pagehide', flush)
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush() })
    }
  }
  return batcher
}
