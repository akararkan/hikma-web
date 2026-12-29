/* =========================================================
   TextmodHost — mounted ONCE (Layout, next to <ReportHost/>). Registers the three sheets with lib/textmod/hosts.js so plain functions
   (moderatedSubmit, ModerationAlert, a settings save) can open them without prop drilling:

     askNudge → NudgeDialog      askAppeal → AppealDialog      showCare → CareCard (flag OFF by default)
   ========================================================= */
import React from 'react'
import { registerTextmodHost } from '../../lib/textmod/hosts.js'
import { NudgeDialog } from './NudgeDialog.jsx'
import { AppealDialog } from './AppealDialog.jsx'
import { CareCard } from './CareCard.jsx'
import { careUrl } from '../../lib/textmod/check.js'

export function TextmodHost() {
  const [nudge, setNudge] = React.useState(null)       // { resolve } while the nudge is open
  const [appeal, setAppeal] = React.useState(null)     // { decisionId, resolve }
  const [care, setCare] = React.useState(null)         // { url }

  React.useEffect(() => registerTextmodHost('nudge', () => new Promise((resolve) => setNudge({ resolve }))), [])
  React.useEffect(() => registerTextmodHost('appeal', ({ decisionId } = {}) => new Promise((resolve) => setAppeal({ decisionId: decisionId || null, resolve }))), [])
  React.useEffect(() => registerTextmodHost('care', () => { careUrl().then((url) => setCare({ url })).catch(() => setCare({ url: null })) }), [])

  const chooseNudge = (choice) => { nudge?.resolve(choice); setNudge(null) }
  const doneAppeal = (r) => { appeal?.resolve(r); setAppeal(null) }
  return (
    <>
      <NudgeDialog open={!!nudge} onChoose={chooseNudge}/>
      <AppealDialog open={!!appeal} decisionId={appeal?.decisionId} onDone={doneAppeal}/>
      <CareCard open={!!care} url={care?.url} onClose={() => setCare(null)}/>
    </>
  )
}

export default TextmodHost
