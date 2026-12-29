/* Exponential backoff with jitter (Create-flow brief §5.6): pure, random injectable. */
export const BACKOFF = { baseMs: 1000, factor: 2, maxMs: 30_000, jitter: 0.3, maxAttempts: 5 }

export function backoffMs(attempt, cfg = BACKOFF, rnd = Math.random) {
  const raw = Math.min(cfg.maxMs, cfg.baseMs * Math.pow(cfg.factor, Math.max(0, attempt)))
  const spread = raw * cfg.jitter
  return Math.max(0, Math.round(raw - spread + rnd() * spread * 2))
}

export const shouldGiveUp = (attempt, cfg = BACKOFF) => attempt + 1 >= cfg.maxAttempts
