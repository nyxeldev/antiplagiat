"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { api, ApiError } from "../lib/client-api";
import type { LocalizedName } from "../lib/localized-name";
import { IconLoader } from "./icons";
import Home from "./home/Home";
import AppShell from "./shell/AppShell";
import { useTheme } from "./theme/ThemeProvider";
const SessionContext = createContext<() => void>(() => {});
export const useSessionExpired = () => useContext(SessionContext);
export type User = {
  id: string; username: string; role: string; can_submit_to_corpus?: boolean;
  kafedra_id?: string | null; kafedra_nomi?: LocalizedName | null;
  full_name?: string | null; created_at?: string; has_avatar?: boolean;
  theme?: "light" | "dark" | "system" | null; locale?: "uz" | "en" | "ru" | "ar" | null;
  // Client-only cache-buster, stamped fresh on every /auth/me fetch -- the
  // avatar URL itself never changes, so without this an <img> that already
  // loaded it would keep showing the old bytes after an upload/removal.
  avatar_version?: number;
};
const UserContext = createContext<User | null>(null);
export const useUser = () => useContext(UserContext);
// Unlike useSessionExpired() (a hard "you are logged out"), this re-fetches
// /auth/me in place -- full_name/username/avatar changes never invalidate
// the session itself, so the nav/profile should just pick up the new value,
// not force a full re-login the way change-password's forced logout does.
const RefreshContext = createContext<() => void>(() => {});
export const useRefreshUser = () => useContext(RefreshContext);
export default function AccountShell({ children }: { children: ReactNode }) {
  const t = useTranslations("session");
  const locale = useLocale();
  const { choice: themeChoice } = useTheme();
  const [user, setUser] = useState<User | null>(null); const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  const [loginName, setLoginName] = useState(""); const [password, setPassword] = useState("");
  const epoch = useRef(0); const mutation = useRef(false);
  const expired = useCallback(() => { epoch.current++; setUser(null); setError(t("expired")); }, [t]);
  useEffect(() => {
    let alive = true;
    async function check() {
      if (mutation.current) return;
      const current = ++epoch.current;
      try { const result = await api("/auth/me"); if (alive && current === epoch.current) { applyUser(result.user); setError(null); } }
      catch (e) { if (alive && current === epoch.current) { if (e instanceof ApiError && e.status === 401) setUser(null); else setError(e instanceof Error ? e.message : "Session tekshirilmadi."); } }
      finally { if (alive && current === epoch.current) setLoading(false); }
    }
    void check(); window.addEventListener("focus", check); window.addEventListener("pageshow", check);
    return () => { alive = false; window.removeEventListener("focus", check); window.removeEventListener("pageshow", check); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const refreshUser = useCallback(async () => {
    if (mutation.current) return;
    const current = ++epoch.current;
    try { const result = await api("/auth/me"); if (current === epoch.current) applyUser(result.user); }
    catch { /* a real session problem surfaces on the next natural check (focus/pageshow/any API call) */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // --- Ko'rinish va til: the active theme/language is already applied to
  // this browser the moment the user picks it (ThemeProvider/next-intl's own
  // Link), from ANY page -- the switchers live on the home screen and
  // throughout the app, not just /profile. This mirrors that choice to the
  // account from here, at the top of the authenticated tree, so it is never
  // missed just because /profile happens not to be mounted.
  //
  // "Already synced with" used to live in a useRef -- which does stop a
  // fresh `user` landing from immediately overwriting its own just-fetched
  // theme/locale with whatever this browser happens to be showing right now
  // (devlog/2026-12-23.md's original bug). But a REAL switch, made via
  // next-intl's own <Link locale=...>, changes the URL's [locale] segment,
  // which remounts this entire component (confirmed live: a fresh GET
  // /auth/me fires on every switch) -- wiping that ref right back to
  // "whatever locale/theme is active now", i.e. the one just switched TO,
  // so the sync effect below always finds "already in sync" and the switch
  // is silently never persisted. localStorage survives that remount (it is
  // keyed to the browser tab, not to this component's lifetime), so it is
  // used here instead -- seeded to the current value once, on this
  // browser's very first load, then genuinely only updated by a later
  // switch.
  function readSynced(key: string): string | null {
    try { return window.localStorage.getItem(key); } catch { return null; }
  }
  function writeSynced(key: string, value: string) {
    try { window.localStorage.setItem(key, value); } catch { /* storage unavailable (private mode etc.) -- sync just degrades to "always POST" */ }
  }
  // Mirrors of themeChoice/locale, always current even inside a callback
  // whose own closure was captured on an earlier render (check()/refreshUser()
  // below are each only (re)created once, via an empty useCallback/useEffect
  // dependency list) -- applyUser is called from inside those, so it reads
  // through .current rather than closing over themeChoice/locale directly,
  // to avoid seeding localStorage with a stale value on a later call.
  const liveThemeChoice = useRef(themeChoice); liveThemeChoice.current = themeChoice;
  const liveLocale = useRef(locale); liveLocale.current = locale;
  function applyUser(nextUser: User) {
    if (readSynced("antiplagiat:theme-synced") === null) writeSynced("antiplagiat:theme-synced", liveThemeChoice.current);
    if (readSynced("antiplagiat:locale-synced") === null) writeSynced("antiplagiat:locale-synced", liveLocale.current);
    setUser({ ...nextUser, avatar_version: Date.now() });
  }
  useEffect(() => {
    if (!user || readSynced("antiplagiat:theme-synced") === themeChoice) return;
    writeSynced("antiplagiat:theme-synced", themeChoice);
    api("/auth/theme", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ theme: themeChoice }) })
      .then(refreshUser).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [themeChoice, user]);
  useEffect(() => {
    if (!user || readSynced("antiplagiat:locale-synced") === locale) return;
    writeSynced("antiplagiat:locale-synced", locale);
    api("/auth/locale", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ locale }) })
      .then(refreshUser).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locale, user]);
  async function login(event: FormEvent) {
    event.preventDefault(); if (mutation.current) return; mutation.current = true; epoch.current++; setBusy(true); setError(null);
    try {
      await api("/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: loginName, password }) });
      // /auth/login's own response is the minimal login() shape; fetch the
      // full self-profile (full_name/has_avatar/...) the same way every
      // later refresh does, rather than duplicating get_profile's fields here.
      const profile = await api("/auth/me");
      applyUser(profile.user);
    }
    catch (e) { setError(e instanceof Error ? e.message : t("loginFailed")); }
    finally { setPassword(""); mutation.current = false; setBusy(false); }
  }
  async function logout() {
    if (mutation.current) return; mutation.current = true; epoch.current++; setBusy(true); setError(null);
    try { await api("/auth/logout", { method: "POST" }); setUser(null); }
    catch (e) { if (e instanceof ApiError && e.status === 401) setUser(null); else setError(e instanceof Error ? e.message : t("logoutFailed")); } finally { mutation.current = false; setBusy(false); }
  }
  if (loading) return (
    <div role="status" style={{ display: "grid", placeItems: "center", minHeight: "100svh", color: "var(--text-3)", gap: "0.75rem" }}>
      <IconLoader style={{ width: "1.75rem", height: "1.75rem", animation: "spin 0.9s linear infinite" }} />
      <span style={{ fontSize: "var(--fs-sm)" }}>{t("checking")}</span>
    </div>
  );
  if (!user) return <Home loginName={loginName} password={password} busy={busy} error={error}
    onLoginName={setLoginName} onPassword={setPassword} onSubmit={login} />;
  return <SessionContext.Provider value={expired}><RefreshContext.Provider value={refreshUser}><UserContext.Provider value={user}>
    <AppShell user={user} onLogout={logout} busy={busy} error={error}><div key={user.id}>{children}</div></AppShell>
  </UserContext.Provider></RefreshContext.Provider></SessionContext.Provider>;
}
