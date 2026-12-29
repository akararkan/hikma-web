/* PERF: the QR encoder is only needed when a code is actually drawn (share sheet, 2FA enrolment, device linking),
   so it is fetched on demand instead of riding inside those screens' chunks. `import()` is cached by the browser,
   so the second code costs nothing. */
export const loadQr = () => import('qrcode').then(m => m.default || m)
