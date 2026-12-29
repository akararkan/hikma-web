/* The page around every signed-out form: sign-in and the 11-step sign-up share it.
   From 1200px (lg) a calm split — the brand panel on one side, the form card centred on the other — and below that the card alone
   with the wordmark above it. The card is a comfortable 30rem; nothing stretches. Colours are theme tokens, sides are logical. */
import { BrandMark, Icon } from '../ui.jsx'
import { cn } from '@/lib/utils'
import { useSignupText } from '@/lib/signupStrings'

const POINTS = [['award', 'brandPoint1'], ['research', 'brandPoint2'], ['users', 'brandPoint3'], ['shield', 'brandPoint4']]

export function AuthFrame({ children, above, className }) {
  const { t } = useSignupText()
  return (
    <div className="nb grid min-h-dvh bg-background text-foreground lg:grid-cols-2">
      <aside className="hidden flex-col justify-between gap-10 bg-primary p-12 text-primary-foreground lg:flex xl:p-16">
        <div className="flex items-center gap-2.5 font-serif text-2xl font-bold [&_.brand-glyph]:h-7 [&_.brand-glyph]:w-auto">
          <BrandMark/>Nibras
        </div>
        <div className="grid max-w-[34rem] gap-6">
          <p className="font-serif text-4xl font-bold leading-tight">{t('brandLineStart')} <em>{t('brandTrust')}</em> {t('brandAnd')} <em>{t('brandIsnad')}</em>.</p>
          <p className="text-lg leading-relaxed text-primary-foreground/80">{t('brandLede')}</p>
          <ul className="grid gap-3 text-callout">
            {POINTS.map(([icon, key]) => (
              <li key={icon} className="flex items-center gap-3">
                <span className="grid size-9 flex-none place-items-center rounded-full bg-primary-foreground/10 [&_.ico]:size-4"><Icon name={icon}/></span>
                {t(key)}
              </li>
            ))}
          </ul>
        </div>
        <p className="text-footnote text-primary-foreground/70">{t('footer')}</p>
      </aside>

      <main className="flex min-w-0 flex-col items-center justify-center gap-6 px-4 py-8 sm:px-6 sm:py-10">
        <div className="flex items-center gap-2.5 font-serif text-2xl font-bold text-primary lg:hidden dark:text-foreground [&_.brand-glyph]:h-7 [&_.brand-glyph]:w-auto">
          <BrandMark/>Nibras
        </div>
        {above}
        <div className={cn('w-full max-w-[30rem] rounded-card border border-border bg-card p-5 text-card-foreground shadow-sm sm:p-8', className)}>
          {children}
        </div>
        <p className="text-footnote text-muted-foreground lg:hidden">{t('footer')}</p>
      </main>
    </div>
  )
}
