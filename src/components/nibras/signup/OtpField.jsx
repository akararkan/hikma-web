/* The code field: ONE labelled control (a single input behind six boxes), so the numeric keypad, paste, a screen reader and the
   phone's one-time-code autofill all work. Digits in any script are accepted and shown as 0-9; a pasted "123 456" keeps its digits. */
import { InputOTP, InputOTPGroup, InputOTPSlot } from '@/components/ui/input-otp'
import { cleanCode } from '@/lib/signupFlow'

/* input-otp tests every typed character against `pattern`; Arabic-Indic and Persian digits are allowed through and turned into 0-9 below. */
const ANY_DIGIT = /^[0-9\u0660-\u0669\u06f0-\u06f9]*$/u

export function OtpField({ id, value, onChange, onComplete, disabled, invalid, ...aria }) {
  return (
    <InputOTP id={id} maxLength={6} pattern={ANY_DIGIT.source} inputMode="numeric" autoComplete="one-time-code" autoFocus
      value={value} disabled={disabled} aria-invalid={invalid ? true : undefined} {...aria}
      onChange={v => onChange(cleanCode(v))} onComplete={v => onComplete?.(cleanCode(v))}
      pasteTransformer={cleanCode} containerClassName="justify-center">
      <InputOTPGroup dir="ltr">
        {[0, 1, 2, 3, 4, 5].map(i => <InputOTPSlot key={i} index={i} aria-invalid={invalid ? true : undefined} className="h-12 w-11 text-xl font-semibold tabular-nums sm:h-14 sm:w-12"/>)}
      </InputOTPGroup>
    </InputOTP>
  )
}
