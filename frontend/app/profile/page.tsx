"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, ApiError } from "../../lib/client-api";
import { useRefreshUser, useSessionExpired, useUser } from "../account-shell";
import { useAvatarUrl } from "../use-avatar-url";
import {
  IconCheck, IconKey, IconLock, IconLogout, IconMonitor, IconPencil, IconTrash, IconUser,
} from "../icons";
import { Pop } from "../motion";
import { Alert, Avatar, Badge, Button, EmptyState, Field, IconButton, Input, PasswordInput, Skeleton } from "../ui/primitives";
import { ConfirmDialog } from "../ui/Dialog";

const ROLE_META: Record<string, { label: string; cls: string }> = {
  talaba: { label: "Talaba", cls: "role-talaba" },
  ustoz: { label: "Ustoz", cls: "role-ustoz" },
  kafedra_mudiri: { label: "Kafedra mudiri", cls: "role-mudir" },
  admin: { label: "Administrator", cls: "role-admin" },
  super_admin: { label: "Super admin", cls: "role-super" },
};
const AVATAR_TYPES = /^image\/(png|jpeg|webp)$/;
const MAX_AVATAR_BYTES = 1024 * 1024;

type Session = { created_at: string; expires_at: string; is_current: boolean };

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", gap: 16, padding: "14px 0", borderBottom: "1px solid var(--border-subtle)" }}>
      <dt className="t-bs c-3" style={{ flex: "none" }}>{label}</dt>
      <dd style={{ margin: 0, textAlign: "right" }} className="t-lab c-1">{value}</dd>
    </div>
  );
}

export default function ProfilePage() {
  const user = useUser();
  const expired = useSessionExpired();
  const refreshUser = useRefreshUser();

  // --- To'liq ism ---
  const [editingName, setEditingName] = useState(false);
  const [fullName, setFullName] = useState(user?.full_name ?? "");
  // Re-sync the draft whenever the server value changes under us (e.g. after
  // refreshUser()) -- adjusted during render, not in an effect, so it never
  // causes an extra commit (see https://react.dev/learn/you-might-not-need-an-effect).
  const [nameSyncedWith, setNameSyncedWith] = useState(user?.full_name ?? null);
  const [nameBusy, setNameBusy] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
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
  const fileInputRef = useRef<HTMLInputElement>(null);

  // --- Login ---
  const [editingUsername, setEditingUsername] = useState(false);
  const [username, setUsername] = useState(user?.username ?? "");
  const [usernameSyncedWith, setUsernameSyncedWith] = useState(user?.username ?? "");
  const [userBusy, setUserBusy] = useState(false);
  const [userError, setUserError] = useState<string | null>(null);
  const userInFlight = useRef(false);

  // --- Parol ---
  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordError, setPasswordError] = useState<{ field: "old" | "new" | "form"; message: string } | null>(null);
  const [passwordDone, setPasswordDone] = useState(false);
  const passwordInFlight = useRef(false);

  // --- Faol sessiyalar ---
  const [sessionData, setSessionData] = useState<{ items: Session[] } | null>(null);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [sessionVersion, setSessionVersion] = useState(0);
  const [revoking, setRevoking] = useState(false);
  const [revokeBusy, setRevokeBusy] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    api("/auth/sessions", { signal: controller.signal })
      .then(result => { setSessionData(result); setSessionError(null); })
      .catch(e => {
        if (controller.signal.aborted) return;
        if (e instanceof ApiError && e.status === 401) expired();
        else setSessionError(e instanceof Error ? e.message : "Sessiyalar ro‘yxati olinmadi.");
      });
    return () => controller.abort();
  }, [sessionVersion, expired]);

  if (!user) return null;
  if (user.full_name !== nameSyncedWith) { setNameSyncedWith(user.full_name ?? null); setFullName(user.full_name ?? ""); }
  if (user.username !== usernameSyncedWith) { setUsernameSyncedWith(user.username); setUsername(user.username); }
  const unchangedName = fullName.trim() === (user.full_name ?? "");
  const unchangedUsername = username === user.username;
  const otherSessionCount = sessionData ? sessionData.items.filter(s => !s.is_current).length : 0;
  const roleMeta = ROLE_META[user.role] ?? { label: user.role, cls: "role-talaba" };
  const displayName = user.full_name || user.username;

  // Real backend rules only (backend/manage.py weak_password_reason +
  // auth.change_password) -- a checklist item never claims an enforcement
  // the server doesn't actually apply.
  const pwChecks = [
    { label: "Kamida 8 ta belgi", ok: newPassword.length >= 8 },
    { label: "Faqat raqamlardan iborat emas", ok: newPassword.length > 0 && !/^\d+$/.test(newPassword) },
    { label: "Login bilan bir xil emas", ok: newPassword.length > 0 && newPassword.toLocaleLowerCase("uz-UZ") !== user.username.toLocaleLowerCase("uz-UZ") },
  ];

  async function submitName(event: FormEvent) {
    event.preventDefault();
    if (nameInFlight.current || unchangedName) { setEditingName(false); return; }
    nameInFlight.current = true; setNameBusy(true); setNameError(null);
    try {
      await api("/auth/full-name", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ full_name: fullName }) });
      refreshUser(); setEditingName(false);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) expired();
      else setNameError(e instanceof Error ? e.message : "To‘liq ism saqlanmadi.");
    } finally { nameInFlight.current = false; setNameBusy(false); }
  }

  function pick(picked: File | undefined) {
    if (!picked) return;
    if (!AVATAR_TYPES.test(picked.type)) { setAvatarError("Faqat PNG, JPEG yoki WEBP rasm tanlang."); return; }
    if (picked.size > MAX_AVATAR_BYTES) { setAvatarError("Rasm 1 MiB dan oshmasligi kerak."); return; }
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setAvatarError(null); setFile(picked); setPreviewUrl(URL.createObjectURL(picked));
  }

  function cancelPick() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setFile(null); setPreviewUrl(null); setAvatarError(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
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
      else setAvatarError(e instanceof Error ? e.message : "Rasm yuklanmadi.");
    } finally { avatarInFlight.current = false; setAvatarBusy(false); }
  }

  async function removeAvatar() {
    setRemoveBusy(true); setAvatarError(null);
    try {
      await api("/auth/avatar", { method: "DELETE" });
      setRemoving(false); refreshUser();
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) expired();
      else setAvatarError(e instanceof Error ? e.message : "Rasm o‘chirilmadi.");
    } finally { setRemoveBusy(false); }
  }

  async function submitUsername(event: FormEvent) {
    event.preventDefault();
    if (userInFlight.current || unchangedUsername) { setEditingUsername(false); return; }
    userInFlight.current = true; setUserBusy(true); setUserError(null);
    try {
      await api("/auth/username", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username }) });
      refreshUser(); setEditingUsername(false);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) expired();
      else setUserError(e instanceof Error ? e.message : "Login o‘zgartirilmadi.");
    } finally { userInFlight.current = false; setUserBusy(false); }
  }

  async function submitPassword(event: FormEvent) {
    event.preventDefault();
    if (!oldPassword || !newPassword || passwordInFlight.current) return;
    if (newPassword !== confirmPassword) { setPasswordError({ field: "new", message: "Yangi parollar bir xil emas." }); return; }
    passwordInFlight.current = true; setPasswordBusy(true); setPasswordError(null);
    try {
      await api("/auth/change-password", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ old_password: oldPassword, new_password: newPassword }),
      });
      setPasswordDone(true);
      setTimeout(expired, 1800);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setPasswordError({ field: "old", message: "Joriy parol noto‘g‘ri." });
      else setPasswordError({ field: "form", message: e instanceof Error ? e.message : "Parol o‘zgartirilmadi." });
    } finally { passwordInFlight.current = false; setPasswordBusy(false); }
  }

  async function revokeOthers() {
    setRevokeBusy(true); setSessionError(null);
    try {
      await api("/auth/sessions/revoke-others", { method: "POST" });
      setRevoking(false); setSessionData(null); setSessionVersion(v => v + 1);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) expired();
      else setSessionError(e instanceof Error ? e.message : "Amal bajarilmadi.");
    } finally { setRevokeBusy(false); }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
      <div className="page-hd">
        <div className="ttl"><h1 className="t-h1">Profil</h1><p className="t-bl c-2 pretty">Shaxsiy ma’lumotlaringiz va hisob xavfsizligi.</p></div>
      </div>

      <div style={{ display: "flex", gap: 24, alignItems: "flex-start", flexWrap: "wrap" }}>
        <section className="card" style={{ flex: "1 1 360px", minWidth: 0, overflow: "hidden" }}>
          <div className="bg-girih-brand" style={{ height: 96, backgroundColor: "var(--lapis-50)" }} />
          <div style={{ padding: "0 24px 24px", marginTop: -36, display: "flex", flexDirection: "column", gap: 16 }}>
            <div style={{ display: "flex", alignItems: "flex-end", gap: 12 }}>
              <Avatar size="lg" src={previewUrl ?? avatarUrl} name={displayName} fallback={<IconUser />}
                style={{ boxShadow: "0 0 0 4px #fff", background: "var(--lapis-600)", color: "#fff" }} />
              <div style={{ display: "flex", gap: 8, paddingBottom: 4 }}>
                {!file ? (
                  <>
                    <Button type="button" variant="secondary" className="btn-sm" onClick={() => fileInputRef.current?.click()}>Rasmni almashtirish</Button>
                    {user.has_avatar && <IconButton variant="secondary" className="btn-sm" label="Rasmni olib tashlash" icon={<IconTrash className="ic ic-16" />} onClick={() => setRemoving(true)} />}
                    <input ref={fileInputRef} type="file" accept="image/png,image/jpeg,image/webp" style={{ display: "none" }}
                      onChange={e => pick(e.target.files?.[0])} />
                  </>
                ) : (
                  <>
                    <Button type="button" variant="secondary" className="btn-sm" onClick={cancelPick} disabled={avatarBusy}>Bekor qilish</Button>
                    <Button type="button" className="btn-sm" loading={avatarBusy} onClick={upload}>Yuklash</Button>
                  </>
                )}
              </div>
            </div>
            <Pop show={!!avatarError}>{avatarError && <Alert variant="error" compact>{avatarError}</Alert>}</Pop>

            {!editingName ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <h2 className="t-h2">{displayName}</h2>
                  <IconButton className="btn-sm" label="To‘liq ismni tahrirlash" icon={<IconPencil className="ic ic-16" />}
                    onClick={() => setEditingName(true)} />
                </div>
                <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  <span className={`role ${roleMeta.cls}`}>{roleMeta.label}</span>
                  {user.kafedra_nomi && <span className="t-bs c-3">{user.kafedra_nomi}</span>}
                </div>
              </div>
            ) : (
              <form onSubmit={submitName} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <Field label="To‘liq ism" htmlFor="profile-full-name" hint="Bo‘sh qoldirilsa, login ko‘rsatiladi.">
                  <Input id="profile-full-name" maxLength={120} autoFocus value={fullName} disabled={nameBusy}
                    placeholder={user.username} onChange={e => setFullName(e.target.value)} />
                </Field>
                <Pop show={!!nameError}>{nameError && <Alert variant="error" compact>{nameError}</Alert>}</Pop>
                <div style={{ display: "flex", gap: 8 }}>
                  <Button type="submit" className="btn-sm" loading={nameBusy}>Saqlash</Button>
                  <Button type="button" variant="secondary" className="btn-sm" disabled={nameBusy}
                    onClick={() => { setFullName(user.full_name ?? ""); setNameError(null); setEditingName(false); }}>Bekor qilish</Button>
                </div>
              </form>
            )}

            <dl style={{ margin: "8px 0 0" }}>
              {!editingUsername ? (
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, padding: "14px 0", borderBottom: "1px solid var(--border-subtle)" }}>
                  <dt className="t-bs c-3">Login</dt>
                  <dd style={{ margin: 0, display: "flex", alignItems: "center", gap: 8 }}>
                    <span className="t-mono c-1">{user.username}</span>
                    <IconButton className="btn-sm" label="Loginni tahrirlash" icon={<IconPencil className="ic ic-16" />}
                      onClick={() => setEditingUsername(true)} />
                  </dd>
                </div>
              ) : (
                <div style={{ padding: "14px 0", borderBottom: "1px solid var(--border-subtle)" }}>
                  <form onSubmit={submitUsername} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                    <Field label="Yangi login" htmlFor="profile-username" hint="3-64 kichik lotin harfi, son, _ . -">
                      <Input id="profile-username" required autoFocus minLength={3} maxLength={64} pattern="[a-z0-9][a-z0-9_.-]{2,63}"
                        value={username} disabled={userBusy} onChange={e => setUsername(e.target.value)} />
                    </Field>
                    <Pop show={!!userError}>{userError && <Alert variant="error" compact>{userError}</Alert>}</Pop>
                    <div style={{ display: "flex", gap: 8 }}>
                      <Button type="submit" className="btn-sm" loading={userBusy} disabled={!username.trim()}>Saqlash</Button>
                      <Button type="button" variant="secondary" className="btn-sm" disabled={userBusy}
                        onClick={() => { setUsername(user.username); setUserError(null); setEditingUsername(false); }}>Bekor qilish</Button>
                    </div>
                  </form>
                </div>
              )}
              <Row label="Rol" value={roleMeta.label} />
              {user.kafedra_nomi && <Row label="Kafedra / bo‘linma" value={user.kafedra_nomi} />}
              {user.created_at && <Row label="Ro‘yxatdan o‘tgan" value={new Date(user.created_at).toLocaleDateString("uz-UZ")} />}
            </dl>

            <div className="alert alert-info" style={{ background: "var(--ink-25)", borderColor: "var(--border-subtle)", color: "var(--text-secondary)" }}>
              <IconLock className="ic" />
              <span>Rol va kafedra biriktiruvini faqat administrator o‘zgartira oladi.</span>
            </div>
          </div>
        </section>

        <div style={{ flex: "999 1 480px", minWidth: 0, display: "flex", flexDirection: "column", gap: 24 }}>
          <section className="card">
            <div className="card-hd">
              <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                <h2 className="t-h5">Hisob xavfsizligi</h2>
                <p className="t-bs c-3">Parolni muntazam yangilab turing va uni hech kimga bermang.</p>
              </div>
              <span style={{ width: 40, height: 40, borderRadius: 12, background: "var(--lapis-50)", color: "var(--lapis-600)", display: "flex", alignItems: "center", justifyContent: "center" }}>
                <IconKey className="ic" />
              </span>
            </div>
            <form onSubmit={submitPassword} className="card-bd" style={{ display: "flex", flexDirection: "column", gap: 18, maxWidth: 560 }}>
              {passwordDone && <Alert variant="success">Parol yangilandi. Keyingi kirishda yangi paroldan foydalaning.</Alert>}
              {passwordError?.field === "form" && <Alert variant="error">{passwordError.message}</Alert>}
              <Field label="Joriy parol" htmlFor="pw0" error={passwordError?.field === "old" ? passwordError.message : undefined}>
                <PasswordInput id="pw0" icon={<IconLock className="ic" />} required autoComplete="current-password" value={oldPassword}
                  disabled={passwordBusy || passwordDone} invalid={passwordError?.field === "old"}
                  onChange={e => setOldPassword(e.target.value)} />
              </Field>
              <div>
                <Field label="Yangi parol" htmlFor="pw1" error={passwordError?.field === "new" ? passwordError.message : undefined}>
                  <PasswordInput id="pw1" icon={<IconKey className="ic" />} required autoComplete="new-password" value={newPassword}
                    disabled={passwordBusy || passwordDone} invalid={passwordError?.field === "new"}
                    placeholder="Kamida 8 ta belgi" onChange={e => setNewPassword(e.target.value)} />
                </Field>
                <ul style={{ display: "flex", gap: "6px 16px", flexWrap: "wrap", marginTop: 4, listStyle: "none", padding: 0 }} className="t-cap c-3">
                  {pwChecks.map(check => (
                    <li key={check.label} style={{ display: "inline-flex", gap: 6, alignItems: "center", color: check.ok ? "var(--green-700)" : undefined }}>
                      <IconCheck className="ic ic-14" />{check.label}
                    </li>
                  ))}
                </ul>
              </div>
              <Field label="Yangi parolni takrorlang" htmlFor="pw2">
                <PasswordInput id="pw2" icon={<IconKey className="ic" />} required autoComplete="new-password" value={confirmPassword}
                  disabled={passwordBusy || passwordDone} onChange={e => setConfirmPassword(e.target.value)} />
              </Field>
              <div style={{ display: "flex", gap: 12, flexWrap: "wrap", paddingTop: 4 }}>
                <Button type="submit" loading={passwordBusy} disabled={passwordDone || !oldPassword || !newPassword || !confirmPassword}>Parolni yangilash</Button>
                <Button type="reset" variant="ghost" disabled={passwordDone}
                  onClick={() => { setOldPassword(""); setNewPassword(""); setConfirmPassword(""); setPasswordError(null); }}>Bekor qilish</Button>
              </div>
            </form>
          </section>

          <section className="card">
            <div className="card-hd">
              <h2 className="t-h5">Faol sessiyalar</h2>
              {!!otherSessionCount && <Button variant="secondary" icon={<IconLogout />} onClick={() => setRevoking(true)}>Boshqa qurilmalardan chiqish</Button>}
            </div>
            <div className="card-bd" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {sessionError && <Alert variant="error">{sessionError}</Alert>}
              {!sessionData && !sessionError && [0, 1].map(i => <Skeleton key={i} height={56} style={{ borderRadius: 12 }} />)}
              {sessionData && (!sessionData.items.length
                ? <EmptyState icon={<IconMonitor />} title="Sessiya topilmadi" description="Faol sessiya yo‘q." />
                : sessionData.items.map((session, index) => (
                  <div key={index} style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 14px", borderRadius: 12, border: "1px solid var(--border-subtle)" }}>
                    <IconMonitor className="ic" style={{ color: "var(--text-tertiary)" }} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="t-bs c-1">{new Date(session.created_at).toLocaleString("uz-UZ")}</div>
                      <div className="t-cap c-3">Tugash: {new Date(session.expires_at).toLocaleString("uz-UZ")}</div>
                    </div>
                    {session.is_current && <Badge variant="accent">Joriy</Badge>}
                  </div>
                )))}
            </div>
          </section>
        </div>
      </div>

      <ConfirmDialog open={removing} onClose={() => setRemoving(false)} onConfirm={removeAvatar}
        title="Rasmni olib tashlash" confirmLabel="Olib tashlash" busy={removeBusy}
        description="Profil rasmi o‘chiriladi." />
      <ConfirmDialog open={revoking} onClose={() => setRevoking(false)} onConfirm={revokeOthers}
        title="Boshqa qurilmalardan chiqish" confirmLabel="Chiqish" busy={revokeBusy}
        description="Joriy sessiyadan tashqari barcha sessiyalar yakunlanadi." />
    </div>
  );
}
