/* =========================================================
   Auth context — current user, sign in/up/out, route guard.
   Replaces the old hardcoded ME. The current user comes from
   the login response and /users/me.
   ========================================================= */
/* eslint-disable react-refresh/only-export-components */
import React from 'react'
import { holdsRole } from '../lib/roles.js'
import { setProfileLanguage } from '../lib/uiLang.js'
import { Navigate, useLocation } from 'react-router-dom'
import { api, session, adapters } from '../api/index.js'
import { BootScreen } from '../components/states.jsx'
import { useOnboardingResume } from '../components/nibras/onboarding/useOnboardingResume.js'

const AuthCtx = React.createContext(null)
export const useAuth = () => React.useContext(AuthCtx)

export function AuthProvider({ children }) {
  const [user, setUser] = React.useState(() => adapters.meFrom(session.getUser()))
  /* PERF: with a cached user the app can render at once — GET /me refreshes it in the background, and a dead session
     still ends the same way it always did (the first 401 triggers the refresh path → ika:auth-expired → /login).
     Waiting for /me before the first screen put a whole network round trip on the critical path of every reload. */
  /* PERF note (measured, reverted): rendering at once with the cached user — `useState(!isAuthed() || !!getUser())` —
     removes one round trip from first paint, but GET /me then changes the user after the first layout and the profile
     and chat screens shift by 0.12–0.23 CLS (UI-audit gate ≤ 0.1). Keep waiting for /me unless the cached user is
     made layout-equivalent to the fresh one. */
  const [ready, setReady] = React.useState(!session.isAuthed())   // ready once we know auth state
  const refreshTimer = React.useRef(null)

  // Proactive refresh (§18.2): rotate the token ~60s before it expires so it
  // never lapses mid-request, rescheduling from each refresh's own expiresIn.
  // (The reactive 401 interceptor in http.js is the safety net if this misses.)
  const scheduleRefresh = React.useCallback(function schedule(expiresIn) {
    clearTimeout(refreshTimer.current)
    const secs = Math.max(30, (Number(expiresIn) || 3600) - 60)
    refreshTimer.current = setTimeout(() => {
      api.auth.refresh()
        .then(res => schedule(res?.expiresIn))            // chain the next one (self-ref, stays stable)
        .catch(() => { /* dead session → reactive path / endSession handles it */ })
    }, secs * 1000)
  }, [])

  // On boot, if a token exists, refresh the current user + arm the refresh timer.
  React.useEffect(() => {
    if (!session.isAuthed()) { setReady(true); return }
    let alive = true
    api.auth.me()
      .then(u => { if (alive && u) setUser(u) })
      .catch(() => { /* keep cached user if /me unavailable */ })
      .finally(() => { if (alive) setReady(true) })
    scheduleRefresh()
    return () => { alive = false }
  }, [scheduleRefresh])

  // "Automatic" UI language follows the reader's profile language (EN | AR | KU) once it is known.
  React.useEffect(() => { setProfileLanguage(user?.contentLanguage || null) }, [user?.contentLanguage])

  // The index.html boot splash stays up until auth state is known, then
  // cross-fades into the first real view (or is removed by its own failsafe).
  React.useEffect(() => { if (ready) window.__ikaSplashDone?.() }, [ready])

  // The HTTP layer fires this when a refresh fails / token is revoked (§18.2,
  // §18.9 TOKEN_REVOKED): drop the user so RequireAuth bounces to /login.
  React.useEffect(() => {
    const onExpired = () => { clearTimeout(refreshTimer.current); setUser(null) }
    window.addEventListener('ika:auth-expired', onExpired)
    return () => { window.removeEventListener('ika:auth-expired', onExpired); clearTimeout(refreshTimer.current) }
  }, [])

  const adopt = (user, expiresIn) => { setUser(user || adapters.meFrom(session.getUser())); scheduleRefresh(expiresIn) }

  /* Returns the MFA challenge instead of a session when the account has 2FA on
     (the response carries mfaRequired + a short-lived mfaToken and no tokens at
     all). The caller shows a code screen and finishes with completeTwoFactor —
     signedIn stays false in between, which is the honest state. */
  const login = async (fields) => {
    const res = await api.auth.login(fields)
    if (res?.mfaRequired) return res
    adopt(res.user, res.expiresIn)
    return res
  }
  /** Redeem the challenge with a TOTP or recovery code → real session. */
  const completeTwoFactor = async ({ mfaToken, code }) => {
    const { user, expiresIn } = await api.auth.loginTwoFactor({ mfaToken, code })
    adopt(user, expiresIn)
  }
  /* A finished phone sign-up (POST /signup/complete) hands back the same AuthResponse as a sign-in: keep it exactly the same way. */
  const completeSignup = async (authResponse) => { const { user, expiresIn } = api.auth.adopt(authResponse); adopt(user, expiresIn) }
  const logout = async () => { clearTimeout(refreshTimer.current); await api.auth.logout(); setUser(null) }
  const logoutEverywhere = async () => { clearTimeout(refreshTimer.current); await api.auth.logoutAll(); setUser(null) }            // §8.5
  const refreshUser = async () => { try { const u = await api.auth.me(); if (u) setUser(u) } catch { /* keep current */ } }

  const value = { user, ready, signedIn: session.isAuthed(), login, completeTwoFactor, completeSignup, logout, logoutEverywhere, refreshUser, setUser }
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>
}

/** Wrap protected routes — redirects to /login when not authed. */
export function RequireAuth({ children }) {
  const { signedIn, ready } = useAuth()
  const loc = useLocation()
  /* Phone sign-up (steps 7-11): a person whose onboarding was left unfinished is taken back to that step once per session. */
  useOnboardingResume(ready && signedIn)
  if (!ready) return <BootScreen/>   /* usually covered by the index.html splash */
  if (!signedIn) return <Navigate to="/login" state={{ from: loc }} replace/>
  return children
}

/* -------------------------------------------------------------
   PLATFORM roles. Not to be confused with a conversation role
   (OWNER/ADMIN/MEMBER inside one group) — that one is per-room
   and lives on the conversation object.

   One helper (lib/roles.js), so two hand-rolled gates can't drift
   apart. Compared case-insensitively — the role arrives from two
   places (the login response and /users/me). There are two roles,
   USER and ADMIN; anything else from an older server reads as USER.
   ------------------------------------------------------------- */
export const PLATFORM_ADMIN_ROLES = ['ADMIN']

/* Two platform roles only (USER | ADMIN — see lib/roles.js). A legacy role string from an older server reads as USER. */
export function hasRole(user, ...roles) { return holdsRole(user, ...roles) }

export const isPlatformAdmin = (user) => hasRole(user, PLATFORM_ADMIN_ROLES)

/** Role gate for a route. A rights refusal is FINAL — it renders the refusal
 *  in place rather than redirecting (a redirect reads as "wrong address" when
 *  the truth is "not your door"), and offers no Retry, matching how every
 *  admin-only panel already answers a 403. */
export function RequireRole({ roles, children }) {
  const { user, ready } = useAuth()
  if (!ready) return <BootScreen/>   /* usually covered by the index.html splash */
  if (!hasRole(user, roles)) {
    return (
      <div className="main center"><div className="col-main">
        <div className="t-error" style={{ paddingTop:64 }}>
          <p>This area is for platform administrators.</p>
          <p className="muted text-sm" style={{ marginTop:8 }}>
            Your account doesn’t have that role. Nothing to retry — ask an administrator if you need access.
          </p>
        </div>
      </div></div>
    )
  }
  return children
}
