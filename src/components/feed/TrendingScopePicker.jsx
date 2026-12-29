/* =========================================================
   TrendingScopePicker — what "Trending" is measured over (feed spec §18).

   Everywhere (global) · Your language (the backend's `region` scope: posts carry no region, so the regional
   audience is the viewer's own language community). The "Topic" choice was removed with topics on 2026-12-26
   (owner: "the topic we dont need it").
   ========================================================= */
import { SubPills } from './SubPills.jsx'

const SCOPES = [
  { value: 'global', label: 'Everywhere' },
  { value: 'region', label: 'Your language', hint: 'Popular with people who read in your language' },
]

export function TrendingScopePicker({ value, onChange }) {
  const scope = value?.scope === 'region' ? 'region' : 'global'
  return <SubPills label="Trending in" items={SCOPES} value={scope} onChange={(s) => onChange({ scope: s, scopeId: null })}/>
}

export default TrendingScopePicker
