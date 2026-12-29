/* The libphonenumber-backed parser the sign-up phone box uses (src/lib/signupPhone.js).
   Replays the shared golden phone vectors (src/lib/signup/phone-vectors.json) through it and through the built-in parser: both must agree
   (the adapter keeps Iraqi landlines as "not a mobile" and refuses text and extensions around a number). Numbers here are the published vectors only. */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parseNumber as builtin, prepareUpload } from '../src/lib/signup/index.js'

const { parseNumber: libParse, readPhone } = await import('../src/lib/signupPhone.js')
const vectors = JSON.parse(readFileSync(new URL('../src/lib/signup/phone-vectors.json', import.meta.url), 'utf8')).cases

test('phone-vectors.json: libphonenumber and the built-in parser give the same answer on every case', () => {
  assert.ok(vectors.length >= 30)
  for (const [i, v] of vectors.entries()) {
    const want = v.e164 === null ? null : { e164: v.e164, mobile: v.mobile }
    assert.deepEqual(libParse(v.raw, v.region), want, `libphonenumber case ${i}`)
    assert.deepEqual(builtin(v.raw, v.region), want, `built-in case ${i}`)
  }
})
test('libphonenumber is stricter than the built-in parser outside Iraq, and the phone box uses it', () => {
  assert.notEqual(builtin('+90 000 000 00 00', 'IQ'), null)             // plausible length: the built-in parser accepts it
  assert.equal(libParse('+90 000 000 00 00', 'IQ'), null)               // no such range: refused
  assert.equal(readPhone('+90 000 000 00 00', 'IQ').state, 'invalid')
  assert.equal(readPhone('0750 123 4567', 'IQ').state, 'ok')
  assert.equal(readPhone('0 1 234 5678', 'IQ').state, 'not_mobile')
  assert.equal(readPhone('0750 123 4567 ext 5', 'IQ').state, 'invalid')
})
test('prepareUpload with the libphonenumber parser keeps unique mobiles only', () => {
  const p = prepareUpload([{ numbers: ['0750 123 4567'] }, { numbers: ['+964 750 123 4567', '01 234 5678'] }, { numbers: ['٠٧٧٠١٢٣٤٥٦٧'] }, { numbers: ['junk'] }],
    { region: 'IQ', parse: libParse, ownE164: '+9647701234567' })
  assert.deepEqual(p.numbers, ['+9647501234567'])
  assert.deepEqual(p.stats, { contacts: 4, considered: 4, overCap: 0, numbersSeen: 5, numbersOverLimit: 0, invalid: 1, landline: 1, own: 1, duplicate: 1, unique: 1 })
})
