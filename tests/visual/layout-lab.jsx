/* The lab: every vector case drawn by the real component, in a column whose width comes from ?w=. */
import React from 'react'
import { createRoot } from 'react-dom/client'
import '/src/styles/styles.css'
import '/src/styles/warm/theme.css'
import '/src/styles/warm/core.css'
import '/src/styles/appsheet.css'
import '/src/styles/media-layout.css'
import '/src/styles/script.css'
import MediaLayoutView from '/src/components/media/MediaLayoutView.jsx'
import MediaViewer from '/src/components/media/MediaViewer.jsx'
import { openLayoutSheet } from '/src/components/media/openLayoutSheet.jsx'
import { resolveMediaLayout, toLayoutItems } from '/src/lib/mediaLayout.js'
import vectors from '/src/lib/__fixtures__/layout-adapter-vectors.json'

const params = new URLSearchParams(location.search)
const W = Number(params.get('w')) || 600
const only = params.get('only')
if (params.get('dir')) document.documentElement.dir = params.get('dir')
if (params.get('lang')) document.documentElement.lang = params.get('lang')

/* A neutral, generated picture of the true shape: a gradient with a diagonal and a border — no real photo. */
const cache = new Map()
function picture(w, h, label) {
  const k = `${w}x${h}`
  if (cache.has(k)) return cache.get(k)
  const s = Math.min(1, 480 / Math.max(w, h))
  const cw = Math.max(8, Math.round(w * s)), ch = Math.max(8, Math.round(h * s))
  const c = document.createElement('canvas'); c.width = cw; c.height = ch
  const g = c.getContext('2d')
  const grad = g.createLinearGradient(0, 0, cw, ch); grad.addColorStop(0, '#0a2a52'); grad.addColorStop(1, '#6fa3d8')
  g.fillStyle = grad; g.fillRect(0, 0, cw, ch)
  g.strokeStyle = '#fff'; g.lineWidth = 4; g.strokeRect(2, 2, cw - 4, ch - 4)
  g.beginPath(); g.moveTo(0, 0); g.lineTo(cw, ch); g.moveTo(cw, 0); g.lineTo(0, ch); g.stroke()
  g.fillStyle = '#fff'; g.font = `${Math.max(12, Math.round(cw / 9))}px sans-serif`; g.fillText(label || k, 10, Math.max(20, Math.round(cw / 7)))
  const url = c.toDataURL('image/png'); cache.set(k, url); return url
}
const mediaOf = (it, i) => {
  const w = it.width || 1000, h = it.height || 1000
  const base = { type: it.kind === 'VIDEO' ? 'VIDEO' : 'IMAGE', url: picture(w, h, `${i + 1}`), width: it.width, height: it.height, fitMode: it.fitMode, focal: it.focal, durationMs: it.durationMs, altText: `item ${i + 1}` }
  return it.kind === 'VIDEO' ? { ...base, poster: base.url, url: 'data:video/mp4;base64,' } : base
}

const cases = vectors.cases.filter(c => !only || c.name.includes(only))
window.__lab = {
  width: W,
  cases: cases.map((c, i) => ({ i, name: c.name, expect: c.expect, options: c.options, items: c.items })),
  expectedFor: (i) => {
    const c = cases[i]
    return resolveMediaLayout(toLayoutItems(c.items.map(mediaOf)), { viewportHeight: innerHeight, ...c.options }, W)
  },
  openViewer: (items, index = 0) => {
    const host = document.createElement('div'); document.body.appendChild(host)
    const root = createRoot(host)
    window.__viewerRoot = { root, host }
    root.render(<MediaViewer items={items} index={index} onClose={() => { root.unmount(); host.remove() }}/>)
  },
  openSheet: (items) => openLayoutSheet(items, {}),
  picture,
}

function Lab() {
  const [opened, setOpened] = React.useState(null)
  return (
    <div style={{ width: W, margin: 0, padding: 0 }}>
      {cases.map((c, i) => {
        const items = c.items.map(mediaOf)
        return (
          <section key={i} data-case={i} style={{ marginBottom: 20 }}>
            <h4 style={{ margin: '0 0 6px', font: '12px/1.3 sans-serif' }}>{c.name}</h4>
            <MediaLayoutView items={items} layout={c.options} viewportHeight={c.options?.viewportHeight} onOpen={(idx, rect) => setOpened({ items, idx, rect })} enableSplit={!!c.options?.enableSplit} editable={false}/>
          </section>
        )
      })}
      {opened && <MediaViewer items={opened.items.map(m => ({ ...m, fullUrl: m.url }))} index={opened.idx} originRect={opened.rect} onClose={() => setOpened(null)}/>}
    </div>
  )
}
createRoot(document.getElementById('lab-root')).render(<Lab/>)
