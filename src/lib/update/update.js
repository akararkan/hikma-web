/* GENERATED from nibras-backend/docs/update/code/update.ts — do not edit.
   Regenerate with: npm run update:sync   (npm run update:check fails when this copy is stale)
   No patch is applied: the source uses no Node API, so it is browser-safe as it is. */
// update.ts — when and how to ask a person to update the Nibras app (iOS, Android, web). Pure functions.
// No network, no storage, no clock (the caller passes "now"). The Spring Boot port must match golden.json.
// Words: "force" = the person cannot continue without updating. "soft" = a sheet they may close. "nudge" = a quiet line in Settings, no sheet.
const ok = (value) => ({ ok: true, value });
const fail = (code) => ({ ok: false, code });
export const PLATFORMS = ['ios', 'android', 'web'];
export const LANGS = ['ckb', 'ar', 'kmr', 'en'];
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const VERSION_RE = /^(0|[1-9]\d{0,4})(\.(0|[1-9]\d{0,4})){0,3}$/;
/** 1 to 4 numbers separated by dots: "14", "1.4", "1.4.2", "1.4.2.7". No letters, no prerelease, no leading zeros. Anything else is null. */
export function parseVersion(raw) {
    if (typeof raw !== 'string' || !VERSION_RE.test(raw))
        return null;
    return raw.split('.').map(Number);
}
/** Number by number, missing parts count as 0: 1.2 equals 1.2.0, and 1.10 is newer than 1.9. Returns -1, 0 or 1. */
export function compareVersions(a, b) {
    const n = Math.max(a.length, b.length);
    for (let i = 0; i < n; i++) {
        const d = (a[i] ?? 0) - (b[i] ?? 0);
        if (d !== 0)
            return d < 0 ? -1 : 1;
    }
    return 0;
}
const NOTE_MAX = 140, NOTES_PER_LANG = 5, BLOCKED_MAX = 50;
const cleanNote = (s) => Array.from(s.normalize('NFC').replace(/[\p{Cc}\p{Zl}\p{Zp}\u200B\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/gu, ' ').replace(/\s+/gu, ' ').trim()).slice(0, NOTE_MAX).join('');
/** Read the policy from the server as hostile input. Anything wrong: no policy (the app keeps the last good one and never blocks). The result is rebuilt field by field. */
export function parsePolicy(raw, platform) {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw))
        return fail('shape');
    const o = raw;
    if (o.platform !== platform)
        return fail('platform');
    const latest = parseVersion(o.latest);
    if (!latest)
        return fail('latest');
    const min = parseVersion(o.minSupported);
    if (!min)
        return fail('min_supported');
    if (compareVersions(min, latest) > 0)
        return fail('min_above_latest');
    let recommended = null;
    if (o.recommended !== null && o.recommended !== undefined) {
        const r = parseVersion(o.recommended);
        if (!r || compareVersions(r, latest) > 0)
            return fail('recommended');
        recommended = o.recommended;
    }
    const blocked = [];
    if (o.blocked !== undefined) {
        if (!Array.isArray(o.blocked) || o.blocked.length > BLOCKED_MAX)
            return fail('blocked');
        for (const b of o.blocked) {
            const v = parseVersion(b);
            if (!v)
                return fail('blocked');
            if (compareVersions(v, latest) >= 0)
                return fail('blocked_latest'); // a blocked version must be older than the latest
            blocked.push(b);
        }
    }
    let nextMin = null;
    if (o.nextMin !== null && o.nextMin !== undefined) {
        const n = o.nextMin;
        const v = parseVersion(n.version);
        if (!v || compareVersions(v, latest) > 0 || typeof n.after !== 'number' || !Number.isSafeInteger(n.after) || n.after < 0)
            return fail('next_min');
        nextMin = { version: n.version, after: n.after };
    }
    let minOs = null;
    if (o.minOs !== null && o.minOs !== undefined) {
        if (!parseVersion(o.minOs))
            return fail('min_os');
        minOs = o.minOs;
    }
    if (typeof o.rolloutPercent !== 'number' || !Number.isInteger(o.rolloutPercent) || o.rolloutPercent < 0 || o.rolloutPercent > 100)
        return fail('rollout');
    const notes = {};
    if (o.notes !== undefined) {
        if (typeof o.notes !== 'object' || o.notes === null || Array.isArray(o.notes))
            return fail('notes');
        const n = o.notes;
        for (const l of LANGS) {
            const v = n[l];
            if (v === undefined)
                continue;
            if (!Array.isArray(v) || v.some(x => typeof x !== 'string'))
                return fail('notes');
            const lines = v.map(cleanNote).filter(x => x.length > 0).slice(0, NOTES_PER_LANG);
            if (lines.length)
                notes[l] = lines;
        }
    }
    return ok({ platform, latest: o.latest, recommended, minSupported: o.minSupported, blocked, nextMin, minOs, rolloutPercent: o.rolloutPercent, requireVersionHeader: o.requireVersionHeader === true, notes });
}
/** The "what's new" lines in the person's language, then English, then any other language. */
export function pickNotes(notes, lang) {
    const order = [lang, 'en', ...LANGS];
    for (const l of order) {
        if (!LANGS.includes(l))
            continue;
        const n = notes[l];
        if (n && n.length)
            return n;
    }
    return [];
}
// ───────────────────────── staged rollout ─────────────────────────
export const INSTALL_ID_RE = /^[A-Za-z0-9_-]{22}$/;
/** FNV-1a over the ASCII text "<installId>|<version>", then mod 100. The same install gets the same answer for one version, and a new version reshuffles. */
export function rolloutBucket(installId, version) {
    let h = 0x811c9dc5;
    const s = `${installId}|${version}`;
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h % 100;
}
export function inRollout(installId, version, percent) {
    if (percent >= 100)
        return true;
    if (installId === null || !INSTALL_ID_RE.test(installId))
        return false;
    return rolloutBucket(installId, version) < percent;
}
export const UPDATE_START = { snoozedVersion: null, snoozeUntil: 0, snoozeCount: 0, skippedVersion: null, lastSoftAt: null };
export const SOFT_COOLDOWN_MS = 12 * HOUR;
export const MAX_SNOOZE_MS = 7 * DAY;
export const SNOOZE_MS = [DAY, 3 * DAY, 7 * DAY];
const none = (reason) => ({ level: 'none', reason, target: null, canUpdate: true, canSkip: false, canSnooze: false, deadline: null, defer: false });
/** One answer to "should this person be asked to update, and how hard?" Fail open: bad input never blocks anybody. */
export function decideUpdate(inst, policy, state, ctx) {
    const cur = parseVersion(inst.version), latest = parseVersion(policy.latest), min = parseVersion(policy.minSupported);
    if (!cur || !latest || !min || inst.platform !== policy.platform || !Number.isFinite(ctx.now))
        return none('invalid_input');
    const next = policy.nextMin ? parseVersion(policy.nextMin.version) : null;
    const nextActive = next !== null && policy.nextMin.after <= ctx.now;
    const blocked = policy.blocked.some(b => { const v = parseVersion(b); return v !== null && compareVersions(v, cur) === 0; });
    const belowMin = compareVersions(cur, min) < 0;
    const belowNext = nextActive && compareVersions(cur, next) < 0;
    const must = blocked || belowMin || belowNext;
    if (compareVersions(cur, latest) >= 0)
        return none(must ? 'invalid_input' : 'up_to_date');
    const os = parseVersion(inst.osVersion), minOs = parseVersion(policy.minOs);
    const canUpdate = !(os && minOs && compareVersions(os, minOs) < 0);
    const mk = (level, reason, o = {}) => ({ level, reason, target: policy.latest, canUpdate, canSkip: false, canSnooze: false, deadline: null, defer: ctx.busy, ...o });
    if (must) {
        if (!canUpdate)
            return mk('force', 'os_unsupported');
        if (inst.platform !== 'web' && ctx.store === 'missing')
            return mk('force', 'store_not_ready', { canUpdate: false });
        return mk('force', blocked ? 'blocked' : belowMin ? 'below_min' : 'scheduled_min');
    }
    if (!canUpdate)
        return none('os_unsupported');
    if (!inRollout(inst.installId, policy.latest, policy.rolloutPercent))
        return none('not_in_rollout');
    if (inst.platform !== 'web' && ctx.store !== 'confirmed')
        return none('store_not_ready');
    const rec = parseVersion(policy.recommended);
    const deadline = next !== null && compareVersions(cur, next) < 0 ? // (an active deadline below `next` was already forced above)
        policy.nextMin.after : null;
    const soft = (rec !== null && compareVersions(cur, rec) < 0) || deadline !== null;
    if (!soft && state.skippedVersion === policy.latest)
        return none('skipped');
    const left = state.snoozeUntil - ctx.now;
    if (state.snoozedVersion === policy.latest && left > 0 && left <= MAX_SNOOZE_MS)
        return none('snoozed');
    const since = state.lastSoftAt === null ? Infinity : ctx.now - state.lastSoftAt;
    if (soft && since >= 0 && since < SOFT_COOLDOWN_MS)
        return none('cooldown');
    return mk(soft ? 'soft' : 'nudge', soft ? 'recommended' : 'available', { canSkip: !soft, canSnooze: true, deadline });
}
/** The person tapped "Later" (or closed the sheet). 1 day, then 3, then 7. A new target version starts again. A near deadline shortens it, but never below 1 hour. */
export function afterLater(state, version, now, deadline) {
    const count = state.snoozedVersion === version ? state.snoozeCount : 0;
    let ms = SNOOZE_MS[Math.min(count, SNOOZE_MS.length - 1)];
    if (deadline !== null)
        ms = Math.max(HOUR, Math.min(ms, deadline - DAY - now));
    return { ...state, snoozedVersion: version, snoozeCount: count + 1, snoozeUntil: now + ms };
}
export const afterSkip = (state, version) => ({ ...state, skippedVersion: version });
export const afterSoftShown = (state, now) => ({ ...state, lastSoftAt: now });
export const CHECK_MIN_MS = { launch: HOUR, foreground: 6 * HOUR, manual: 0, api_upgrade_required: 0 };
export function shouldCheckPolicy(trigger, lastCheckedAt, now) {
    if (lastCheckedAt === null || lastCheckedAt > now)
        return true;
    return now - lastCheckedAt >= CHECK_MIN_MS[trigger];
}
/** Run on every API request that carries the X-App-Version header. Answer HTTP 426 with code upgrade_required when allow is false. */
export function serverGate(clientVersion, policy, now) {
    const v = parseVersion(clientVersion);
    const min = parseVersion(policy.minSupported);
    const next = policy.nextMin ? parseVersion(policy.nextMin.version) : null;
    const nextActive = next !== null && policy.nextMin.after <= now;
    const effective = nextActive && compareVersions(next, min) > 0 ? policy.nextMin.version : policy.minSupported;
    if (!v)
        return policy.requireVersionHeader ? { allow: false, code: 'upgrade_required', minVersion: effective } : { allow: true };
    if (policy.blocked.some(b => { const x = parseVersion(b); return x !== null && compareVersions(x, v) === 0; }))
        return { allow: false, code: 'upgrade_required', minVersion: policy.latest };
    if (compareVersions(v, parseVersion(effective)) < 0)
        return { allow: false, code: 'upgrade_required', minVersion: effective };
    return { allow: true };
}
/** The app builds store links itself from its own ids. A link sent by the server is never opened. */
export function storeLink(platform, ids) {
    if (platform === 'ios') {
        if (!/^\d{6,12}$/.test(ids.appleId))
            return fail('bad_apple_id');
        return ok({ primary: `itms-apps://apps.apple.com/app/id${ids.appleId}`, fallback: `https://apps.apple.com/app/id${ids.appleId}` });
    }
    if (platform === 'android') {
        if (ids.androidPackage.length > 150 || !/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/.test(ids.androidPackage))
            return fail('bad_package');
        return ok({ primary: `market://details?id=${ids.androidPackage}`, fallback: `https://play.google.com/store/apps/details?id=${ids.androidPackage}` });
    }
    return fail('no_store');
}
/** Which Google Play in-app flow to start. Play's own priority number is not read: the server policy is the single source of truth. A soft sheet never uses the blocking flow. */
export function androidFlow(level, play) {
    if (level === 'none')
        return 'none';
    if (level === 'force')
        return play.immediateAllowed ? 'immediate' : play.flexibleAllowed ? 'flexible' : 'store';
    return play.flexibleAllowed ? 'flexible' : 'store';
}
/** version.json: two whole numbers. build = the deployed build number, minBuild = the oldest build allowed to keep running. */
export function parseWebVersion(raw) {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw))
        return fail('shape');
    const o = raw;
    const okInt = (n) => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
    if (!okInt(o.build))
        return fail('build');
    if (!okInt(o.minBuild) || o.minBuild > o.build)
        return fail('min_build');
    return ok({ build: o.build, minBuild: o.minBuild });
}
export const WEB_UPDATE_START = { snoozedBuild: null, snoozeUntil: 0 };
export const WEB_SNOOZE_MS = HOUR;
export const WEB_POLL_MIN_MS = 5 * 60_000;
export function decideWebUpdate(current, latest, state, ctx) {
    const bad = (n) => !Number.isSafeInteger(n) || n < 0;
    if (bad(current) || bad(latest.build) || bad(latest.minBuild) || !Number.isFinite(ctx.now))
        return { level: 'none', reason: 'invalid_input', target: null, defer: false };
    if (current >= latest.build)
        return { level: 'none', reason: 'up_to_date', target: null, defer: false };
    const defer = ctx.busy || ctx.hidden;
    if (current < latest.minBuild)
        return { level: 'force', reason: 'below_min', target: latest.build, defer };
    const left = state.snoozeUntil - ctx.now;
    if (state.snoozedBuild === latest.build && left > 0 && left <= WEB_SNOOZE_MS)
        return { level: 'none', reason: 'snoozed', target: null, defer: false };
    return { level: 'soft', reason: 'available', target: latest.build, defer };
}
export const afterWebLater = (build, now) => ({ snoozedBuild: build, snoozeUntil: now + WEB_SNOOZE_MS });
/** Poll version.json only while the tab is visible, and not more often than every 5 minutes. */
export function shouldPollWeb(lastPolledAt, now, visible) {
    if (!visible)
        return false;
    if (lastPolledAt === null || lastPolledAt > now)
        return true;
    return now - lastPolledAt >= WEB_POLL_MIN_MS;
}
export const CHUNK_RELOAD_GAP_MS = 5 * 60_000;
/** A page chunk failed to load after a deploy. Reload once on our own; a second failure within 5 minutes (or a busy person) gets the update prompt instead. This stops reload loops. */
export function chunkErrorAction(lastReloadAt, now, busy) {
    if (busy)
        return 'prompt';
    if (lastReloadAt === null || lastReloadAt > now || now - lastReloadAt >= CHUNK_RELOAD_GAP_MS)
        return 'reload';
    return 'prompt';
}
