/* GENERATED from nibras-backend/docs/guest/code/guest.ts — do not edit.
   Regenerate with: npm run guest:sync   (npm run guest:check fails when this copy is stale)
   One patch is applied by scripts/sync-guest-core.mjs: Buffer.from(...).toString('base64url') becomes the browser-safe base64url() below. */
/* eslint-disable no-control-regex -- the route and text rules name control characters on purpose (they are what they refuse) */
// Browser-safe replacement for Buffer.from(bytes).toString('base64url') (patched in by scripts/sync-guest-core.mjs).
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
function base64url(bytes) {
    let out = '';
    for (let i = 0; i < bytes.length; i += 3) {
        const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
        out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63];
        if (i + 1 < bytes.length)
            out += B64[(n >> 6) & 63];
        if (i + 2 < bytes.length)
            out += B64[n & 63];
    }
    return out;
}
const ok = (value) => ({ ok: true, value });
const fail = (code) => ({ ok: false, code });
export const GUEST = { signedIn: false };
export const MEMBER = { signedIn: true };
/** Every action that needs an account. An action that is in neither table is refused for everybody (fail closed). */
export const GATED_ACTIONS = {
    like: { replay: 'perform', kinds: ['reel', 'post'], copy: 'gate.like' },
    comment_like: { replay: 'perform', kinds: ['comment'], copy: 'gate.like' },
    follow: { replay: 'perform', kinds: ['profile', 'tag', 'store'], copy: 'gate.follow' },
    save: { replay: 'perform', kinds: ['reel', 'post', 'product'], copy: 'gate.save' },
    comment: { replay: 'reopen', kinds: ['reel', 'post', 'product'], copy: 'gate.comment' },
    reply: { replay: 'reopen', kinds: ['comment'], copy: 'gate.comment' },
    share_to_chat: { replay: 'reopen', kinds: ['reel', 'post', 'product', 'profile'], copy: 'gate.share' },
    message: { replay: 'reopen', kinds: ['profile', 'store'], copy: 'gate.message' },
    contact_seller: { replay: 'reopen', kinds: ['product', 'store'], copy: 'gate.message' },
    add_to_cart: { replay: 'reopen', kinds: ['product'], copy: 'gate.buy' },
    buy: { replay: 'reopen', kinds: ['product'], copy: 'gate.buy' },
    story_view: { replay: 'reopen', kinds: ['profile'], copy: 'gate.story' },
    create: { replay: 'reopen', kinds: [], copy: 'gate.create' },
    report: { replay: 'reopen', kinds: ['reel', 'post', 'comment', 'profile', 'product'], copy: 'gate.report' },
    block: { replay: 'none', kinds: ['profile'], copy: 'gate.generic' },
    mute: { replay: 'none', kinds: ['profile'], copy: 'gate.generic' },
};
/** Everything a guest may do without an account. Reading, searching, sharing a LINK, and device settings. */
export const OPEN_ACTIONS = [
    'view_reel', 'view_post', 'view_profile', 'view_product', 'view_store', 'view_tag', 'view_comments', 'search',
    'share_link', 'copy_link', 'set_language', 'set_theme', 'open_info', 'open_login', 'open_signup',
];
export const isGated = (a) => Object.prototype.hasOwnProperty.call(GATED_ACTIONS, a);
export const isOpen = (a) => OPEN_ACTIONS.includes(a);
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
function checkTarget(action, target) {
    const rule = GATED_ACTIONS[action];
    if (rule.kinds.length === 0)
        return target === null || target === undefined;
    if (!target)
        return false;
    return rule.kinds.includes(target.kind) && typeof target.id === 'string' && ID_RE.test(target.id);
}
/** The one place that answers "may this person do this now?". The server asks the same question; the app only uses it to decide what to show. */
export function decideAction(session, action, target) {
    if (isOpen(action))
        return { kind: 'allow' };
    if (!isGated(action))
        return { kind: 'deny', code: 'unknown_action' };
    if (!checkTarget(action, target))
        return { kind: 'deny', code: 'bad_target' };
    if (session.signedIn)
        return { kind: 'allow' };
    return { kind: 'gate', copy: GATED_ACTIONS[action].copy, action, target: target ?? null };
}
const R_ID = /^[A-Za-z0-9_-]{1,64}$/;
const R_USER = /^(?!.*\.\.)[a-z0-9][a-z0-9._]{1,28}[a-z0-9]$/; // same shape as a sign-up username: 3 to 30, no dot or underscore at the ends, no double dot
const R_TAG = /^[\p{L}\p{M}\p{N}_]{1,50}$/u;
export const ROUTES = [
    { screen: 'reels', seg: ['reels'], open: true },
    { screen: 'reel', seg: ['reels', R_ID], open: true },
    { screen: 'home', seg: ['home'], open: true },
    { screen: 'explore', seg: ['explore'], open: true },
    { screen: 'search', seg: ['search'], open: true },
    { screen: 'post', seg: ['p', R_ID], open: true },
    { screen: 'profile', seg: ['u', R_USER], open: true },
    { screen: 'tag', seg: ['tags', R_TAG], open: true },
    { screen: 'products', seg: ['shop'], open: true },
    { screen: 'product', seg: ['shop', R_ID], open: true },
    { screen: 'store', seg: ['store', R_ID], open: true },
    { screen: 'info', seg: ['about'], open: true },
    { screen: 'info', seg: ['terms'], open: true },
    { screen: 'info', seg: ['privacy'], open: true },
    { screen: 'info', seg: ['help'], open: true },
    { screen: 'followers', seg: ['u', R_USER, 'followers'], open: false },
    { screen: 'followers', seg: ['u', R_USER, 'following'], open: false },
    { screen: 'activity', seg: ['activity'], open: false },
    { screen: 'notifications', seg: ['notifications'], open: false },
    { screen: 'chats', seg: ['chats'], open: false },
    { screen: 'chat', seg: ['chats', R_ID], open: false },
    { screen: 'me', seg: ['me'], open: false },
    { screen: 'create', seg: ['create'], open: false },
    { screen: 'settings', seg: ['settings'], open: false },
    { screen: 'saved', seg: ['saved'], open: false },
    { screen: 'cart', seg: ['cart'], open: false },
];
export const SCREENS = Array.from(new Set(ROUTES.map(r => r.screen)));
/** Settings that need no account (language, theme) live on a separate guest settings sheet, not on the account settings screen. */
export const GUEST_SETTINGS = ['language', 'theme'];
export const FOCUS = ['comment', 'reply', 'message', 'cart', 'buy', 'report', 'share', 'story'];
export const FOCUS_OF = {
    comment: 'comment', reply: 'reply', message: 'message', contact_seller: 'message', add_to_cart: 'cart', buy: 'buy', report: 'report', share_to_chat: 'share', story_view: 'story',
};
export const SAFE_DEFAULT = '/reels';
/**
 * Turn any string into a known in-app route or null. Open-redirect defence (OWASP): the result is REBUILT from validated parts,
 * never echoed. Absolute URLs, //host, backslashes, user-info tricks, encoded slashes, dot segments, control and non-ASCII characters all fail.
 * Only the query key focus=<known value> survives. The fragment is dropped.
 */
export function parseRoute(raw, routes = ROUTES) {
    if (typeof raw !== 'string' || raw.length === 0 || raw.length > 300)
        return null;
    if (!/^[\x21-\x7e]+$/.test(raw) || raw.includes('\\'))
        return null;
    if (raw[0] !== '/')
        return null; // //host leaves an empty first segment, which is refused below
    const noFrag = raw.split('#')[0];
    const qi = noFrag.indexOf('?');
    const pathPart = qi === -1 ? noFrag : noFrag.slice(0, qi);
    const query = qi === -1 ? '' : noFrag.slice(qi + 1);
    const rawSegs = pathPart.split('/').slice(1);
    if (rawSegs.length > 4)
        return null;
    const segs = [];
    for (const s of rawSegs) {
        let d;
        try {
            d = decodeURIComponent(s);
        }
        catch {
            return null;
        }
        if (d.length === 0 || d === '.' || d === '..' || /[/\\\u0000-\u001f\u007f]/.test(d) || d.normalize('NFC') !== d)
            return null;
        segs.push(d);
    }
    const route = routes.find(r => r.seg.length === segs.length && r.seg.every((p, i) => typeof p === 'string' ? p === segs[i] : p.test(segs[i])));
    if (!route)
        return null;
    let focus = null;
    for (const pair of query.split('&')) {
        const [k, v] = pair.split('=');
        if (k === 'focus' && v !== undefined && FOCUS.includes(v))
            focus = v;
    }
    const path = '/' + segs.map(encodeURIComponent).join('/');
    return { screen: route.screen, open: route.open, path: focus ? `${path}?focus=${focus}` : path, focus };
}
/** For ?next=, ?returnTo= and stored intents. Anything unknown becomes the safe default. */
export const sanitizeReturnTo = (raw) => parseRoute(raw)?.path ?? SAFE_DEFAULT;
/** Opening a screen. Guests get the screen when it is public, otherwise the sign-up gate that returns here afterwards. */
export function accessFor(session, path) {
    const r = parseRoute(path);
    if (!r)
        return { kind: 'not_found' };
    if (r.open || session.signedIn)
        return { kind: 'open' };
    return { kind: 'gate', returnTo: r.path };
}
const TABS = ['reels', 'home', 'explore', 'chats', 'me'];
/** The first page. A link wins (a shared reel opens that reel). Otherwise guests land on Reels, members on their last tab. */
export function resolveLanding(i) {
    const link = i.deepLink ? parseRoute(i.deepLink) : null;
    if (link && (link.open || i.session.signedIn))
        return link.path;
    if (!i.session.signedIn)
        return '/reels';
    return TABS.includes(i.lastTab ?? '') ? `/${i.lastTab}` : '/home';
}
// ───────────────────────── intent: remember what they tried, finish it after sign-up ─────────────────────────
export const INTENT_TTL_MS = 30 * 60 * 1000;
const INTENT_SKEW_MS = 60 * 1000;
export function buildIntent(action, target, returnTo, now) {
    if (!isGated(action))
        return fail('unknown_action');
    if (!checkTarget(action, target))
        return fail('bad_target');
    if (!Number.isSafeInteger(now) || now < 0)
        return fail('bad_time');
    return ok({ v: 1, action, target: target ? { kind: target.kind, id: target.id } : null, returnTo: sanitizeReturnTo(returnTo), createdAt: now });
}
/** Read an intent back from storage or a link. Treat it as hostile input: rebuild it field by field. */
export function parseIntent(raw, now) {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw))
        return fail('shape');
    const o = raw;
    if (o.v !== 1)
        return fail('version');
    if (typeof o.action !== 'string' || !isGated(o.action))
        return fail('unknown_action');
    const t = o.target;
    let target = null;
    if (t !== null && t !== undefined) {
        if (typeof t !== 'object')
            return fail('bad_target');
        const tt = t;
        if (typeof tt.kind !== 'string' || typeof tt.id !== 'string')
            return fail('bad_target');
        target = { kind: tt.kind, id: tt.id };
    }
    if (!checkTarget(o.action, target))
        return fail('bad_target');
    if (typeof o.createdAt !== 'number' || !Number.isSafeInteger(o.createdAt))
        return fail('bad_time');
    if (o.createdAt > now + INTENT_SKEW_MS)
        return fail('from_the_future');
    if (now - o.createdAt > INTENT_TTL_MS)
        return fail('expired');
    if (typeof o.returnTo !== 'string' || sanitizeReturnTo(o.returnTo) !== o.returnTo)
        return fail('bad_return');
    return ok({ v: 1, action: o.action, target, returnTo: o.returnTo, createdAt: o.createdAt });
}
/** After sign-up or login. Only like, comment_like, follow and save are performed for the person; everything else just brings them back to the screen. */
export function planReplay(intent) {
    const rule = GATED_ACTIONS[intent.action];
    if (rule.replay === 'perform' && intent.target)
        return { perform: { action: intent.action, target: intent.target }, navigate: intent.returnTo };
    const focus = FOCUS_OF[intent.action];
    const base = intent.returnTo.split('?')[0];
    return { perform: null, navigate: focus ? `${base}?focus=${focus}` : base };
}
// ───────────────────────── the soft nudge (a suggestion, never a wall) ─────────────────────────
export const REEL_VIEW_MIN_MS = 1500;
export const countsAsView = (visibleMs) => Number.isFinite(visibleMs) && visibleMs >= REEL_VIEW_MIN_MS;
export const NUDGE = { softAfter: 8, softEvery: 10, cooldownMs: 3 * 60 * 1000, backoffAfterDismissals: 3, backoffEvery: 20, hardWallPerDay: null };
export const NUDGE_START = { day: '', viewedToday: 0, sinceNudge: 0, lastNudgeAt: null, dismissals: 0 };
/** Call once per counted reel view. `today` is a local date "YYYY-MM-DD". Returns the new state and what to show. */
export function onReelViewed(s, today, now, cfg = NUDGE) {
    const base = s.day === today ? s : { ...s, day: today, viewedToday: 0, sinceNudge: 0 };
    const viewedToday = base.viewedToday + 1;
    const sinceNudge = base.sinceNudge + 1;
    if (cfg.hardWallPerDay !== null && viewedToday > cfg.hardWallPerDay)
        return { state: { ...base, viewedToday, sinceNudge }, show: 'hard' };
    const every = base.lastNudgeAt === null ? cfg.softAfter : base.dismissals >= cfg.backoffAfterDismissals ? cfg.backoffEvery : cfg.softEvery;
    const cooled = base.lastNudgeAt === null || now - base.lastNudgeAt >= cfg.cooldownMs;
    if (sinceNudge >= every && cooled)
        return { state: { ...base, viewedToday, sinceNudge: 0, lastNudgeAt: now }, show: 'soft' };
    return { state: { ...base, viewedToday, sinceNudge }, show: 'none' };
}
export const onNudgeDismissed = (s) => ({ ...s, dismissals: s.dismissals + 1 });
/** Signing up or tapping "Not now" for the day resets nothing else. A signed-in session never calls this. */
// ───────────────────────── guest device id (random, not fingerprinting) ─────────────────────────
export const GUEST_ID_RE = /^[A-Za-z0-9_-]{22}$/;
export const isValidGuestId = (s) => typeof s === 'string' && GUEST_ID_RE.test(s);
/** 16 random bytes from the platform CSPRNG (crypto.getRandomValues / SecureRandom). Never derived from the device, the network or the account. */
export function generateGuestId(random16) {
    if (random16.length !== 16)
        return fail('need_16_bytes');
    return ok(base64url(random16));
}
export const SIGNALS = { maxEvents: 200, maxTagsPerEvent: 5, minCompletion: 0.5, maxCompletion: 2, minViews: 2, maxTopics: 8 };
const SIGNAL_TAG = /^[\p{L}\p{M}\p{N}_]{1,50}$/u;
/** Runs on the device only. The result is sent to the server only after sign-up, and only if the person taps "Use what I watched". */
export function topicsFromWatch(events) {
    const score = new Map();
    const views = new Map();
    for (const e of events.slice(-SIGNALS.maxEvents)) {
        if (!(e.durationMs > 0) || !Number.isFinite(e.watchedMs) || e.watchedMs < 0 || !Number.isFinite(e.durationMs))
            continue;
        const completion = Math.min(SIGNALS.maxCompletion, e.watchedMs / e.durationMs);
        if (completion < SIGNALS.minCompletion)
            continue;
        const seen = new Set();
        for (const raw of e.tags) {
            const t = raw.normalize('NFC').trim().toLowerCase();
            if (!SIGNAL_TAG.test(t))
                continue;
            seen.add(t);
            if (seen.size >= SIGNALS.maxTagsPerEvent)
                break;
        }
        for (const t of seen) {
            score.set(t, (score.get(t) ?? 0) + completion);
            views.set(t, (views.get(t) ?? 0) + 1);
        }
    }
    return [...score.keys()].filter(t => (views.get(t) ?? 0) >= SIGNALS.minViews)
        .sort((a, b) => (score.get(b) - score.get(a)) || (a < b ? -1 : a > b ? 1 : 0))
        .slice(0, SIGNALS.maxTopics);
}
export const GUEST_CONFIG = { minorsVisibleToGuests: false };
/** Fail closed: anything not exactly the good value hides the thing. */
export function ownerGuestVisible(o, cfg = GUEST_CONFIG) {
    return o.suspended === false && o.deleted === false && o.isPrivate === false && o.guestVisible === true && o.flagged === false
        && (o.ageGroup === 'adult' || (o.ageGroup === 'minor' && cfg.minorsVisibleToGuests));
}
export function itemGuestVisible(i, o, now, cfg = GUEST_CONFIG) {
    if (!ownerGuestVisible(o, cfg))
        return false;
    const liveStatus = i.kind === 'product' ? i.status === 'active' || i.status === 'sold_out' : i.status === 'published';
    return liveStatus && i.deleted === false && i.moderation === 'clean' && i.audience === 'everyone' && i.ageRestricted === false
        && i.publishedAt !== null && i.publishedAt <= now && (i.expiresAt === null || i.expiresAt > now);
}
/** Search engines get the same content as guests, minus anything that opted out. Never more. */
export function itemIndexable(i, o, now, cfg = GUEST_CONFIG) {
    return itemGuestVisible(i, o, now, cfg) && o.searchIndexable === true && i.noindex === false && o.ageGroup === 'adult';
}
// ───────────────────────── public profile: an allow-list, never "the user row minus a few fields" ─────────────────────────
export const PUBLIC_PROFILE_KEYS = ['id', 'username', 'displayName', 'avatarUrl', 'bio', 'verified', 'followersCount', 'followingCount', 'postsCount'];
const clean = (s) => s.normalize('NFC').replace(/[\p{Cc}\p{Zl}\p{Zp}\u200B\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/gu, ' ').replace(/\s+/gu, ' ').trim();
const count = (n) => (typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : 0);
export function toPublicProfile(row, cfg = GUEST_CONFIG) {
    const owner = {
        suspended: row.suspended, deleted: row.deleted, isPrivate: row.isPrivate, guestVisible: row.guestVisible,
        ageGroup: row.ageGroup, flagged: row.flagged, searchIndexable: row.searchIndexable,
    };
    if (!ownerGuestVisible(owner, cfg))
        return fail('not_public');
    if (typeof row.id !== 'string' || !R_ID.test(row.id))
        return fail('bad_id');
    if (typeof row.username !== 'string' || !R_USER.test(row.username))
        return fail('bad_username');
    const av = typeof row.avatarUrl === 'string' && row.avatarUrl.length <= 500 && /^https:\/\/[^\s]+$/.test(row.avatarUrl) ? row.avatarUrl : null;
    return ok({
        id: row.id, username: row.username,
        displayName: typeof row.displayName === 'string' ? Array.from(clean(row.displayName)).slice(0, 80).join('') : row.username,
        avatarUrl: av,
        bio: typeof row.bio === 'string' ? Array.from(clean(row.bio)).slice(0, 300).join('') : '',
        verified: row.verified === true,
        followersCount: count(row.followersCount), followingCount: count(row.followingCount), postsCount: count(row.postsCount),
    });
}
export const GUEST_BUDGETS = {
    page: { perIp: 120, perDevice: 60, perIpNoDevice: 40, windowMs: 60_000 },
    detail: { perIp: 240, perDevice: 120, perIpNoDevice: 80, windowMs: 60_000 },
    search: { perIp: 40, perDevice: 20, perIpNoDevice: 12, windowMs: 60_000 },
    comments: { perIp: 120, perDevice: 60, perIpNoDevice: 40, windowMs: 60_000 },
};
/** Sliding window. A refused request is NOT recorded, so waiting always works. */
export function slidingWindow(stamps, now, max, windowMs) {
    const live = stamps.filter(t => t > now - windowMs && t <= now);
    if (live.length >= max) {
        const oldest = Math.min(...live);
        return { allowed: false, remaining: 0, retryAfterMs: Math.max(1, oldest + windowMs - now), stamps: live };
    }
    return { allowed: true, remaining: max - live.length - 1, retryAfterMs: 0, stamps: [...live, now] };
}
/** The IP counter always applies. The device counter applies only when the guest id is valid; rotating guest ids never lifts the IP limit. */
export function decideGuestBudget(kind, ipStamps, deviceStamps, now) {
    const b = GUEST_BUDGETS[kind];
    const ip = slidingWindow(ipStamps, now, deviceStamps === null ? b.perIpNoDevice : b.perIp, b.windowMs);
    const dev = deviceStamps === null ? null : slidingWindow(deviceStamps, now, b.perDevice, b.windowMs);
    const allowed = ip.allowed && (dev === null || dev.allowed);
    const retryAfterMs = allowed ? 0 : Math.max(ip.retryAfterMs, dev?.retryAfterMs ?? 0);
    return allowed ? { allowed, retryAfterMs, ipStamps: ip.stamps, deviceStamps: dev ? dev.stamps : null } : { allowed, retryAfterMs, ipStamps: ipStamps.filter(t => t > now - b.windowMs), deviceStamps: deviceStamps ? deviceStamps.filter(t => t > now - b.windowMs) : null };
}
const GUEST_CACHE = {
    reels_page: 'public, max-age=0, s-maxage=30, stale-while-revalidate=120', reel: 'public, max-age=0, s-maxage=60, stale-while-revalidate=300',
    post: 'public, max-age=0, s-maxage=60, stale-while-revalidate=300', profile: 'public, max-age=0, s-maxage=60, stale-while-revalidate=300',
    profile_posts: 'public, max-age=0, s-maxage=60, stale-while-revalidate=300', products: 'public, max-age=0, s-maxage=60, stale-while-revalidate=300',
    product: 'public, max-age=0, s-maxage=60, stale-while-revalidate=300', tag: 'public, max-age=0, s-maxage=60, stale-while-revalidate=300',
    comments: 'public, max-age=0, s-maxage=30, stale-while-revalidate=120', search: 'public, max-age=0, s-maxage=30', sitemap: 'public, max-age=0, s-maxage=3600',
};
/** Any request that carries credentials gets a private, uncacheable answer, because it may contain viewer fields (likedByMe, followsYou). */
export function cachePolicy(endpoint, hasCredentials) {
    if (hasCredentials)
        return { cacheControl: 'private, no-store', vary: 'Authorization, Cookie', setCookieAllowed: true };
    return { cacheControl: GUEST_CACHE[endpoint], vary: 'Accept-Encoding', setCookieAllowed: false };
}
/** Fields that exist only for a signed-in viewer. A guest response never contains any of them. */
export const VIEWER_FIELDS = ['likedByMe', 'savedByMe', 'followedByMe', 'followsMe', 'blockedByMe', 'myVote', 'canComment', 'canMessage'];
export function stripViewerFields(value) {
    if (Array.isArray(value))
        return value.map(stripViewerFields);
    if (value !== null && typeof value === 'object') {
        const out = {};
        for (const [k, v] of Object.entries(value))
            if (!VIEWER_FIELDS.includes(k))
                out[k] = stripViewerFields(v);
        return out;
    }
    return value;
}
