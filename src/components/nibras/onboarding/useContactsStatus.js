/* GET /me/contacts/status and the one write the web makes to it: who can find me by my phone number (PUT /me/contacts/consent).
   The web never turns contact sync on or off: it sends back whatever the account already has for syncEnabled and notifyJoined
   (false for a new account). The choice is optimistic; if the save fails the earlier choice comes back. */
import React from 'react'
import { api } from '@/api/index.js'
import { consentBody } from '@/lib/onboardFlow'

export function useContactsStatus() {
  const [state, setState] = React.useState({ status: 'loading' })     // loading | ready | error
  const [tick, setTick] = React.useState(0)
  const [save, setSave] = React.useState('idle')                      // idle | saving | saved | failed
  const latest = React.useRef(null)
  const seq = React.useRef(0)

  React.useEffect(() => {
    let alive = true
    setState({ status: 'loading' })
    api.onboarding.contactsStatus().then(data => { if (alive) { latest.current = data || {}; setState({ status: 'ready', data: data || {} }) } })
      .catch(() => { if (alive) setState({ status: 'error' }) })
    return () => { alive = false }
  }, [tick])

  const choose = React.useCallback(async (discoverableBy) => {
    const before = latest.current
    if (!before || before.discoverableBy === discoverableBy) return
    const mine = ++seq.current
    latest.current = { ...before, discoverableBy }
    setState({ status: 'ready', data: latest.current }); setSave('saving')
    try {
      await api.onboarding.contactsConsent(consentBody(before, discoverableBy))
      if (mine === seq.current) setSave('saved')
    } catch {
      if (mine !== seq.current) return
      latest.current = before
      setState({ status: 'ready', data: before }); setSave('failed')
    }
  }, [])

  return { ...state, save, choose, retry: () => setTick(n => n + 1) }
}
