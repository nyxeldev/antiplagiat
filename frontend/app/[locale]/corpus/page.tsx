"use client";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, ApiError, uploadApiWithProgress } from "../../../lib/client-api";
import { pickFilesFromDrive } from "../../../lib/google-drive";
import { localizedName, type LocalizedName } from "../../../lib/localized-name";
import { useSessionExpired, useUser } from "../../account-shell";
import { IconCheck, IconCloud, IconDatabase, IconHistory, IconLoader, IconPlus, IconShield, IconTrash, IconUpload, IconUser, IconX } from "../../icons";
import { Pop, Rise } from "../../motion";
import { Alert, Badge, Button, Card, EmptyState, Field, IconButton, Input, LinkButton, Pagination, ProgressBar, SearchInput, Select, Skeleton } from "../../ui/primitives";
import { ConfirmDialog, Dialog } from "../../ui/Dialog";
import { Dropzone } from "../../ui/Dropzone";
import { iconFor } from "../../ui/FileItem";
import { useDebouncedValue } from "../../use-debounced-value";
import styles from "./corpus.module.css";
import pageStyles from "../../page.module.css";
import uiStyles from "../../ui/ui.module.css";

const MIB = 1024 * 1024;

type SimilarDoc = {
  id: string; title: string; coverage_percent: number;
  uploaded_by_username: string | null; uploaded_by_full_name: string | null;
};
type Item = {
  id: string; title: string; author_display: string; doc_type: string; year: number | null;
  language_hint: string; source_note: string; permission_basis: string; original_filename: string;
  content_sha256: string; char_count: number; token_count: number; status: string;
  review_status: string; rejection_reason: string | null; uploaded_by_user_id: string;
  uploaded_by_username: string | null; uploaded_by_full_name: string | null;
  kafedra_id: string | null; kafedra_nomi: LocalizedName | null;
  fan_id: string | null; fan_nomi: LocalizedName | null;
  created_at: string; withdrawn_at: string | null;
  similar_documents?: SimilarDoc[];
};
type Kafedra = { id: string; nomi: LocalizedName; qisqa_kodi: string; created_at: string };
type Fan = Kafedra;
// Not a real kafedra id -- selects the SAME scoped view (manager_scope() in
// backend/corpus.py) a kafedra_mudiri gets, but for kafedrasiz ("umumiy")
// documents only. Mirrors backend/corpus.py's UMUMIY_SCOPE constant.
const UMUMIY_SCOPE = "umumiy";

function groupByUploader(items: Item[]) {
  const groups: { key: string; label: string; items: Item[] }[] = [];
  const byKey = new Map<string, { key: string; label: string; items: Item[] }>();
  for (const item of items) {
    let group = byKey.get(item.uploaded_by_user_id);
    if (!group) {
      group = { key: item.uploaded_by_user_id, label: item.uploaded_by_full_name || item.uploaded_by_username || "—", items: [] };
      byKey.set(item.uploaded_by_user_id, group);
      groups.push(group);
    }
    group.items.push(item);
  }
  return groups;
}

export default function CorpusAdmin() {
  const t = useTranslations("corpus");
  const tCommon = useTranslations("common");
  const locale = useLocale();
  const DOC_TYPE_LABEL: Record<string, string> = {
    bmi: t("docType.bmi"), dissertatsiya: t("docType.dissertatsiya"), kurs_ishi: t("docType.kurs_ishi"),
    maqola: t("docType.maqola"), boshqa: t("docType.boshqa"),
  };
  const STATUS_LABEL: Record<string, string> = { active: t("statusActive"), withdrawn: t("statusWithdrawn") };
  const REVIEW_STATUS_LABEL: Record<string, string> = { pending: t("reviewPending"), approved: t("reviewApproved"), rejected: t("reviewRejected") };

  const user = useUser();
  const expired = useSessionExpired();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(search, 300);
  const [prevDebouncedSearch, setPrevDebouncedSearch] = useState(debouncedSearch);
  const [status, setStatus] = useState("active");
  const [reviewStatus, setReviewStatus] = useState("");
  const [version, setVersion] = useState(0);
  const [data, setData] = useState<{ items: Item[]; has_next: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<Item | null>(null);
  const [confirming, setConfirming] = useState<Item | null>(null);
  const [withdrawing, setWithdrawing] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [moderating, setModerating] = useState(false);
  const [rejecting, setRejecting] = useState<Item | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [rejectReasonError, setRejectReasonError] = useState<string | null>(null);
  const [confirmingReject, setConfirmingReject] = useState<Item | null>(null);
  const [kafedraList, setKafedraList] = useState<Kafedra[] | null>(null);
  const [kafedraError, setKafedraError] = useState<string | null>(null);
  const [kafedraFilter, setKafedraFilter] = useState(""); // "" = every kafedra combined
  const [fanList, setFanList] = useState<Fan[] | null>(null);
  const [fanFilter, setFanFilter] = useState(""); // "" = every fan (unfiltered)
  const [editing, setEditing] = useState(false);
  const [editForm, setEditForm] = useState<
    { title: string; author_display: string; doc_type: string; year: string; language_hint: string; source_note: string } | null
  >(null);
  const [editBusy, setEditBusy] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const allowed = !!user && (user.role === "admin" || user.role === "super_admin" || user.role === "kafedra_mudiri");
  // admin/super_admin get an optional kafedra filter (default: every kafedra
  // combined); kafedra_mudiri never sees it -- its own kafedra is fixed
  // server-side (manager_scope() in backend/corpus.py).
  const isAdmin = !!user && (user.role === "admin" || user.role === "super_admin");
  // Browsing what's already been withdrawn is a super_admin-only view (backend
  // enforces this too, in corpus_api.py's listing()/detail() -- admin and
  // kafedra_mudiri can still withdraw an active document, they just can't
  // review the withdrawn list afterwards).
  const isSuperAdmin = !!user && user.role === "super_admin";

  useEffect(() => {
    if (!allowed || !isAdmin) return;
    const controller = new AbortController();
    api("/admin/kafedra", { signal: controller.signal })
      .then(result => { setKafedraList(result.items); setKafedraError(null); })
      .catch(e => {
        if (controller.signal.aborted) return;
        if (e instanceof ApiError && e.status === 401) expired(); else setKafedraError(e instanceof Error ? e.message : t("errorKafedraListLoad"));
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowed, isAdmin, version, expired]);

  useEffect(() => {
    if (!allowed) return;
    const controller = new AbortController();
    api("/corpus/fan", { signal: controller.signal })
      .then(result => { setFanList(result.items); })
      .catch(e => {
        if (controller.signal.aborted) return;
        if (e instanceof ApiError && e.status === 401) expired(); else setKafedraError(e instanceof Error ? e.message : t("errorFanListLoad"));
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowed, version, expired]);

  useEffect(() => {
    if (!allowed) return;
    const controller = new AbortController();
    const reviewParam = reviewStatus ? `&review_status=${reviewStatus}` : "";
    const kafedraParam = isAdmin && kafedraFilter ? `&kafedra_id=${encodeURIComponent(kafedraFilter)}` : "";
    const fanParam = fanFilter ? `&fan_id=${encodeURIComponent(fanFilter)}` : "";
    const searchParam = debouncedSearch.trim() ? `&q=${encodeURIComponent(debouncedSearch.trim())}` : "";
    api(`/corpus/documents?page=${page}&status=${status}${reviewParam}${kafedraParam}${fanParam}${searchParam}`, { signal: controller.signal })
      .then(result => { setData(result); setError(null); })
      .catch(e => {
        if (controller.signal.aborted) return;
        if (e instanceof ApiError && e.status === 401) expired(); else setError(e instanceof Error ? e.message : t("errorList"));
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowed, page, status, reviewStatus, isAdmin, kafedraFilter, fanFilter, debouncedSearch, version, expired]);

  // See history/page.tsx's identical check for why this is inline during
  // render rather than a useEffect: debouncing decouples "the value changed"
  // from "we're about to refetch", so the reset can't live in the keystroke
  // handler, but doing it in an effect would cause an extra cascading render.
  if (debouncedSearch !== prevDebouncedSearch) { setPrevDebouncedSearch(debouncedSearch); setData(null); setPage(1); }

  async function withdraw(item: Item) {
    setWithdrawing(true); setError(null);
    try {
      await api(`/corpus/documents/${item.id}/withdraw`, { method: "POST" });
      setConfirming(null); setDetail(null); setData(null); setVersion(v => v + 1);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) expired(); else setError(e instanceof Error ? e.message : t("errorWithdraw"));
    } finally { setWithdrawing(false); }
  }

  async function approve(item: Item) {
    setModerating(true); setError(null);
    try {
      await api(`/corpus/documents/${item.id}/approve`, { method: "POST" });
      setDetail(null); setData(null); setVersion(v => v + 1);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) expired(); else setError(e instanceof Error ? e.message : t("errorApprove"));
    } finally { setModerating(false); }
  }

  function openReject(item: Item) { setRejecting(item); setRejectReason(""); setRejectReasonError(null); }

  function proceedToConfirmReject() {
    if (!rejectReason.trim()) { setRejectReasonError(t("errorRejectReasonRequired")); return; }
    setConfirmingReject(rejecting); setRejecting(null);
  }

  async function rejectConfirmed() {
    if (!confirmingReject) return;
    setModerating(true); setError(null);
    try {
      await api(`/corpus/documents/${confirmingReject.id}/reject`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: rejectReason.trim() }),
      });
      setConfirmingReject(null); setDetail(null); setData(null); setVersion(v => v + 1);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) expired(); else setError(e instanceof Error ? e.message : t("errorReject"));
    } finally { setModerating(false); }
  }

  // The list row already has everything except similar_documents (too costly
  // to compute -- a real plagiarism-comparison pass -- for every row of a
  // whole page, see corpus.find_similar()'s own docstring), so open with what
  // we already have for a snappy dialog, then refresh from the real detail
  // endpoint to pick that up.
  function openDetail(item: Item) {
    setEditing(false); setEditError(null); setDetail(item);
    api(`/corpus/documents/${item.id}`)
      .then(fresh => setDetail(current => current?.id === item.id ? fresh : current))
      .catch(e => { if (e instanceof ApiError && e.status === 401) expired(); });
  }

  function startEdit() {
    if (!detail) return;
    setEditForm({
      title: detail.title, author_display: detail.author_display, doc_type: detail.doc_type,
      year: detail.year != null ? String(detail.year) : "", language_hint: detail.language_hint,
      source_note: detail.source_note,
    });
    setEditError(null); setEditing(true);
  }
  function cancelEdit() { setEditing(false); setEditError(null); }

  async function saveEdit() {
    if (!detail || !editForm) return;
    setEditBusy(true); setEditError(null);
    try {
      const year = editForm.year.trim() ? Number(editForm.year) : null;
      await api(`/corpus/documents/${detail.id}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...editForm, year }),
      });
      setDetail(prev => prev ? { ...prev, ...editForm, year } : prev);
      setEditing(false); setData(null); setVersion(v => v + 1);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) expired(); else setEditError(e instanceof Error ? e.message : t("errorEdit"));
    } finally { setEditBusy(false); }
  }

  if (!user) return null;
  if (!allowed) {
    return <Rise><Card>
      <EmptyState icon={<IconDatabase />} title={t("accessDeniedTitle")} description={t("accessDeniedDescription")} />
    </Card></Rise>;
  }

  return <Rise>
    <Card>
      <div className={pageStyles.sectionHeading}>
        <h2>{t("heading")}</h2>
        <Button icon={<IconPlus />} onClick={() => setAddOpen(true)}>{t("addDocumentButton")}</Button>
      </div>
      <p className={pageStyles.muted}>{t("description")}</p>

      {kafedraError && <Alert variant="error">{kafedraError} <LinkButton onClick={() => setVersion(v => v + 1)}>{t("retry")}</LinkButton></Alert>}

      <div className={pageStyles.filters}>
        <SearchInput className={pageStyles.search} placeholder={t("searchPlaceholder")} aria-label={t("searchLabel")}
          value={search} onChange={e => setSearch(e.target.value)} />
        {isSuperAdmin && <Select className={pageStyles.select} value={status} aria-label={t("statusFilterLabel")}
          onChange={e => { setData(null); setStatus(e.target.value); setPage(1); }}>
          <option value="active">{t("statusActive")}</option>
          <option value="withdrawn">{t("statusWithdrawn")}</option>
          <option value="all">{t("statusAll")}</option>
        </Select>}
        <Select className={pageStyles.select} value={reviewStatus} aria-label={t("reviewFilterLabel")}
          onChange={e => { setData(null); setReviewStatus(e.target.value); setPage(1); }}>
          <option value="">{t("reviewAll")}</option>
          <option value="pending">{t("reviewPending")}</option>
          <option value="approved">{t("reviewApproved")}</option>
          <option value="rejected">{t("reviewRejected")}</option>
        </Select>
        {isAdmin && <Select className={pageStyles.select} value={kafedraFilter} aria-label={t("kafedraFilterLabel")}
          onChange={e => { setData(null); setKafedraFilter(e.target.value); setPage(1); }}>
          <option value="">{t("kafedraFilterAll")}</option>
          <option value={UMUMIY_SCOPE}>{t("umumiyKafedraLabel")}</option>
          {kafedraList?.map(k => <option key={k.id} value={k.id}>{localizedName(k.nomi, locale)}</option>)}
        </Select>}
        <Select className={pageStyles.select} value={fanFilter} aria-label={t("fanFilterLabel")}
          onChange={e => { setData(null); setFanFilter(e.target.value); setPage(1); }}>
          <option value="">{t("fanFilterAll")}</option>
          <option value={UMUMIY_SCOPE}>{t("umumiyFanLabel")}</option>
          {fanList?.map(f => <option key={f.id} value={f.id}>{localizedName(f.nomi, locale)}</option>)}
        </Select>
      </div>

      {error && <Alert variant="error">{error} <LinkButton onClick={() => { setData(null); setVersion(v => v + 1); }}>{t("retry")}</LinkButton></Alert>}

      {!data && !error && <div className={styles.table} role="status" aria-label={t("loadingLabel")}>
        {[0, 1, 2].map(i => <Skeleton key={i} height="4.25rem" style={{ borderRadius: "var(--r-md)" }} />)}
      </div>}

      {data && <>
        {!data.items.length
          ? <EmptyState icon={<IconDatabase />} title={t("emptyTitle")}
              description={search.trim() ? t("emptyDescriptionSearch") : t("emptyDescriptionFilter")} />
          : <div className={styles.groups}>
              {groupByUploader(data.items).map(group => (
                <div key={group.key} className={styles.group}>
                  <div className={styles.groupHeading}><IconUser />{group.label}</div>
                  <div className={styles.table}>
                    <div className={styles.headerRow}><span>{t("headerDoc")}</span><span>{t("headerType")}</span><span>{t("headerYear")}</span><span>{t("headerStatus")}</span><span /></div>
                    {group.items.map(item => (
                      <div key={item.id} role="button" tabIndex={0} className={styles.row} onClick={() => openDetail(item)}
                        onKeyDown={e => {
                          if (e.target !== e.currentTarget) return;
                          if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openDetail(item); }
                        }}>
                        <div>
                          <div className={styles.title}>{item.title}</div>
                          <div className={styles.author}>{item.author_display}</div>
                          {isAdmin && !kafedraFilter && (
                            <Badge variant="neutral">{item.kafedra_nomi ? localizedName(item.kafedra_nomi, locale) : t("umumiyKafedraLabel")}</Badge>
                          )}
                          <Badge variant="neutral">{item.fan_nomi ? localizedName(item.fan_nomi, locale) : t("umumiyFanLabel")}</Badge>
                        </div>
                        <span>{DOC_TYPE_LABEL[item.doc_type] ?? item.doc_type}</span>
                        <span className={styles.year}>{item.year ?? "—"}</span>
                        <span style={{ display: "flex", flexDirection: "column", gap: "var(--sp-1)", alignItems: "flex-start" }}>
                          <Badge variant={item.status === "active" ? "accent" : "neutral"}>{STATUS_LABEL[item.status] ?? item.status}</Badge>
                          {item.review_status !== "approved" && (
                            <Badge variant={item.review_status === "rejected" ? "danger" : "cyan"}>
                              {REVIEW_STATUS_LABEL[item.review_status] ?? item.review_status}
                            </Badge>
                          )}
                        </span>
                        <span className={styles.actions} onClick={e => e.stopPropagation()}>
                          {item.status === "active" && item.review_status === "pending" ? (
                            <>
                              <IconButton label={t("approveLabel", { title: item.title })} icon={<IconCheck />}
                                disabled={moderating} onClick={() => approve(item)} />
                              <IconButton label={t("rejectLabel", { title: item.title })} icon={<IconX />}
                                disabled={moderating} onClick={() => openReject(item)} />
                            </>
                          ) : item.status === "active" && (
                            <IconButton label={t("withdrawRowLabel", { title: item.title })} icon={<IconTrash />} onClick={() => setConfirming(item)} />
                          )}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>}
        {data.items.length > 0 && <Pagination page={page} hasNext={data.has_next} onChange={next => { setData(null); setPage(next); }} />}
      </>}
    </Card>

    {/* kafedra_mudiri has no access to the /admin panel at all (ADMIN_ROLES
       there is admin/super_admin only), so this is its only way to grant a
       teacher submission access and toggle direct-vs-reviewed mode -- admin/
       super_admin already have the fuller version of this in the admin panel. */}
    {user.role === "kafedra_mudiri" && <TeacherSubmissionAccessCard />}

    <AddDocumentDialog open={addOpen} onClose={() => setAddOpen(false)}
      onAdded={() => { setData(null); setVersion(v => v + 1); }}
      isAdmin={isAdmin} kafedraList={kafedraList} defaultKafedraId={kafedraFilter || UMUMIY_SCOPE}
      fanList={fanList} defaultFanId={fanFilter || UMUMIY_SCOPE} />

    <Dialog open={!!detail} onClose={() => { setDetail(null); setEditing(false); }} title={detail?.title ?? ""}>
      {detail && <>
        {!!detail.similar_documents?.length && (
          <Alert variant="warning">
            <strong>{t("similar.heading")}</strong>
            <p>{t("similar.description", { percent: Math.round(detail.similar_documents[0].coverage_percent) })}</p>
            <ul className={styles.similarList}>
              {detail.similar_documents.map(s => (
                <li key={s.id}>
                  <span className={styles.similarTitle}>{s.title}</span>
                  {" — "}<Badge variant="cyan">{t("similar.coverageLabel", { percent: Math.round(s.coverage_percent) })}</Badge>
                  {" "}{t("similar.uploadedByLabel", { name: s.uploaded_by_full_name || s.uploaded_by_username || "—" })}
                </li>
              ))}
            </ul>
          </Alert>
        )}

        {editing && editForm ? (
          <div className={styles.formGrid}>
            <Field label={t("addDoc.titleLabel")} htmlFor="edit-title">
              <Input id="edit-title" required maxLength={300} value={editForm.title} disabled={editBusy}
                onChange={e => setEditForm(f => f && { ...f, title: e.target.value })} />
            </Field>
            <Field label={t("addDoc.authorLabel")} htmlFor="edit-author">
              <Input id="edit-author" maxLength={300} value={editForm.author_display} disabled={editBusy}
                onChange={e => setEditForm(f => f && { ...f, author_display: e.target.value })} />
            </Field>
            <Field label={t("addDoc.typeLabel")} htmlFor="edit-type">
              <Select id="edit-type" value={editForm.doc_type} disabled={editBusy}
                onChange={e => setEditForm(f => f && { ...f, doc_type: e.target.value })}>
                {Object.entries(DOC_TYPE_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </Select>
            </Field>
            <Field label={t("addDoc.yearLabel")} htmlFor="edit-year">
              <Input id="edit-year" type="number" min={1900} max={2300} value={editForm.year} disabled={editBusy}
                onChange={e => setEditForm(f => f && { ...f, year: e.target.value })} />
            </Field>
            <Field label={t("addDoc.languageLabel")} htmlFor="edit-lang">
              <Input id="edit-lang" maxLength={32} value={editForm.language_hint} disabled={editBusy}
                onChange={e => setEditForm(f => f && { ...f, language_hint: e.target.value })} />
            </Field>
            <Field label={t("addDoc.sourceNoteLabel")} htmlFor="edit-note">
              <Input id="edit-note" maxLength={2000} value={editForm.source_note} disabled={editBusy}
                onChange={e => setEditForm(f => f && { ...f, source_note: e.target.value })} />
            </Field>
            <Pop show={!!editError}>{editError && <Alert variant="error">{editError}</Alert>}</Pop>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: "var(--sp-3)" }}>
              <Button variant="secondary" onClick={cancelEdit} disabled={editBusy}>{t("cancelEditButton")}</Button>
              <Button onClick={saveEdit} loading={editBusy}>{t("saveButton")}</Button>
            </div>
          </div>
        ) : <>
          <dl className={styles.detailGrid}>
            <dt>{t("detail.author")}</dt><dd>{detail.author_display}</dd>
            <dt>{t("detail.type")}</dt><dd>{DOC_TYPE_LABEL[detail.doc_type] ?? detail.doc_type}</dd>
            <dt>{t("detail.year")}</dt><dd>{detail.year ?? "—"}</dd>
            <dt>{t("detail.language")}</dt><dd>{detail.language_hint}</dd>
            <dt>{t("detail.sourceNote")}</dt><dd>{detail.source_note || "—"}</dd>
            <dt>{t("detail.permissionBasis")}</dt><dd>{detail.permission_basis}</dd>
            <dt>{t("detail.originalFilename")}</dt><dd>{detail.original_filename}</dd>
            <dt>{t("detail.size")}</dt><dd>{t("detail.sizeValue", { chars: detail.char_count, tokens: detail.token_count })}</dd>
            <dt>{t("detail.uploadedAt")}</dt><dd>{new Date(detail.created_at).toLocaleString(locale)}</dd>
            <dt>{t("detail.status")}</dt><dd><Badge variant={detail.status === "active" ? "accent" : "neutral"}>{STATUS_LABEL[detail.status] ?? detail.status}</Badge></dd>
            <dt>{t("detail.review")}</dt><dd>
              <Badge variant={detail.review_status === "rejected" ? "danger" : detail.review_status === "pending" ? "cyan" : "accent"}>
                {REVIEW_STATUS_LABEL[detail.review_status] ?? detail.review_status}
              </Badge>
            </dd>
            {detail.review_status === "rejected" && detail.rejection_reason && (
              <><dt>{t("detail.rejectionReason")}</dt><dd>{detail.rejection_reason}</dd></>
            )}
          </dl>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: "var(--sp-3)" }}>
            <Button variant="secondary" onClick={() => setDetail(null)}>{t("closeButton")}</Button>
            {detail.status === "active" && <Button variant="secondary" onClick={startEdit}>{t("editButton")}</Button>}
            {detail.status === "active" && detail.review_status === "pending" && (
              <>
                <Button variant="destructive" onClick={() => openReject(detail)}>{t("rejectButton")}</Button>
                <Button onClick={() => approve(detail)} loading={moderating}>{t("approveButton")}</Button>
              </>
            )}
            {detail.status === "active" && detail.review_status !== "pending" && <Button variant="destructive" onClick={() => setConfirming(detail)}>{t("withdrawButton")}</Button>}
          </div>
        </>}
      </>}
    </Dialog>

    <ConfirmDialog open={!!confirming} onClose={() => setConfirming(null)} onConfirm={() => confirming && withdraw(confirming)}
      title={t("confirmWithdrawTitle")} confirmLabel={t("confirmWithdrawLabel")} busy={withdrawing}
      description={confirming && t("confirmWithdrawDescription", { title: confirming.title })} />

    <Dialog open={!!rejecting} onClose={() => setRejecting(null)} title={t("rejectDialogTitle")}>
      {rejecting && <div className={styles.formGrid}>
        <Field label={t("rejectReasonLabel")} htmlFor="reject-reason" error={rejectReasonError ?? undefined}>
          <Input id="reject-reason" required value={rejectReason}
            onChange={e => { setRejectReason(e.target.value); setRejectReasonError(null); }} />
        </Field>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: "var(--sp-3)" }}>
          <Button type="button" variant="secondary" onClick={() => setRejecting(null)}>{tCommon("cancel")}</Button>
          <Button type="button" variant="destructive" onClick={proceedToConfirmReject}>{t("continueButton")}</Button>
        </div>
      </div>}
    </Dialog>

    <ConfirmDialog open={!!confirmingReject} onClose={() => setConfirmingReject(null)} onConfirm={rejectConfirmed}
      title={t("confirmRejectTitle")} confirmLabel={t("confirmRejectLabel")} busy={moderating}
      description={confirmingReject && t("confirmRejectDescription", { title: confirmingReject.title })} />
  </Rise>;
}

type BatchItem = {
  id: string; file: File; title: string; status: "queued" | "uploading" | "done" | "error"; error?: string;
  /** 0-100 while its bytes are going out, `null` once sent but still awaiting the server. */
  progress?: number | null;
  /** Set from the upload response's similar_documents once status is "done". */
  similar?: SimilarDoc[];
};

function newBatchItem(file: File): BatchItem {
  return { id: `${file.name}-${file.size}-${file.lastModified}-${Math.random().toString(36).slice(2)}`,
    file, title: file.name.replace(/\.(txt|docx|pdf)$/i, ""), status: "queued" };
}

type Teacher = {
  id: string; username: string; full_name: string | null;
  can_submit_to_corpus: boolean; auto_approve_submissions: boolean;
};

// kafedra_mudiri-only: grant/revoke an "ustoz" account's right to submit to
// the corpus, and separately switch it between direct (unreviewed) and
// reviewed admission -- backend/corpus.py's auto_approve_submissions, see
// corpus_api.py's set_submission_access docstring. admin/super_admin manage
// this instead via the fuller /admin panel (ADMIN_ROLES there excludes
// kafedra_mudiri entirely), so this card is this role's only path to it.
function TeacherSubmissionAccessCard() {
  const t = useTranslations("corpus");
  const expired = useSessionExpired();
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(search, 300);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ items: Teacher[]; has_next: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set());
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const q = debouncedSearch.trim() ? `&q=${encodeURIComponent(debouncedSearch.trim())}` : "";
    api(`/corpus/teachers?page=${page}${q}`, { signal: controller.signal })
      .then(result => { setData(result); setError(null); })
      .catch(e => {
        if (controller.signal.aborted) return;
        if (e instanceof ApiError && e.status === 401) expired(); else setError(e instanceof Error ? e.message : t("errorList"));
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, debouncedSearch, version, expired]);

  function withBusy(id: string, task: () => Promise<void>) {
    setBusyIds(prev => new Set(prev).add(id));
    setError(null);
    task()
      .then(() => setVersion(v => v + 1))
      .catch(e => { if (e instanceof ApiError && e.status === 401) expired(); else setError(e instanceof Error ? e.message : t("errorAction")); })
      .finally(() => setBusyIds(prev => { const next = new Set(prev); next.delete(id); return next; }));
  }

  function toggleAccess(teacher: Teacher) {
    withBusy(teacher.id, () => api(`/users/${teacher.id}/corpus-submission-access`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: !teacher.can_submit_to_corpus, direct: teacher.auto_approve_submissions }),
    }).then(() => undefined));
  }

  function toggleDirect(teacher: Teacher) {
    withBusy(teacher.id, () => api(`/users/${teacher.id}/corpus-submission-access`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: true, direct: !teacher.auto_approve_submissions }),
    }).then(() => undefined));
  }

  return <Card>
    <div className={pageStyles.sectionHeading}><h2>{t("teacherAccess.heading")}</h2></div>
    <p className={pageStyles.muted}>{t("teacherAccess.description")}</p>
    <div className={pageStyles.filters}>
      <SearchInput className={pageStyles.search} placeholder={t("searchPlaceholder")} aria-label={t("searchLabel")}
        value={search} onChange={e => { setData(null); setSearch(e.target.value); setPage(1); }} />
    </div>
    {error && <Alert variant="error">{error} <LinkButton onClick={() => { setData(null); setVersion(v => v + 1); }}>{t("retry")}</LinkButton></Alert>}
    {!data && !error && <div className={styles.table} role="status" aria-label={t("loadingLabel")}>
      {[0, 1].map(i => <Skeleton key={i} height="3.5rem" style={{ borderRadius: "var(--r-md)" }} />)}
    </div>}
    {data && (!data.items.length
      ? <EmptyState icon={<IconUser />} title={t("teacherAccess.emptyTitle")} description={t("teacherAccess.emptyDescription")} />
      : <div className={styles.table}>
          {data.items.map(teacher => {
            const busy = busyIds.has(teacher.id);
            return <div key={teacher.id} className={styles.teacherRow}>
              <div>
                <div className={styles.title}>{teacher.full_name || teacher.username}</div>
                {teacher.full_name && <div className={styles.author}>{teacher.username}</div>}
              </div>
              <span className={styles.actions}>
                <span className={styles.statusDot} data-active={teacher.can_submit_to_corpus} role="img"
                  title={teacher.can_submit_to_corpus ? t("submissionGranted") : t("submissionDenied")}
                  aria-label={teacher.can_submit_to_corpus ? t("submissionGranted") : t("submissionDenied")} />
                <IconButton label={teacher.can_submit_to_corpus ? t("submissionRevokeLabel") : t("submissionGrantLabel")}
                  icon={teacher.can_submit_to_corpus ? <IconX /> : <IconCheck />} disabled={busy} onClick={() => toggleAccess(teacher)} />
                {teacher.can_submit_to_corpus && (
                  <>
                    <span title={teacher.auto_approve_submissions ? t("submissionDirectHint") : t("submissionReviewHint")}>
                      <Badge variant={teacher.auto_approve_submissions ? "accent" : "neutral"}>
                        {teacher.auto_approve_submissions ? t("submissionDirect") : t("submissionReview")}
                      </Badge>
                    </span>
                    <IconButton label={teacher.auto_approve_submissions ? t("submissionSwitchToReviewLabel") : t("submissionSwitchToDirectLabel")}
                      icon={teacher.auto_approve_submissions ? <IconHistory /> : <IconShield />} disabled={busy}
                      onClick={() => toggleDirect(teacher)} />
                  </>
                )}
              </span>
            </div>;
          })}
        </div>)}
    {data && data.items.length > 0 && <Pagination page={page} hasNext={data.has_next} onChange={next => { setData(null); setPage(next); }} />}
  </Card>;
}

function AddDocumentDialog({ open, onClose, onAdded, isAdmin, kafedraList, defaultKafedraId, fanList, defaultFanId }: {
  open: boolean; onClose: () => void; onAdded: () => void;
  isAdmin: boolean; kafedraList: Kafedra[] | null; defaultKafedraId: string;
  fanList: Fan[] | null; defaultFanId: string;
}) {
  const t = useTranslations("corpus");
  const locale = useLocale();
  const tCommon = useTranslations("common");
  const expired = useSessionExpired();
  const DOC_TYPE_LABEL: Record<string, string> = {
    bmi: t("docType.bmi"), dissertatsiya: t("docType.dissertatsiya"), kurs_ishi: t("docType.kurs_ishi"),
    maqola: t("docType.maqola"), boshqa: t("docType.boshqa"),
  };
  const VISIBILITY_LABEL: Record<string, string> = { excerpt: t("visibility.excerpt"), metadata_only: t("visibility.metadataOnly") };
  const STATUS_LABEL: Record<BatchItem["status"], string> = {
    queued: t("addDoc.statusQueued"), uploading: t("addDoc.statusUploading"),
    done: t("addDoc.statusDone"), error: t("addDoc.statusError"),
  };
  const STATUS_VARIANT: Record<BatchItem["status"], "neutral" | "cyan" | "accent" | "danger"> = {
    queued: "neutral", uploading: "cyan", done: "accent", error: "danger",
  };

  function fileError(file: File) {
    if (!/\.(txt|docx|pptx|pdf)$/i.test(file.name)) return t("fileErrorType");
    if (!file.size) return t("fileErrorEmpty");
    if (file.size > 100 * MIB) return t("fileErrorSize");
    return null;
  }

  const [items, setItems] = useState<BatchItem[]>([]);
  const [author, setAuthor] = useState("");
  const [docType, setDocType] = useState("bmi");
  const [year, setYear] = useState("");
  const [language, setLanguage] = useState("uz");
  const [sourceNote, setSourceNote] = useState("");
  const [permissionBasis, setPermissionBasis] = useState("");
  const [visibility, setVisibility] = useState("excerpt");
  const [kafedraId, setKafedraId] = useState(defaultKafedraId);
  const [fanId, setFanId] = useState(defaultFanId);
  const [wasOpen, setWasOpen] = useState(open);
  const [busy, setBusy] = useState(false);
  const [driveBusy, setDriveBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const inFlight = useRef(false);
  const driveConfigured = !!process.env.NEXT_PUBLIC_GOOGLE_OAUTH_CLIENT_ID && !!process.env.NEXT_PUBLIC_GOOGLE_PICKER_API_KEY;

  function reset() {
    setItems([]); setAuthor(""); setDocType("bmi"); setYear("");
    setLanguage("uz"); setSourceNote(""); setPermissionBasis(""); setVisibility("excerpt");
    setKafedraId(defaultKafedraId); setFanId(defaultFanId); setError(null);
    setConfirmDiscard(false);
  }
  // A stale kafedraId/fanId from a previous open can't survive a changed
  // outer filter -- each time the dialog opens, it's reseeded from whatever
  // is currently browsed/filtered on the page behind it. Inline during
  // render (see the debouncedSearch reset above) rather than a useEffect,
  // since this adjusts state in response to a prop change, not an external
  // system.
  if (open !== wasOpen) { setWasOpen(open); if (open) { setKafedraId(defaultKafedraId); setFanId(defaultFanId); } }
  const hasProgress = items.length > 0 || !!author.trim() || !!year
    || !!sourceNote.trim() || !!permissionBasis.trim();
  // Backdrop click / Escape / the Cancel button all route through here, so a
  // slip that would otherwise close the dialog mid-upload asks first instead
  // of silently discarding the picked files and filled fields.
  function close() {
    if (busy || confirmDiscard) return;
    if (hasProgress) { setConfirmDiscard(true); return; }
    reset(); onClose();
  }
  function discard() { reset(); onClose(); }

  function pick(files: File[]) {
    const problems: string[] = [];
    const accepted: BatchItem[] = [];
    for (const file of files) {
      const problem = fileError(file);
      if (problem) problems.push(`${file.name}: ${problem}`); else accepted.push(newBatchItem(file));
    }
    setError(problems.length ? problems.join(" ") : null);
    if (accepted.length) setItems(prev => [...prev, ...accepted]);
  }

  async function pickFromDrive() {
    if (driveBusy || busy) return;
    setDriveBusy(true); setError(null);
    try {
      const files = await pickFilesFromDrive(
        process.env.NEXT_PUBLIC_GOOGLE_OAUTH_CLIENT_ID!, process.env.NEXT_PUBLIC_GOOGLE_PICKER_API_KEY!,
      );
      if (files.length) pick(files);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("addDoc.driveError"));
    } finally {
      setDriveBusy(false);
    }
  }

  function removeItem(id: string) { setItems(prev => prev.filter(i => i.id !== id)); }
  function renameItem(id: string, title: string) { setItems(prev => prev.map(i => i.id === id ? { ...i, title } : i)); }

  const canSubmit = items.length > 0 && items.every(i => i.title.trim()) && permissionBasis.trim();

  // Files are ingested one at a time regardless (backend/corpus_api.py's
  // gate -- the sandboxed extraction worker is single use), so a batch is
  // just the existing single-file endpoint called in sequence; a failure on
  // one file (e.g. a duplicate) never stops the rest from being tried.
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!canSubmit || inFlight.current) return;
    inFlight.current = true; setBusy(true); setError(null);
    const batch = items;
    let okCount = 0;
    let anySimilar = false;
    for (const item of batch) {
      setItems(prev => prev.map(i => i.id === item.id ? { ...i, status: "uploading", progress: 0 } : i));
      const data = new FormData();
      data.append("file", item.file); data.append("title", item.title.trim()); data.append("author_display", author);
      data.append("doc_type", docType); data.append("language_hint", language);
      data.append("source_note", sourceNote); data.append("permission_basis", permissionBasis);
      data.append("visibility", visibility);
      if (year) data.append("year", year);
      if (isAdmin) data.append("kafedra_id", kafedraId);
      data.append("fan_id", fanId);
      try {
        const stored = await uploadApiWithProgress("/corpus/documents", { method: "POST", body: data, signal: AbortSignal.timeout(60_000) },
          pct => setItems(prev => prev.map(i => i.id === item.id ? { ...i, progress: pct } : i)));
        const similar = stored.similar_documents as SimilarDoc[] | undefined;
        if (similar?.length) anySimilar = true;
        setItems(prev => prev.map(i => i.id === item.id ? { ...i, status: "done", progress: undefined, similar } : i));
        okCount++;
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) { inFlight.current = false; setBusy(false); expired(); return; }
        const message = e instanceof Error && e.name !== "TimeoutError" ? e.message : t("errorTimeout");
        setItems(prev => prev.map(i => i.id === item.id ? { ...i, status: "error", error: message, progress: undefined } : i));
      }
    }
    inFlight.current = false; setBusy(false);
    if (okCount > 0) onAdded();
    // A duplicate hit keeps the dialog open on the finished batch (with its
    // per-row warning below) instead of auto-closing, so the manager actually
    // sees it rather than it flashing by for a moment before the dialog closes.
    if (okCount === batch.length && !anySimilar) { reset(); onClose(); }
    else if (okCount < batch.length) {
      setItems(prev => prev.filter(i => i.status === "error"));
      setError(t("addDoc.batchPartialError", { ok: okCount, total: batch.length }));
    }
  }

  return <Dialog open={open} onClose={close} title={t("addDoc.title")} wide>
    {confirmDiscard ? (
      <div className={styles.formGrid}>
        <Alert variant="warning">{t("addDoc.discardWarning")}</Alert>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: "var(--sp-3)" }}>
          <Button type="button" variant="secondary" onClick={() => setConfirmDiscard(false)}>{t("continueButton")}</Button>
          <Button type="button" variant="destructive" onClick={discard}>{t("addDoc.discardButton")}</Button>
        </div>
      </div>
    ) : <form onSubmit={submit} className={styles.formGrid}>
      <div className={styles.addDocGrid}>
        <div className={styles.addDocUpload}>
          {/* Not a tab-switcher: both are independent ways to add files to
             the same batch below, not a mutually-exclusive selected source. */}
          <div className={styles.sourceTabs}>
            <div className={`${styles.sourceTab} ${styles.sourceTabActive}`}>
              <span className={styles.sourceTabLabel}><IconUpload />{t("addDoc.sourceComputer")}</span>
            </div>
            {driveConfigured && <button type="button" className={styles.sourceTab}
              disabled={busy || driveBusy} onClick={pickFromDrive}>
              <span className={styles.sourceTabLabel}>
                {driveBusy ? <IconLoader className={uiStyles.spin} /> : <IconCloud />}{t("addDoc.sourceDrive")}
              </span>
            </button>}
          </div>
          <Dropzone label={t("addDoc.dropLabel")} hint={t("addDoc.dropHint")}
            accept=".txt,.docx,.pptx,.pdf" multiple onFiles={pick} />
          {items.length > 0 && <div className={styles.batchList}>
            {items.map(item => (
              <div key={item.id} className={`${styles.batchRow} ${item.status === "error" ? styles.error : ""}`}>
                <div className={styles.batchRowHead}>
                  <span className={styles.batchFileIcon} aria-hidden="true">{iconFor(item.file.name)}</span>
                  <Input aria-label={t("addDoc.titleLabel")} required maxLength={300} value={item.title} disabled={busy}
                    onChange={e => renameItem(item.id, e.target.value)} />
                  <span className={styles.batchRowStatus}><Badge variant={STATUS_VARIANT[item.status]}>{STATUS_LABEL[item.status]}</Badge></span>
                  <IconButton label={t("addDoc.removeFileLabel")} icon={<IconTrash />} disabled={busy} onClick={() => removeItem(item.id)} />
                </div>
                {item.status === "uploading" && <ProgressBar value={item.progress} label={STATUS_LABEL.uploading} />}
                {item.status === "error" && item.error && <p className={styles.batchRowError}>{item.error}</p>}
                {item.status === "done" && !!item.similar?.length && (
                  <p className={styles.batchRowWarning}>{t("addDoc.similarFoundLabel", { count: item.similar.length })}</p>
                )}
              </div>
            ))}
          </div>}
        </div>

        <div className={styles.addDocFields}>
          <Field label={t("addDoc.authorLabel")} htmlFor="corpus-author">
            <Input id="corpus-author" maxLength={300} value={author} disabled={busy}
              onChange={e => setAuthor(e.target.value)} />
          </Field>
          <Field label={t("addDoc.typeLabel")} htmlFor="corpus-type">
            <Select id="corpus-type" value={docType} disabled={busy} onChange={e => setDocType(e.target.value)}>
              {Object.entries(DOC_TYPE_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </Select>
          </Field>
          <Field label={t("addDoc.yearLabel")} htmlFor="corpus-year">
            <Input id="corpus-year" type="number" min={1900} max={2300} value={year} disabled={busy}
              onChange={e => setYear(e.target.value)} />
          </Field>
          <Field label={t("addDoc.languageLabel")} htmlFor="corpus-lang">
            <Input id="corpus-lang" maxLength={32} value={language} disabled={busy}
              onChange={e => setLanguage(e.target.value)} />
          </Field>
          <Field label={t("addDoc.sourceNoteLabel")} htmlFor="corpus-note">
            <Input id="corpus-note" maxLength={2000} value={sourceNote} disabled={busy}
              onChange={e => setSourceNote(e.target.value)} />
          </Field>
          <Field label={t("addDoc.permissionLabel")} htmlFor="corpus-permission"
            hint={t("addDoc.permissionHint")}>
            <Input id="corpus-permission" required maxLength={2000} value={permissionBasis} disabled={busy}
              onChange={e => setPermissionBasis(e.target.value)} />
          </Field>
          <Field label={t("addDoc.visibilityLabel")} htmlFor="corpus-visibility"
            hint={t("addDoc.visibilityHint")}>
            <Select id="corpus-visibility" value={visibility} disabled={busy} onChange={e => setVisibility(e.target.value)}>
              {Object.entries(VISIBILITY_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </Select>
          </Field>
          {isAdmin && <Field label={t("addDoc.kafedraLabel")} htmlFor="corpus-kafedra">
            <Select id="corpus-kafedra" value={kafedraId} disabled={busy} onChange={e => setKafedraId(e.target.value)}>
              <option value={UMUMIY_SCOPE}>{t("umumiyKafedraLabel")}</option>
              {kafedraList?.map(k => <option key={k.id} value={k.id}>{localizedName(k.nomi, locale)}</option>)}
            </Select>
          </Field>}
          <Field label={t("addDoc.fanLabel")} htmlFor="corpus-fan">
            <Select id="corpus-fan" value={fanId} disabled={busy} onChange={e => setFanId(e.target.value)}>
              <option value={UMUMIY_SCOPE}>{t("umumiyFanLabel")}</option>
              {fanList?.map(f => <option key={f.id} value={f.id}>{localizedName(f.nomi, locale)}</option>)}
            </Select>
          </Field>
        </div>
      </div>

      <Pop show={!!error}>{error && <Alert variant="error">{error}</Alert>}</Pop>

      <div className={styles.addDocActions}>
        <Button type="button" variant="secondary" onClick={close} disabled={busy}>{tCommon("cancel")}</Button>
        <Button type="submit" loading={busy} disabled={!canSubmit}>{t("addDoc.submitButton", { count: items.length })}</Button>
      </div>
    </form>}
  </Dialog>;
}
