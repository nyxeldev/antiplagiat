"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, ApiError } from "../../../lib/client-api";
import { useSessionExpired, useUser } from "../../account-shell";
import { IconSend, IconTrash, IconUpload } from "../../icons";
import { Pop } from "../../motion";
import { Alert, Button, Card, EmptyState, Field, IconButton, Input, Pagination, Select, Skeleton } from "../../ui/primitives";
import { ConfirmDialog } from "../../ui/Dialog";
import { Dropzone } from "../../ui/Dropzone";
import { FileItem } from "../../ui/FileItem";

const DOC_TYPE_LABEL: Record<string, string> = {
  bmi: "BMI", dissertatsiya: "Dissertatsiya", kurs_ishi: "Kurs ishi", maqola: "Maqola", boshqa: "Boshqa",
};
const VISIBILITY_LABEL: Record<string, string> = { excerpt: "Parcha ko‘rinadi", metadata_only: "Faqat ma’lumot (matn yashirin)" };
const MIB = 1024 * 1024;

type Submission = {
  id: string; title: string; author_display: string; doc_type: string; year: number | null;
  status: string; review_status: string; rejection_reason: string | null; created_at: string;
};

function fileError(file: File) {
  if (!/\.(txt|docx|pdf)$/i.test(file.name)) return "Faqat TXT, DOCX yoki PDF tanlang.";
  if (!file.size) return "Bo‘sh faylni qo‘shib bo‘lmaydi.";
  if (file.size > 10 * MIB) return "Fayl hajmi 10 MiB dan oshmasin.";
  return null;
}

/* status (active/withdrawn) va review_status (pending/approved/rejected) ikki
 * mustaqil ustun -- faqat review_status'ga qarasa, "tasdiqlangan" bo'lib
 * korpusga qo'shilgan hujjatni keyinroq boshqaruvchi chiqarib tashlagan
 * holatda ham "Tasdiqlangan" deb ko'rsatib yuborardi. */
function StatusBadge({ item }: { item: Submission }) {
  if (item.status === "withdrawn" && item.review_status === "pending") return <span className="badge">Bekor qilingan</span>;
  if (item.status === "withdrawn" && item.review_status === "approved") return <span className="badge">Korpusdan chiqarilgan</span>;
  if (item.review_status === "rejected") return <span className="badge badge-err"><span className="dot" />Rad etilgan</span>;
  if (item.review_status === "approved") return <span className="badge badge-ok"><span className="dot" />Tasdiqlangan</span>;
  return <span className="badge badge-warn"><span className="dot" />Kutilmoqda</span>;
}

export default function SubmitCorpusDocument() {
  const user = useUser();
  const expired = useSessionExpired();
  // Defense in depth: the nav entry is already hidden from a flagless "ustoz"
  // (see shell/AppShell.tsx), but a direct visit to this URL must refuse the
  // same way, not just not be linked to.
  const allowed = !!user && user.role === "ustoz" && !!user.can_submit_to_corpus;

  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");
  const [year, setYear] = useState("");
  const [docType, setDocType] = useState("bmi");
  const [note, setNote] = useState("");
  const [permissionBasis, setPermissionBasis] = useState("");
  const [visibility, setVisibility] = useState("excerpt");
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
        else setListError(e instanceof Error ? e.message : "Takliflar ro‘yxati olinmadi.");
      });
    return () => controller.abort();
  }, [allowed, page, version, expired]);

  function reset() {
    setFile(null); setTitle(""); setAuthor(""); setYear(""); setDocType("bmi");
    setNote(""); setPermissionBasis(""); setVisibility("excerpt"); setFormError(null);
  }

  function pick(files: File[]) {
    const picked = files[0]; if (!picked) return;
    const problem = fileError(picked); if (problem) { setFormError(problem); return; }
    setFormError(null); setSubmitted(false); setFile(picked);
    if (!title) setTitle(picked.name.replace(/\.(txt|docx|pdf)$/i, ""));
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!file || !title.trim() || !permissionBasis.trim() || inFlight.current) return;
    inFlight.current = true; setBusy(true); setFormError(null); setSubmitted(false);
    const body = new FormData();
    body.append("file", file); body.append("title", title); body.append("author_display", author);
    body.append("doc_type", docType); body.append("source_note", note);
    body.append("permission_basis", permissionBasis); body.append("visibility", visibility);
    if (year.trim()) body.append("year", year.trim());
    try {
      await api("/corpus/submissions", { method: "POST", body, signal: AbortSignal.timeout(60_000) });
      reset(); setData(null); setVersion(v => v + 1);
      setSubmitted(true); setTimeout(() => setSubmitted(false), 5000);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) expired();
      else setFormError(e instanceof Error && e.name !== "TimeoutError" ? e.message : "Vaqt tugadi. Qayta urinib ko‘ring.");
    } finally { inFlight.current = false; setBusy(false); }
  }

  async function cancel(item: Submission) {
    setCancelBusy(true); setListError(null);
    try {
      await api(`/corpus/submissions/${item.id}/cancel`, { method: "POST" });
      setCancelling(null); setData(null); setVersion(v => v + 1);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) expired(); else setListError(e instanceof Error ? e.message : "Bekor qilib bo‘lmadi.");
    } finally { setCancelBusy(false); }
  }

  if (!user) return null;
  if (!allowed) {
    return <Card>
      <EmptyState icon={<IconUpload />} title="Ruxsat yo‘q"
        description="Korpusga hujjat taklif qilish huquqini administrator berishi kerak." />
    </Card>;
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
      <div className="page-hd">
        <div className="ttl">
          <h1 className="t-h1">Korpusga hujjat taklif qilish</h1>
          <p className="t-bl c-2 pretty">Ilmiy ishingizni universitet korpusiga qo‘shishni taklif qiling. Bu imkoniyat sizga administrator tomonidan alohida berilgan.</p>
        </div>
      </div>

      <div style={{ display: "flex", gap: 24, alignItems: "flex-start", flexWrap: "wrap" }}>
        <form onSubmit={submit} className="card" style={{ flex: "999 1 520px", minWidth: 0 }} aria-label="Korpusga taklif shakli">
          <div className="card-hd">
            <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
              <h2 className="t-h5">Hujjat ma’lumotlari</h2>
              <p className="t-bs c-3">Ma’lumotlar korpus katalogida va hisobotlarda manba sifatida ko‘rsatiladi.</p>
            </div>
          </div>
          <div className="card-bd" style={{ display: "flex", flexDirection: "column", gap: 18 }}>
            <Field label="Hujjat fayli" htmlFor="submit-file">
              {!file
                ? <Dropzone label="Fayl tanlang yoki shu yerga tashlang" hint="UTF-8 TXT, DOCX yoki matn qatlamli PDF, 10 MiB gacha."
                    accept=".txt,.docx,.pdf" onFiles={pick} />
                : <FileItem name={file.name} size={file.size} onRemove={() => setFile(null)} removeLabel="Faylni olib tashlash" />}
            </Field>
            <Field label="Hujjat nomi" htmlFor="submit-title">
              <Input id="submit-title" required maxLength={300} value={title} disabled={busy}
                placeholder="Masalan: Raqamli iqtisodiyotda inson kapitali" onChange={e => setTitle(e.target.value)} />
            </Field>
            <Field label="Muallif(lar)" htmlFor="submit-author" optional hint="F.I.Sh., bir nechta bo‘lsa vergul bilan">
              <Input id="submit-author" maxLength={300} value={author} disabled={busy}
                onChange={e => setAuthor(e.target.value)} />
            </Field>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 16 }}>
              <Field label="Nashr yili" htmlFor="submit-year" optional>
                <Input id="submit-year" inputMode="numeric" placeholder="YYYY" maxLength={4} value={year} disabled={busy}
                  onChange={e => setYear(e.target.value.replace(/[^0-9]/g, ""))} />
              </Field>
              <Field label="Hujjat turi" htmlFor="submit-type">
                <Select id="submit-type" value={docType} disabled={busy} onChange={e => setDocType(e.target.value)}>
                  {Object.entries(DOC_TYPE_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </Select>
              </Field>
            </div>
            <Field label="Izoh" htmlFor="submit-note" optional hint="Kafedra mudiri uchun qo‘shimcha ma’lumot: nashr joyi, DOI va h.k.">
              <div className="input input-area">
                <textarea id="submit-note" rows={3} value={note} disabled={busy} onChange={e => setNote(e.target.value)} />
              </div>
            </Field>
            <Field label="Ruxsat asosi" htmlFor="submit-permission"
              hint="Bu hujjatni korpusga taklif qilish huquqi qayerdan kelganini qisqacha yozing.">
              <Input id="submit-permission" required maxLength={2000} value={permissionBasis} disabled={busy}
                onChange={e => setPermissionBasis(e.target.value)} />
            </Field>
            <Field label="Ko‘rinish darajasi" htmlFor="submit-visibility"
              hint="Faqat ma’lumot: moslik va foiz hisoblanadi, lekin hech qanday matn parchasi ko‘rsatilmaydi.">
              <Select id="submit-visibility" value={visibility} disabled={busy} onChange={e => setVisibility(e.target.value)}>
                {Object.entries(VISIBILITY_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </Select>
            </Field>
            <Alert variant="info"><span>Taklif <b>kafedra mudiri</b> yoki <b>administrator</b> tomonidan ko‘rib chiqiladi. Tasdiqlangan hujjat korpusga qo‘shiladi va keyingi tekshiruvlarda manba sifatida ishlatiladi.</span></Alert>
            <Pop show={!!formError}>{formError && <Alert variant="error">{formError}</Alert>}</Pop>
            <Pop show={submitted}>{submitted && <Alert variant="success">Taklif yuborildi. Kafedra mudiri yoki administrator ko‘rib chiqqach, holat «Mening takliflarim» ro‘yxatida yangilanadi.</Alert>}</Pop>
          </div>
          <div style={{ display: "flex", gap: 12, padding: "16px 24px", borderTop: "1px solid var(--border-subtle)", background: "var(--ink-25)", borderRadius: "0 0 16px 16px", flexWrap: "wrap" }}>
            <Button type="submit" icon={<IconSend className="ic" />} loading={busy}
              disabled={!file || !title.trim() || !permissionBasis.trim()}>Taklifni yuborish</Button>
            <Button type="button" variant="ghost" disabled={busy} onClick={reset}>Tozalash</Button>
          </div>
        </form>

        <aside className="card" style={{ flex: "1 1 340px", minWidth: 0, overflow: "hidden" }}>
          <div style={{ padding: "16px 20px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <h2 className="t-h6">Mening takliflarim</h2>
          </div>
          {listError && <div style={{ padding: "0 20px 16px" }}><Alert variant="error">{listError}</Alert></div>}
          {!data && !listError && <div style={{ display: "flex", flexDirection: "column", gap: 8, padding: "0 20px 16px" }} role="status" aria-label="Takliflar yuklanmoqda">
            {[0, 1].map(i => <Skeleton key={i} height={64} style={{ borderRadius: 12 }} />)}
          </div>}
          {data && (!data.items.length
            ? <div style={{ padding: "0 20px 20px" }}>
                <EmptyState icon={<IconUpload />} title="Taklif yo‘q" description="Siz hali korpusga hujjat taklif qilmagansiz." />
              </div>
            : <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
                {data.items.map(item => (
                  <li key={item.id} style={{ padding: "14px 20px", borderTop: "1px solid var(--border-subtle)", display: "flex", flexDirection: "column", gap: 6 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "flex-start" }}>
                      <span className="t-lab c-1 pretty">{item.title}</span>
                      <div style={{ display: "flex", alignItems: "center", gap: 6, flex: "none" }}>
                        <StatusBadge item={item} />
                        {item.status === "active" && item.review_status === "pending" && (
                          <IconButton label={`“${item.title}” taklifini bekor qilish`} icon={<IconTrash className="ic ic-16" />}
                            onClick={() => setCancelling(item)} />
                        )}
                      </div>
                    </div>
                    <span className="t-cap c-3">
                      {DOC_TYPE_LABEL[item.doc_type] ?? item.doc_type} · {item.year ?? "—"} · yuborilgan {new Date(item.created_at).toLocaleDateString("uz-UZ")}
                    </span>
                    {item.review_status === "rejected" && item.rejection_reason && (
                      <Alert variant="warning" compact>{item.rejection_reason}</Alert>
                    )}
                  </li>
                ))}
              </ul>)}
          {data && data.items.length > 0 && <div style={{ padding: "0 20px 20px" }}><Pagination page={page} hasNext={data.has_next} onChange={next => { setData(null); setPage(next); }} /></div>}
        </aside>
      </div>

      <ConfirmDialog open={!!cancelling} onClose={() => setCancelling(null)} onConfirm={() => cancelling && cancel(cancelling)}
        title="Taklifni bekor qilish" confirmLabel="Bekor qilish" busy={cancelBusy}
        description={cancelling && <>“{cancelling.title}” taklifi bekor qilinadi va uning matni butunlay o‘chiriladi. Bu amalni qaytarib bo‘lmaydi.</>} />
    </div>
  );
}
