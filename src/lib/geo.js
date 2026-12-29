/* =========================================================
   Location — the pure half.
   ---------------------------------------------------------
   Validation, distance, the live-location send policy, freshness text,
   map links and a tile-mosaic calculation for the optional map preview.
   Coordinates are personal data: nothing here logs, stores or sends one.
   No DOM, no network — unit-tested with `node --test`.
   ========================================================= */

/** The three durations the server accepts, in seconds, with their labels. 1 hour is the default. */
export const LIVE_DURATIONS = [
  { seconds: 900, label: '15 minutes', short: '15 min' },
  { seconds: 3600, label: '1 hour', short: '1 h', default: true },
  { seconds: 28800, label: '8 hours', short: '8 h' },
]
export const DEFAULT_LIVE_SECONDS = 3600

/** Accuracy worse than this (metres) earns a warning before sending. */
export const POOR_ACCURACY_M = 100

/* Live-update policy (spec §6.4): ≈ every 20 m or 30 s while moving, every 2–5 min when still, never < 10 s apart. */
export const LIVE_POLICY = { moveMeters: 20, movingEveryMs: 30_000, stillEveryMs: 120_000, stillMaxMs: 300_000, floorMs: 10_000 }

/** Server-side freshness thresholds (seconds without an update). */
export const FRESH_STALE_MS = 120_000
export const FRESH_UNAVAILABLE_MS = 240_000

export function isFiniteNum(n) { return typeof n === 'number' && Number.isFinite(n) }

/** Latitude ±90, longitude ±180, accuracy ≥ 0 (or absent). */
export function validCoords(lat, lng, accuracy) {
  if (!isFiniteNum(lat) || !isFiniteNum(lng)) return false
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return false
  if (accuracy != null && (!isFiniteNum(accuracy) || accuracy < 0)) return false
  return true
}

/** Parse a user-typed coordinate ("36.19", "36,19", "36.19°"). Returns NaN when it is not a number. */
export function parseCoord(text) {
  const s = String(text ?? '').trim().replace(/°/g, '').replace(',', '.')
  if (!/^[-+]?\d+(\.\d+)?$/.test(s)) return NaN
  return Number(s)
}

/** Three decimals ≈ 110 m — what "approximate" means. The server rounds again; this is for the preview. */
export function roundApprox(n) { return Math.round(n * 1000) / 1000 }

/** Great-circle distance in metres. */
export function haversineMeters(a, b) {
  const R = 6_371_000
  const rad = (d) => (d * Math.PI) / 180
  const dLat = rad(b.lat - a.lat)
  const dLng = rad(b.lng - a.lng)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** Speed implied by two fixes, km/h. */
export function speedKmh(a, b) {
  const dt = (b.t - a.t) / 3_600_000
  return dt > 0 ? haversineMeters(a, b) / 1000 / dt : Infinity
}

/** The server drops a jump faster than 1 000 km/h as suspicious; the client does not even send it. */
export function isImpossibleJump(a, b, maxKmh = 1000) {
  return a && b && b.t > a.t && speedKmh(a, b) > maxKmh
}

/** 'good' | 'poor' | 'unknown' from the reported accuracy. */
export function accuracyTier(m) {
  if (!isFiniteNum(m)) return 'unknown'
  return m > POOR_ACCURACY_M ? 'poor' : 'good'
}

/**
 * Should the sender push `cur` now? `last` = the last fix the server accepted ({lat,lng,t}).
 * Moving ≥ 20 m, or 30 s elapsed while moving; standing still falls back to ~2 min (never beyond 5); never < 10 s.
 */
export function shouldSendUpdate(last, cur, policy = LIVE_POLICY) {
  if (!last) return true
  const dt = cur.t - last.t
  if (dt < policy.floorMs) return false
  const moved = haversineMeters(last, cur)
  if (moved >= policy.moveMeters) return true
  if (moved > 3) return dt >= policy.movingEveryMs                   // drifting a little: treat as moving, slowly
  return dt >= policy.stillEveryMs
}

/** The longest the sender may stay silent before a heartbeat is due (keeps the viewer's "fresh" state honest). */
export function heartbeatDueMs(policy = LIVE_POLICY) { return policy.stillMaxMs }

/** 'FRESH' | 'STALE' | 'UNAVAILABLE' from the time of the last update (client clock; the server's freshness wins when present). */
export function freshnessOf(updatedAtMs, nowMs = Date.now()) {
  if (!isFiniteNum(updatedAtMs)) return 'UNAVAILABLE'
  const age = nowMs - updatedAtMs
  if (age >= FRESH_UNAVAILABLE_MS) return 'UNAVAILABLE'
  if (age >= FRESH_STALE_MS) return 'STALE'
  return 'FRESH'
}

/** "Updated 12 s ago" / "Updated 3 min ago". */
export function updatedAgo(updatedAtMs, nowMs = Date.now()) {
  if (!isFiniteNum(updatedAtMs)) return ''
  const s = Math.max(0, Math.round((nowMs - updatedAtMs) / 1000))
  if (s < 60) return `Updated ${s} s ago`
  const m = Math.round(s / 60)
  if (m < 60) return `Updated ${m} min ago`
  return `Updated ${Math.round(m / 60)} h ago`
}

/** "12 min left" / "1 h 5 min left" / "Ended". */
export function remainingText(endsAtMs, nowMs = Date.now()) {
  const ms = endsAtMs - nowMs
  if (!(ms > 0)) return 'Ended'
  const min = Math.ceil(ms / 60_000)
  if (min < 60) return `${min} min left`
  const h = Math.floor(min / 60)
  const r = min % 60
  return r ? `${h} h ${r} min left` : `${h} h left`
}

/** Local clock time an ISO instant ends at, for "Sharing until 14:52". */
export function clockTime(iso, locale) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
}

/** "36.19000, 44.01000" with a stable precision. */
export function formatCoords(lat, lng, digits = 5) {
  if (!isFiniteNum(lat) || !isFiniteNum(lng)) return ''
  return `${lat.toFixed(digits)}, ${lng.toFixed(digits)}`
}

/**
 * A link that opens the position in whatever maps app the viewer prefers. The viewer needs no extra permission.
 * `template` may contain {lat} and {lng}; the default is a plain openstreetmap.org link (a LINK, not tile traffic).
 */
export const DEFAULT_MAPS_TEMPLATE = 'https://www.openstreetmap.org/?mlat={lat}&mlon={lng}#map=16/{lat}/{lng}'
export function mapsUrl(lat, lng, template = DEFAULT_MAPS_TEMPLATE) {
  if (!validCoords(lat, lng)) return null
  return String(template || DEFAULT_MAPS_TEMPLATE).replaceAll('{lat}', String(lat)).replaceAll('{lng}', String(lng))
}

/** RFC 5870 geo: URI (mobile browsers hand it to the maps app). */
export function geoUri(lat, lng, accuracy) {
  if (!validCoords(lat, lng, accuracy)) return null
  return `geo:${lat},${lng}`
}

/* ---------------------------------------------------------
   Tile mosaic — a map preview WITHOUT a map library.
   Only used when the deployment sets VITE_MAP_TILE_URL (a provider the owner has the right to use). The public
   openstreetmap.org tile servers must NOT be pointed at here: their usage policy forbids app traffic.
   --------------------------------------------------------- */

/** Slippy-map tile coordinates (fractional) for a position at a zoom. */
export function lonLatToTileXY(lat, lng, zoom) {
  const n = 2 ** zoom
  const latRad = (Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI) / 180
  const x = ((lng + 180) / 360) * n
  const y = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n
  return { x, y }
}

/**
 * A (2r+1)×(2r+1) block of 256-px tiles centred on the position, plus where the marker sits inside the block.
 * The caller clips it to its own frame and centres on `marker`.
 */
export function tileMosaic(lat, lng, zoom = 15, radius = 1) {
  const z = Math.max(1, Math.min(19, Math.round(zoom)))
  const n = 2 ** z
  const { x, y } = lonLatToTileXY(lat, lng, z)
  const cx = Math.floor(x)
  const cy = Math.floor(y)
  const tiles = []
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const tx = ((cx + dx) % n + n) % n
      const ty = cy + dy
      if (ty < 0 || ty >= n) continue
      tiles.push({ x: tx, y: ty, z, col: dx + radius, row: dy + radius })
    }
  }
  return {
    zoom: z, size: 256, cols: radius * 2 + 1,
    marker: { px: (x - (cx - radius)) * 256, py: (y - (cy - radius)) * 256 },
    tiles,
  }
}

/** Fill {z}/{x}/{y} (and an optional {s}) in a tile URL template. */
export function tileUrl(template, t) {
  return String(template || '').replaceAll('{z}', String(t.z)).replaceAll('{x}', String(t.x)).replaceAll('{y}', String(t.y)).replaceAll('{s}', 'a')
}
