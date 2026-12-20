"use client";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, ApiError } from "../../../lib/client-api";
import { localizedName } from "../../../lib/localized-name";
import { useRefreshUser, useSessionExpired, useUser } from "../../account-shell";
import { useAvatarUrl } from "../../use-avatar-url";
import { IconKey, IconLogout, IconMonitor, IconTrash, IconUpload, IconUser } from "../../icons";
import { Pop, Rise } from "../../motion";
import { Alert, Avatar, Badge, Button, Card, EmptyState, Field, Input, PasswordInput, Skeleton } from "../../ui/primitives";
import { ConfirmDialog } from "../../ui/Dialog";
import { Dropzone } from "../../ui/Dropzone";
import { LanguageSwitcher } from "../../theme/LanguageSwitcher";
import { ThemeToggle } from "../../theme/ThemeToggle";
import { useTheme } from "../../theme/ThemeProvider";
import pageStyles from "../../page.module.css";
import styles from "./profile.module.css";

const AVATAR_TYPES = /^image\/(png|jpeg|webp)$/;
const MAX_AVATAR_BYTES = 1024 * 1024;

type Session = { created_at: string; expires_at: string; is_current: boolean };

export default function ProfilePage() {
  const t = useTranslations("profile");
  const tCommon = useTranslations("common");
  const tTheme = useTranslations("theme");
  const tLanguage = useTranslations("language");
  const locale = useLocale();
  const user = useUser();
  const expired = useSessionExpired();
  const refreshUser = useRefreshUser();
  const { choice: themeChoice } = useTheme();

  const ROLE_LABEL: Record<string, string> = {
    talaba: t("roles.talaba"), ustoz: t("roles.ustoz"), kafedra_mudiri: t("roles.kafedra_mudiri"),
    admin: t("roles.admin"), super_admin: t("roles.super_admin"),
  };

  // --- To'liq ism ---
  const [fullName, setFullName] = useState(user?.full_name ?? "");
  // Re-sync the draft whenever the server value changes under us (e.g. after
  // refreshUser()) -- adjusted during render, not in an effect, so it never
  // causes an extra commit (see https://react.dev/learn/you-might-not-need-an-effect).
  const [nameSyncedWith, setNameSyncedWith] = useState(user?.full_name ?? null);
  const [nameBusy, setNameBusy] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [nameSaved, setNameSaved] = useState(false);
  const nameInFlight = useRef(false);

  // --- Profil rasmi ---
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const [removeBusy, setRemoveBusy] = useState(false);
  const avatarInFlight = useRef(false);
  const avatarUrl = useAvatarUrl(user);

  // --- Login ---
  const [username, setUsername] = useState(user?.username ?? "");
  const [usernameSyncedWith, setUsernameSyncedWith] = useState(user?.username ?? "");
  const [userBusy, setUserBusy] = useState(false);
  const [userError, setUserError] = useState<string | null>(null);
  const [userSaved, setUserSaved] = useState(false);
  const userInFlight = useRef(false);

  // --- Parol ---
  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordDone, setPasswordDone] = useState(false);
  const passwordInFlight = useRef(false);

  // --- Faol sessiyalar ---
  const [sessionData, setSessionData] = useState<{ items: Session[] } | null>(null);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [sessionVersion, setSessionVersion] = useState(0);
  const [revoking, setRevoking] = useState(false);
  const [revokeBusy, setRevokeBusy] = useState(false);

  // --- Ko'rinish va til: the active theme/language is already applied to
  // this browser the moment the user picks it (ThemeProvider/next-intl's own
  // Link); here we only mirror that choice to the account, the same
  // fire-and-forget way every other `set_*` field on this page is persisted.
  const themeSyncedWith = useRef<string | null>(user?.theme ?? null);
  const localeSyncedWith = useRef<string | null>(user?.locale ?? null);
  useEffect(() => {
    if (!user || themeSyncedWith.current === themeChoice) return;
    themeSyncedWith.current = themeChoice;
    api("/auth/theme", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ theme: themeChoice }) })
      .then(refreshUser).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [themeChoice, user]);
  useEffect(() => {
    if (!user || localeSyncedWith.current === locale) return;
    localeSyncedWith.current = locale;
    api("/auth/locale", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ locale }) })
      .then(refreshUser).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locale, user]);

  useEffect(() => {
    const controller = new AbortController();
    api("/auth/sessions", { signal: controller.signal })
      .then(result => { setSessionData(result); setSessionError(null); })
      .catch(e => {
        if (controller.signal.aborted) return;
        if (e instanceof ApiError && e.status === 401) expired();
        else setSessionError(e instanceof Error ? e.message : t("errorSessionsLoad"));
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionVersion, expired]);

  if (!user) return null;
  if (user.full_name !== nameSyncedWith) { setNameSyncedWith(user.full_name ?? null); setFullName(user.full_name ?? ""); }
  if (user.username !== usernameSyncedWith) { setUsernameSyncedWith(user.username); setUsername(user.username); }
  const unchangedName = fullName.trim() === (user.full_name ?? "");
  const unchangedUsername = username === user.username;
  const otherSessionCount = sessionData ? sessionData.items.filter(s => !s.is_current).length : 0;

  async function submitName(event: FormEvent) {
    event.preventDefault();
    if (nameInFlight.current || unchangedName) return;
    nameInFlight.current = true; setNameBusy(true); setNameError(null); setNameSaved(false);
    try {
      await api("/auth/full-name", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ full_name: fullName }) });
      refreshUser(); setNameSaved(true); setTimeout(() => setNameSaved(false), 3000);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) expired();
      else setNameError(e instanceof Error ? e.message : t("errorFullName"));
    } finally { nameInFlight.current = false; setNameBusy(false); }
  }

  function pick(files: File[]) {
    const picked = files[0]; if (!picked) return;
    if (!AVATAR_TYPES.test(picked.type)) { setAvatarError(t("avatarErrorType")); return; }
    if (picked.size > MAX_AVATAR_BYTES) { setAvatarError(t("avatarErrorSize")); return; }
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setAvatarError(null); setFile(picked); setPreviewUrl(URL.createObjectURL(picked));
  }

  function cancelPick() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setFile(null); setPreviewUrl(null); setAvatarError(null);
  }

  async function upload() {
    if (!file || avatarInFlight.current) return;
    avatarInFlight.current = true; setAvatarBusy(true); setAvatarError(null);
    const body = new FormData(); body.append("file", file);
    try {
      await api("/auth/avatar", { method: "POST", body });
      cancelPick(); refreshUser();
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) expired();
      else setAvatarError(e instanceof Error ? e.message : t("avatarErrorUpload"));
    } finally { avatarInFlight.current = false; setAvatarBusy(false); }
  }

  async function removeAvatar() {
    setRemoveBusy(true); setAvatarError(null);
    try {
      await api("/auth/avatar", { method: "DELETE" });
      setRemoving(false); refreshUser();
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) expired();
      else setAvatarError(e instanceof Error ? e.message : t("avatarErrorRemove"));
    } finally { setRemoveBusy(false); }
  }

  async function submitUsername(event: FormEvent) {
    event.preventDefault();
    if (userInFlight.current || unchangedUsername) return;
    userInFlight.current = true; setUserBusy(true); setUserError(null); setUserSaved(false);
    try {
      await api("/auth/username", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username }) });
      refreshUser(); setUserSaved(true); setTimeout(() => setUserSaved(false), 3000);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) expired();
      else setUserError(e instanceof Error ? e.message : t("errorUsername"));
    } finally { userInFlight.current = false; setUserBusy(false); }
  }

  async function submitPassword(event: FormEvent) {
    event.preventDefault();
    if (!oldPassword || !newPassword || passwordInFlight.current) return;
    if (newPassword !== confirmPassword) { setPasswordError(t("passwordMismatch")); return; }
    passwordInFlight.current = true; setPasswordBusy(true); setPasswordError(null);
    try {
      await api("/auth/change-password", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ old_password: oldPassword, new_password: newPassword }),
      });
      setPasswordDone(true);
      setTimeout(expired, 1800);
    } catch (e) {
      setPasswordError(e instanceof ApiError && e.status === 401 ? t("passwordWrongCurrent")
        : e instanceof Error ? e.message : t("errorPassword"));
    } finally { passwordInFlight.current = false; setPasswordBusy(false); }
  }

  async function revokeOthers() {
    setRevokeBusy(true); setSessionError(null);
    try {
      await api("/auth/sessions/revoke-others", { method: "POST" });
      setRevoking(false); setSessionData(null); setSessionVersion(v => v + 1);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) expired();
      else setSessionError(e instanceof Error ? e.message : t("errorSessionsRevoke"));
    } finally { setRevokeBusy(false); }
  }

  return <Rise><Card>
    <div className={pageStyles.sectionHeading}><h2>{t("heading")}</h2></div>
    <div className={styles.identity}>
      <Avatar size="4.5rem" src={previewUrl ?? avatarUrl} fallback={<IconUser />} />
      <div>
        <p className={pageStyles.muted}>{t("loginLabel")} <strong>{user.username}</strong> · {t("roleLabel")} <strong>{ROLE_LABEL[user.role] ?? user.role}</strong></p>
        {user.kafedra_nomi && <p className={pageStyles.muted}>{t("kafedraLabel")} <strong>{localizedName(user.kafedra_nomi, locale)}</strong></p>}
        {user.created_at && <p className={pageStyles.muted}>{t("registeredLabel")} {new Date(user.created_at).toLocaleDateString(locale)}</p>}
      </div>
    </div>

    <form onSubmit={submitName} className={styles.inlineForm}>
      <Field label={t("fullNameLabel")} htmlFor="profile-full-name" hint={t("fullNameHint")}>
        <Input id="profile-full-name" maxLength={120} value={fullName} disabled={nameBusy}
          placeholder={user.username} onChange={e => setFullName(e.target.value)} />
      </Field>
      <Pop show={!!nameError}>{nameError && <Alert variant="error">{nameError}</Alert>}</Pop>
      <Pop show={nameSaved}>{nameSaved && <Alert variant="success">{t("saved")}</Alert>}</Pop>
      <div style={{ display: "flex", justifyContent: "flex-end" }}>
        <Button type="submit" loading={nameBusy} disabled={unchangedName}>{t("save")}</Button>
      </div>
    </form>

    <div className={styles.divider}>
      <h3 className={styles.subHeading}>{t("avatarHeading")}</h3>
      <div className={styles.avatarActions}>
        {!file ? (
          <>
            <Dropzone label={t("avatarDropLabel")} hint={t("avatarDropHint")}
              accept="image/png,image/jpeg,image/webp" onFiles={pick} />
            {user.has_avatar && <Button variant="secondary" icon={<IconTrash />} onClick={() => setRemoving(true)}>{t("avatarRemoveButton")}</Button>}
          </>
        ) : (
          <>
            <p className={pageStyles.muted}>{file.name}</p>
            <div style={{ display: "flex", gap: "var(--sp-3)" }}>
              <Button variant="secondary" onClick={cancelPick} disabled={avatarBusy}>{tCommon("cancel")}</Button>
              <Button icon={<IconUpload />} loading={avatarBusy} onClick={upload}>{t("avatarUploadButton")}</Button>
            </div>
          </>
        )}
        <Pop show={!!avatarError}>{avatarError && <Alert variant="error">{avatarError}</Alert>}</Pop>
      </div>
    </div>

    <div className={styles.divider}>
      <div className={styles.twoCol}>
        <form onSubmit={submitUsername} className={styles.formGrid}>
          <h3 className={styles.subHeading}>{t("usernameHeading")}</h3>
          <Field label={t("usernameLabel")} htmlFor="profile-username" hint={t("usernameHint")}>
            <Input id="profile-username" required minLength={3} maxLength={64} pattern="[a-z0-9][a-z0-9_.\-]{2,63}"
              value={username} disabled={userBusy} onChange={e => setUsername(e.target.value)} />
          </Field>
          <Pop show={!!userError}>{userError && <Alert variant="error">{userError}</Alert>}</Pop>
          <Pop show={userSaved}>{userSaved && <Alert variant="success">{t("usernameSaved")}</Alert>}</Pop>
          <div style={{ display: "flex", justifyContent: "flex-end" }}>
            <Button type="submit" loading={userBusy} disabled={!username.trim() || unchangedUsername}>{t("save")}</Button>
          </div>
        </form>

        <form onSubmit={submitPassword} className={styles.formGrid}>
          <h3 className={styles.subHeading}>{t("passwordHeading")}</h3>
          {passwordDone ? (
            <Alert variant="success">{t("passwordChanged")}</Alert>
          ) : (<>
            <Field label={t("passwordOldLabel")} htmlFor="profile-old-password">
              <PasswordInput id="profile-old-password" required autoComplete="current-password" value={oldPassword} disabled={passwordBusy}
                onChange={e => setOldPassword(e.target.value)} />
            </Field>
            <Field label={t("passwordNewLabel")} htmlFor="profile-new-password" hint={t("passwordNewHint")}>
              <PasswordInput id="profile-new-password" required autoComplete="new-password" value={newPassword} disabled={passwordBusy}
                onChange={e => setNewPassword(e.target.value)} />
            </Field>
            <Field label={t("passwordConfirmLabel")} htmlFor="profile-confirm-password">
              <PasswordInput id="profile-confirm-password" required autoComplete="new-password" value={confirmPassword} disabled={passwordBusy}
                onChange={e => setConfirmPassword(e.target.value)} />
            </Field>
            <Pop show={!!passwordError}>{passwordError && <Alert variant="error">{passwordError}</Alert>}</Pop>
            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <Button type="submit" icon={<IconKey />} loading={passwordBusy}
                disabled={!oldPassword || !newPassword || !confirmPassword}>{t("passwordSubmit")}</Button>
            </div>
          </>)}
        </form>
      </div>
    </div>

    <div className={styles.divider}>
      <h3 className={styles.subHeading}>{t("appearanceHeading")}</h3>
      <p className={pageStyles.muted} style={{ marginTop: 0 }}>{t("appearanceDescription")}</p>
      <div className={styles.appearanceRow}>
        <div className={styles.appearanceCol}>
          <span>{tTheme("label")}</span>
          <ThemeToggle />
        </div>
        <div className={styles.appearanceCol}>
          <span>{tLanguage("label")}</span>
          <LanguageSwitcher />
        </div>
      </div>
    </div>

    <div className={styles.divider}>
      <div className={styles.subHeadingRow}>
        <h3>{t("sessionsHeading")}</h3>
        {!!otherSessionCount && <Button variant="secondary" icon={<IconLogout />} onClick={() => setRevoking(true)}>{t("sessionsRevokeButton")}</Button>}
      </div>
      {sessionError && <Alert variant="error">{sessionError}</Alert>}
      {!sessionData && !sessionError && <div className={styles.sessionList} role="status" aria-label={t("sessionsLoadingLabel")}>
        {[0, 1].map(i => <Skeleton key={i} height="3.25rem" style={{ borderRadius: "var(--r-md)" }} />)}
      </div>}
      {sessionData && (!sessionData.items.length
        ? <EmptyState icon={<IconMonitor />} title={t("sessionsEmptyTitle")} description={t("sessionsEmptyDescription")} />
        : <div className={styles.sessionList}>
            {sessionData.items.map((session, index) => (
              <div key={index} className={styles.sessionItem}>
                <IconMonitor />
                <div className={styles.sessionMeta}>
                  <div>{new Date(session.created_at).toLocaleString(locale)}</div>
                  <div className={pageStyles.muted}>{t("sessionsExpiresLabel")} {new Date(session.expires_at).toLocaleString(locale)}</div>
                </div>
                {session.is_current && <Badge variant="accent">{t("sessionsCurrent")}</Badge>}
              </div>
            ))}
          </div>)}
    </div>

    <ConfirmDialog open={removing} onClose={() => setRemoving(false)} onConfirm={removeAvatar}
      title={t("confirmRemoveAvatarTitle")} confirmLabel={t("confirmRemoveAvatarLabel")} busy={removeBusy}
      description={t("confirmRemoveAvatarDescription")} />
    <ConfirmDialog open={revoking} onClose={() => setRevoking(false)} onConfirm={revokeOthers}
      title={t("confirmRevokeTitle")} confirmLabel={t("confirmRevokeLabel")} busy={revokeBusy}
      description={t("confirmRevokeDescription")} />
  </Card></Rise>;
}
