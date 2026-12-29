/* GENERATED from nibras-mobile/packages/signup-core/src/libphoneParser.ts — do not edit.
   Regenerate with: npm run signup:sync   (npm run signup:check fails when this copy is stale) */
import { parseNumber as builtinParse } from './phoneParser.js';
/** Digits (ASCII, Arabic-Indic, Persian), separators and "+" only. The library alone would also pull a number out of surrounding text. */
const PLAIN = /^[\s\u00A0\d\u0660-\u0669\u06F0-\u06F9+().-]+$/u;
export function libphoneNumberParser(lib, fallback = builtinParse) {
    return (raw, region) => {
        try {
            if (!PLAIN.test(raw))
                return null;
            const p = lib.parsePhoneNumberFromString(raw, region.trim().toUpperCase());
            if (!p || p.ext || !p.isValid()) {
                const b = fallback(raw, region);
                return b !== null && !b.mobile ? b : null;
            }
            const t = p.getType();
            return { e164: p.number, mobile: t === 'MOBILE' || t === 'FIXED_LINE_OR_MOBILE' };
        }
        catch {
            return fallback(raw, region);
        }
    };
}
