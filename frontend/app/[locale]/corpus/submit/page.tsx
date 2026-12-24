"use client";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, ApiError, uploadApiWithProgress } from "../../../../lib/client-api";
import { localizedName, type LocalizedName } from "../../../../lib/localized-name";
import { useSessionExpired, useUser } from "../../../account-shell";
import { IconTrash, IconUpload } from "../../../icons";
import { Pop, Rise } from "../../../motion";
import { Alert, Badge, Button, Card, EmptyState, Field, IconButton, Input, Pagination, ProgressBar, Select, Skeleton } from "../../../ui/primitives";
import { ConfirmDialog } from "../../../ui/Dialog";
import { Dropzone } from "../../../ui/Dropzone";
import { iconFor } from "../../../ui/FileItem";
import corpusStyles from "../corpus.module.css";
import pageStyles from "../../../page.module.css";
import styles from "./submit.module.css";

const MIB = 1024 * 1024;
// Mirrors corpus/page.tsx's identical constant -- "no subject assigned".
const UMUMIY_SCOPE = "umumiy";

type Submission = {
  id: string; title: string; doc_type: string; status: string;
  review_status: string; rejection_reason: string | null; created_at: string;
};
type Fan = { id: string; nomi: LocalizedName; qisqa_kodi: string; created_at: string };

/* status (active/withdrawn) va review_status (pending/approved/rejected) ikki
 * mustaqil ustun -- faqat review_status'ga qarasa, "tasdiqlangan" bo'lib
 * korpusga qo'shilgan hujjatni keyinroq boshqaruvchi chiqarib tashlagan
 * holatda ham "Tasdiqlangan" deb ko'rsatib yuborardi. */
function StatusBadge({ item, t }: { item: Submission; t: ReturnType<typeof useTranslations> }) {
  if (item.status === "withdrawn" && item.review_status === "pending")
    return <Badge variant="neutral">{t("statusCancelled")}</Badge>;
  if (item.status === "withdrawn" && item.review_status === "approved")
    return <Badge variant="neutral">{t("statusWithdrawnFromCorpus")}</Badge>;
  const REVIEW_STATUS_LABEL: Record<string, string> = {
    pending: t("reviewStatus.pending"), approved: t("reviewStatus.approved"), rejected: t("reviewStatus.rejected"),
  };
  return <Badge variant={item.review_status === "rejected" ? "danger" : item.review_status === "pending" ? "cyan" : "accent"}>
    {REVIEW_STATUS_LABEL[item.review_status] ?? item.review_status}
  </Badge>;
}

type BatchItem = {
  id: string; file: File; title: string; status: "queued" | "uploading" | "done" | "error"; error?: string;
  /** 0-100 while its bytes are going out, `null` once sent but still awaiting the server. */
  progress?: number | null;
};

function newBatchItem(file: File): BatchItem {
  return { id: `${file.name}-${file.size}-${file.lastModified}-${Math.random().toString(36).slice(2)}`,
    file, title: file.name.replace(/\.(txt|docx|pptx|pdf)$/i, ""), status: "queued" };
}

export default function SubmitCorpusDocument() {
  const t = useTranslations("corpusSubmit");
  const tCommon = useTranslations("common");
  const locale = useLocale();
  const DOC_TYPE_LABEL: Record<string, string> = {
    bmi: t("docType.bmi"), dissertatsiya: t("docType.dissertatsiya"), kurs_ishi: t("docType.kurs_ishi"),
    maqola: t("docType.maqola"), boshqa: t("docType.boshqa"),
  };
  const VISIBILITY_LABEL: Record<string, string> = { excerpt: t("visibility.excerpt"), metadata_only: t("visibility.metadataOnly") };
  const STATUS_LABEL: Record<BatchItem["status"], string> = {
    queued: t("statusQueued"), uploading: t("statusUploading"), done: t("statusDone"), error: t("statusError"),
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

  const user = useUser();
  const expired = useSessionExpired();
  // Defense in depth: the nav entry is already hidden from a flagless "ustoz"
  // (see shell/AppShell.tsx), but a direct visit to this URL must refuse the
  // same way, not just not be linked to.
  const allowed = !!user && user.role === "ustoz" && !!user.can_submit_to_corpus;

  const [items, setItems] = useState<BatchItem[]>([]);
  const [docType, setDocType] = useState("bmi");
  const [permissionBasis, setPermissionBasis] = useState("");
  const [visibility, setVisibility] = useState("excerpt");
  const [fanId, setFanId] = useState(UMUMIY_SCOPE);
  const [ocrRequested, setOcrRequested] = useState(false);
  const [fanList, setFanList] = useState<Fan[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const inFlight = useRef(false);

  const [page, setPage] = useState(1);
  const [version, setVersion] = useState(0);
  const [data, setData] = useState<{ items: Submission[]; has_next: boolean } | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState<Submission | null>(null);
  const [cancelBusy, setCancelBusy] = useState(false);

  useEffect(() => {
    if (!allowed) return;
    const controller = new AbortController();
    api(`/corpus/submissions?page=${page}`, { signal: controller.signal })
      .then(result => { setData(result); setListError(null); })
      .catch(e => {
        if (controller.signal.aborted) return;
        if (e instanceof ApiError && e.status === 401) expired();
        else setListError(e instanceof Error ? e.message : t("errorList"));
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowed, page, version, expired]);

  useEffect(() => {
    if (!allowed) return;
    const controller = new AbortController();
    api("/corpus/fan", { signal: controller.signal })
      .then(result => { setFanList(result.items); })
      .catch(e => {
        if (controller.signal.aborted) return;
        if (e instanceof ApiError && e.status === 401) expired();
      });
    return () => controller.abort();
  }, [allowed, version, expired]);

  function pick(files: File[]) {
    const problems: string[] = [];
    const accepted: BatchItem[] = [];
    for (const file of files) {
      const problem = fileError(file);
      if (problem) problems.push(`${file.name}: ${problem}`); else accepted.push(newBatchItem(file));
    }
    setFormError(problems.length ? problems.join(" ") : null); setSubmitted(false);
    if (accepted.length) setItems(prev => [...prev, ...accepted]);
  }

  function removeItem(id: string) { setItems(prev => prev.filter(i => i.id !== id)); }
  function renameItem(id: string, title: string) { setItems(prev => prev.map(i => i.id === id ? { ...i, title } : i)); }

  const canSubmit = items.length > 0 && items.every(i => i.title.trim()) && permissionBasis.trim();

  // Ingested one at a time regardless (backend/corpus_api.py's gate -- the
  // sandboxed extraction worker is single use), so a batch is just the
  // existing single-file endpoint called in sequence; one failure (e.g. a
  // duplicate) never stops the rest of the batch from being tried.
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!canSubmit || inFlight.current) return;
    inFlight.current = true; setBusy(true); setFormError(null); setSubmitted(false);
    const batch = items;
    let okCount = 0;
    for (const item of batch) {
      setItems(prev => prev.map(i => i.id === item.id ? { ...i, status: "uploading", progress: 0 } : i));
      const body = new FormData();
      body.append("file", item.file); body.append("title", item.title.trim()); body.append("doc_type", docType);
      body.append("permission_basis", permissionBasis); body.append("visibility", visibility);
      body.append("fan_id", fanId);
      if (ocrRequested) body.append("ocr_requested", "true");
      try {
        await uploadApiWithProgress("/corpus/submissions", { method: "POST", body, signal: AbortSignal.timeout(60_000) },
          pct => setItems(prev => prev.map(i => i.id === item.id ? { ...i, progress: pct } : i)));
        setItems(prev => prev.map(i => i.id === item.id ? { ...i, status: "done", progress: undefined } : i));
        okCount++;
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) { inFlight.current = false; setBusy(false); expired(); return; }
        const message = e instanceof Error && e.name !== "TimeoutError" ? e.message : t("errorTimeout");
        setItems(prev => prev.map(i => i.id === item.id ? { ...i, status: "error", error: message, progress: undefined } : i));
      }
    }
    inFlight.current = false; setBusy(false);
    if (okCount > 0) { setData(null); setVersion(v => v + 1); }
    if (okCount === batch.length) {
      setItems([]); setDocType("bmi"); setPermissionBasis(""); setVisibility("excerpt"); setFanId(UMUMIY_SCOPE);
      setSubmitted(true); setTimeout(() => setSubmitted(false), 5000);
    } else {
      setItems(prev => prev.filter(i => i.status === "error"));
      setFormError(t("batchPartialError", { ok: okCount, total: batch.length }));
    }
  }

  async function cancel(item: Submission) {
    setCancelBusy(true); setListError(null);
    try {
      await api(`/corpus/submissions/${item.id}/cancel`, { method: "POST" });
      setCancelling(null); setData(null); setVersion(v => v + 1);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) expired(); else setListError(e instanceof Error ? e.message : t("errorCancel"));
    } finally { setCancelBusy(false); }
  }

  if (!user) return null;
  if (!allowed) {
    return <Rise><Card>
      <EmptyState icon={<IconUpload />} title={t("accessDeniedTitle")}
        description={t("accessDeniedDescription")} />
    </Card></Rise>;
  }

  return <Rise>
    <Card>
      <div className={pageStyles.sectionHeading}><h2>{t("heading")}</h2></div>
      <p className={pageStyles.muted}>{t("description")}</p>
      <form onSubmit={submit} className={corpusStyles.formGrid}>
        <Dropzone label={t("dropLabel")} hint={t("dropHint")}
          accept=".txt,.docx,.pptx,.pdf" multiple onFiles={pick} />
        {items.length > 0 && <div className={corpusStyles.batchList}>
          {items.map(item => (
            <div key={item.id} className={`${corpusStyles.batchRow} ${item.status === "error" ? corpusStyles.error : ""}`}>
              <div className={corpusStyles.batchRowHead}>
                <span className={corpusStyles.batchFileIcon} aria-hidden="true">{iconFor(item.file.name)}</span>
                <Input aria-label={t("titleLabel")} required maxLength={300} value={item.title} disabled={busy}
                  onChange={e => renameItem(item.id, e.target.value)} />
                <span className={corpusStyles.batchRowStatus}><Badge variant={STATUS_VARIANT[item.status]}>{STATUS_LABEL[item.status]}</Badge></span>
                <IconButton label={t("removeFileLabel")} icon={<IconTrash />} disabled={busy} onClick={() => removeItem(item.id)} />
              </div>
              {item.status === "uploading" && <ProgressBar value={item.progress} label={STATUS_LABEL.uploading} />}
              {item.status === "error" && item.error && <p className={corpusStyles.batchRowError}>{item.error}</p>}
            </div>
          ))}
        </div>}
        <Field label={t("typeLabel")} htmlFor="submit-type">
          <Select id="submit-type" value={docType} disabled={busy} onChange={e => setDocType(e.target.value)}>
            {Object.entries(DOC_TYPE_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </Select>
        </Field>
        <Field label={t("permissionLabel")} htmlFor="submit-permission"
          hint={t("permissionHint")}>
          <Input id="submit-permission" required maxLength={2000} value={permissionBasis} disabled={busy}
            onChange={e => setPermissionBasis(e.target.value)} />
        </Field>
        <Field label={t("visibilityLabel")} htmlFor="submit-visibility"
          hint={t("visibilityHint")}>
          <Select id="submit-visibility" value={visibility} disabled={busy} onChange={e => setVisibility(e.target.value)}>
            {Object.entries(VISIBILITY_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </Select>
        </Field>
        <Field label={t("fanLabel")} htmlFor="submit-fan">
          <Select id="submit-fan" value={fanId} disabled={busy} onChange={e => setFanId(e.target.value)}>
            <option value={UMUMIY_SCOPE}>{t("umumiyFanLabel")}</option>
            {fanList?.map(f => <option key={f.id} value={f.id}>{localizedName(f.nomi, locale)}</option>)}
          </Select>
        </Field>
        <label className={pageStyles.corpusOption} htmlFor="submit-ocr">
          <input id="submit-ocr" type="checkbox" checked={ocrRequested} disabled={busy}
            onChange={e => setOcrRequested(e.target.checked)} />
          <span>{t("ocrCheckLabel")}</span>
        </label>
        <p className={pageStyles.muted}>{t("ocrDescription")}</p>
        <Pop show={!!formError}>{formError && <Alert variant="error">{formError}</Alert>}</Pop>
        <Pop show={submitted}>{submitted && <Alert variant="success">{t("submittedMessage")}</Alert>}</Pop>
        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <Button type="submit" loading={busy} disabled={!canSubmit}>{t("submitButton", { count: items.length })}</Button>
        </div>
      </form>
    </Card>

    <Card>
      <div className={pageStyles.sectionHeading}><h2>{t("mySubmissionsHeading")}</h2></div>
      {listError && <Alert variant="error">{listError}</Alert>}
      {!data && !listError && <div className={styles.list} role="status" aria-label={t("loadingLabel")}>
        {[0, 1].map(i => <Skeleton key={i} height="4.25rem" style={{ borderRadius: "var(--r-md)" }} />)}
      </div>}
      {data && (!data.items.length
        ? <EmptyState icon={<IconUpload />} title={t("emptyTitle")} description={t("emptyDescription")} />
        : <div className={styles.list}>
            {data.items.map(item => (
              <div key={item.id} className={styles.item}>
                <div className={styles.itemMain}>
                  <div className={styles.itemTitle}>{item.title}</div>
                  <div className={styles.itemMeta}>
                    {DOC_TYPE_LABEL[item.doc_type] ?? item.doc_type} · {new Date(item.created_at).toLocaleString(locale)}
                  </div>
                  {item.review_status === "rejected" && item.rejection_reason && (
                    <Alert variant="warning" compact>{item.rejection_reason}</Alert>
                  )}
                </div>
                <div className={styles.itemActions}>
                  <StatusBadge item={item} t={t} />
                  {item.status === "active" && item.review_status === "pending" && (
                    <IconButton label={t("cancelSubmissionLabel", { title: item.title })} icon={<IconTrash />}
                      onClick={() => setCancelling(item)} />
                  )}
                </div>
              </div>
            ))}
          </div>)}
      {data && data.items.length > 0 && <Pagination page={page} hasNext={data.has_next} onChange={next => { setData(null); setPage(next); }} />}
    </Card>

    <ConfirmDialog open={!!cancelling} onClose={() => setCancelling(null)} onConfirm={() => cancelling && cancel(cancelling)}
      title={t("confirmCancelTitle")} confirmLabel={tCommon("cancel")} busy={cancelBusy}
      description={cancelling && t("confirmCancelDescription", { title: cancelling.title })} />
  </Rise>;
}
