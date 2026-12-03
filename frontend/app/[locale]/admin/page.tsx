"use client";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, ApiError } from "../../../lib/client-api";
import { useSessionExpired, useUser } from "../../account-shell";
import { ADMIN_ROLES } from "../../shell/AppShell";
import { IconCheck, IconKey, IconPlus, IconShield, IconUser, IconX } from "../../icons";
import { Pop, Rise } from "../../motion";
import { Alert, Badge, Button, Card, EmptyState, Field, IconButton, Input, LinkButton, PasswordInput, Select } from "../../ui/primitives";
import { Dialog } from "../../ui/Dialog";
import styles from "./admin.module.css";
import pageStyles from "../../page.module.css";

const ASSIGNABLE_ROLES = ["talaba", "ustoz", "kafedra_mudiri", "admin"];
const UNASSIGNED = "";

type AdminUser = {
  id: string; username: string; full_name: string | null; role: string; can_submit_to_corpus: boolean; enabled: boolean;
  kafedra_id: string | null; kafedra_nomi: string | null;
};
type Kafedra = { id: string; nomi: string; qisqa_kodi: string; created_at: string };

export default function AdminPanel() {
  const t = useTranslations("admin");
  const locale = useLocale();
  const ROLE_LABEL: Record<string, string> = {
    talaba: t("roles.talaba"), ustoz: t("roles.ustoz"), kafedra_mudiri: t("roles.kafedra_mudiri"),
    admin: t("roles.admin"), super_admin: t("roles.super_admin"),
  };
  const user = useUser();
  const expired = useSessionExpired();
  const allowed = !!user && ADMIN_ROLES.has(user.role);

  const [q, setQ] = useState("");
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [kafedraList, setKafedraList] = useState<Kafedra[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set());
  const [addAccountOpen, setAddAccountOpen] = useState(false);
  const [addKafedraOpen, setAddKafedraOpen] = useState(false);
  const [resettingPassword, setResettingPassword] = useState<AdminUser | null>(null);

  useEffect(() => {
    if (!allowed) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      api(`/admin/users?q=${encodeURIComponent(q.trim())}`, { signal: controller.signal })
        .then(result => { setUsers(result.items); setError(null); })
        .catch(e => {
          if (controller.signal.aborted) return;
          if (e instanceof ApiError && e.status === 401) expired(); else setError(e instanceof Error ? e.message : t("errorUsersLoad"));
        });
    }, q ? 300 : 0);
    return () => { clearTimeout(timer); controller.abort(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowed, q, version, expired]);

  useEffect(() => {
    if (!allowed) return;
    const controller = new AbortController();
    api("/admin/kafedra", { signal: controller.signal })
      .then(result => { setKafedraList(result.items); })
      .catch(e => {
        if (controller.signal.aborted) return;
        if (e instanceof ApiError && e.status === 401) expired(); else setError(e instanceof Error ? e.message : t("errorKafedraLoad"));
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowed, version, expired]);

  function withBusy(id: string, task: () => Promise<void>) {
    setBusyIds(prev => new Set(prev).add(id));
    setError(null);
    task()
      .then(() => setVersion(v => v + 1))
      .catch(e => { if (e instanceof ApiError && e.status === 401) expired(); else setError(e instanceof Error ? e.message : t("errorAction")); })
      .finally(() => setBusyIds(prev => { const next = new Set(prev); next.delete(id); return next; }));
  }

  function changeRole(target: AdminUser, role: string) {
    withBusy(target.id, () => api(`/admin/users/${target.id}/role`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ role }),
    }).then(() => undefined));
  }

  function changeKafedra(target: AdminUser, qisqaKodi: string) {
    withBusy(target.id, () => api(`/admin/users/${target.id}/kafedra`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ qisqa_kodi: qisqaKodi || null }),
    }).then(() => undefined));
  }

  function toggleSubmission(target: AdminUser) {
    withBusy(target.id, () => api(`/users/${target.id}/corpus-submission-access`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: !target.can_submit_to_corpus }),
    }).then(() => undefined));
  }

  function toggleEnabled(target: AdminUser) {
    withBusy(target.id, () => api(`/admin/users/${target.id}/enabled`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: !target.enabled }),
    }).then(() => undefined));
  }

  if (!user) return null;
  if (!allowed) {
    return <Rise><Card>
      <EmptyState icon={<IconShield />} title={t("accessDeniedTitle")} description={t("accessDeniedDescription")} />
    </Card></Rise>;
  }

  return <Rise>
    <Card className={styles.section}>
      <div className={pageStyles.sectionHeading}>
        <h2>{t("usersHeading")}</h2>
        <Button icon={<IconPlus />} onClick={() => setAddAccountOpen(true)}>{t("newAccountButton")}</Button>
      </div>
      <p className={pageStyles.muted}>{t("usersDescription")}</p>

      <Input placeholder={t("searchPlaceholder")} aria-label={t("searchLabel")} value={q} onChange={e => setQ(e.target.value)}
        style={{ marginBottom: "var(--sp-4)" }} />

      {error && <Alert variant="error">{error} <LinkButton onClick={() => setVersion(v => v + 1)}>{t("retry")}</LinkButton></Alert>}

      {users === null && !error ? <p className={pageStyles.muted}>{t("loading")}</p> : users && (
        !users.length
          ? <EmptyState icon={<IconUser />} title={t("usersEmptyTitle")} description={t("usersEmptyDescription")} />
          : <div className={styles.table}>
              <div className={styles.headerRow}><span>{t("headerLogin")}</span><span>{t("headerRole")}</span><span>{t("headerKafedra")}</span><span /><span /></div>
              {users.map(row => {
                const busy = busyIds.has(row.id);
                const isSelf = row.id === user.id;
                return <div key={row.id} className={styles.row}>
                  <div className={styles.username}>
                    {row.username}
                    {row.full_name && <div className={styles.meta}>{row.full_name}</div>}
                  </div>
                  {row.role === "super_admin" ? <Badge variant="accent">{ROLE_LABEL.super_admin}</Badge> : (
                    <Select className={styles.select} aria-label={t("roleSelectLabel", { username: row.username })} value={row.role} disabled={busy}
                      onChange={e => changeRole(row, e.target.value)}>
                      {ASSIGNABLE_ROLES.map(role => <option key={role} value={role}>{ROLE_LABEL[role]}</option>)}
                    </Select>
                  )}
                  <Select className={styles.select} aria-label={t("kafedraSelectLabel", { username: row.username })}
                    value={(row.kafedra_id && kafedraList?.find(k => k.id === row.kafedra_id)?.qisqa_kodi) || UNASSIGNED}
                    disabled={busy || !kafedraList} onChange={e => changeKafedra(row, e.target.value)}>
                    <option value={UNASSIGNED}>{t("kafedraUnassigned")}</option>
                    {kafedraList?.map(k => <option key={k.id} value={k.qisqa_kodi}>{k.nomi}</option>)}
                  </Select>
                  <span className={styles.actions}>
                    <Badge variant={row.enabled ? "accent" : "neutral"}>{row.enabled ? t("statusActive") : t("statusDisabled")}</Badge>
                    <IconButton label={isSelf ? t("selfDisableLabel")
                        : row.enabled ? t("disableAccountLabel") : t("enableAccountLabel")}
                      icon={row.enabled ? <IconX /> : <IconCheck />} disabled={busy || isSelf} onClick={() => toggleEnabled(row)} />
                    <IconButton label={t("resetPasswordLabel", { username: row.username })}
                      icon={<IconKey />} disabled={busy} onClick={() => setResettingPassword(row)} />
                  </span>
                  <span className={styles.actions}>
                    {row.role === "ustoz" && (
                      <>
                        <Badge variant={row.can_submit_to_corpus ? "accent" : "neutral"}>{row.can_submit_to_corpus ? t("submissionGranted") : t("submissionDenied")}</Badge>
                        <IconButton label={row.can_submit_to_corpus ? t("submissionRevokeLabel") : t("submissionGrantLabel")}
                          icon={row.can_submit_to_corpus ? <IconX /> : <IconCheck />} disabled={busy} onClick={() => toggleSubmission(row)} />
                      </>
                    )}
                  </span>
                </div>;
              })}
            </div>
      )}
    </Card>

    <Card className={styles.section}>
      <div className={pageStyles.sectionHeading}>
        <h2>{t("kafedraHeading")}</h2>
        <Button icon={<IconPlus />} onClick={() => setAddKafedraOpen(true)}>{t("newKafedraButton")}</Button>
      </div>
      {kafedraList === null && !error ? <p className={pageStyles.muted}>{t("loading")}</p> : kafedraList && (
        !kafedraList.length
          ? <EmptyState icon={<IconShield />} title={t("kafedraEmptyTitle")} description={t("kafedraEmptyDescription")} />
          : <div className={styles.kafedraTable}>
              {kafedraList.map(k => (
                <div key={k.id} className={styles.kafedraRow}>
                  <span className={styles.username}>{k.nomi}</span>
                  <Badge>{k.qisqa_kodi}</Badge>
                  <span className={styles.meta}>{new Date(k.created_at).toLocaleDateString(locale)}</span>
                </div>
              ))}
            </div>
      )}
    </Card>

    <AddAccountDialog open={addAccountOpen} onClose={() => setAddAccountOpen(false)}
      onAdded={() => { setAddAccountOpen(false); setVersion(v => v + 1); }} />
    <AddKafedraDialog open={addKafedraOpen} onClose={() => setAddKafedraOpen(false)}
      onAdded={() => { setAddKafedraOpen(false); setVersion(v => v + 1); }} />
    <ResetPasswordDialog target={resettingPassword} onClose={() => setResettingPassword(null)}
      onReset={() => { setResettingPassword(null); setVersion(v => v + 1); }} />
  </Rise>;
}

function AddAccountDialog({ open, onClose, onAdded }: { open: boolean; onClose: () => void; onAdded: () => void }) {
  const t = useTranslations("admin");
  const tCommon = useTranslations("common");
  const expired = useSessionExpired();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState("talaba");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  function reset() { setUsername(""); setPassword(""); setRole("talaba"); setError(null); }
  function close() { if (busy) return; reset(); onClose(); }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!username.trim() || !password || inFlight.current) return;
    inFlight.current = true; setBusy(true); setError(null);
    try {
      await api("/admin/users", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: username.trim(), password, role }),
      });
      reset(); onAdded();
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) expired(); else setError(e instanceof Error ? e.message : t("errorAccountCreate"));
    } finally { inFlight.current = false; setBusy(false); }
  }

  const ROLE_LABEL: Record<string, string> = {
    talaba: t("roles.talaba"), ustoz: t("roles.ustoz"), kafedra_mudiri: t("roles.kafedra_mudiri"), admin: t("roles.admin"),
  };

  return <Dialog open={open} onClose={close} title={t("dialogNewAccountTitle")}>
    <form onSubmit={submit} className={styles.formGrid}>
      <Field label={t("loginFieldLabel")} htmlFor="admin-new-username">
        <Input id="admin-new-username" required maxLength={100} value={username} disabled={busy}
          onChange={e => setUsername(e.target.value)} />
      </Field>
      <Field label={t("passwordFieldLabel")} htmlFor="admin-new-password" hint={t("passwordHint")}>
        <PasswordInput id="admin-new-password" required value={password} disabled={busy}
          onChange={e => setPassword(e.target.value)} />
      </Field>
      <Field label={t("roleFieldLabel")} htmlFor="admin-new-role">
        <Select id="admin-new-role" value={role} disabled={busy} onChange={e => setRole(e.target.value)}>
          {ASSIGNABLE_ROLES.map(r => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
        </Select>
      </Field>

      <Pop show={!!error}>{error && <Alert variant="error">{error}</Alert>}</Pop>

      <div style={{ display: "flex", justifyContent: "flex-end", gap: "var(--sp-3)" }}>
        <Button type="button" variant="secondary" onClick={close} disabled={busy}>{tCommon("cancel")}</Button>
        <Button type="submit" loading={busy} disabled={!username.trim() || !password}>{t("create")}</Button>
      </div>
    </form>
  </Dialog>;
}

function AddKafedraDialog({ open, onClose, onAdded }: { open: boolean; onClose: () => void; onAdded: () => void }) {
  const t = useTranslations("admin");
  const tCommon = useTranslations("common");
  const expired = useSessionExpired();
  const [nomi, setNomi] = useState("");
  const [qisqaKodi, setQisqaKodi] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  function reset() { setNomi(""); setQisqaKodi(""); setError(null); }
  function close() { if (busy) return; reset(); onClose(); }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!nomi.trim() || !qisqaKodi.trim() || inFlight.current) return;
    inFlight.current = true; setBusy(true); setError(null);
    try {
      await api("/admin/kafedra", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nomi: nomi.trim(), qisqa_kodi: qisqaKodi.trim() }),
      });
      reset(); onAdded();
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) expired(); else setError(e instanceof Error ? e.message : t("errorKafedraCreate"));
    } finally { inFlight.current = false; setBusy(false); }
  }

  return <Dialog open={open} onClose={close} title={t("dialogNewKafedraTitle")}>
    <form onSubmit={submit} className={styles.formGrid}>
      <Field label={t("kafedraNameLabel")} htmlFor="admin-new-kafedra-nomi">
        <Input id="admin-new-kafedra-nomi" required maxLength={300} value={nomi} disabled={busy}
          onChange={e => setNomi(e.target.value)} />
      </Field>
      <Field label={t("kafedraCodeLabel")} htmlFor="admin-new-kafedra-kodi" hint={t("kafedraCodeHint")}>
        <Input id="admin-new-kafedra-kodi" required maxLength={32} value={qisqaKodi} disabled={busy}
          onChange={e => setQisqaKodi(e.target.value)} />
      </Field>

      <Pop show={!!error}>{error && <Alert variant="error">{error}</Alert>}</Pop>

      <div style={{ display: "flex", justifyContent: "flex-end", gap: "var(--sp-3)" }}>
        <Button type="button" variant="secondary" onClick={close} disabled={busy}>{tCommon("cancel")}</Button>
        <Button type="submit" loading={busy} disabled={!nomi.trim() || !qisqaKodi.trim()}>{t("create")}</Button>
      </div>
    </form>
  </Dialog>;
}

function ResetPasswordDialog({ target, onClose, onReset }: { target: AdminUser | null; onClose: () => void; onReset: () => void }) {
  const t = useTranslations("admin");
  const tCommon = useTranslations("common");
  const expired = useSessionExpired();
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const mismatch = !!password && !!confirmPassword && password !== confirmPassword;

  function reset() { setPassword(""); setConfirmPassword(""); setError(null); }
  function close() { if (busy) return; reset(); onClose(); }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!target || !password || mismatch || inFlight.current) return;
    inFlight.current = true; setBusy(true); setError(null);
    try {
      await api(`/admin/users/${target.id}/password`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password }),
      });
      reset(); onReset();
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) expired(); else setError(e instanceof Error ? e.message : t("errorPasswordReset"));
    } finally { inFlight.current = false; setBusy(false); }
  }

  return <Dialog open={!!target} onClose={close} title={target ? t("dialogResetPasswordTitle", { username: target.username }) : ""}>
    <form onSubmit={submit} className={styles.formGrid}>
      <Field label={t("newPasswordFieldLabel")} htmlFor="admin-reset-password" hint={t("passwordHint")}>
        <PasswordInput id="admin-reset-password" required autoComplete="new-password" value={password} disabled={busy}
          onChange={e => setPassword(e.target.value)} />
      </Field>
      <Field label={t("confirmPasswordFieldLabel")} htmlFor="admin-reset-password-confirm"
        error={mismatch ? t("errorPasswordMismatch") : undefined}>
        <PasswordInput id="admin-reset-password-confirm" required autoComplete="new-password" value={confirmPassword} disabled={busy}
          onChange={e => setConfirmPassword(e.target.value)} />
      </Field>

      <Pop show={!!error}>{error && <Alert variant="error">{error}</Alert>}</Pop>

      <div style={{ display: "flex", justifyContent: "flex-end", gap: "var(--sp-3)" }}>
        <Button type="button" variant="secondary" onClick={close} disabled={busy}>{tCommon("cancel")}</Button>
        <Button type="submit" loading={busy} disabled={!password || mismatch}>{t("resetPasswordSubmit")}</Button>
      </div>
    </form>
  </Dialog>;
}
