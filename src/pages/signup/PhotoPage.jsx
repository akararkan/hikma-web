/* Step 8 — "Add a photo". The same upload the profile uses (api.users.uploadAvatar → the image pipeline and its checks), with no
   cropping: pick a file, see it in the round frame, press "Use this photo". "Not now" skips. The file never leaves this page
   until the button is pressed, and the preview is a local object URL that is released when the page goes. */
import React from 'react'
import { useNavigate } from 'react-router-dom'
import { SignupShell } from '../../components/nibras/signup/SignupShell.jsx'
import { leaveStep } from '../../components/nibras/onboarding/leaveStep.js'
import { Avatar } from '../../components/ui.jsx'
import { Button } from '@/components/ui/button'
import { useAuth } from '../../context/AuthContext.jsx'
import { useObjectUrl } from '../../hooks/useObjectUrl.js'
import { api } from '@/api/index.js'
import { describeUploadError } from '@/api/uploadErrors.js'
import { validateFiles } from '@/lib/fileMeta.js'
import { stepBefore } from '@/lib/onboardFlow'
import { useOnboardText } from '@/lib/onboardStrings'

const INPUT = 'signup-photo-input'

export function PhotoPage() {
  const { t } = useOnboardText()
  const navigate = useNavigate()
  const { user, refreshUser } = useAuth()
  const input = React.useRef(null)
  const [file, setFile] = React.useState(null)
  const [error, setError] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const working = React.useRef(false)
  const preview = useObjectUrl(file)

  const pick = (ev) => {
    const f = ev.target.files?.[0]
    ev.target.value = ''
    if (!f) return
    setError('')
    if (!String(f.type || '').startsWith('image/')) { setFile(null); setError(t('photo.not_image')); return }
    const { ok, errors } = validateFiles([f], 'avatar')
    if (!ok[0]) { setFile(null); setError(errors[0]?.reason || t('photo.upload_failed')); return }
    setFile(ok[0])
  }

  const next = async () => navigate((await leaveStep('avatar')).to)

  const use = async () => {
    if (!file || working.current) return
    working.current = true; setBusy(true); setError('')
    try {
      await api.users.uploadAvatar(file)
      refreshUser?.()
      await next()
    } catch (err) {
      setError(describeUploadError(err)?.message || t('photo.upload_failed'))
    } finally { working.current = false; setBusy(false) }
  }
  const skip = async () => {
    if (working.current) return
    working.current = true; setBusy(true)
    try { await next() } finally { working.current = false; setBusy(false) }
  }

  return (
    <SignupShell step="avatar" title={t('photoTitle')} lede={t('photoLede')} errors={error ? [{ field: INPUT, message: error }] : []}
      onBack={() => navigate(stepBefore('avatar'))}>
      <div className="grid justify-items-center gap-5">
        <div className="grid size-40 place-items-center overflow-hidden rounded-full border border-border bg-muted" role="img" aria-label={t('photoPreview')}>
          {preview
            ? <img src={preview} alt="" className="size-full object-cover"/>
            : <Avatar initials={user?.initials || ''} color={user?.avc} size={160} src={user?.profileImage || undefined}/>}
        </div>
        <p className="min-h-5 text-center text-footnote text-muted-foreground" role="status" aria-live="polite">{file ? t('photoPreviewReady') : t('photoHint')}</p>

        <input ref={input} id={INPUT} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-label={t('photoChoose')} onChange={pick}/>

        <div className="grid w-full gap-2">
          {file ? (
            <>
              <Button type="button" size="lg" className="h-11 w-full" disabled={busy} onClick={use}>{busy ? t('photoUploading') : t('photoUse')}</Button>
              <Button type="button" variant="outline" size="lg" className="h-11 w-full" disabled={busy} onClick={() => input.current?.click()}>{t('photoChange')}</Button>
            </>
          ) : (
            <Button type="button" size="lg" className="h-11 w-full" disabled={busy} autoFocus onClick={() => input.current?.click()}>{t('photoChoose')}</Button>
          )}
          <Button type="button" variant="ghost" size="lg" className="h-11 w-full" disabled={busy} onClick={skip}>{t('photoNotNow')}</Button>
        </div>
      </div>
    </SignupShell>
  )
}
