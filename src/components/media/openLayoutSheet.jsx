/* openLayoutSheet(items, initialOptions) → Promise<result | null>
   Opens the layout sheet over whatever is on screen and resolves with the author's choices — or null when the sheet is
   dismissed without Apply. `initialOptions` = a previous result ({ mode, frameMode, tileFocal, items:[{fitMode, focal,
   altText}] }) or {}. The result lists the FINAL order by original index:

     { mode, frameMode, tileFocal, items: [{ sourceIndex, fitMode, focal, altText }] }

   (documented for the composer in docs/WEB_LAYOUT_HOOK.md). It mounts its own React root, so a caller needs no host. */
import { createRoot } from 'react-dom/client'
import LayoutSheet from './LayoutSheet.jsx'

export function openLayoutSheet(items, initialOptions = {}, { enableSplit = false } = {}) {
  return new Promise((resolve) => {
    const host = document.createElement('div')
    host.setAttribute('data-layout-sheet-host', '')
    document.body.appendChild(host)
    const root = createRoot(host)
    let value = null
    const done = () => {
      // unmount after the sheet's own exit animation has finished (it calls onClose afterwards)
      setTimeout(() => { root.unmount(); host.remove(); resolve(value) }, 0)
    }
    root.render(
      <LayoutSheet
        items={items}
        initial={initialOptions}
        enableSplit={enableSplit}
        onResult={(r) => { value = r || null }}
        onClose={done}
      />,
    )
  })
}
