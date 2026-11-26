"use client";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, ApiError } from "../lib/client-api";
import { useSessionExpired } from "./account-shell";
import { relativeDay, simBucket, simFillPercent, percent } from "./format";
import {
  IconCheckCircle, IconDatabase, IconFileDocx, IconFilePlus, IconFileX, IconHistory, IconLayers,
  IconLock, IconPercent, IconPlus, IconSparkle,
} from "./icons";
import { Disclosure, Pop, Rise } from "./motion";
import { Alert, Button, Checkbox, Skeleton } from "./ui/primitives";
import { Dropzone } from "./ui/Dropzone";
import { FileItem } from "./ui/FileItem";
import type { Report } from "./report-view";

const MIB = 1024 * 1024;
const accept = ".txt,.docx,.pdf";

function fileError(files: File[]) {
  if (files.some(file => !/\.(txt|docx|pdf)$/i.test(file.name))) return "Faqat TXT, DOCX yoki PDF tanlang.";
  if (files.some(file => !file.size)) return "Bo‘sh faylni solishtirib bo‘lmaydi.";
  if (files.some(file => file.size > 10 * MIB)) return "Bitta fayl hajmi 10 MiB dan oshmasin.";
  if (files.reduce((sum, file) => sum + file.size, 0) > 30 * MIB) return "Jami fayllar hajmi 30 MiB dan oshmasin.";
  return null;
}

const BADGES = (
  <>
    <span className="badge badge-outline"><IconFilePlus className="ic" />TXT · DOCX · PDF</span>
    <span className="badge badge-outline">10 MB gacha</span>
    <span className="badge badge-outline">Bitta hujjat</span>
  </>
);

function InfoTiles() {
  return (
    <ul style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(220px, 100%), 1fr))", gap: 16 }}>
      {[
        { icon: <IconLock className="ic ic-16" />, title: "Natija faqat sizga ko‘rinadi", body: "Hisobotni boshqa foydalanuvchilar, jumladan administratorlar ham ko‘ra olmaydi." },
        { icon: <IconPercent className="ic ic-16" />, title: "Foiz — hukm emas", body: "O‘xshashlikka to‘g‘ri rasmiylashtirilgan iqtiboslar ham kiradi. Manbalarni ko‘rib chiqing." },
        { icon: <IconFileDocx className="ic ic-16" />, title: "Matnli fayl yuklang", body: "Skanerlangan (rasm ko‘rinishidagi) PDF matni aniqlanmasligi mumkin." },
      ].map(tile => (
        <li key={tile.title} style={{ display: "flex", flexDirection: "column", gap: 10, padding: 18, borderRadius: 14, border: "1px solid var(--border-subtle)", background: "var(--bg-surface)" }}>
          <span style={{ width: 32, height: 32, borderRadius: 9, background: "var(--lapis-50)", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--lapis-600)" }}>{tile.icon}</span>
          <span className="t-lab c-1">{tile.title}</span>
          <span className="t-bs c-2 pretty">{tile.body}</span>
        </li>
      ))}
    </ul>
  );
}

type RecentItem = { id: string; name: string; coverage_percent: number; created_at: string };

function RecentChecks({ items }: { items: RecentItem[] | null }) {
  return (
    <aside style={{ flex: "1 1 320px", minWidth: 0, display: "flex", flexDirection: "column", gap: 16 }}>
      <section className="card" style={{ overflow: "hidden" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "16px 20px" }}>
          <h2 className="t-h6">Oxirgi tekshiruvlar</h2>
          <Link className="t-labs" href="/history" style={{ display: "inline-flex", gap: 4, alignItems: "center" }}>Barchasi</Link>
        </div>
        {items === null && [0, 1, 2].map(i => (
          <div key={i} style={{ padding: "12px 20px", borderTop: "1px solid var(--border-subtle)" }}><Skeleton height={20} /></div>
        ))}
        {items?.length === 0 && <p className="t-bs c-3" style={{ padding: "12px 20px", borderTop: "1px solid var(--border-subtle)" }}>Hali tekshiruv yo‘q.</p>}
        {items?.map(item => (
          <Link key={item.id} href={`/reports/${item.id}`}
            style={{ display: "flex", gap: 12, alignItems: "center", padding: "12px 20px", color: "inherit", borderTop: "1px solid var(--border-subtle)" }}>
            <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
              <span className="t-lab c-1" style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{item.name}</span>
              <span className="t-cap c-3">{relativeDay(item.created_at)}</span>
            </span>
            <span className={`sim sim-${simBucket(item.coverage_percent)}`}>
              <span className="sim-track"><span className="sim-fill" style={{ width: `${simFillPercent(item.coverage_percent)}%` }} /></span>
              {percent(item.coverage_percent)}
            </span>
          </Link>
        ))}
      </section>
    </aside>
  );
}

export default function Comparison() {
  const expired = useSessionExpired(); const key = useRef<string | null>(null); const inFlight = useRef(false);
  const [document, setDocument] = useState<File | null>(null); const [sources, setSources] = useState<File[]>([]);
  const [includeCorpus, setIncludeCorpus] = useState(true);
  const [morphAware, setMorphAware] = useState(false);
  const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null); const [report, setReport] = useState<Report | null>(null);
  const [recent, setRecent] = useState<RecentItem[] | null>(null);

  function loadRecent() {
    api("/reports?page=1").then(r => setRecent(r.items.slice(0, 3))).catch(() => setRecent([]));
  }
  useEffect(loadRecent, []);

  function resetResult() { key.current = null; setReport(null); setError(null); }
  function startOver() { setDocument(null); setSources([]); resetResult(); }
  function addDocument(files: File[]) {
    const file = files[0]; if (!file) return;
    const problem = fileError([file, ...sources]); if (problem) setError(problem); else { resetResult(); setDocument(file); }
  }
  function addSources(files: File[]) {
    const next = [...sources, ...files];
    const problem = next.length > 5 ? "Ko‘pi bilan 5 ta manba tanlang." : fileError([...(document ? [document] : []), ...next]);
    if (problem) setError(problem); else { resetResult(); setSources(next); }
  }
  async function submit(event: FormEvent) {
    event.preventDefault(); if (!document || (!sources.length && !includeCorpus) || inFlight.current) return;
    const validation = fileError([document, ...sources]); if (validation) { setError(validation); return; }
    inFlight.current = true; setBusy(true); setError(null); setReport(null); key.current ??= crypto.randomUUID();
    const data = new FormData(); data.append("document", document); sources.forEach(source => data.append("sources", source));
    try {
      const params = includeCorpus
        ? `?include_corpus=true${morphAware ? "&normalization=v3-matching" : ""}` : "";
      const path = `/compare${params}`;
      const result = await api(path, { method: "POST", body: data, headers: { "Idempotency-Key": key.current }, signal: AbortSignal.timeout(100_000) });
      if (!result.saved || !result.report_id) throw new Error("Hisobot saqlanganligi tasdiqlanmadi.");
      setReport(result); loadRecent();
    } catch (reason) {
      if (reason instanceof ApiError && reason.status === 401) expired();
      else setError(reason instanceof Error && reason.name !== "TimeoutError" ? reason.message : "Vaqt tugadi. Tarixni tekshiring yoki shu fayllar bilan qayta urinib ko‘ring.");
    } finally { inFlight.current = false; setBusy(false); }
  }

  return (
    <>
      <div className="page-hd"><div className="ttl">
        <h1 className="t-h1">Yangi tekshiruv</h1>
        <p className="t-bl c-2 pretty">Hujjatingizni yuklang — tizim uni universitet korpusi va qo‘shimcha manbalar bilan solishtirib, mos kelgan parchalarni foiz va aniq joyi bilan ko‘rsatadi.</p>
      </div></div>
      <div style={{ display: "flex", gap: 24, alignItems: "flex-start", flexWrap: "wrap" }}>
        <section style={{ flex: "999 1 560px", minWidth: 0, display: "flex", flexDirection: "column", gap: 16 }} aria-label="Hujjat yuklash">
          <Pop show={!!error}>{error && <Alert variant="error"><b>Fayl yuklanmadi.</b> {error}</Alert>}</Pop>

          {!document && !report && !error && (
            <Dropzone label="Faylni shu yerga tashlang" hint="yoki kompyuteringizdan tanlang" accept={accept}
              describedBy="upload-help" badges={BADGES} onFiles={addDocument} pattern="bg-girih-soft" />
          )}

          {error && !document && (
            <Dropzone error icon={<IconFileX className="ic" />} label="Bu formatni tekshira olmaymiz"
              hint="Faqat TXT, DOCX yoki PDF fayllarni yuklang." accept={accept} describedBy="upload-help"
              badges={BADGES} onFiles={addDocument} />
          )}

          {document && !busy && !report && (
            <Rise>
              <form className="card" onSubmit={submit} style={{ padding: 24, display: "flex", flexDirection: "column", gap: 20 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <h2 className="t-h5">Hujjat tayyor</h2>
                  <button className="btn btn-link t-bs" type="button" onClick={() => setDocument(null)}>Boshqa fayl tanlash</button>
                </div>
                <FileItem name={document.name} size={document.size} removeLabel={`${document.name} hujjatini olib tashlash`}
                  onRemove={startOver}
                  statusLabel={<span className="c-ok" style={{ display: "inline-flex", gap: 4, alignItems: "center", fontWeight: 500 }}><IconCheckCircle className="ic ic-14" />Tayyor</span>} />

                <div style={{ display: "flex", flexDirection: "column", gap: 12, padding: 16, borderRadius: 12, background: "var(--ink-25)", border: "1px solid var(--border-subtle)" }}>
                  <span className="t-labs c-3">Solishtiriladi</span>
                  <Checkbox checked={includeCorpus} onChange={v => { setIncludeCorpus(v); resetResult(); }}>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><IconDatabase className="ic ic-16" />Universitet ichki korpusi</span>
                  </Checkbox>
                  <p className="t-bs c-2 pretty" style={{ marginLeft: 28, marginTop: -8 }}>
                    Birlamchi usul: akademiyaning ruxsat asosida saqlangan ichki korpusidan nomzod manbalar avtomatik tanlanadi. Korpus manbasidan faqat mos parcha va qisqa kontekst ko‘rsatiladi; to‘liq matn berilmaydi. Limit tufayli korpusdagi barcha hujjatlar solishtirilmaydi.
                  </p>
                  <Pop show={includeCorpus}>
                    <Checkbox checked={morphAware} onChange={v => { setMorphAware(v); resetResult(); }}>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><IconSparkle className="ic ic-16" />O‘zbekcha qo‘shimchalarni hisobga olish (tajriba)</span>
                    </Checkbox>
                    <p className="t-bs c-2 pretty" style={{ marginLeft: 28, marginTop: 8 }}>
                      Qoidaga asoslangan, lug‘atsiz usul bilan o‘zbekcha so‘z qo‘shimchalarini (masalan “-lar”, “-ning”, “-dan”) tanib, nomzod manbalarni HAM, mos parchani belgilashni HAM shu holatni hisobga olib bajaradi: masalan “kitoblarni” va “kitobni” endi mos deb belgilanishi mumkin. Ko‘rsatilgan foiz shu sabab alohida, tajriba xususiyatiga ega siyosat (lexical-shingle-v2) bilan hisoblanadi — standart (bu belgisiz) natijalar bilan solishtirilmaydi.
                    </p>
                  </Pop>
                  <Disclosure defaultOpen={sources.length > 0} summaryClassName="btn btn-link t-bs"
                    summary={<span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><IconLayers className="ic ic-16" />Qo‘shimcha manba qo‘shish (qo‘lda yuklash){sources.length > 0 ? ` — ${sources.length} ta tanlangan` : ""}</span>}>
                    <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 10 }}>
                      {sources.map((file, index) => (
                        <FileItem key={`${index}-${file.name}`} name={file.name} size={file.size} removeLabel={`${file.name} manbasini olib tashlash`}
                          onRemove={() => { setSources(sources.filter((_, i) => i !== index)); resetResult(); }} />
                      ))}
                      {sources.length < 5 && <Dropzone compact label={`Manba qo‘shish (${sources.length}/5)`} hint="Bir nechtasini birdan tanlash mumkin"
                        accept={accept} multiple describedBy="upload-help" onFiles={addSources} />}
                    </div>
                  </Disclosure>
                </div>

                <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
                  <Button type="submit" variant="primary" className="btn-lg" disabled={!sources.length && !includeCorpus}>Tekshiruvni boshlash</Button>
                  <Button type="button" variant="ghost" className="btn-lg" onClick={startOver}>Bekor qilish</Button>
                </div>
                {document && !sources.length && !includeCorpus && (
                  <p role="status" className="t-bs c-3">Solishtirish uchun kamida bitta manba fayl yuklang yoki ichki korpusni yoqing.</p>
                )}
              </form>
            </Rise>
          )}

          {busy && (
            <section className="card" style={{ padding: 28, display: "flex", flexDirection: "column", gap: 24 }} aria-live="polite">
              <div style={{ display: "flex", gap: 16, alignItems: "center" }}>
                <span style={{ width: 52, height: 52, borderRadius: 16, background: "var(--lapis-50)", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--lapis-600)", flex: "none" }}>
                  <span className="spin spin-lg" />
                </span>
                <div style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
                  <h2 className="t-h3">Tekshirilmoqda</h2>
                  <p className="t-bs c-2" style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{document?.name}</p>
                </div>
              </div>
              <div className="progress indet"><span /></div>
              <Alert variant="info">Odatda bir necha daqiqa davom etadi. Sahifadan chiqib ketsangiz ham tekshiruv to‘xtamaydi — natija <b>Tekshiruvlar tarixi</b>da paydo bo‘ladi.</Alert>
              <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
                <Link className="btn btn-secondary" href="/history"><IconHistory className="ic" />Tarixga o‘tish</Link>
              </div>
            </section>
          )}

          {report && (
            <Rise>
              <section className="card" style={{ padding: 32, display: "flex", flexDirection: "column", gap: 24, alignItems: "flex-start" }}>
                <span style={{ width: 56, height: 56, borderRadius: 18, background: "var(--green-50)", color: "var(--green-600)", display: "flex", alignItems: "center", justifyContent: "center" }}>
                  <IconCheckCircle className="ic ic-24" />
                </span>
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  <h2 className="t-h2">Tekshiruv yakunlandi</h2>
                  <p className="t-b c-2">{report.document.name} — {relativeDay(report.created_at)}</p>
                </div>
                <div style={{ display: "flex", gap: 0, width: "100%", border: "1px solid var(--border-subtle)", borderRadius: 14, overflow: "hidden", flexWrap: "wrap" }}>
                  <div style={{ flex: 1, padding: "18px 20px", display: "flex", flexDirection: "column", gap: 4, background: "var(--amber-50)" }}>
                    <span className="t-labs c-warn">O‘xshashlik</span><span className="t-numm" style={{ color: "var(--amber-700)" }}>{percent(report.coverage_percent)}</span>
                  </div>
                  <div style={{ flex: 1, padding: "18px 20px", display: "flex", flexDirection: "column", gap: 4 }}>
                    <span className="t-labs c-3">Original matn</span><span className="t-numm" style={{ color: "var(--firuza-700)" }}>{percent(Math.max(0, 100 - report.coverage_percent))}</span>
                  </div>
                  <div style={{ flex: 1, padding: "18px 20px", display: "flex", flexDirection: "column", gap: 4, borderLeft: "1px solid var(--border-subtle)" }}>
                    <span className="t-labs c-3">Manbalar</span><span className="t-numm">{report.sources.length}</span>
                  </div>
                </div>
                <div style={{ display: "flex", gap: 12, flexWrap: "wrap", width: "100%" }}>
                  <Link className="btn btn-primary btn-lg" href={`/reports/${report.report_id}`}><IconFileDocx className="ic" />Hisobotni ochish</Link>
                  <Button type="button" variant="secondary" className="btn-lg" onClick={startOver}><IconPlus className="ic" />Yangi tekshiruv</Button>
                </div>
              </section>
            </Rise>
          )}

          <p id="upload-help" style={{ display: "none" }}>TXT, DOCX yoki PDF — 10 MiB gacha. Har hujjatda kamida 5 ta so‘z/son bo‘lsin.</p>
          <InfoTiles />
        </section>
        <RecentChecks items={recent} />
      </div>
    </>
  );
}
