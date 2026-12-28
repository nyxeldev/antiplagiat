"use client";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, ApiError } from "../../../lib/client-api";
import { localizedName, type LocalizedName } from "../../../lib/localized-name";
import { useSessionExpired, useUser } from "../../account-shell";
import { ADMIN_ROLES } from "../../shell/AppShell";
import { IconCheck, IconEdit, IconHistory, IconMonitor, IconPlus, IconSettings, IconShield, IconUser, IconX } from "../../icons";
import { Pop, Rise } from "../../motion";
import { Alert, Badge, Button, Card, EmptyState, Field, IconButton, Input, LinkButton, PasswordInput, Pagination, SearchInput, Select, Skeleton } from "../../ui/primitives";
import { Dialog } from "../../ui/Dialog";
import { useDebouncedValue } from "../../use-debounced-value";
import { parseUserAgent } from "../../../lib/parse-user-agent";
import styles from "./admin.module.css";
import pageStyles from "../../page.module.css";

const ASSIGNABLE_ROLES = ["talaba", "ustoz", "kafedra_mudiri", "admin"];
// Promoting/demoting into the "admin" tier is super_admin-only (backend:
// admin_api.set_role/create_account) -- hidden here too so a plain admin's
// role select never offers a choice the backend will refuse with a 403.
function assignableRoles(isSuperAdminViewer: boolean): string[] {
  return isSuperAdminViewer ? ASSIGNABLE_ROLES : ASSIGNABLE_ROLES.filter(r => r !== "admin");
}
// Only these roles belong to a kafedra -- admin/super_admin sit outside the
// department structure entirely, so neither the row nor the manage modal
// shows a kafedra value or control for them.
const KAFEDRA_ROLES = new Set(["talaba", "ustoz", "kafedra_mudiri"]);
const UNASSIGNED = "";

type AdminUser = {
  id: string; username: string; full_name: string | null; role: string; can_submit_to_corpus: boolean;
  auto_approve_submissions: boolean; enabled: boolean;
  kafedra_id: string | null; kafedra_nomi: LocalizedName | null;
};
type Kafedra = { id: string; nomi: LocalizedName; qisqa_kodi: string; created_at: string };
type Fan = Kafedra;
type PlatformMetrics = {
  users_by_role: Record<string, { total: number; enabled: number }>;
  reports_total: number;
  corpus_documents_by_status: Record<string, number>;
  active_sessions: number;
};
type SessionRow = { username: string; created_at: string; expires_at: string; ip_address: string | null; user_agent: string | null };
type AuditRow = { created_at: string; action: string; detail: Record<string, unknown> | null; actor_username: string; target_username: string | null };

export default function AdminPanel() {
  const t = useTranslations("admin");
  const locale = useLocale();
  const ROLE_LABEL: Record<string, string> = {
    talaba: t("roles.talaba"), ustoz: t("roles.ustoz"), kafedra_mudiri: t("roles.kafedra_mudiri"),
    admin: t("roles.admin"), super_admin: t("roles.super_admin"),
  };
  const AUDIT_ACTION_LABEL: Record<string, string> = {
    set_role: t("auditActions.set_role"), set_kafedra: t("auditActions.set_kafedra"),
    set_enabled: t("auditActions.set_enabled"), admin_reset_password: t("auditActions.admin_reset_password"),
    create_account: t("auditActions.create_account"),
    set_corpus_submission_access: t("auditActions.set_corpus_submission_access"),
  };
  // entry.detail's shape is action-specific (see backend/auth.py's _record_audit
  // call sites) -- this renders the one field each action actually carries, so
  // a super_admin reviewing the feed sees WHAT changed, not just that it did.
  function auditDetail(entry: AuditRow): string {
    const detail = entry.detail;
    if (!detail) return "\u2014";
    switch (entry.action) {
      case "set_role": {
        const from = String(detail.from ?? ""), to = String(detail.to ?? "");
        return `${ROLE_LABEL[from] ?? from} \u2192 ${ROLE_LABEL[to] ?? to}`;
      }
      case "set_kafedra":
        return detail.qisqa_kodi ? String(detail.qisqa_kodi) : t("auditDetailUnassigned");
      case "set_enabled":
      case "set_corpus_submission_access":
        return detail.enabled ? t("auditDetailEnabled") : t("auditDetailDisabled");
      case "create_account": {
        const role = String(detail.role ?? "");
        return ROLE_LABEL[role] ?? role;
      }
      default:
        return "\u2014";
    }
  }
  const user = useUser();
  const expired = useSessionExpired();
  const allowed = !!user && ADMIN_ROLES.has(user.role);
  const isSuperAdminViewer = user?.role === "super_admin";

  const [q, setQ] = useState("");
  const debouncedQ = useDebouncedValue(q, 300);
  const [role, setRole] = useState("");
  const [kafedraFilter, setKafedraFilter] = useState("");
  const [enabledFilter, setEnabledFilter] = useState("");
  const filterKey = `${debouncedQ}\u0000${role}\u0000${kafedraFilter}\u0000${enabledFilter}`;
  const [prevFilterKey, setPrevFilterKey] = useState(filterKey);
  const [page, setPage] = useState(1);
  const [users, setUsers] = useState<{ items: AdminUser[]; has_next: boolean } | null>(null);
  const [kafedraList, setKafedraList] = useState<Kafedra[] | null>(null);
  const [fanList, setFanList] = useState<Fan[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set());
  const [addAccountOpen, setAddAccountOpen] = useState(false);
  const [addKafedraOpen, setAddKafedraOpen] = useState(false);
  const [editingKafedra, setEditingKafedra] = useState<Kafedra | null>(null);
  const [addFanOpen, setAddFanOpen] = useState(false);
  const [editingFan, setEditingFan] = useState<Fan | null>(null);
  const [managingUser, setManagingUser] = useState<AdminUser | null>(null);
  const [metrics, setMetrics] = useState<PlatformMetrics | null>(null);
  const [sessionsPage, setSessionsPage] = useState(1);
  const [sessionsList, setSessionsList] = useState<{ items: SessionRow[]; has_next: boolean } | null>(null);
  const [auditPage, setAuditPage] = useState(1);
  const [auditList, setAuditList] = useState<{ items: AuditRow[]; has_next: boolean } | null>(null);

  useEffect(() => {
    if (!allowed) return;
    const controller = new AbortController();
    const roleParam = role ? `&role=${role}` : "";
    const kafedraParam = kafedraFilter ? `&kafedra_id=${encodeURIComponent(kafedraFilter)}` : "";
    const enabledParam = enabledFilter ? `&enabled=${enabledFilter}` : "";
    api(`/admin/users?q=${encodeURIComponent(debouncedQ.trim())}&page=${page}${roleParam}${kafedraParam}${enabledParam}`, { signal: controller.signal })
      .then(result => { setUsers(result); setError(null); })
      .catch(e => {
        if (controller.signal.aborted) return;
        if (e instanceof ApiError && e.status === 401) expired(); else setError(e instanceof Error ? e.message : t("errorUsersLoad"));
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowed, debouncedQ, role, kafedraFilter, enabledFilter, page, version, expired]);

  // See history/page.tsx's identical check for the rationale (debouncing
  // decouples "a filter changed" from "we're about to refetch", so this can't
  // live in each filter's onChange, but doing it in a useEffect would cause
  // an extra cascading render) -- combined into one key since any of the four
  // filters resets the same page.
  if (filterKey !== prevFilterKey) { setPrevFilterKey(filterKey); setUsers(null); setPage(1); }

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

  useEffect(() => {
    if (!allowed) return;
    const controller = new AbortController();
    api("/admin/fan", { signal: controller.signal })
      .then(result => { setFanList(result.items); })
      .catch(e => {
        if (controller.signal.aborted) return;
        if (e instanceof ApiError && e.status === 401) expired(); else setError(e instanceof Error ? e.message : t("errorFanLoad"));
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowed, version, expired]);

  useEffect(() => {
    if (!isSuperAdminViewer) return;
    const controller = new AbortController();
    api("/admin/metrics", { signal: controller.signal })
      .then(result => { setMetrics(result); setError(null); })
      .catch(e => {
        if (controller.signal.aborted) return;
        if (e instanceof ApiError && e.status === 401) expired(); else setError(e instanceof Error ? e.message : t("errorMetricsLoad"));
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSuperAdminViewer, version, expired]);

  useEffect(() => {
    if (!isSuperAdminViewer) return;
    const controller = new AbortController();
    api(`/admin/sessions?page=${sessionsPage}`, { signal: controller.signal })
      .then(result => { setSessionsList(result); setError(null); })
      .catch(e => {
        if (controller.signal.aborted) return;
        if (e instanceof ApiError && e.status === 401) expired(); else setError(e instanceof Error ? e.message : t("errorSessionsLoad"));
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSuperAdminViewer, sessionsPage, version, expired]);

  useEffect(() => {
    if (!isSuperAdminViewer) return;
    const controller = new AbortController();
    api(`/admin/audit?page=${auditPage}`, { signal: controller.signal })
      .then(result => { setAuditList(result); setError(null); })
      .catch(e => {
        if (controller.signal.aborted) return;
        if (e instanceof ApiError && e.status === 401) expired(); else setError(e instanceof Error ? e.message : t("errorAuditLoad"));
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSuperAdminViewer, auditPage, version, expired]);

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
      method: "POST", headers: { "Content-Type": "application/json" },
      // Revoking access also clears direct mode server-side; re-granting it here
      // keeps whatever direct mode the teacher already had.
      body: JSON.stringify({ enabled: !target.can_submit_to_corpus, direct: target.auto_approve_submissions }),
    }).then(() => undefined));
  }

  function toggleDirectSubmission(target: AdminUser) {
    withBusy(target.id, () => api(`/users/${target.id}/corpus-submission-access`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: true, direct: !target.auto_approve_submissions }),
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
  // Only super_admin should know super_admin accounts exist; a regular
  // admin's own row list and department-management tooling are scoped down.
  const visibleUsers = users ? (isSuperAdminViewer ? users.items : users.items.filter(row => row.role !== "super_admin")) : [];

  return <Rise>
    <Card className={styles.section}>
      <div className={pageStyles.sectionHeading}>
        <h2>{t("usersHeading")}</h2>
        <Button icon={<IconPlus />} onClick={() => setAddAccountOpen(true)}>{t("newAccountButton")}</Button>
      </div>
      <p className={pageStyles.muted}>{t("usersDescription")}</p>

      <div className={pageStyles.filters}>
        <SearchInput className={pageStyles.search} placeholder={t("searchPlaceholder")} aria-label={t("searchLabel")}
          value={q} onChange={e => setQ(e.target.value)} />
        <Select className={pageStyles.select} value={role} aria-label={t("roleFilterLabel")} onChange={e => setRole(e.target.value)}>
          <option value="">{t("roleFilterAll")}</option>
          {assignableRoles(isSuperAdminViewer).map(r => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
        </Select>
        <Select className={pageStyles.select} value={kafedraFilter} aria-label={t("kafedraFilterLabel")}
          onChange={e => setKafedraFilter(e.target.value)}>
          <option value="">{t("kafedraFilterAll")}</option>
          {kafedraList?.map(k => <option key={k.id} value={k.id}>{localizedName(k.nomi, locale)}</option>)}
        </Select>
        <Select className={pageStyles.select} value={enabledFilter} aria-label={t("statusFilterLabel")}
          onChange={e => setEnabledFilter(e.target.value)}>
          <option value="">{t("statusFilterAll")}</option>
          <option value="true">{t("statusActive")}</option>
          <option value="false">{t("statusDisabled")}</option>
        </Select>
      </div>

      {error && <Alert variant="error">{error} <LinkButton onClick={() => setVersion(v => v + 1)}>{t("retry")}</LinkButton></Alert>}

      {users === null && !error && <div className={styles.table} role="status" aria-label={t("loading")}>
        {[0, 1, 2].map(i => <Skeleton key={i} height="4.25rem" style={{ borderRadius: "var(--r-md)" }} />)}
      </div>}
      {users && (
        !visibleUsers.length
          ? <EmptyState icon={<IconUser />} title={t("usersEmptyTitle")} description={t("usersEmptyDescription")} />
          : <div className={styles.table}>
              <div className={styles.headerRow}><span>{t("headerLogin")}</span><span>{t("headerRole")}</span><span>{t("headerKafedra")}</span><span>{t("headerStatus")}</span><span>{t("headerSubmission")}</span></div>
              {visibleUsers.map(row => {
                const busy = busyIds.has(row.id);
                return <div key={row.id} className={styles.row}>
                  <div className={styles.username}>
                    {row.username}
                    {row.full_name && <div className={styles.meta}>{row.full_name}</div>}
                  </div>
                  {row.role === "super_admin"
                    ? <Badge variant="accent">{ROLE_LABEL.super_admin}</Badge>
                    : <span className={styles.cellValue}>{ROLE_LABEL[row.role]}</span>}
                  {KAFEDRA_ROLES.has(row.role)
                    ? <span className={styles.cellValue}
                        title={row.kafedra_id ? localizedName(kafedraList?.find(k => k.id === row.kafedra_id)?.nomi, locale) : undefined}>
                        {row.kafedra_id ? localizedName(kafedraList?.find(k => k.id === row.kafedra_id)?.nomi, locale) : t("kafedraUnassigned")}
                      </span>
                    : <span />}
                  <span className={styles.actions}>
                    <span className={styles.statusDot} data-active={row.enabled} role="img"
                      title={row.enabled ? t("statusActive") : t("statusDisabled")}
                      aria-label={row.enabled ? t("statusActive") : t("statusDisabled")} />
                    <IconButton label={t("manageUserLabel", { username: row.username })}
                      icon={<IconSettings />} disabled={busy} onClick={() => setManagingUser(row)} />
                  </span>
                  <span className={styles.actions}>
                    {row.role === "ustoz" && (
                      <>
                        <span className={styles.statusDot} data-active={row.can_submit_to_corpus} role="img"
                          title={row.can_submit_to_corpus ? t("submissionGranted") : t("submissionDenied")}
                          aria-label={row.can_submit_to_corpus ? t("submissionGranted") : t("submissionDenied")} />
                        <IconButton label={row.can_submit_to_corpus ? t("submissionRevokeLabel") : t("submissionGrantLabel")}
                          icon={row.can_submit_to_corpus ? <IconX /> : <IconCheck />} disabled={busy} onClick={() => toggleSubmission(row)} />
                        {row.can_submit_to_corpus && (
                          <span title={row.auto_approve_submissions ? t("submissionDirectHint") : t("submissionReviewHint")}>
                            <Badge variant={row.auto_approve_submissions ? "accent" : "neutral"}>
                              {row.auto_approve_submissions ? t("submissionDirect") : t("submissionReview")}
                            </Badge>
                          </span>
                        )}
                        {row.can_submit_to_corpus && (
                          <IconButton label={row.auto_approve_submissions ? t("submissionSwitchToReviewLabel") : t("submissionSwitchToDirectLabel")}
                            icon={row.auto_approve_submissions ? <IconHistory /> : <IconShield />} disabled={busy}
                            onClick={() => toggleDirectSubmission(row)} />
                        )}
                      </>
                    )}
                  </span>
                </div>;
              })}
            </div>
      )}
      {users && visibleUsers.length > 0 && <Pagination page={page} hasNext={users.has_next} onChange={setPage} />}
    </Card>

    {isSuperAdminViewer && <Card className={styles.section}>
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
                  <span className={styles.username}>{localizedName(k.nomi, locale)}</span>
                  <Badge>{k.qisqa_kodi}</Badge>
                  <span className={styles.meta}>{new Date(k.created_at).toLocaleDateString(locale)}</span>
                  <span className={styles.actions}>
                    <IconButton label={t("kafedraEditLabel", { nomi: localizedName(k.nomi, locale) })} icon={<IconEdit />}
                      onClick={() => setEditingKafedra(k)} />
                  </span>
                </div>
              ))}
            </div>
      )}
    </Card>}

    <Card className={styles.section}>
      <div className={pageStyles.sectionHeading}>
        <h2>{t("fanHeading")}</h2>
        <Button icon={<IconPlus />} onClick={() => setAddFanOpen(true)}>{t("newFanButton")}</Button>
      </div>
      {fanList === null && !error ? <p className={pageStyles.muted}>{t("loading")}</p> : fanList && (
        !fanList.length
          ? <EmptyState icon={<IconShield />} title={t("fanEmptyTitle")} description={t("fanEmptyDescription")} />
          : <div className={styles.kafedraTable}>
              {fanList.map(f => (
                <div key={f.id} className={styles.kafedraRow}>
                  <span className={styles.username}>{localizedName(f.nomi, locale)}</span>
                  <Badge>{f.qisqa_kodi}</Badge>
                  <span className={styles.meta}>{new Date(f.created_at).toLocaleDateString(locale)}</span>
                  <span className={styles.actions}>
                    <IconButton label={t("fanEditLabel", { nomi: localizedName(f.nomi, locale) })} icon={<IconEdit />}
                      onClick={() => setEditingFan(f)} />
                  </span>
                </div>
              ))}
            </div>
      )}
    </Card>

    {isSuperAdminViewer && <Card className={styles.section}>
      <div className={pageStyles.sectionHeading}>
        <h2>{t("metricsHeading")}</h2>
      </div>
      {metrics === null && !error ? <p className={pageStyles.muted}>{t("loading")}</p> : metrics && (
        <div className={styles.metricsGrid}>
          {Object.entries(metrics.users_by_role).map(([role, counts]) => (
            <div key={role} className={styles.metricCard}>
              <span className={styles.metricValue}>{counts.total}</span>
              <span className={styles.meta}>{ROLE_LABEL[role] ?? role} ({t("metricsEnabledCount", { count: counts.enabled })})</span>
            </div>
          ))}
          <div className={styles.metricCard}>
            <span className={styles.metricValue}>{metrics.reports_total}</span>
            <span className={styles.meta}>{t("metricsReportsTotal")}</span>
          </div>
          <div className={styles.metricCard}>
            <span className={styles.metricValue}>{metrics.active_sessions}</span>
            <span className={styles.meta}>{t("metricsActiveSessions")}</span>
          </div>
          {Object.entries(metrics.corpus_documents_by_status).map(([status, count]) => (
            <div key={status} className={styles.metricCard}>
              <span className={styles.metricValue}>{count}</span>
              <span className={styles.meta}>{t("metricsCorpusByStatus", { status })}</span>
            </div>
          ))}
        </div>
      )}
    </Card>}

    {isSuperAdminViewer && <Card className={styles.section}>
      <div className={pageStyles.sectionHeading}>
        <h2>{t("sessionsHeading")}</h2>
      </div>
      <p className={pageStyles.muted}>{t("sessionsDescription")}</p>
      {sessionsList === null && !error && <div className={styles.table} role="status" aria-label={t("loading")}>
        {[0, 1, 2].map(i => <Skeleton key={i} height="3rem" style={{ borderRadius: "var(--r-md)" }} />)}
      </div>}
      {sessionsList && (
        !sessionsList.items.length
          ? <EmptyState icon={<IconMonitor />} title={t("sessionsEmptyTitle")} description={t("sessionsEmptyDescription")} />
          : <div className={styles.table}>
              <div className={styles.sessionHeaderRow}>
                <span>{t("headerLogin")}</span><span>{t("sessionsHeaderDevice")}</span>
                <span>{t("sessionsHeaderIp")}</span><span>{t("sessionsHeaderCreated")}</span>
              </div>
              {sessionsList.items.map((row, i) => (
                <div key={`${row.username}-${row.created_at}-${i}`} className={styles.sessionRow}>
                  <span className={styles.username}>{row.username}</span>
                  <span className={styles.cellValue} title={row.user_agent ?? undefined}>{parseUserAgent(row.user_agent)}</span>
                  <span className={styles.cellValue}>{row.ip_address ?? "\u2014"}</span>
                  <span className={styles.meta}>{new Date(row.created_at).toLocaleString(locale)}</span>
                </div>
              ))}
            </div>
      )}
      {sessionsList && sessionsList.items.length > 0 && <Pagination page={sessionsPage} hasNext={sessionsList.has_next} onChange={setSessionsPage} />}
    </Card>}

    {isSuperAdminViewer && <Card className={styles.section}>
      <div className={pageStyles.sectionHeading}>
        <h2>{t("auditHeading")}</h2>
      </div>
      <p className={pageStyles.muted}>{t("auditDescription")}</p>
      {auditList === null && !error && <div className={styles.table} role="status" aria-label={t("loading")}>
        {[0, 1, 2].map(i => <Skeleton key={i} height="3rem" style={{ borderRadius: "var(--r-md)" }} />)}
      </div>}
      {auditList && (
        !auditList.items.length
          ? <EmptyState icon={<IconHistory />} title={t("auditEmptyTitle")} description={t("auditEmptyDescription")} />
          : <div className={styles.table}>
              <div className={styles.auditHeaderRow}>
                <span>{t("auditHeaderWhen")}</span><span>{t("auditHeaderActor")}</span>
                <span>{t("auditHeaderAction")}</span><span>{t("auditHeaderTarget")}</span>
                <span>{t("auditHeaderDetail")}</span>
              </div>
              {auditList.items.map((entry, i) => (
                <div key={`${entry.created_at}-${i}`} className={styles.auditRow}>
                  <span className={styles.meta}>{new Date(entry.created_at).toLocaleString(locale)}</span>
                  <span className={styles.cellValue}>{entry.actor_username}</span>
                  <span className={styles.cellValue}>{AUDIT_ACTION_LABEL[entry.action] ?? entry.action}</span>
                  <span className={styles.cellValue}>{entry.target_username ?? "\u2014"}</span>
                  <span className={styles.cellValue}>{auditDetail(entry)}</span>
                </div>
              ))}
            </div>
      )}
      {auditList && auditList.items.length > 0 && <Pagination page={auditPage} hasNext={auditList.has_next} onChange={setAuditPage} />}
    </Card>}

    <AddAccountDialog open={addAccountOpen} isSuperAdminViewer={isSuperAdminViewer} onClose={() => setAddAccountOpen(false)}
      onAdded={() => { setAddAccountOpen(false); setVersion(v => v + 1); }} />
    <AddKafedraDialog open={addKafedraOpen} onClose={() => setAddKafedraOpen(false)}
      onAdded={() => { setAddKafedraOpen(false); setVersion(v => v + 1); }} />
    <EditKafedraDialog target={editingKafedra} onClose={() => setEditingKafedra(null)}
      onSaved={() => { setEditingKafedra(null); setVersion(v => v + 1); }} />
    <AddFanDialog open={addFanOpen} onClose={() => setAddFanOpen(false)}
      onAdded={() => { setAddFanOpen(false); setVersion(v => v + 1); }} />
    <EditFanDialog target={editingFan} onClose={() => setEditingFan(null)}
      onSaved={() => { setEditingFan(null); setVersion(v => v + 1); }} />
    <ManageUserDialog target={managingUser ? visibleUsers.find(row => row.id === managingUser.id) ?? managingUser : null}
      isSelf={!!managingUser && managingUser.id === user.id} isSuperAdmin={managingUser?.role === "super_admin"}
      isSuperAdminViewer={isSuperAdminViewer}
      busy={!!managingUser && busyIds.has(managingUser.id)} kafedraList={kafedraList} locale={locale} roleLabel={ROLE_LABEL}
      onClose={() => setManagingUser(null)} onToggleEnabled={toggleEnabled} onChangeRole={changeRole} onChangeKafedra={changeKafedra}
      onPasswordReset={() => { setManagingUser(null); setVersion(v => v + 1); }} />
  </Rise>;
}

function AddAccountDialog({ open, isSuperAdminViewer, onClose, onAdded }: {
  open: boolean; isSuperAdminViewer: boolean; onClose: () => void; onAdded: () => void;
}) {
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
        <Input id="admin-new-username" name="username" autoComplete="username" required maxLength={100}
          value={username} disabled={busy} onChange={e => setUsername(e.target.value)} />
      </Field>
      <Field label={t("passwordFieldLabel")} htmlFor="admin-new-password" hint={t("passwordHint")}>
        {/* autoComplete="new-password" (not "off") is what tells a password manager
            -- Google/Chrome, iCloud Keychain, Samsung Pass, MiCloud, etc. -- that this
            field wants a freshly generated strong password, the same as the reset-
            password fields below already do. */}
        <PasswordInput id="admin-new-password" name="new-password" autoComplete="new-password" required
          value={password} disabled={busy} onChange={e => setPassword(e.target.value)} />
      </Field>
      <Field label={t("roleFieldLabel")} htmlFor="admin-new-role">
        <Select id="admin-new-role" value={role} disabled={busy} onChange={e => setRole(e.target.value)}>
          {assignableRoles(isSuperAdminViewer).map(r => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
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

function TranslatableNameFields({ idPrefix, uz, setUz, ru, setRu, en, setEn, ar, setAr, busy }: {
  idPrefix: string; uz: string; setUz: (v: string) => void; ru: string; setRu: (v: string) => void;
  en: string; setEn: (v: string) => void; ar: string; setAr: (v: string) => void; busy: boolean;
}) {
  const t = useTranslations("admin");
  const expired = useSessionExpired();
  const [translating, setTranslating] = useState(false);
  const [translateError, setTranslateError] = useState<string | null>(null);

  async function autoTranslate() {
    if (!uz.trim() || translating || busy) return;
    setTranslating(true); setTranslateError(null);
    try {
      const result = await api("/admin/translate", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: uz.trim() }),
      });
      setRu(result.ru); setEn(result.en); setAr(result.ar);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) expired(); else setTranslateError(e instanceof Error ? e.message : t("translationError"));
    } finally { setTranslating(false); }
  }

  return <>
    <Field label={t("nomiUzLabel")} htmlFor={`${idPrefix}-uz`}>
      <Input id={`${idPrefix}-uz`} required maxLength={300} value={uz} disabled={busy} onChange={e => setUz(e.target.value)} />
    </Field>
    <div style={{ display: "flex", justifyContent: "flex-end" }}>
      <Button type="button" variant="secondary" loading={translating} disabled={!uz.trim() || busy}
        onClick={autoTranslate}>{t("autoTranslateButton")}</Button>
    </div>
    <Pop show={!!translateError}>{translateError && <Alert variant="error">{translateError}</Alert>}</Pop>
    <Field label={t("nomiRuLabel")} htmlFor={`${idPrefix}-ru`}>
      <Input id={`${idPrefix}-ru`} maxLength={300} value={ru} disabled={busy} onChange={e => setRu(e.target.value)} />
    </Field>
    <Field label={t("nomiEnLabel")} htmlFor={`${idPrefix}-en`}>
      <Input id={`${idPrefix}-en`} maxLength={300} value={en} disabled={busy} onChange={e => setEn(e.target.value)} />
    </Field>
    <Field label={t("nomiArLabel")} htmlFor={`${idPrefix}-ar`}>
      <Input id={`${idPrefix}-ar`} maxLength={300} value={ar} disabled={busy} onChange={e => setAr(e.target.value)} />
    </Field>
  </>;
}

function AddKafedraDialog({ open, onClose, onAdded }: { open: boolean; onClose: () => void; onAdded: () => void }) {
  const t = useTranslations("admin");
  const tCommon = useTranslations("common");
  const expired = useSessionExpired();
  const [nomi, setNomi] = useState("");
  const [nomiRu, setNomiRu] = useState("");
  const [nomiEn, setNomiEn] = useState("");
  const [nomiAr, setNomiAr] = useState("");
  const [qisqaKodi, setQisqaKodi] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  function reset() { setNomi(""); setNomiRu(""); setNomiEn(""); setNomiAr(""); setQisqaKodi(""); setError(null); }
  function close() { if (busy) return; reset(); onClose(); }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!nomi.trim() || !qisqaKodi.trim() || inFlight.current) return;
    inFlight.current = true; setBusy(true); setError(null);
    try {
      await api("/admin/kafedra", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nomi: nomi.trim(), qisqa_kodi: qisqaKodi.trim(),
          nomi_ru: nomiRu.trim() || null, nomi_en: nomiEn.trim() || null, nomi_ar: nomiAr.trim() || null,
        }),
      });
      reset(); onAdded();
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) expired(); else setError(e instanceof Error ? e.message : t("errorKafedraCreate"));
    } finally { inFlight.current = false; setBusy(false); }
  }

  return <Dialog open={open} onClose={close} title={t("dialogNewKafedraTitle")}>
    <form onSubmit={submit} className={styles.formGrid}>
      <TranslatableNameFields idPrefix="admin-new-kafedra" uz={nomi} setUz={setNomi} ru={nomiRu} setRu={setNomiRu}
        en={nomiEn} setEn={setNomiEn} ar={nomiAr} setAr={setNomiAr} busy={busy} />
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

function EditKafedraDialog({ target, onClose, onSaved }: { target: Kafedra | null; onClose: () => void; onSaved: () => void }) {
  const t = useTranslations("admin");
  const tCommon = useTranslations("common");
  const expired = useSessionExpired();
  const [nomi, setNomi] = useState("");
  const [nomiRu, setNomiRu] = useState("");
  const [nomiEn, setNomiEn] = useState("");
  const [nomiAr, setNomiAr] = useState("");
  const [qisqaKodi, setQisqaKodi] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wasTarget, setWasTarget] = useState(target);
  const inFlight = useRef(false);

  // Inline during render rather than a useEffect (same pattern as corpus/
  // page.tsx's AddDocumentDialog kafedraId reseed): target's identity only
  // changes on open (null -> object) or close (object -> null) while this
  // dialog is mounted, so this never fires mid-edit.
  if (target !== wasTarget) {
    setWasTarget(target);
    if (target) {
      setNomi(target.nomi.uz); setNomiRu(target.nomi.ru || ""); setNomiEn(target.nomi.en || ""); setNomiAr(target.nomi.ar || "");
      setQisqaKodi(target.qisqa_kodi); setError(null);
    }
  }

  function close() { if (busy) return; onClose(); }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!target || !nomi.trim() || !qisqaKodi.trim() || inFlight.current) return;
    inFlight.current = true; setBusy(true); setError(null);
    try {
      await api(`/admin/kafedra/${target.id}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nomi: nomi.trim(), qisqa_kodi: qisqaKodi.trim(),
          nomi_ru: nomiRu.trim() || null, nomi_en: nomiEn.trim() || null, nomi_ar: nomiAr.trim() || null,
        }),
      });
      onSaved();
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) expired(); else setError(e instanceof Error ? e.message : t("errorKafedraUpdate"));
    } finally { inFlight.current = false; setBusy(false); }
  }

  return <Dialog open={!!target} onClose={close} title={target ? t("dialogEditKafedraTitle", { nomi: target.nomi.uz }) : ""}>
    <form onSubmit={submit} className={styles.formGrid}>
      <TranslatableNameFields idPrefix="admin-edit-kafedra" uz={nomi} setUz={setNomi} ru={nomiRu} setRu={setNomiRu}
        en={nomiEn} setEn={setNomiEn} ar={nomiAr} setAr={setNomiAr} busy={busy} />
      <Field label={t("kafedraCodeLabel")} htmlFor="admin-edit-kafedra-kodi" hint={t("kafedraCodeHint")}>
        <Input id="admin-edit-kafedra-kodi" required maxLength={32} value={qisqaKodi} disabled={busy}
          onChange={e => setQisqaKodi(e.target.value)} />
      </Field>

      <Pop show={!!error}>{error && <Alert variant="error">{error}</Alert>}</Pop>

      <div style={{ display: "flex", justifyContent: "flex-end", gap: "var(--sp-3)" }}>
        <Button type="button" variant="secondary" onClick={close} disabled={busy}>{tCommon("cancel")}</Button>
        <Button type="submit" loading={busy} disabled={!nomi.trim() || !qisqaKodi.trim()}>{t("editKafedraSubmit")}</Button>
      </div>
    </form>
  </Dialog>;
}

function AddFanDialog({ open, onClose, onAdded }: { open: boolean; onClose: () => void; onAdded: () => void }) {
  const t = useTranslations("admin");
  const tCommon = useTranslations("common");
  const expired = useSessionExpired();
  const [nomi, setNomi] = useState("");
  const [nomiRu, setNomiRu] = useState("");
  const [nomiEn, setNomiEn] = useState("");
  const [nomiAr, setNomiAr] = useState("");
  const [qisqaKodi, setQisqaKodi] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  function reset() { setNomi(""); setNomiRu(""); setNomiEn(""); setNomiAr(""); setQisqaKodi(""); setError(null); }
  function close() { if (busy) return; reset(); onClose(); }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!nomi.trim() || !qisqaKodi.trim() || inFlight.current) return;
    inFlight.current = true; setBusy(true); setError(null);
    try {
      await api("/admin/fan", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nomi: nomi.trim(), qisqa_kodi: qisqaKodi.trim(),
          nomi_ru: nomiRu.trim() || null, nomi_en: nomiEn.trim() || null, nomi_ar: nomiAr.trim() || null,
        }),
      });
      reset(); onAdded();
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) expired(); else setError(e instanceof Error ? e.message : t("errorFanCreate"));
    } finally { inFlight.current = false; setBusy(false); }
  }

  return <Dialog open={open} onClose={close} title={t("dialogNewFanTitle")}>
    <form onSubmit={submit} className={styles.formGrid}>
      <TranslatableNameFields idPrefix="admin-new-fan" uz={nomi} setUz={setNomi} ru={nomiRu} setRu={setNomiRu}
        en={nomiEn} setEn={setNomiEn} ar={nomiAr} setAr={setNomiAr} busy={busy} />
      <Field label={t("fanCodeLabel")} htmlFor="admin-new-fan-kodi" hint={t("kafedraCodeHint")}>
        <Input id="admin-new-fan-kodi" required maxLength={32} value={qisqaKodi} disabled={busy}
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

function EditFanDialog({ target, onClose, onSaved }: { target: Fan | null; onClose: () => void; onSaved: () => void }) {
  const t = useTranslations("admin");
  const tCommon = useTranslations("common");
  const expired = useSessionExpired();
  const [nomi, setNomi] = useState("");
  const [nomiRu, setNomiRu] = useState("");
  const [nomiEn, setNomiEn] = useState("");
  const [nomiAr, setNomiAr] = useState("");
  const [qisqaKodi, setQisqaKodi] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wasTarget, setWasTarget] = useState(target);
  const inFlight = useRef(false);

  // See EditKafedraDialog's identical comment above.
  if (target !== wasTarget) {
    setWasTarget(target);
    if (target) {
      setNomi(target.nomi.uz); setNomiRu(target.nomi.ru || ""); setNomiEn(target.nomi.en || ""); setNomiAr(target.nomi.ar || "");
      setQisqaKodi(target.qisqa_kodi); setError(null);
    }
  }

  function close() { if (busy) return; onClose(); }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!target || !nomi.trim() || !qisqaKodi.trim() || inFlight.current) return;
    inFlight.current = true; setBusy(true); setError(null);
    try {
      await api(`/admin/fan/${target.id}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nomi: nomi.trim(), qisqa_kodi: qisqaKodi.trim(),
          nomi_ru: nomiRu.trim() || null, nomi_en: nomiEn.trim() || null, nomi_ar: nomiAr.trim() || null,
        }),
      });
      onSaved();
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) expired(); else setError(e instanceof Error ? e.message : t("errorFanUpdate"));
    } finally { inFlight.current = false; setBusy(false); }
  }

  return <Dialog open={!!target} onClose={close} title={target ? t("dialogEditFanTitle", { nomi: target.nomi.uz }) : ""}>
    <form onSubmit={submit} className={styles.formGrid}>
      <TranslatableNameFields idPrefix="admin-edit-fan" uz={nomi} setUz={setNomi} ru={nomiRu} setRu={setNomiRu}
        en={nomiEn} setEn={setNomiEn} ar={nomiAr} setAr={setNomiAr} busy={busy} />
      <Field label={t("fanCodeLabel")} htmlFor="admin-edit-fan-kodi" hint={t("kafedraCodeHint")}>
        <Input id="admin-edit-fan-kodi" required maxLength={32} value={qisqaKodi} disabled={busy}
          onChange={e => setQisqaKodi(e.target.value)} />
      </Field>

      <Pop show={!!error}>{error && <Alert variant="error">{error}</Alert>}</Pop>

      <div style={{ display: "flex", justifyContent: "flex-end", gap: "var(--sp-3)" }}>
        <Button type="button" variant="secondary" onClick={close} disabled={busy}>{tCommon("cancel")}</Button>
        <Button type="submit" loading={busy} disabled={!nomi.trim() || !qisqaKodi.trim()}>{t("editFanSubmit")}</Button>
      </div>
    </form>
  </Dialog>;
}

/** Combines what used to be two separate row actions (the enable/disable
 * toggle and the reset-password dialog) into one "manage user" modal, opened
 * from a single settings icon button, so a row only ever carries one action
 * control next to its status dot. */
function ManageUserDialog({ target, isSelf, isSuperAdmin, isSuperAdminViewer, busy, kafedraList, locale, roleLabel, onClose, onToggleEnabled, onChangeRole, onChangeKafedra, onPasswordReset }: {
  target: AdminUser | null; isSelf: boolean; isSuperAdmin: boolean; isSuperAdminViewer: boolean; busy: boolean; kafedraList: Kafedra[] | null; locale: string;
  roleLabel: Record<string, string>;
  onClose: () => void; onToggleEnabled: (target: AdminUser) => void; onChangeRole: (target: AdminUser, role: string) => void;
  onChangeKafedra: (target: AdminUser, qisqaKodi: string) => void;
  onPasswordReset: () => void;
}) {
  const t = useTranslations("admin");
  const tCommon = useTranslations("common");
  const expired = useSessionExpired();
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pwBusy, setPwBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const mismatch = !!password && !!confirmPassword && password !== confirmPassword;

  function resetFields() { setPassword(""); setConfirmPassword(""); setError(null); }
  function close() { if (pwBusy) return; resetFields(); onClose(); }

  async function submitPassword(event: FormEvent) {
    event.preventDefault();
    if (!target || !password || mismatch || inFlight.current) return;
    inFlight.current = true; setPwBusy(true); setError(null);
    try {
      await api(`/admin/users/${target.id}/password`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password }),
      });
      resetFields(); onPasswordReset();
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) expired(); else setError(e instanceof Error ? e.message : t("errorPasswordReset"));
    } finally { inFlight.current = false; setPwBusy(false); }
  }

  // super_admin's own state/credentials are backend-refused here too
  // (devlog/2026-12-22.md) -- disabled, not hidden, so an admin sees the
  // control is out of their reach rather than the action quietly failing.
  const toggleDisabled = busy || isSelf || isSuperAdmin;

  return <Dialog open={!!target} onClose={close} title={target ? t("dialogManageUserTitle", { username: target.username }) : ""}>
    <div className={styles.formGrid}>
      <div className={styles.manageStatusRow}>
        <span className={styles.statusDot} data-active={!!target?.enabled} role="img"
          title={target?.enabled ? t("statusActive") : t("statusDisabled")}
          aria-label={target?.enabled ? t("statusActive") : t("statusDisabled")} />
        <span>{target?.enabled ? t("statusActive") : t("statusDisabled")}</span>
        <Button type="button" variant="secondary" disabled={toggleDisabled}
          onClick={() => target && onToggleEnabled(target)}>
          {isSelf ? t("selfDisableLabel") : target?.enabled ? t("disableAccountLabel") : t("enableAccountLabel")}
        </Button>
      </div>

      {target && !isSuperAdmin && (isSuperAdminViewer || target.role !== "admin") && (
        <Field label={t("headerRole")} htmlFor="admin-manage-role">
          <Select id="admin-manage-role" value={target.role} disabled={busy}
            onChange={e => onChangeRole(target, e.target.value)}>
            {assignableRoles(isSuperAdminViewer).map(roleOption => <option key={roleOption} value={roleOption}>{roleLabel[roleOption]}</option>)}
          </Select>
        </Field>
      )}

      {target && KAFEDRA_ROLES.has(target.role) && (
        <Field label={t("headerKafedra")} htmlFor="admin-manage-kafedra">
          <Select id="admin-manage-kafedra" value={(target.kafedra_id && kafedraList?.find(k => k.id === target.kafedra_id)?.qisqa_kodi) || UNASSIGNED}
            disabled={busy || !kafedraList} onChange={e => onChangeKafedra(target, e.target.value)}>
            <option value={UNASSIGNED}>{t("kafedraUnassigned")}</option>
            {kafedraList?.map(k => <option key={k.id} value={k.qisqa_kodi}>{localizedName(k.nomi, locale)}</option>)}
          </Select>
        </Field>
      )}

      <form onSubmit={submitPassword} className={styles.formGrid}>
        <Field label={t("newPasswordFieldLabel")} htmlFor="admin-reset-password" hint={t("passwordHint")}>
          <PasswordInput id="admin-reset-password" required autoComplete="new-password" value={password} disabled={pwBusy || isSuperAdmin}
            onChange={e => setPassword(e.target.value)} />
        </Field>
        <Field label={t("confirmPasswordFieldLabel")} htmlFor="admin-reset-password-confirm"
          error={mismatch ? t("errorPasswordMismatch") : undefined}>
          <PasswordInput id="admin-reset-password-confirm" required autoComplete="new-password" value={confirmPassword} disabled={pwBusy || isSuperAdmin}
            onChange={e => setConfirmPassword(e.target.value)} />
        </Field>

        <Pop show={!!error}>{error && <Alert variant="error">{error}</Alert>}</Pop>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: "var(--sp-3)" }}>
          <Button type="button" variant="secondary" onClick={close} disabled={pwBusy}>{tCommon("cancel")}</Button>
          <Button type="submit" loading={pwBusy} disabled={!password || mismatch || isSuperAdmin}>{t("resetPasswordSubmit")}</Button>
        </div>
      </form>
    </div>
  </Dialog>;
}
