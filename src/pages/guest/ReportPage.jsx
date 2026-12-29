/* The public report form, /help/report (docs/guest/BRIEF.md decision D7): a person with no account tells the moderators about a post, a reel,
   a comment or a profile. Rules: the answer never says whether the target exists (the server answers 202 for everything it accepts);
   a hidden "website" field is the honeypot (a robot fills it, a person never sees or tabs to it); one request at a time; nothing is kept in
   the browser (no web storage, no cookie) and nothing the person types is logged. ?kind=post&id=<id> prefills the form
   and is ignored unless both pass the same id rules as the rest of guest mode. */
import React from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Page } from '@/components/nibras/kit'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useGuestText, waitMessage } from '../../lib/guestStrings.js'
import {
  REPORT_KINDS, REASONS, DETAILS_MAX, DETAILS_COUNTER_AT, EMAIL_MAX, EMPTY_FORM,
  parsePrefill, resolveTarget, validateReport, honeypotTripped, createSubmitGuard,
} from '../../lib/guest/reportForm.js'
import { submitPublicReport } from '../../lib/guest/publicReport.js'

const FIELD = 'h-11 w-full rounded-card border border-input bg-background px-3 text-base text-foreground'
const HIDDEN = { position: 'absolute', insetInlineStart: '-10000px', width: 1, height: 1, overflow: 'hidden' }

export function ReportPage({ transport }) {
  const { t } = useGuestText()
  const { search } = useLocation()
  const [form, setForm] = React.useState(() => {
    const pre = parsePrefill(search)
    return pre.kind ? { ...EMPTY_FORM, kind: pre.kind, target: pre.id } : { ...EMPTY_FORM }
  })
  const [errors, setErrors] = React.useState({})
  const [state, setState] = React.useState({ phase: 'form' })        // form | sending | sent | failed
  const [guard] = React.useState(createSubmitGuard)
  const doneRef = React.useRef(null)
  const set = (k) => (e) => setForm(f => ({ ...f, [k]: e.target.value }))

  React.useEffect(() => { if (state.phase === 'sent') doneRef.current?.focus() }, [state.phase])

  const detected = resolveTarget(form.kind, form.target)
  const submit = async (e) => {
    e.preventDefault()
    if (guard.busy) return
    const v = validateReport(form)
    setErrors(v.errors)
    if (!v.ok) return
    if (honeypotTripped(form)) { setState({ phase: 'sent' }); return }      // a robot: thanked, nothing sent
    setState({ phase: 'sending' })
    const out = await guard.run(() => submitPublicReport(v.payload, transport ? { transport } : undefined))
    if (out.skipped) return
    if (out.ok) { setForm({ ...EMPTY_FORM }); setState({ phase: 'sent' }) } else setState({ phase: 'failed', ...out })
  }

  const errText = (k) => (errors[k] ? t(`info.report.err.${k}${k === 'target' ? (errors[k] === 'required' ? 'Required' : 'Invalid') : ''}`) : '')
  const failure = () => {
    if (state.reason === 'rate') {
      const s = state.retryAfterSeconds || 30
      return s > 120 ? t('info.report.waitMinutes', { n: Math.ceil(s / 60) }) : waitMessage(s)
    }
    if (state.reason === 'invalid') return t('info.report.err.invalid')
    if (state.reason === 'offline') return t('info.report.err.offline')
    return t('info.report.err.generic')
  }
  const sending = state.phase === 'sending'

  if (state.phase === 'sent') {
    return (
      <Page width="reading" className="flex flex-col gap-4 px-4 py-8">
        <div role="status" className="flex flex-col gap-2 border border-border bg-card p-4 rounded-card">
          <h1 ref={doneRef} tabIndex={-1} className="text-2xl font-bold leading-tight text-foreground outline-none">{t('info.report.thanks')}</h1>
          <p className="text-base text-muted-foreground">{t('info.report.thanksBody')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" className="h-11 cursor-pointer font-semibold" onClick={() => setState({ phase: 'form' })}>{t('info.report.another')}</Button>
          <Button asChild variant="secondary" className="h-11 cursor-pointer font-semibold"><Link to="/reels">{t('info.back')}</Link></Button>
        </div>
      </Page>
    )
  }

  return (
    <Page width="reading" className="flex flex-col gap-6 px-4 py-8">
      <form onSubmit={submit} noValidate className="flex flex-col gap-4" aria-busy={sending}>
        <header className="flex flex-col gap-2">
          <h1 className="text-3xl font-bold leading-tight text-foreground">{t('info.report.title')}</h1>
          <p className="text-base leading-relaxed text-foreground">{t('info.report.intro')}</p>
        </header>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="rp-kind" className="text-sm font-semibold text-foreground">{t('info.report.kind')}</label>
          <select id="rp-kind" className={FIELD} value={form.kind} disabled={sending} onChange={set('kind')}>
            {REPORT_KINDS.map(k => <option key={k} value={k}>{t(`info.report.kind.${k}`)}</option>)}
          </select>
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="rp-target" className="text-sm font-semibold text-foreground">{t('info.report.target')}</label>
          <Input id="rp-target" name="target" dir="ltr" className="h-11 text-start" autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={600}
            value={form.target} disabled={sending} onChange={set('target')}
            aria-invalid={!!errors.target} aria-describedby={`rp-target-help${errors.target ? ' rp-target-err' : ''}`}/>
          <p id="rp-target-help" className="text-sm text-muted-foreground">{t('info.report.targetHelp')}</p>
          {detected?.fromUrl && <p className="text-sm text-foreground" role="status">{t('info.report.detected', { kind: t(`info.report.kind.${detected.kind}`) })}</p>}
          {errors.target && <p id="rp-target-err" className="text-sm font-medium text-destructive" role="alert">{errText('target')}</p>}
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="rp-reason" className="text-sm font-semibold text-foreground">{t('info.report.reason')}</label>
          <select id="rp-reason" className={FIELD} value={form.reason} disabled={sending} onChange={set('reason')}
            aria-invalid={!!errors.reason} aria-describedby={errors.reason ? 'rp-reason-err' : undefined}>
            <option value="" disabled>—</option>
            {REASONS.map(([code, label]) => <option key={code} value={code}>{label}</option>)}
          </select>
          {errors.reason && <p id="rp-reason-err" className="text-sm font-medium text-destructive" role="alert">{errText('reason')}</p>}
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="rp-details" className="text-sm font-semibold text-foreground">{t('info.report.details')}</label>
          <Textarea id="rp-details" name="details" className="min-h-24 rounded-card text-base" autoComplete="off" value={form.details} disabled={sending}
            placeholder={t('info.report.detailsPlaceholder')} onChange={(e) => setForm(f => ({ ...f, details: e.target.value.slice(0, DETAILS_MAX) }))}
            aria-invalid={!!errors.details} aria-describedby={errors.details ? 'rp-details-err' : undefined}/>
          {form.details.length > DETAILS_COUNTER_AT && <div className="text-end text-xs tabular-nums text-muted-foreground" data-report-counter="">{form.details.length} / {DETAILS_MAX}</div>}
          {errors.details && <p id="rp-details-err" className="text-sm font-medium text-destructive" role="alert">{errText('details')}</p>}
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="rp-email" className="text-sm font-semibold text-foreground">{t('info.report.email')}</label>
          <Input id="rp-email" name="contactEmail" type="email" dir="ltr" className="h-11 text-start" autoComplete="email" maxLength={EMAIL_MAX}
            value={form.email} disabled={sending} onChange={set('email')}
            aria-invalid={!!errors.email} aria-describedby={`rp-email-help${errors.email ? ' rp-email-err' : ''}`}/>
          <p id="rp-email-help" className="text-sm text-muted-foreground">{t('info.report.emailHelp')}</p>
          {errors.email && <p id="rp-email-err" className="text-sm font-medium text-destructive" role="alert">{errText('email')}</p>}
        </div>

        {/* The honeypot: out of sight, out of the tab order, out of the accessibility tree. A person leaves it empty; a robot fills it. */}
        <div aria-hidden="true" style={HIDDEN} data-report-honeypot="">
          <label htmlFor="rp-website">Website</label>
          <input id="rp-website" name="website" type="text" tabIndex={-1} autoComplete="off" value={form.website} onChange={set('website')}/>
        </div>

        <p className="border border-border bg-card p-3 text-sm text-muted-foreground rounded-card" data-report-privacy="">{t('info.report.privacy')}</p>

        {state.phase === 'failed' && <p className="text-sm font-medium text-destructive" role="alert" data-report-error="">{failure()}</p>}

        <div className="flex flex-wrap gap-2">
          <Button type="submit" className="h-11 cursor-pointer px-6 font-semibold" disabled={sending}>{sending ? t('info.report.sending') : t('info.report.submit')}</Button>
          <Button asChild variant="secondary" className="h-11 cursor-pointer font-semibold"><Link to="/help">{t('info.help.title')}</Link></Button>
        </div>
      </form>
    </Page>
  )
}

export default ReportPage
