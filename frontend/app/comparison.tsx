"use client";
import { AnimatePresence, motion } from "framer-motion";
import { useTranslations } from "next-intl";
import { useRef, useState, type FormEvent } from "react";
import { Link } from "../i18n/navigation";
import { ApiError, uploadApiWithProgress } from "../lib/client-api";
import { useSessionExpired } from "./account-shell";
import { IconDatabase, IconSparkle } from "./icons";
import { Disclosure, EASE_OUT, Pop, Rise, Stagger, StaggerItem } from "./motion";
import ReportView, { type Report } from "./report-view";
import { Alert, Badge, Button, Card } from "./ui/primitives";
import { Dropzone, StepBadge } from "./ui/Dropzone";
import { FileItem } from "./ui/FileItem";
import styles from "./page.module.css";
const MIB = 1024 * 1024;
const accept = ".txt,.docx,.pptx,.pdf";

export default function Comparison() {
  const t = useTranslations("dashboard");
  const expired = useSessionExpired(); const key = useRef<string | null>(null); const inFlight = useRef(false);
  const [document, setDocument] = useState<File | null>(null); const [sources, setSources] = useState<File[]>([]);
  const [includeCorpus, setIncludeCorpus] = useState(true);
  const [morphAware, setMorphAware] = useState(false);
  const [ocrRequested, setOcrRequested] = useState(false);
  const [busy, setBusy] = useState(false); const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null); const [report, setReport] = useState<Report | null>(null);

  function fileError(files: File[]) {
    if (files.some(file => !/\.(txt|docx|pptx|pdf)$/i.test(file.name))) return t("errorFileType");
    if (files.some(file => !file.size)) return t("errorEmptyFile");
    if (files.some(file => file.size > 100 * MIB)) return t("errorFileTooBig");
    if (files.reduce((sum, file) => sum + file.size, 0) > 300 * MIB) return t("errorTotalTooBig");
    return null;
  }
  function resetResult() { key.current = null; setReport(null); setError(null); }
  function addDocument(files: File[]) {
    const file = files[0]; if (!file) return;
    const problem = fileError([file, ...sources]); if (problem) setError(problem); else { resetResult(); setDocument(file); }
  }
  function addSources(files: File[]) {
    const next = [...sources, ...files];
    const problem = next.length > 5 ? t("errorTooManySources") : fileError([...(document ? [document] : []), ...next]);
    if (problem) setError(problem); else { resetResult(); setSources(next); }
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!document || (!sources.length && !includeCorpus) || inFlight.current) return;
    const validation = fileError([document, ...sources]); if (validation) { setError(validation); return; }
    inFlight.current = true; setBusy(true); setProgress(0); setError(null); setReport(null); key.current ??= crypto.randomUUID();
    const data = new FormData(); data.append("document", document); sources.forEach(source => data.append("sources", source));
    try {
      const parts = [] as string[];
      if (includeCorpus) { parts.push("include_corpus=true"); if (morphAware) parts.push("normalization=v3-matching"); }
      if (ocrRequested) parts.push("ocr_requested=true");
      const path = `/compare${parts.length ? `?${parts.join("&")}` : ""}`;
      const result = await uploadApiWithProgress(path,
        { method: "POST", body: data, headers: { "Idempotency-Key": key.current }, signal: AbortSignal.timeout(100_000) },
        setProgress);
      if (!result.saved || !result.report_id) throw new Error(t("errorNotSaved"));
      setReport(result);
    } catch (reason) {
      if (reason instanceof ApiError && reason.status === 401) expired();
      else setError(reason instanceof Error && reason.name !== "TimeoutError" ? reason.message : t("errorTimeout"));
    } finally { inFlight.current = false; setBusy(false); setProgress(null); }
  }
  return <><Rise><Card><form onSubmit={submit} aria-busy={busy}>
    <div className={styles.sectionHeading}><h2>{t("heading")}</h2><Badge>{t("localBadge")}</Badge></div>
    <p className={styles.muted} id="upload-help">{t("uploadHelp")}</p>

    <Stagger stagger={0.1}>
      <StaggerItem style={{ marginTop: "var(--sp-6)" }}>
        <StepBadge step={1}>{t("step1")}</StepBadge>
        <fieldset disabled={busy} style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className={styles.srOnly}>{t("step1")}</legend>
          {!document && <Dropzone label={t("dropLabel")} hint={t("dropHint")}
            accept={accept} describedBy="upload-help" onFiles={addDocument} />}
          <AnimatePresence initial={false}>
            {document && <motion.div key={document.name} initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.97 }} transition={{ duration: 0.2, ease: EASE_OUT }}>
              <FileItem name={document.name} size={document.size} removeLabel={t("removeDocument", { name: document.name })}
                progress={busy ? progress : undefined} onRemove={() => { setDocument(null); resetResult(); }} />
            </motion.div>}
          </AnimatePresence>
        </fieldset>
      </StaggerItem>

      <StaggerItem style={{ marginTop: "var(--sp-8)" }}>
        <StepBadge step={2}>{t("step2")}</StepBadge>
        <fieldset disabled={busy} style={{ border: 0, padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: "var(--sp-3)" }}>
          <legend className={styles.srOnly}>{t("step2LegendSr")}</legend>

          <Card pad={false} style={{ padding: "var(--sp-4)" }}>
            <label className={styles.corpusOption} htmlFor="include-corpus">
              <input id="include-corpus" type="checkbox" checked={includeCorpus} disabled={busy}
                onChange={event => { setIncludeCorpus(event.target.checked); resetResult(); }} />
              <span style={{ display: "flex", alignItems: "center", gap: "0.4rem" }}><IconDatabase style={{ width: "1.05rem", height: "1.05rem" }} />{t("corpusCheckLabel")}</span>
            </label>
            <p className={styles.muted}>{t("corpusDescription")}</p>
            <Pop show={includeCorpus}>
              <label className={styles.corpusOption} htmlFor="morph-aware">
                <input id="morph-aware" type="checkbox" checked={morphAware} disabled={busy}
                  onChange={event => { setMorphAware(event.target.checked); resetResult(); }} />
                <span style={{ display: "flex", alignItems: "center", gap: "0.4rem" }}><IconSparkle style={{ width: "1.05rem", height: "1.05rem" }} />{t("morphCheckLabel")}</span>
              </label>
              <p className={styles.muted}>{t("morphDescription")}</p>
            </Pop>
          </Card>

          <Disclosure defaultOpen={sources.length > 0}
            summary={<>{t("manualSourcesSummary")}{sources.length > 0 ? ` ${t("manualSourcesCount", { count: sources.length })}` : ""}</>}>
            <div style={{ display: "flex", flexDirection: "column", gap: "var(--sp-3)", marginTop: "var(--sp-3)" }}>
              <p className={styles.muted} style={{ marginTop: 0 }}>{t("manualSourcesIntro")}</p>
              <AnimatePresence initial={false}>
                {sources.map((file, index) => <motion.div key={`${index}-${file.name}`} initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.97 }} transition={{ duration: 0.2, ease: EASE_OUT }}>
                  <FileItem name={file.name} size={file.size} removeLabel={t("removeSource", { name: file.name })}
                    onRemove={() => { setSources(sources.filter((_, i) => i !== index)); resetResult(); }} />
                </motion.div>)}
              </AnimatePresence>
              {sources.length < 5 && <Dropzone label={t("addSourceLabel", { count: sources.length, max: 5 })} hint={t("addSourceHint")}
                accept={accept} multiple describedBy="upload-help" onFiles={addSources} />}
            </div>
          </Disclosure>

          <label className={styles.corpusOption} htmlFor="ocr-requested">
            <input id="ocr-requested" type="checkbox" checked={ocrRequested} disabled={busy}
              onChange={event => { setOcrRequested(event.target.checked); resetResult(); }} />
            <span>{t("ocrCheckLabel")}</span>
          </label>
          <p className={styles.muted}>{t("ocrDescription")}</p>
        </fieldset>
      </StaggerItem>

      <StaggerItem style={{ marginTop: "var(--sp-6)" }}>
        <Alert variant="info" compact={false}>{t("privacyNote")}</Alert>
      </StaggerItem>

      <StaggerItem style={{ marginTop: "var(--sp-8)" }}>
        <StepBadge step={3}>{t("step3")}</StepBadge>
        <Button type="submit" loading={busy} progress={progress ?? undefined} disabled={!document || (!sources.length && !includeCorpus)}>
          {busy ? t("submitBusy") : t("submit")}
        </Button>
        <p role="status" className={styles.muted} style={{ marginTop: "var(--sp-3)" }}>
          {busy ? (typeof progress === "number" ? t("statusBusy") : t("statusProcessing"))
            : report ? t("statusSaved")
            : document && !sources.length && !includeCorpus ? t("statusNeedSource")
            : ""}
        </p>
        <Pop show={!!report}>
          {report && <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap", alignItems: "center" }}>
            <Link href={`/reports/${report.report_id}`}>{t("openSavedReport")}</Link>
            <Button type="button" variant="secondary" onClick={() => { setDocument(null); setSources([]); resetResult(); }}>{t("startNew")}</Button>
          </div>}
        </Pop>
        <Pop show={!!error}>{error && <Alert variant="error">{error}</Alert>}</Pop>
      </StaggerItem>
    </Stagger>
  </form></Card></Rise>{report && <Rise delay={0.08}><ReportView key={report.report_id} report={report} /></Rise>}</>;
}
