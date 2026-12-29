/* GENERATED from nibras-mobile/packages/signup-core/src/phoneParser.ts — do not edit.
   Regenerate with: npm run signup:sync   (npm run signup:check fails when this copy is stale) */
/** ISO 3166 alpha-2 → dial code without "+" (copied from nibras-mobile/src/shared/lib/dialCodes.js so this package has no dependencies; keep in step with it).
 *  The North American plan codes (1684, 1809 …) keep their area code so regionOf can tell them apart; calling codes are the first 1 to 3 digits. */
export const DIAL_CODES = [
    ['AD', '376'], ['AE', '971'], ['AF', '93'], ['AG', '1268'], ['AI', '1264'], ['AL', '355'], ['AM', '374'], ['AO', '244'], ['AR', '54'],
    ['AS', '1684'], ['AT', '43'], ['AU', '61'], ['AW', '297'], ['AZ', '994'], ['BA', '387'], ['BB', '1246'], ['BD', '880'], ['BE', '32'],
    ['BF', '226'], ['BG', '359'], ['BH', '973'], ['BI', '257'], ['BJ', '229'], ['BM', '1441'], ['BN', '673'], ['BO', '591'], ['BR', '55'],
    ['BS', '1242'], ['BT', '975'], ['BW', '267'], ['BY', '375'], ['BZ', '501'], ['CA', '1'], ['CD', '243'], ['CF', '236'], ['CG', '242'], ['CH', '41'],
    ['CI', '225'], ['CK', '682'], ['CL', '56'], ['CM', '237'], ['CN', '86'], ['CO', '57'], ['CR', '506'], ['CU', '53'], ['CV', '238'], ['CW', '599'],
    ['CY', '357'], ['CZ', '420'], ['DE', '49'], ['DJ', '253'], ['DK', '45'], ['DM', '1767'], ['DO', '1809'], ['DZ', '213'], ['EC', '593'],
    ['EE', '372'], ['EG', '20'], ['ER', '291'], ['ES', '34'], ['ET', '251'], ['FI', '358'], ['FJ', '679'], ['FK', '500'], ['FM', '691'], ['FO', '298'],
    ['FR', '33'], ['GA', '241'], ['GB', '44'], ['GD', '1473'], ['GE', '995'], ['GF', '594'], ['GH', '233'], ['GI', '350'], ['GL', '299'],
    ['GM', '220'], ['GN', '224'], ['GP', '590'], ['GQ', '240'], ['GR', '30'], ['GT', '502'], ['GU', '1671'], ['GW', '245'], ['GY', '592'],
    ['HK', '852'], ['HN', '504'], ['HR', '385'], ['HT', '509'], ['HU', '36'], ['ID', '62'], ['IE', '353'], ['IL', '972'], ['IN', '91'], ['IQ', '964'],
    ['IR', '98'], ['IS', '354'], ['IT', '39'], ['JM', '1876'], ['JO', '962'], ['JP', '81'], ['KE', '254'], ['KG', '996'], ['KH', '855'], ['KI', '686'],
    ['KM', '269'], ['KN', '1869'], ['KP', '850'], ['KR', '82'], ['KW', '965'], ['KY', '1345'], ['KZ', '7'], ['LA', '856'], ['LB', '961'],
    ['LC', '1758'], ['LI', '423'], ['LK', '94'], ['LR', '231'], ['LS', '266'], ['LT', '370'], ['LU', '352'], ['LV', '371'], ['LY', '218'],
    ['MA', '212'], ['MC', '377'], ['MD', '373'], ['ME', '382'], ['MG', '261'], ['MH', '692'], ['MK', '389'], ['ML', '223'], ['MM', '95'],
    ['MN', '976'], ['MO', '853'], ['MP', '1670'], ['MQ', '596'], ['MR', '222'], ['MS', '1664'], ['MT', '356'], ['MU', '230'], ['MV', '960'],
    ['MW', '265'], ['MX', '52'], ['MY', '60'], ['MZ', '258'], ['NA', '264'], ['NC', '687'], ['NE', '227'], ['NG', '234'], ['NI', '505'], ['NL', '31'],
    ['NO', '47'], ['NP', '977'], ['NR', '674'], ['NU', '683'], ['NZ', '64'], ['OM', '968'], ['PA', '507'], ['PE', '51'], ['PF', '689'], ['PG', '675'],
    ['PH', '63'], ['PK', '92'], ['PL', '48'], ['PR', '1787'], ['PS', '970'], ['PT', '351'], ['PW', '680'], ['PY', '595'], ['QA', '974'], ['RE', '262'],
    ['RO', '40'], ['RS', '381'], ['RU', '7'], ['RW', '250'], ['SA', '966'], ['SB', '677'], ['SC', '248'], ['SD', '249'], ['SE', '46'], ['SG', '65'],
    ['SI', '386'], ['SK', '421'], ['SL', '232'], ['SM', '378'], ['SN', '221'], ['SO', '252'], ['SR', '597'], ['SS', '211'], ['ST', '239'],
    ['SV', '503'], ['SX', '1721'], ['SY', '963'], ['SZ', '268'], ['TC', '1649'], ['TD', '235'], ['TG', '228'], ['TH', '66'], ['TJ', '992'],
    ['TL', '670'], ['TM', '993'], ['TN', '216'], ['TO', '676'], ['TR', '90'], ['TT', '1868'], ['TV', '688'], ['TW', '886'], ['TZ', '255'],
    ['UA', '380'], ['UG', '256'], ['US', '1'], ['UY', '598'], ['UZ', '998'], ['VC', '1784'], ['VE', '58'], ['VG', '1284'], ['VI', '1340'],
    ['VN', '84'], ['VU', '678'], ['WS', '685'], ['YE', '967'], ['ZA', '27'], ['ZM', '260'], ['ZW', '263'],
];
/** Two countries share a calling code; this one wins in regionOf. */
const PREFERRED = { '1': 'US', '7': 'RU' };
const DIAL_BY_REGION = new Map(DIAL_CODES);
/** The 1 to 3 digit country calling codes (area-code dials like 1684 count as "1"). */
const CALLING = new Set(DIAL_CODES.map(([, d]) => (d.length > 3 ? d.slice(0, 1) : d)));
/** The country calling code (1 to 3 digits, no "+") of an ISO region, or null when the region is unknown. */
export function callingCodeOf(region) {
    const d = DIAL_BY_REGION.get(region.trim().toUpperCase());
    return d === undefined ? null : d.length > 3 ? d.slice(0, 1) : d;
}
const ARABIC_INDIC = 0x0660, PERSIAN = 0x06f0;
function asciiDigits(s) {
    let out = '';
    for (const ch of s) {
        const c = ch.codePointAt(0);
        if (c >= ARABIC_INDIC && c <= ARABIC_INDIC + 9)
            out += String.fromCharCode(48 + c - ARABIC_INDIC);
        else if (c >= PERSIAN && c <= PERSIAN + 9)
            out += String.fromCharCode(48 + c - PERSIAN);
        else
            out += ch;
    }
    return out;
}
/** Splits "+9647501234567" into the calling code and the rest ("964", "7501234567"). null when the number is not "+" and digits or the calling code is unknown. */
export function splitCountry(e164) {
    if (!/^\+\d+$/u.test(e164))
        return null;
    const digits = e164.slice(1);
    for (let n = 1; n <= 3; n++) {
        const c = digits.slice(0, n);
        if (c.length === n && CALLING.has(c))
            return { calling: c, national: digits.slice(n) };
    }
    return null;
}
/** The ISO region of an E.164 number (longest dial code wins, so +1809… is DO and +1415… is US), or null when the calling code is unknown. */
export function regionOf(e164) {
    if (!/^\+\d+$/u.test(e164))
        return null;
    const digits = e164.slice(1);
    for (let n = 4; n >= 1; n--) {
        const code = digits.slice(0, n);
        if (code.length !== n)
            continue;
        const hits = DIAL_CODES.filter(([, d]) => d === code).map(([r]) => r);
        if (hits.length === 1)
            return hits[0];
        if (hits.length > 1)
            return PREFERRED[code] ?? hits[0];
    }
    return null;
}
/** Turns what a person typed (or what an address book holds) into E.164 and says whether it is a mobile. null = not a plausible number. */
export const parseNumber = (raw, region) => {
    let s = asciiDigits(raw).replace(/[ \t\u00A0.-]/gu, '');
    if (!/^[0-9+()]+$/u.test(s))
        return null;
    let international = false;
    if (s.startsWith('+')) {
        international = true;
        s = s.slice(1);
    }
    else if (s.startsWith('00')) {
        international = true;
        s = s.slice(2);
    }
    if (international) {
        const m = /^(\d{1,3})\(0\)/u.exec(s); // "+964 (0) 750 …": the inner 0 is not part of the number
        if (m && CALLING.has(m[1]))
            s = m[1] + s.slice(m[0].length);
    }
    s = s.replace(/[()]/gu, '');
    if (!/^\d+$/u.test(s))
        return null;
    let calling, national;
    if (international) {
        const sp = splitCountry('+' + s);
        if (!sp)
            return null;
        calling = sp.calling;
        national = sp.national;
    }
    else {
        const c = callingCodeOf(region);
        if (c === null)
            return null;
        calling = c;
        national = s.startsWith('0') ? s.slice(1) : s;
    }
    const total = calling.length + national.length;
    if (total < 8 || total > 15)
        return null;
    if (calling === '964') {
        if (national.startsWith('7'))
            return national.length === 10 ? { e164: '+' + calling + national, mobile: /^[3-9]$/u.test(national[1]) } : null;
        return national.length === 8 || national.length === 9 ? { e164: '+' + calling + national, mobile: false } : null;
    }
    return { e164: '+' + calling + national, mobile: true };
};
