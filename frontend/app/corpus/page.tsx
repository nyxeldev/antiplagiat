"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, ApiError } from "../../lib/client-api";
import { useSessionExpired, useUser } from "../account-shell";
import {
  IconCheck, IconCloud, IconDatabase, IconFile, IconInbox, IconPlus, IconSearch, IconTrash, IconUpload,
} from "../icons";
import { Pop } from "../motion";
import { Alert, Avatar, Badge, Button, EmptyState, Field, Input, Pagination, Select, Skeleton } from "../ui/primitives";
import { ConfirmDialog, Dialog } from "../ui/Dialog";
import { Dropzone } from "../ui/Dropzone";
import { FileItem } from "../ui/FileItem";

const DOC_TYPE_LABEL: Record<string, string> = {
  bmi: "BMI", dissertatsiya: "Dissertatsiya", kurs_ishi: "Kurs ishi", maqola: "Maqola", boshqa: "Boshqa",
};
const VISIBILITY_LABEL: Record<string, string> = { excerpt: "Parcha ko‘rinadi", metadata_only: "Faqat ma’lumot (matn yashirin)" };
const MIB = 1024 * 1024;

type LibraryFilter = "approved" | "rejected" | "withdrawn";

type Item = {
  id: string; title: string; author_display: string; doc_type: string; year: number | null;
  language_hint: string; source_note: string; permission_basis: string; original_filename: string;
  content_sha256: string; char_count: number; token_count: number; status: string;
  review_status: string; rejection_reason: string | null; uploaded_by_user_id: string;
  uploader_username: string | null; uploader_full_name: string | null;
  created_at: string; withdrawn_at: string | null;
};

function fileError(file: File) {
  if (!/\.(txt|docx|pdf)$/i.test(file.name)) return "Faqat TXT, DOCX yoki PDF tanlang.";
  if (!file.size) return "Bo‘sh faylni qo‘shib bo‘lmaydi.";
  if (file.size > 10 * MIB) return "Fayl hajmi 10 MiB dan oshmasin.";
  return null;
}

function summary(item: Item) {
  return <>
    <span className="t-lab c-1 pretty">{item.title}</span>{" "}
    <span className="c-3">· {DOC_TYPE_LABEL[item.doc_type] ?? item.doc_type} · {item.year ?? "—"} · {item.author_display}</span>
  </>;
}

export default function CorpusAdmin() {
  const user = useUser();
  const expired = useSessionExpired();
  const [tab, setTab] = useState<"pending" | "library">("pending");
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [docTypeFilter, setDocTypeFilter] = useState("");
  const [libraryFilter, setLibraryFilter] = useState<LibraryFilter>("approved");
  const [version, setVersion] = useState(0);
  const [data, setData] = useState<{ items: Item[]; has_next: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<Item | null>(null);
  const [confirming, setConfirming] = useState<Item | null>(null);
  const [withdrawing, setWithdrawing] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [moderating, setModerating] = useState(false);
  const [approving, setApproving] = useState<Item | null>(null);
  const [rejecting, setRejecting] = useState<Item | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [rejectReasonError, setRejectReasonError] = useState<string | null>(null);

  const allowed = !!user && (user.role === "admin" || user.role === "super_admin" || user.role === "kafedra_mudiri");

  function changeTab(next: "pending" | "library") { setTab(next); setData(null); setPage(1); }
  function changeLibraryFilter(next: LibraryFilter) { setLibraryFilter(next); setData(null); setPage(1); }

  useEffect(() => {
    if (!allowed) return;
    const controller = new AbortController();
    const { status, reviewStatus } = tab === "pending"
      ? { status: "active", reviewStatus: "pending" }
      : libraryFilter === "approved" ? { status: "active", reviewStatus: "approved" }
      : libraryFilter === "rejected" ? { status: "withdrawn", reviewStatus: "rejected" }
      : { status: "withdrawn", reviewStatus: "approved" };
    api(`/corpus/documents?page=${page}&status=${status}&review_status=${reviewStatus}`, { signal: controller.signal })
      .then(result => { setData(result); setError(null); })
      .catch(e => {
        if (controller.signal.aborted) return;
        if (e instanceof ApiError && e.status === 401) expired(); else setError(e instanceof Error ? e.message : "Korpus ro‘yxati olinmadi.");
      });
    return () => controller.abort();
  }, [allowed, tab, libraryFilter, page, version, expired]);

  async function withdraw(item: Item) {
    setWithdrawing(true); setError(null);
    try {
      await api(`/corpus/documents/${item.id}/withdraw`, { method: "POST" });
      setConfirming(null); setDetail(null); setData(null); setVersion(v => v + 1);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) expired(); else setError(e instanceof Error ? e.message : "Chiqarib bo‘lmadi.");
    } finally { setWithdrawing(false); }
  }

  async function approve(item: Item) {
    setModerating(true); setError(null);
    try {
      await api(`/corpus/documents/${item.id}/approve`, { method: "POST" });
      setApproving(null); setDetail(null); setData(null); setVersion(v => v + 1);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) expired(); else setError(e instanceof Error ? e.message : "Tasdiqlab bo‘lmadi.");
    } finally { setModerating(false); }
  }

  function openReject(item: Item) { setRejecting(item); setRejectReason(""); setRejectReasonError(null); }

  async function submitReject() {
    if (!rejecting) return;
    if (!rejectReason.trim()) { setRejectReasonError("Rad etish sababi majburiy."); return; }
    setModerating(true); setError(null);
    try {
      await api(`/corpus/documents/${rejecting.id}/reject`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: rejectReason.trim() }),
      });
      setRejecting(null); setDetail(null); setData(null); setVersion(v => v + 1);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) expired(); else setError(e instanceof Error ? e.message : "Rad etib bo‘lmadi.");
    } finally { setModerating(false); }
  }

  if (!user) return null;
  if (!allowed) {
    return <div className="card card-bd">
      <EmptyState icon={<IconDatabase />} title="Ruxsat yo‘q"
        description="Bu bo‘lim faqat administrator yoki korpus boshqaruvchisi uchun." />
    </div>;
  }

  const needle = search.trim().toLocaleLowerCase("uz-UZ");
  const visibleItems = !data ? [] : data.items.filter(item =>
    (!needle || item.title.toLocaleLowerCase("uz-UZ").includes(needle) || item.author_display.toLocaleLowerCase("uz-UZ").includes(needle))
    && (!docTypeFilter || item.doc_type === docTypeFilter));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div className="page-hd">
        <div className="ttl">
          <h1 className="t-h1">Korpus boshqaruvi</h1>
          <p className="t-bl c-2 pretty">Ustozlar takliflarini ko‘rib chiqing va universitet korpusini boshqaring. Korpusdagi hujjatlar barcha tekshiruvlarda manba sifatida ishlatiladi.</p>
        </div>
        <Button icon={<IconPlus className="ic" />} onClick={() => setAddOpen(true)}>Hujjat qo‘shish</Button>
      </div>

      <div className="tabs" role="tablist">
        <button className={`tab${tab === "pending" ? " is-on" : ""}`} role="tab" type="button" onClick={() => changeTab("pending")}>
          <IconInbox className="ic ic-16" />Kutilayotgan takliflar
        </button>
        <button className={`tab${tab === "library" ? " is-on" : ""}`} role="tab" type="button" onClick={() => changeTab("library")}>
          <IconDatabase className="ic ic-16" />Korpusdagi hujjatlar
        </button>
      </div>

      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
        <div style={{ flex: "1 1 320px", maxWidth: 420, minWidth: 0 }}>
          <Input type="search" icon={<IconSearch className="ic" />}
            placeholder="Nomi yoki muallif bo‘yicha qidirish" aria-label="Qidirish"
            value={search} onChange={e => setSearch(e.target.value)} />
        </div>
        <div style={{ width: 190 }}>
          <Select value={docTypeFilter} aria-label="Turi bo‘yicha filtr" onChange={e => setDocTypeFilter(e.target.value)}>
            <option value="">Barcha turlar</option>
            {Object.entries(DOC_TYPE_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </Select>
        </div>
        {tab === "library" && (
          <div style={{ width: 210 }}>
            <Select value={libraryFilter} aria-label="Holat bo‘yicha filtr"
              onChange={e => changeLibraryFilter(e.target.value as LibraryFilter)}>
              <option value="approved">Tasdiqlangan (faol)</option>
              <option value="rejected">Rad etilgan</option>
              <option value="withdrawn">Chiqarilgan</option>
            </Select>
          </div>
        )}
        <span style={{ flex: 1 }} />
        {user.role === "kafedra_mudiri" && user.kafedra_nomi && <span className="t-bs c-3">{user.kafedra_nomi}</span>}
      </div>
      {search.trim() && <p className="t-bs c-3" style={{ marginTop: -8 }}>Qidiruv va turi filtri faqat joriy sahifadagi hujjatlar orasida ishlaydi.</p>}

      {error && <Alert variant="error">{error}{" "}
        <button onClick={() => { setData(null); setVersion(v => v + 1); }}
          style={{ background: "none", border: 0, color: "inherit", textDecoration: "underline", cursor: "pointer", font: "inherit" }}>Qayta urinish</button>
      </Alert>}

      {!data && !error && <div style={{ display: "flex", flexDirection: "column", gap: 8 }} role="status" aria-label="Korpus yuklanmoqda">
        {[0, 1, 2].map(i => <Skeleton key={i} height={60} style={{ borderRadius: 12 }} />)}
      </div>}

      {data && (!visibleItems.length
        ? <div className="card card-bd">
            <EmptyState icon={tab === "pending" ? <IconInbox /> : <IconDatabase />}
              title={tab === "pending" ? "Barcha takliflar ko‘rib chiqilgan" : "Hujjat yo‘q"}
              description={tab === "pending"
                ? "Yangi taklif kelganda u shu yerda paydo bo‘ladi."
                : search.trim() || docTypeFilter ? "Qidiruvga mos hujjat joriy sahifada topilmadi." : "Bu filtr bo‘yicha korpusda hujjat topilmadi."} />
          </div>
        : <div className="card" style={{ overflow: "hidden" }}>
            <div className="tbl-wrap">
              <table className="tbl">
                <thead>
                  {tab === "pending"
                    ? <tr><th>Hujjat</th><th>Muallif(lar)</th><th>Taklif qilgan</th><th style={{ width: 130 }}>Sana</th><th style={{ width: 240 }} /></tr>
                    : <tr><th>Hujjat</th><th style={{ width: 150 }}>Turi</th><th style={{ width: 80 }}>Yil</th><th>Muallif(lar)</th><th style={{ width: 130 }}>Qo‘shilgan</th><th style={{ width: 150 }} /></tr>}
                </thead>
                <tbody>
                  {visibleItems.map(item => (
                    <tr key={item.id} style={{ cursor: "pointer" }} onClick={() => setDetail(item)}>
                      {tab === "pending" ? <>
                        <td style={{ maxWidth: 420 }}>
                          <span style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
                            <span className="doc-name">{item.title}</span>
                            <span className="t-cap c-3">{DOC_TYPE_LABEL[item.doc_type] ?? item.doc_type} · {item.year ?? "—"}</span>
                          </span>
                        </td>
                        <td className="t-bs">{item.author_display}</td>
                        <td>
                          <span style={{ display: "inline-flex", gap: 8, alignItems: "center" }}>
                            <Avatar size="sm" name={item.uploader_full_name || item.uploader_username || "?"} />
                            <span className="t-bs c-1">{item.uploader_full_name || item.uploader_username}</span>
                          </span>
                        </td>
                        <td className="t-mono">{new Date(item.created_at).toLocaleDateString("uz-UZ")}</td>
                        <td style={{ textAlign: "right", whiteSpace: "nowrap" }} onClick={e => e.stopPropagation()}>
                          <span style={{ display: "inline-flex", gap: 8 }}>
                            <Button variant="destructive-soft" className="btn-sm" onClick={() => openReject(item)}>Rad etish</Button>
                            <Button className="btn-sm" icon={<IconCheck className="ic ic-16" />} onClick={() => setApproving(item)}>Tasdiqlash</Button>
                          </span>
                        </td>
                      </> : <>
                        <td style={{ maxWidth: 440 }}>
                          <span className="doc">
                            <span className="doc-ic"><IconFile className="ic ic-16" /></span>
                            <span className="doc-name">{item.title}</span>
                          </span>
                        </td>
                        <td><Badge variant="outline">{DOC_TYPE_LABEL[item.doc_type] ?? item.doc_type}</Badge></td>
                        <td className="t-mono">{item.year ?? "—"}</td>
                        <td className="t-bs">{item.author_display}</td>
                        <td className="t-mono">{new Date(item.created_at).toLocaleDateString("uz-UZ")}</td>
                        <td style={{ textAlign: "right" }} onClick={e => e.stopPropagation()}>
                          {libraryFilter === "approved" && (
                            <Button variant="ghost" className="btn-sm" style={{ color: "var(--red-700)" }}
                              icon={<IconTrash className="ic ic-16" />} onClick={() => setConfirming(item)}>Olib tashlash</Button>
                          )}
                        </td>
                      </>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {data.items.length > 0 && <div style={{ padding: "12px 16px", borderTop: "1px solid var(--border-subtle)" }}>
              <Pagination page={page} hasNext={data.has_next} onChange={next => { setData(null); setPage(next); }} />
            </div>}
          </div>)}

      <AddDocumentDialog open={addOpen} onClose={() => setAddOpen(false)}
        onAdded={() => { setAddOpen(false); setData(null); setVersion(v => v + 1); }} />

      <Dialog open={!!detail} onClose={() => setDetail(null)} title={detail?.title ?? ""} footer={<>
        <Button variant="secondary" onClick={() => setDetail(null)}>Yopish</Button>
        {detail?.status === "active" && detail.review_status === "pending" && <>
          <Button variant="destructive-soft" onClick={() => { setDetail(null); openReject(detail); }}>Rad etish</Button>
          <Button icon={<IconCheck className="ic" />} onClick={() => { setApproving(detail); }}>Tasdiqlash</Button>
        </>}
        {detail?.status === "active" && detail.review_status !== "pending" && (
          <Button variant="destructive" onClick={() => { setDetail(null); setConfirming(detail); }}>Korpusdan chiqarish</Button>
        )}
      </>}>
        {detail && <dl style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "8px 16px", margin: 0, fontSize: 14 }}>
          <dt className="c-3">Muallif</dt><dd style={{ margin: 0 }}>{detail.author_display}</dd>
          <dt className="c-3">Turi</dt><dd style={{ margin: 0 }}>{DOC_TYPE_LABEL[detail.doc_type] ?? detail.doc_type}</dd>
          <dt className="c-3">Yil</dt><dd style={{ margin: 0 }}>{detail.year ?? "—"}</dd>
          <dt className="c-3">Til</dt><dd style={{ margin: 0 }}>{detail.language_hint}</dd>
          <dt className="c-3">Taklif qilgan</dt><dd style={{ margin: 0 }}>{detail.uploader_full_name || detail.uploader_username}</dd>
          <dt className="c-3">Manba izohi</dt><dd style={{ margin: 0, overflowWrap: "anywhere" }}>{detail.source_note || "—"}</dd>
          <dt className="c-3">Ruxsat asosi</dt><dd style={{ margin: 0, overflowWrap: "anywhere" }}>{detail.permission_basis}</dd>
          <dt className="c-3">Asl fayl nomi</dt><dd style={{ margin: 0, overflowWrap: "anywhere" }}>{detail.original_filename}</dd>
          <dt className="c-3">Hajmi</dt><dd style={{ margin: 0 }}>{detail.char_count.toLocaleString("uz-UZ")} belgi, {detail.token_count.toLocaleString("uz-UZ")} token</dd>
          <dt className="c-3">Qo‘shilgan</dt><dd style={{ margin: 0 }}>{new Date(detail.created_at).toLocaleString("uz-UZ")}</dd>
          {detail.review_status === "rejected" && detail.rejection_reason && (
            <><dt className="c-3">Rad etish sababi</dt><dd style={{ margin: 0, overflowWrap: "anywhere" }}>{detail.rejection_reason}</dd></>
          )}
        </dl>}
      </Dialog>

      <Dialog open={!!approving} onClose={() => !moderating && setApproving(null)} title="Hujjatni korpusga qo‘shasizmi?" footer={<>
        <Button variant="secondary" onClick={() => setApproving(null)} disabled={moderating}>Bekor qilish</Button>
        <Button icon={<IconCheck className="ic" />} loading={moderating} onClick={() => approving && approve(approving)}>Tasdiqlash</Button>
      </>}>
        {approving && <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <p className="t-b c-2">Tasdiqlangan hujjat keyingi tekshiruvlarda manba sifatida ishlatiladi.</p>
          <p style={{ margin: 0 }}>{summary(approving)}</p>
        </div>}
      </Dialog>

      <Dialog open={!!rejecting} onClose={() => !moderating && setRejecting(null)} title="Taklifni rad etish" footer={<>
        <Button variant="secondary" onClick={() => setRejecting(null)} disabled={moderating}>Bekor qilish</Button>
        <Button variant="destructive" loading={moderating} onClick={submitReject}>Rad etish</Button>
      </>}>
        {rejecting && <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <p className="t-bs c-3">Sabab taklif qilgan ustozga ko‘rsatiladi — aniq va xolis yozing.</p>
          <p style={{ margin: 0 }}>{summary(rejecting)}</p>
          <Field label="Rad etish sababi" htmlFor="reject-reason" error={rejectReasonError ?? undefined}>
            <div className="input input-area">
              <textarea id="reject-reason" rows={4} value={rejectReason}
                onChange={e => { setRejectReason(e.target.value); setRejectReasonError(null); }} />
            </div>
          </Field>
        </div>}
      </Dialog>

      <ConfirmDialog open={!!confirming} onClose={() => setConfirming(null)} onConfirm={() => confirming && withdraw(confirming)}
        title="Hujjatni korpusdan olib tashlash" confirmLabel="Olib tashlash" busy={withdrawing}
        description={confirming && <>{summary(confirming)}<br />Olib tashlangan hujjat keyingi tekshiruvlarda manba sifatida ishlatilmaydi. Amalni bekor qilib bo‘lmaydi.</>} />
    </div>
  );
}

function AddDocumentDialog({ open, onClose, onAdded }: { open: boolean; onClose: () => void; onAdded: () => void }) {
  const expired = useSessionExpired();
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
      else setError(e instanceof Error && e.name !== "TimeoutError" ? e.message : "Vaqt tugadi. Qayta urinib ko‘ring.");
    } finally { inFlight.current = false; setBusy(false); }
  }

  return <Dialog open={open} onClose={close} title="Korpusga hujjat qo‘shish" wide>
    {confirmDiscard ? (
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <Alert variant="warning">Kiritilgan ma’lumotlar hali saqlanmagan. Oynani yopsangiz, ular yo‘qoladi.</Alert>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 12 }}>
          <Button type="button" variant="secondary" onClick={() => setConfirmDiscard(false)}>Davom etish</Button>
          <Button type="button" variant="destructive" onClick={discard}>Tashlab ketish</Button>
        </div>
      </div>
    ) : <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1.15fr)", gap: 20, alignItems: "start" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", gap: 8 }} role="tablist" aria-label="Qo‘shish manbasi">
            <div role="tab" aria-selected="true"
              style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 4, textAlign: "center", padding: 12, borderRadius: 8, border: "1px solid var(--lapis-500)", background: "var(--lapis-25)", color: "var(--text-primary)" }}>
              <span style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 650, fontSize: 14 }}><IconUpload className="ic" />Kompyuterdan</span>
            </div>
            <button type="button" role="tab" aria-selected="false" disabled title="Google Drive integratsiyasi tez orada qo‘shiladi"
              style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 4, textAlign: "center", padding: 12, borderRadius: 8, border: "1px solid var(--border-default)", background: "#fff", color: "var(--text-tertiary)", font: "inherit", cursor: "not-allowed", opacity: 0.65 }}>
              <span style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 650, fontSize: 14 }}><IconCloud className="ic" />Google Drive’dan</span>
              <Badge variant="neutral">Tez orada</Badge>
            </button>
          </div>
          {!file
            ? <Dropzone label="Fayl tanlang yoki shu yerga tashlang" hint="UTF-8 TXT, DOCX yoki matn qatlamli PDF, 10 MiB gacha."
                accept=".txt,.docx,.pdf" onFiles={pick} />
            : <FileItem name={file.name} size={file.size} onRemove={() => setFile(null)} removeLabel="Faylni olib tashlash" />}
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <Field label="Sarlavha" htmlFor="corpus-title">
            <Input id="corpus-title" required maxLength={300} value={title} disabled={busy}
              onChange={e => setTitle(e.target.value)} />
          </Field>
          <Field label="Muallif" htmlFor="corpus-author" optional>
            <Input id="corpus-author" maxLength={300} value={author} disabled={busy}
              onChange={e => setAuthor(e.target.value)} />
          </Field>
          <Field label="Turi" htmlFor="corpus-type">
            <Select id="corpus-type" value={docType} disabled={busy} onChange={e => setDocType(e.target.value)}>
              {Object.entries(DOC_TYPE_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </Select>
          </Field>
          <Field label="Yil" htmlFor="corpus-year" optional>
            <Input id="corpus-year" type="number" min={1900} max={2300} value={year} disabled={busy}
              onChange={e => setYear(e.target.value)} />
          </Field>
          <Field label="Til belgisi" htmlFor="corpus-lang">
            <Input id="corpus-lang" maxLength={32} value={language} disabled={busy}
              onChange={e => setLanguage(e.target.value)} />
          </Field>
          <Field label="Manba izohi" htmlFor="corpus-note" optional>
            <Input id="corpus-note" maxLength={2000} value={sourceNote} disabled={busy}
              onChange={e => setSourceNote(e.target.value)} />
          </Field>
          <Field label="Ruxsat asosi" htmlFor="corpus-permission"
            hint="Bu hujjatni korpusga qo‘shish huquqi qayerdan kelganini qisqacha yozing.">
            <Input id="corpus-permission" required maxLength={2000} value={permissionBasis} disabled={busy}
              onChange={e => setPermissionBasis(e.target.value)} />
          </Field>
          <Field label="Ko‘rinish darajasi" htmlFor="corpus-visibility"
            hint="Faqat ma’lumot: moslik va foiz hisoblanadi, lekin hech qanday matn parchasi ko‘rsatilmaydi.">
            <Select id="corpus-visibility" value={visibility} disabled={busy} onChange={e => setVisibility(e.target.value)}>
              {Object.entries(VISIBILITY_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </Select>
          </Field>
        </div>
      </div>

      <Pop show={!!error}>{error && <Alert variant="error">{error}</Alert>}</Pop>

      <div style={{ display: "flex", justifyContent: "flex-end", gap: 12 }}>
        <Button type="button" variant="secondary" onClick={close} disabled={busy}>Bekor qilish</Button>
        <Button type="submit" loading={busy} disabled={!file || !title.trim() || !permissionBasis.trim()}>Qo‘shish</Button>
      </div>
    </form>}
  </Dialog>;
}
