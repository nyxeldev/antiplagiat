"use client";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, ApiError } from "../../../lib/client-api";
import { useSessionExpired, useUser } from "../../account-shell";
import { IconCheck, IconChevronRight, IconCloud, IconDatabase, IconPlus, IconTrash, IconUpload, IconUser, IconX } from "../../icons";
import { Pop, Rise } from "../../motion";
import { Alert, Badge, Button, Card, EmptyState, Field, IconButton, Input, LinkButton, Pagination, Select, Skeleton } from "../../ui/primitives";
import { ConfirmDialog, Dialog } from "../../ui/Dialog";
import { Dropzone } from "../../ui/Dropzone";
import { FileItem } from "../../ui/FileItem";
import styles from "./corpus.module.css";
import pageStyles from "../../page.module.css";

const MIB = 1024 * 1024;

type Item = {
  id: string; title: string; author_display: string; doc_type: string; year: number | null;
  language_hint: string; source_note: string; permission_basis: string; original_filename: string;
  content_sha256: string; char_count: number; token_count: number; status: string;
  review_status: string; rejection_reason: string | null; uploaded_by_user_id: string;
  uploaded_by_username: string | null; uploaded_by_full_name: string | null;
  created_at: string; withdrawn_at: string | null;
};
type Kafedra = { id: string; nomi: string; qisqa_kodi: string; created_at: string };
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
  const [selectedKafedra, setSelectedKafedra] = useState<{ id: string | null; nomi: string } | null>(null);

  const allowed = !!user && (user.role === "admin" || user.role === "super_admin" || user.role === "kafedra_mudiri");
  // admin/super_admin pick a kafedra first, then see the exact same scoped
  // view a kafedra_mudiri gets automatically for its own kafedra -- see
  // backend/corpus.py's manager_scope(). kafedra_mudiri never sees this
  // picker: its own kafedra is fixed server-side.
  const needsKafedraPicker = !!user && (user.role === "admin" || user.role === "super_admin");
  const scopeReady = !needsKafedraPicker || !!selectedKafedra;

  function selectKafedra(choice: { id: string | null; nomi: string } | null) {
    setData(null); setPage(1); setSelectedKafedra(choice);
  }

  useEffect(() => {
    if (!allowed || !needsKafedraPicker) return;
    const controller = new AbortController();
    api("/admin/kafedra", { signal: controller.signal })
      .then(result => { setKafedraList(result.items); setKafedraError(null); })
      .catch(e => {
        if (controller.signal.aborted) return;
        if (e instanceof ApiError && e.status === 401) expired(); else setKafedraError(e instanceof Error ? e.message : t("errorKafedraListLoad"));
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowed, needsKafedraPicker, version, expired]);

  useEffect(() => {
    if (!allowed || !scopeReady) return;
    const controller = new AbortController();
    const reviewParam = reviewStatus ? `&review_status=${reviewStatus}` : "";
    const kafedraParam = needsKafedraPicker && selectedKafedra
      ? `&kafedra_id=${encodeURIComponent(selectedKafedra.id ?? UMUMIY_SCOPE)}` : "";
    api(`/corpus/documents?page=${page}&status=${status}${reviewParam}${kafedraParam}`, { signal: controller.signal })
      .then(result => { setData(result); setError(null); })
      .catch(e => {
        if (controller.signal.aborted) return;
        if (e instanceof ApiError && e.status === 401) expired(); else setError(e instanceof Error ? e.message : t("errorList"));
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowed, scopeReady, page, status, reviewStatus, selectedKafedra, version, expired]);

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

  if (!user) return null;
  if (!allowed) {
    return <Rise><Card>
      <EmptyState icon={<IconDatabase />} title={t("accessDeniedTitle")} description={t("accessDeniedDescription")} />
    </Card></Rise>;
  }

  // Document titles/authors are corpus data, not UI copy -- always in Uzbek
  // regardless of the viewer's interface language, so the comparison stays
  // locked to "uz-UZ" (its dotted/dotless I casing rules) rather than following `locale`.
  const needle = search.trim().toLocaleLowerCase("uz-UZ");
  const visibleItems = !data ? [] : !needle ? data.items
    : data.items.filter(item => item.title.toLocaleLowerCase("uz-UZ").includes(needle) || item.author_display.toLocaleLowerCase("uz-UZ").includes(needle));

  return <Rise>
    <Card>
      <div className={pageStyles.sectionHeading}>
        <h2>{t("heading")}</h2>
        <Button icon={<IconPlus />} onClick={() => setAddOpen(true)}>{t("addDocumentButton")}</Button>
      </div>
      <p className={pageStyles.muted}>{t("description")}</p>

      {needsKafedraPicker && !selectedKafedra ? (
        <>
          <p className={pageStyles.muted}>{t("kafedraPickerDescription")}</p>
          {kafedraError && <Alert variant="error">{kafedraError} <LinkButton onClick={() => setVersion(v => v + 1)}>{t("retry")}</LinkButton></Alert>}
          {kafedraList === null && !kafedraError ? (
            <div className={styles.kafedraPicker} role="status" aria-label={t("loadingLabel")}>
              {[0, 1].map(i => <Skeleton key={i} height="3.5rem" style={{ borderRadius: "var(--r-md)" }} />)}
            </div>
          ) : kafedraList && <div className={styles.kafedraPicker}>
            <button type="button" className={styles.kafedraPickerRow}
              onClick={() => selectKafedra({ id: null, nomi: t("umumiyKafedraLabel") })}>
              <span>{t("umumiyKafedraLabel")}</span>
              <IconChevronRight />
            </button>
            {kafedraList.map(k => (
              <button key={k.id} type="button" className={styles.kafedraPickerRow}
                onClick={() => selectKafedra({ id: k.id, nomi: k.nomi })}>
                <span>{k.nomi}</span>
                <IconChevronRight />
              </button>
            ))}
          </div>}
        </>
      ) : <>
        {needsKafedraPicker && selectedKafedra && (
          <div className={styles.breadcrumb}>
            <LinkButton onClick={() => selectKafedra(null)}>{t("backToKafedraList")}</LinkButton>
            <Badge>{selectedKafedra.nomi}</Badge>
          </div>
        )}

        <div className={styles.filters}>
          <Input className={styles.search} placeholder={t("searchPlaceholder")} aria-label={t("searchLabel")}
            value={search} onChange={e => setSearch(e.target.value)} />
          <Select className={styles.select} value={status} aria-label={t("statusFilterLabel")}
            onChange={e => { setData(null); setStatus(e.target.value); setPage(1); }}>
            <option value="active">{t("statusActive")}</option>
            <option value="withdrawn">{t("statusWithdrawn")}</option>
            <option value="all">{t("statusAll")}</option>
          </Select>
          <Select className={styles.select} value={reviewStatus} aria-label={t("reviewFilterLabel")}
            onChange={e => { setData(null); setReviewStatus(e.target.value); setPage(1); }}>
            <option value="">{t("reviewAll")}</option>
            <option value="pending">{t("reviewPending")}</option>
            <option value="approved">{t("reviewApproved")}</option>
            <option value="rejected">{t("reviewRejected")}</option>
          </Select>
        </div>
        {search.trim() && <p className={pageStyles.muted} style={{ marginTop: "calc(-1 * var(--sp-3))", marginBottom: "var(--sp-4)" }}>
          {t("searchScopeNote")}
        </p>}

        {error && <Alert variant="error">{error} <LinkButton onClick={() => { setData(null); setVersion(v => v + 1); }}>{t("retry")}</LinkButton></Alert>}

        {!data && !error && <div className={styles.table} role="status" aria-label={t("loadingLabel")}>
          {[0, 1, 2].map(i => <Skeleton key={i} height="4.25rem" style={{ borderRadius: "var(--r-md)" }} />)}
        </div>}

        {data && <>
          {!visibleItems.length
            ? <EmptyState icon={<IconDatabase />} title={t("emptyTitle")}
                description={search.trim() ? t("emptyDescriptionSearch") : t("emptyDescriptionFilter")} />
            : <div className={styles.groups}>
                {groupByUploader(visibleItems).map(group => (
                  <div key={group.key} className={styles.group}>
                    <div className={styles.groupHeading}><IconUser />{group.label}</div>
                    <div className={styles.table}>
                      <div className={styles.headerRow}><span>{t("headerDoc")}</span><span>{t("headerType")}</span><span>{t("headerYear")}</span><span>{t("headerStatus")}</span><span /></div>
                      {group.items.map(item => (
                        <div key={item.id} role="button" tabIndex={0} className={styles.row} onClick={() => setDetail(item)}
                          onKeyDown={e => {
                            if (e.target !== e.currentTarget) return;
                            if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setDetail(item); }
                          }}>
                          <div>
                            <div className={styles.title}>{item.title}</div>
                            <div className={styles.author}>{item.author_display}</div>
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
      </>}
    </Card>

    <AddDocumentDialog open={addOpen} onClose={() => setAddOpen(false)}
      onAdded={() => { setAddOpen(false); setData(null); setVersion(v => v + 1); }} />

    <Dialog open={!!detail} onClose={() => setDetail(null)} title={detail?.title ?? ""}>
      {detail && <>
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
          {detail.status === "active" && detail.review_status === "pending" && (
            <>
              <Button variant="destructive" onClick={() => openReject(detail)}>{t("rejectButton")}</Button>
              <Button onClick={() => approve(detail)} loading={moderating}>{t("approveButton")}</Button>
            </>
          )}
          {detail.status === "active" && detail.review_status !== "pending" && <Button variant="destructive" onClick={() => setConfirming(detail)}>{t("withdrawButton")}</Button>}
        </div>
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

function AddDocumentDialog({ open, onClose, onAdded }: { open: boolean; onClose: () => void; onAdded: () => void }) {
  const t = useTranslations("corpus");
  const tCommon = useTranslations("common");
  const expired = useSessionExpired();
  const DOC_TYPE_LABEL: Record<string, string> = {
    bmi: t("docType.bmi"), dissertatsiya: t("docType.dissertatsiya"), kurs_ishi: t("docType.kurs_ishi"),
    maqola: t("docType.maqola"), boshqa: t("docType.boshqa"),
  };
  const VISIBILITY_LABEL: Record<string, string> = { excerpt: t("visibility.excerpt"), metadata_only: t("visibility.metadataOnly") };

  function fileError(file: File) {
    if (!/\.(txt|docx|pdf)$/i.test(file.name)) return t("fileErrorType");
    if (!file.size) return t("fileErrorEmpty");
    if (file.size > 10 * MIB) return t("fileErrorSize");
    return null;
  }

  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");
  const [docType, setDocType] = useState("bmi");
  const [year, setYear] = useState("");
  const [language, setLanguage] = useState("uz");
  const [sourceNote, setSourceNote] = useState("");
  const [permissionBasis, setPermissionBasis] = useState("");
  const [visibility, setVisibility] = useState("excerpt");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const inFlight = useRef(false);

  function reset() {
    setFile(null); setTitle(""); setAuthor(""); setDocType("bmi"); setYear("");
    setLanguage("uz"); setSourceNote(""); setPermissionBasis(""); setVisibility("excerpt"); setError(null);
    setConfirmDiscard(false);
  }
  const hasProgress = !!file || !!title.trim() || !!author.trim() || !!year
    || !!sourceNote.trim() || !!permissionBasis.trim();
  // Backdrop click / Escape / the Cancel button all route through here, so a
  // slip that would otherwise close the dialog mid-upload asks first instead
  // of silently discarding the picked file and filled fields.
  function close() {
    if (busy || confirmDiscard) return;
    if (hasProgress) { setConfirmDiscard(true); return; }
    reset(); onClose();
  }
  function discard() { reset(); onClose(); }

  function pick(files: File[]) {
    const picked = files[0]; if (!picked) return;
    const problem = fileError(picked); if (problem) { setError(problem); return; }
    setError(null); setFile(picked);
    if (!title) setTitle(picked.name.replace(/\.(txt|docx|pdf)$/i, ""));
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!file || !title.trim() || !permissionBasis.trim() || inFlight.current) return;
    inFlight.current = true; setBusy(true); setError(null);
    const data = new FormData();
    data.append("file", file); data.append("title", title); data.append("author_display", author);
    data.append("doc_type", docType); data.append("language_hint", language);
    data.append("source_note", sourceNote); data.append("permission_basis", permissionBasis);
    data.append("visibility", visibility);
    if (year) data.append("year", year);
    try {
      await api("/corpus/documents", { method: "POST", body: data, signal: AbortSignal.timeout(60_000) });
      reset(); onAdded();
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) expired();
      else setError(e instanceof Error && e.name !== "TimeoutError" ? e.message : t("errorTimeout"));
    } finally { inFlight.current = false; setBusy(false); }
  }

  return <Dialog open={open} onClose={close} title={t("addDoc.title")} wide>
    {confirmDiscard ? (
      <div className={styles.formGrid}>
        <Alert variant="warning" onLight>{t("addDoc.discardWarning")}</Alert>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: "var(--sp-3)" }}>
          <Button type="button" variant="secondary" onClick={() => setConfirmDiscard(false)}>{t("continueButton")}</Button>
          <Button type="button" variant="destructive" onClick={discard}>{t("addDoc.discardButton")}</Button>
        </div>
      </div>
    ) : <form onSubmit={submit} className={styles.formGrid}>
      <div className={styles.addDocGrid}>
        <div className={styles.addDocUpload}>
          {/* Not a real tab-switcher: the second option is permanently disabled
             (a future-feature placeholder), so this is a status display with
             one enabled choice, not a widget needing the tablist/roving-tabindex
             pattern -- a plain group with aria-current conveys that accurately. */}
          <div className={styles.sourceTabs} role="group" aria-label={t("addDoc.sourceGroupLabel")}>
            <div className={`${styles.sourceTab} ${styles.sourceTabActive}`} aria-current="true">
              <span className={styles.sourceTabLabel}><IconUpload />{t("addDoc.sourceComputer")}</span>
            </div>
            <button type="button" className={`${styles.sourceTab} ${styles.sourceTabDisabled}`}
              disabled title={t("addDoc.sourceDriveComingSoonTitle")}>
              <span className={styles.sourceTabLabel}><IconCloud />{t("addDoc.sourceDrive")}</span>
              <Badge variant="neutral">{t("addDoc.comingSoon")}</Badge>
            </button>
          </div>
          {!file
            ? <Dropzone label={t("addDoc.dropLabel")} hint={t("addDoc.dropHint")}
                accept=".txt,.docx,.pdf" onFiles={pick} onLight />
            : <FileItem name={file.name} size={file.size} onRemove={() => setFile(null)} removeLabel={t("addDoc.removeFileLabel")} onLight />}
        </div>

        <div className={styles.addDocFields}>
          <Field label={t("addDoc.titleLabel")} htmlFor="corpus-title" onLight>
            <Input id="corpus-title" required maxLength={300} value={title} disabled={busy} onLight
              onChange={e => setTitle(e.target.value)} />
          </Field>
          <Field label={t("addDoc.authorLabel")} htmlFor="corpus-author" onLight>
            <Input id="corpus-author" maxLength={300} value={author} disabled={busy} onLight
              onChange={e => setAuthor(e.target.value)} />
          </Field>
          <Field label={t("addDoc.typeLabel")} htmlFor="corpus-type" onLight>
            <Select id="corpus-type" value={docType} disabled={busy} onLight onChange={e => setDocType(e.target.value)}>
              {Object.entries(DOC_TYPE_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </Select>
          </Field>
          <Field label={t("addDoc.yearLabel")} htmlFor="corpus-year" onLight>
            <Input id="corpus-year" type="number" min={1900} max={2300} value={year} disabled={busy} onLight
              onChange={e => setYear(e.target.value)} />
          </Field>
          <Field label={t("addDoc.languageLabel")} htmlFor="corpus-lang" onLight>
            <Input id="corpus-lang" maxLength={32} value={language} disabled={busy} onLight
              onChange={e => setLanguage(e.target.value)} />
          </Field>
          <Field label={t("addDoc.sourceNoteLabel")} htmlFor="corpus-note" onLight>
            <Input id="corpus-note" maxLength={2000} value={sourceNote} disabled={busy} onLight
              onChange={e => setSourceNote(e.target.value)} />
          </Field>
          <Field label={t("addDoc.permissionLabel")} htmlFor="corpus-permission"
            hint={t("addDoc.permissionHint")} onLight>
            <Input id="corpus-permission" required maxLength={2000} value={permissionBasis} disabled={busy} onLight
              onChange={e => setPermissionBasis(e.target.value)} />
          </Field>
          <Field label={t("addDoc.visibilityLabel")} htmlFor="corpus-visibility"
            hint={t("addDoc.visibilityHint")} onLight>
            <Select id="corpus-visibility" value={visibility} disabled={busy} onLight onChange={e => setVisibility(e.target.value)}>
              {Object.entries(VISIBILITY_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </Select>
          </Field>
        </div>
      </div>

      <Pop show={!!error}>{error && <Alert variant="error" onLight>{error}</Alert>}</Pop>

      <div className={styles.addDocActions}>
        <Button type="button" variant="secondary" onClick={close} disabled={busy}>{tCommon("cancel")}</Button>
        <Button type="submit" loading={busy} disabled={!file || !title.trim() || !permissionBasis.trim()}>{t("addDoc.submitButton")}</Button>
      </div>
    </form>}
  </Dialog>;
}
