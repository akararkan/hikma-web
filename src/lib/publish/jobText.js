/* Words for a job (labels, ETA, errors) — one place, translated through createStrings. Pure given `t`. */
import { STATE_LABEL_KEY, KIND_LABEL_KEY } from './states.js'
import { displayPercent } from './progress.js'
import { formatEta } from './eta.js'

export const kindName = (t, job) => t(KIND_LABEL_KEY[job.kind] || 'jobKindPost')

/** "Uploading", "Waiting for network", "Under review" … (never invents a percentage). */
export function stateText(t, job) {
  if (job.state === 'PAUSED' && job.pausedReason === 'NETWORK') return t('jobWaitingNetwork')
  return t(STATE_LABEL_KEY[job.state] || 'jobPreparing')
}

/** The calm one-line status for a row: state, plus "NN%" only when a determinate bar is honest, plus the ETA. */
export function statusLine(t, job) {
  const pct = displayPercent(job.state, job.percent, job.mediaKind)
  const eta = job.state === 'UPLOADING' ? formatEta(job.etaSeconds) : null
  const parts = [stateText(t, job)]
  if (pct != null) parts.push(t('jobPercent', { n: pct }))
  if (eta) parts.push(eta.unit === 'seconds' ? t('etaSeconds', { n: eta.n }, eta.n) : t('etaMinutes', { n: eta.n }, eta.n))
  return parts.join(' · ')
}

/** The user-facing reason a job failed / was refused (neutral: never scores or detail). */
export function problemText(t, job) {
  if (!job.messageKey) return ''
  const kind = kindName(t, job)
  let s = t(job.messageKey, { kind, code: job.failCode || '' })
  if (job.state === 'REJECTED' && job.failCode) s += ' ' + t('jobErrRejectedCode', { code: job.failCode })
  return s
}
