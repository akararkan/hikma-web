/* Create-flow analytics (brief §10): event names only, no media content, batched, best effort.
   Sent to POST /api/v1/create/analytics when the server has it; dropped silently otherwise. */
/* The names the backend accepts (CREATE_FLOW.md §8). Anything else is dropped here rather than rejected there. */
export const ANALYTICS_NAMES = new Set(['create_hub_opened', 'create_flow_started', 'create_step_completed', 'create_flow_abandoned',
  'layout_options_opened', 'layout_option_chosen', 'publish_job_created', 'publish_job_state', 'publish_job_failed',
  'sheet_opened', 'sheet_detent_changed', 'sheet_dismissed'])
const MAX_BATCH = 50
const FLUSH_MS = 5000

export function createAnalytics({ send, available = async () => true, now = () => new Date().toISOString(), setTimer = (f, ms) => setTimeout(f, ms), clearTimer = (t) => clearTimeout(t) }) {
  let queue = []
  let timer = null
  async function flush() {
    if (timer) { clearTimer(timer); timer = null }
    if (!queue.length) return
    const batch = queue.splice(0, MAX_BATCH)
    try { if (await available()) await send(batch) } catch { /* analytics never breaks the app */ }
    if (queue.length) timer = setTimer(flush, FLUSH_MS)
  }
  return {
    track(name, props = {}) {
      if (!ANALYTICS_NAMES.has(name)) return
      queue.push({ name, props, ts: now() })
      if (queue.length >= MAX_BATCH) { flush(); return }
      if (!timer) timer = setTimer(flush, FLUSH_MS)
    },
    flush,
    pending: () => queue.length,
  }
}
