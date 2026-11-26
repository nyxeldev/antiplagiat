"use client";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { percent, simBucket } from "./format";
import { Crossfade, Disclosure, Pop } from "./motion";
import { useMediaQuery } from "./use-media-query";
import { Alert, Badge, EmptyState, IconButton } from "./ui/primitives";
import { Tabs } from "./ui/Tabs";
import {
  IconCheckCircle, IconChevronDown, IconChevronUp, IconDatabase, IconFileDocx,
  IconLayers, IconSearch, IconTriangleAlert, IconX,
} from "./icons";

function cx(...parts: Array<string | false | undefined>) { return parts.filter(Boolean).join(" "); }

type Location = { kind: "page" | "paragraph"; from: number; to: number };
type Span = {
  start: number; end: number; text: string; location: Location;
  excerpt?: { before: string; after: string }; match_truncated?: boolean;
  budget_exhausted?: boolean; budget_exhausted_reason?: string;
};
type Match = { method: "exact" | "shingle"; document: Span; source: Span };
type Document = { name: string; text?: string; format: string };
type CorpusMeta = {
  id: string; title: string; author_display?: string; doc_type?: string;
  year?: number | null; source_note?: string;
};
type Source = Document & {
  id: string; matched_tokens: number; coverage_percent: number; matches: Match[];
  corpus?: CorpusMeta; text_withheld?: boolean; restricted?: boolean; restriction_reason?: string;
};
export type Report = {
  report_id: string; created_at: string; saved: boolean;
  coverage_percent: number; matched_tokens: number; token_count: number;
  document: Document; sources: Source[]; limitations: string[];
  parameters: { normalization_version: string; algorithm_version: string };
  corpus?: {
    included: boolean; retrieval_policy: string; fts_configuration: string;
    candidate_limit: number; candidates_compared: number; note: string; normalization?: string;
  };
  excerpt_policy?: { context_chars: number; match_chars: number; report_context_budget_chars: number; note: string };
};
function place(location: Location) { return `${location.kind === "page" ? "Sahifa" : "Paragraf"} ${location.from}${location.from === location.to ? "" : `–${location.to}`}`; }

/** Design's 6-hue mark palette (`.m1`–`.m6`, `--hl-1`..`--hl-6`) -- assigned by
 * position only, never by how much a source matched, so color never reads as
 * a risk level. */
function markClass(index: number) { return `m${(index % 6) + 1}`; }
function hlColor(index: number) { return `var(--hl-${(index % 6) + 1})`; }

/** Severity bucket -> the design's `.ring`/`badge-*` treatment. Thresholds are
 * simBucket()'s own (format.ts, DESIGN_SPEC.md open question 2) -- the design
 * only shows the mid ("O‘rta daraja") sample, so low/high wording and the
 * ring color are this migration's own call (docs/decisions.md §28). */
const LEVEL: Record<"low" | "mid" | "high", { badge: "ok" | "warning" | "danger"; ring: string; icon: ReactNode; label: string; advice: string }> = {
  low: {
    badge: "ok", ring: "var(--sim-low)", icon: <IconCheckCircle />, label: "Past daraja",
    advice: "Umumiy o‘xshashlik past. Baribir mos parchalarni ko‘rib chiqish tavsiya etiladi.",
  },
  mid: {
    badge: "warning", ring: "var(--sim-mid)", icon: <IconTriangleAlert />, label: "O‘rta daraja",
    advice: "Mos parchalarni ko‘rib chiqing: iqtiboslar to‘g‘ri rasmiylashtirilganini tekshiring.",
  },
  high: {
    badge: "danger", ring: "var(--sim-high)", icon: <IconTriangleAlert />, label: "Yuqori daraja",
    advice: "Hujjatda katta miqdorda ko‘chirilgan matn aniqlandi. Batafsil ko‘rib chiqish va iqtibos qoidalariga mosligini tekshirish tavsiya etiladi.",
  },
};

const RING_R = 64;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_R;
function Ring({ value, color }: { value: number; color: string }) {
  const dash = (Math.max(0, Math.min(100, value)) / 100) * RING_CIRCUMFERENCE;
  return (
    <div className="ring" role="img" aria-label={`Umumiy o‘xshashlik ${percent(value)} foiz`}>
      <svg viewBox="0 0 148 148">
        <circle cx="74" cy="74" r={RING_R} fill="none" stroke="var(--ink-100)" strokeWidth="12" />
        <circle className="arc" cx="74" cy="74" r={RING_R} fill="none" stroke={color} strokeWidth="12" strokeLinecap="round"
          strokeDasharray={`${dash.toFixed(2)} ${RING_CIRCUMFERENCE.toFixed(2)}`} />
      </svg>
      <div className="val">
        <span className="t-numl tnum">{value.toLocaleString("uz-UZ", { maximumFractionDigits: 1 })}<span style={{ fontSize: 24 }}>%</span></span>
        <span className="t-labs c-3">o‘xshashlik</span>
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 120 }}><span className="t-labs c-3">{label}</span><span className="t-numm tnum">{value}</span></div>;
}

function Summary({ report, matchedSources, totalMatches }: {
  report: Report; matchedSources: { source: Source; index: number }[]; totalMatches: number;
}) {
  const level = simBucket(report.coverage_percent);
  const meta = LEVEL[level];
  const remaining = Math.max(0, 100 - report.coverage_percent);
  const internalPct = matchedSources.filter(m => m.source.corpus).reduce((sum, m) => sum + m.source.coverage_percent, 0);
  const additionalPct = matchedSources.filter(m => !m.source.corpus).reduce((sum, m) => sum + m.source.coverage_percent, 0);
  return (
    <section className="card" style={{ padding: 28, display: "flex", gap: 36, alignItems: "center", flexWrap: "wrap" }} aria-label="Natija xulosasi">
      <Ring value={report.coverage_percent} color={meta.ring} />
      <div style={{ flex: "1 1 420px", minWidth: 0, display: "flex", flexDirection: "column", gap: 20 }}>
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <Badge variant={meta.badge} icon={meta.icon}>{meta.label}</Badge>
          <span className="t-bs c-2">{meta.advice}</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div className="split" aria-hidden="true">
            {matchedSources.map(({ source, index }) => (
              <span key={source.id} style={{ width: `${source.coverage_percent}%`, background: hlColor(index) }} title={`${source.name}: ${percent(source.coverage_percent)}`} />
            ))}
            <span style={{ flex: 1, background: "var(--firuza-300)" }} />
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
            <span className="t-bs" style={{ display: "inline-flex", gap: 8, alignItems: "center" }}>
              <span style={{ width: 10, height: 10, borderRadius: 3, background: meta.ring }} aria-hidden="true" />
              O‘xshash matn <b className="tnum">{percent(report.coverage_percent)}</b>
            </span>
            <span className="t-bs" style={{ display: "inline-flex", gap: 8, alignItems: "center" }}>
              <span style={{ width: 10, height: 10, borderRadius: 3, background: "var(--firuza-300)" }} aria-hidden="true" />
              Original matn <b className="tnum" style={{ color: "var(--firuza-700)" }}>{percent(remaining)}</b>
            </span>
          </div>
        </div>
        <div style={{ display: "flex", gap: 28, flexWrap: "wrap", paddingTop: 18, borderTop: "1px solid var(--border-subtle)" }}>
          <Stat label="Mos parchalar" value={String(totalMatches)} />
          <Stat label="Manbalar" value={String(matchedSources.length)} />
          <Stat label="Ichki korpus" value={percent(internalPct)} />
          <Stat label="Qo‘shimcha manbalar" value={percent(additionalPct)} />
        </div>
      </div>
    </section>
  );
}

function SourceRow({ source, index, active, maxPct, onSelect }: {
  source: Source; index: number; active: boolean; maxPct: number; onSelect: () => void;
}) {
  const width = maxPct > 0 ? Math.round((source.coverage_percent / maxPct) * 100) : 0;
  const title = source.corpus?.title ?? source.name;
  const subtitle = source.corpus
    ? [source.corpus.author_display, source.corpus.doc_type, source.corpus.year ? String(source.corpus.year) : null].filter(Boolean).join(" · ") || "Metama’lumot ko‘rsatilmagan"
    : source.format ? `Yuklangan fayl · ${source.format.toUpperCase()}` : "Qo‘lda yuklangan manba";
  return (
    <li>
      <button type="button" className={cx("src", active && "is-on")} aria-pressed={active} onClick={onSelect}>
        <span className="sw" style={{ background: hlColor(index) }} aria-hidden="true" />
        <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 6 }}>
          <span className="t-lab c-1 pretty" style={{ display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{title}</span>
          <span className="t-cap c-3">{subtitle}</span>
          <span style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            {source.corpus
              ? <span className="badge badge-info" style={{ height: 20 }}><IconDatabase className="ic" />Ichki korpus</span>
              : <span className="badge badge-outline" style={{ height: 20 }}><IconLayers className="ic" />Qo‘shimcha manba</span>}
            <span className="t-cap c-3">{source.matches.length} ta parcha</span>
          </span>
          <span className="progress" style={{ height: 4, marginTop: 2 }}><span style={{ width: `${width}%`, background: hlColor(index) }} /></span>
        </span>
        <span className="t-mono c-1" style={{ fontWeight: 600 }}>{percent(source.coverage_percent)}</span>
      </button>
    </li>
  );
}

function CorpusExcerpt({ source, span, colorIndex }: { source: Source; span: Span; colorIndex: number }) {
  // The corpus text itself is never sent; only this bounded excerpt is.
  const meta = source.corpus!;
  const details = [meta.author_display, meta.doc_type, meta.year ? String(meta.year) : null].filter(Boolean).join(" · ");
  return (
    <article className="card" style={{ overflow: "hidden" }}>
      <div className="card-hd" style={{ padding: "10px 16px" }}>
        <h4 className="t-h6" style={{ overflowWrap: "anywhere" }}>{meta.title}</h4>
        <Badge variant="accent" icon={<IconDatabase />}>Ichki korpus</Badge>
      </div>
      <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 10 }}>
        <p className="t-bs c-3">{details || "Metama’lumot ko‘rsatilmagan"}{meta.source_note ? ` · ${meta.source_note}` : ""}</p>
        <p className="t-bs c-3">{place(span.location)}</p>
        {source.restricted
          ? <Alert variant="warning">{source.restriction_reason || "Muallif matn ko‘rsatilishini cheklagan."}</Alert>
          : span.budget_exhausted
          ? <Alert variant="warning">{span.budget_exhausted_reason || "Bu hujjat uchun ko‘rsatish byudjeti tugadi."}</Alert>
          : <>
              <p className="t-read c-1" style={{ fontSize: 16, lineHeight: 1.7 }}>
                {span.excerpt?.before ? "…" : ""}{span.excerpt?.before ?? ""}
                <mark className={`mark ${markClass(colorIndex)}`}>{span.text}</mark>
                {span.excerpt?.after ?? ""}{span.excerpt?.after ? "…" : ""}
              </p>
              <p className="t-bs c-3">
                {span.match_truncated ? "Mos parcha ko‘rsatish uchun qisqartirildi. " : ""}
                To‘liq korpus matni ko‘rsatilmaydi; faqat mos parcha va cheklangan kontekst beriladi.
              </p>
            </>}
      </div>
    </article>
  );
}
function Excerpt({ document, span, colorIndex }: { document: Document; span: Span; colorIndex: number }) {
  const points = Array.from(document.text ?? "");
  return (
    <article className="card" style={{ overflow: "hidden" }}>
      <div className="card-hd" style={{ padding: "10px 16px" }}><h4 className="t-h6" style={{ overflowWrap: "anywhere" }}>{document.name}</h4></div>
      <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 10 }}>
        <p className="t-bs c-3">{place(span.location)}</p>
        <p className="t-read c-1" style={{ fontSize: 16, lineHeight: 1.7 }}>
          {span.start > 120 && "…"}{points.slice(Math.max(0, span.start - 120), span.start).join("")}
          <mark className={`mark ${markClass(colorIndex)}`}>{points.slice(span.start, span.end).join("")}</mark>
          {points.slice(span.end, span.end + 120).join("")}{span.end + 120 < points.length && "…"}
        </p>
        <Disclosure summary="To‘liq ajratilgan matn" summaryClassName="btn btn-link t-bs">
          <p className="t-read c-1" style={{ fontSize: 16, lineHeight: 1.7, marginTop: 10 }}>
            {points.slice(0, span.start).join("")}<mark className={`mark ${markClass(colorIndex)}`}>{points.slice(span.start, span.end).join("")}</mark>{points.slice(span.end).join("")}
          </p>
        </Disclosure>
      </div>
    </article>
  );
}

/** The checked document in full, with every matched span marked inline in its
 * source's color. Offsets come straight from the report -- nothing here
 * recomputes a match or a position. */
function DocumentReading({ text, spans, activeIndex, onPick }: { text: string; spans: FlatSpan[]; activeIndex: number; onPick: (index: number) => void }) {
  const points = useMemo(() => Array.from(text), [text]);
  const nodes = useMemo(() => {
    const out: ReactNode[] = [];
    let cursor = 0;
    spans.forEach((item, idx) => {
      if (item.span.start > cursor) out.push(<span key={`t${idx}`}>{points.slice(cursor, item.span.start).join("")}</span>);
      out.push(
        <mark key={idx} data-span-index={idx} tabIndex={0} role="button"
          className={cx("mark", markClass(item.sourceIndex), idx === activeIndex && "focus")}
          aria-label={`${idx + 1}-mos joy`} title={`Manba ${item.sourceIndex + 1}`} onClick={() => onPick(idx)}
          onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onPick(idx); } }}>
          {points.slice(item.span.start, item.span.end).join("")}<sup>{item.sourceIndex + 1}</sup>
        </mark>,
      );
      cursor = item.span.end;
    });
    if (cursor < points.length) out.push(<span key="tail">{points.slice(cursor).join("")}</span>);
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [points, spans, activeIndex]);
  return <>{nodes}</>;
}

type FlatSpan = { sourceIndex: number; matchIndex: number; span: Span };

export default function ReportView({ report }: { report: Report }) {
  const [selectedSource, setSelectedSource] = useState<number | null>(null);
  const [activeMatch, setActiveMatch] = useState<{ sourceIndex: number; matchIndex: number } | null>(null);
  const [activeSpan, setActiveSpan] = useState(-1);
  const [mobilePane, setMobilePane] = useState<"text" | "sources">("text");
  const [detailPane, setDetailPane] = useState<"document" | "source">("document");
  // The design's `.hide-sm`/`.show-sm` (tokens.css) only switch at 639px --
  // the doc+sources split stays side by side through tablet width (768 board).
  const isMobile = useMediaQuery("(max-width: 639px)");
  const docRef = useRef<HTMLDivElement>(null);

  const totalMatches = report.sources.reduce((sum, s) => sum + s.matches.length, 0);
  const matchedSources = useMemo(
    () => report.sources.map((source, index) => ({ source, index })).filter(({ source }) => source.matches.length > 0),
    [report.sources],
  );
  const maxCoverage = matchedSources.reduce((max, m) => Math.max(max, m.source.coverage_percent), 0);

  const visibleSpans = useMemo<FlatSpan[]>(() => {
    const picks: FlatSpan[] = selectedSource === null
      ? report.sources.flatMap((s, si) => s.matches.map((m, mi) => ({ sourceIndex: si, matchIndex: mi, span: m.document })))
      : report.sources[selectedSource].matches.map((m, mi) => ({ sourceIndex: selectedSource, matchIndex: mi, span: m.document }));
    picks.sort((a, b) => a.span.start - b.span.start);
    const out: FlatSpan[] = [];
    for (const item of picks) {
      const prev = out[out.length - 1];
      if (prev && item.span.start < prev.span.end) continue; // overlap across sources: keep the earliest-starting one
      out.push(item);
    }
    return out;
  }, [report.sources, selectedSource]);

  function selectSource(index: number) {
    setSelectedSource(current => (current === index ? null : index));
    setActiveSpan(-1); setActiveMatch(null);
  }

  function goTo(nextIndex: number) {
    if (!visibleSpans.length) return;
    const wrapped = ((nextIndex % visibleSpans.length) + visibleSpans.length) % visibleSpans.length;
    const item = visibleSpans[wrapped];
    setActiveSpan(wrapped);
    setActiveMatch({ sourceIndex: item.sourceIndex, matchIndex: item.matchIndex });
    docRef.current?.querySelector(`[data-span-index="${wrapped}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  }
  function closePanel() { setActiveMatch(null); }

  const activeSource = activeMatch ? report.sources[activeMatch.sourceIndex] : null;
  const activeMatchData = activeSource && activeMatch ? activeSource.matches[activeMatch.matchIndex] : null;
  const sourcePanel = activeMatchData && activeSource && activeMatch && (activeSource.corpus
    ? <CorpusExcerpt source={activeSource} span={activeMatchData.source} colorIndex={activeMatch.sourceIndex} />
    : <Excerpt document={activeSource} span={activeMatchData.source} colorIndex={activeMatch.sourceIndex} />);
  const documentPanel = activeMatchData && activeMatch && <Excerpt document={report.document} span={activeMatchData.document} colorIndex={activeMatch.sourceIndex} />;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
      <Summary report={report} matchedSources={matchedSources} totalMatches={totalMatches} />

      {isMobile && (
        <div className="seg" role="tablist" style={{ alignSelf: "stretch" }}>
          <button type="button" className={mobilePane === "text" ? "is-on" : ""} style={{ flex: 1, justifyContent: "center" }} onClick={() => setMobilePane("text")}>
            <IconFileDocx className="ic ic-16" />Matn
          </button>
          <button type="button" className={mobilePane === "sources" ? "is-on" : ""} style={{ flex: 1, justifyContent: "center" }} onClick={() => setMobilePane("sources")}>
            <IconDatabase className="ic ic-16" />Manbalar · {matchedSources.length}
          </button>
        </div>
      )}

      <div style={{ display: "flex", gap: 24, alignItems: "flex-start", flexWrap: "wrap" }}>
        {(!isMobile || mobilePane === "text") && (
          <section className="card" style={{ flex: "999 1 560px", minWidth: 0, overflow: "hidden" }} aria-label="Hujjat matni">
            <div className="card-hd" style={{ padding: "14px 20px", flexWrap: "wrap" }}>
              <h2 className="t-h6">Hujjat matni</h2>
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <span className="t-monos c-3 tnum">{visibleSpans.length ? `Moslik ${activeSpan >= 0 ? activeSpan + 1 : "—"} / ${visibleSpans.length}` : "Mos joy yo‘q"}</span>
                <IconButton label="Oldingi moslik" icon={<IconChevronUp className="ic ic-16" />} variant="secondary" className="btn-sm" disabled={!visibleSpans.length} onClick={() => goTo(activeSpan - 1)} />
                <IconButton label="Keyingi moslik" icon={<IconChevronDown className="ic ic-16" />} variant="secondary" className="btn-sm" disabled={!visibleSpans.length} onClick={() => goTo(activeSpan + 1)} />
              </div>
            </div>
            <div ref={docRef} className="doc-body" style={{ padding: "28px 40px 24px", display: "flex", flexDirection: "column", gap: 18, maxWidth: 780, maxHeight: 560, overflowY: "auto" }}>
              {selectedSource !== null && (
                <Alert variant="info" compact>
                  <span style={{ display: "flex", gap: 12, alignItems: "center", width: "100%" }}>
                    <span style={{ flex: 1 }}>Manba {selectedSource + 1} tanlangan — boshqa mosliklar yashirildi.</span>
                    <button className="btn btn-ghost btn-sm" type="button" onClick={() => selectSource(selectedSource)}>Hammasini ko‘rsatish</button>
                  </span>
                </Alert>
              )}
              <p className="t-read c-1">
                <DocumentReading text={report.document.text ?? ""} spans={visibleSpans} activeIndex={activeSpan} onPick={goTo} />
              </p>
            </div>
          </section>
        )}

        {(!isMobile || mobilePane === "sources") && (
          <aside className="card" style={{ flex: "1 1 340px", minWidth: 0, alignSelf: "flex-start", overflow: "hidden" }} aria-label="Mos kelgan manbalar">
            <div className="card-hd" style={{ padding: "16px 20px" }}><h2 className="t-h6">Mos kelgan manbalar</h2><span className="t-monos c-3">{matchedSources.length}</span></div>
            {matchedSources.length
              ? <ul style={{ display: "flex", flexDirection: "column", gap: 2, padding: 8 }}>
                  {matchedSources.map(({ source, index }) => (
                    <SourceRow key={source.id} source={source} index={index} active={selectedSource === index} maxPct={maxCoverage} onSelect={() => selectSource(index)} />
                  ))}
                </ul>
              : <div style={{ padding: 20 }}>
                  <EmptyState icon={<IconSearch />} title="Mos manba topilmadi" description="Tekshirilgan manbalarning birortasida kamida 5 tokenli mos parcha topilmadi." />
                </div>}
            {matchedSources.length > 0 && (
              <div style={{ padding: "14px 20px", borderTop: "1px solid var(--border-subtle)", background: "var(--ink-25)" }}>
                <p className="t-cap c-3 pretty">Manbani bosing — matnda unga tegishli parchalar ajratib ko‘rsatiladi. Parchani bosish ham manbani tanlaydi.</p>
              </div>
            )}
          </aside>
        )}
      </div>

      <Pop show={!!activeMatchData}>
        {activeMatchData && activeMatch && (
          <section className="card" style={{ padding: 20 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginBottom: 12 }}>
              <h3 className="t-h6">{activeSpan + 1}-moslik tafsiloti</h3>
              <IconButton label="Yopish" icon={<IconX className="ic ic-16" />} onClick={closePanel} />
            </div>
            <Crossfade id={`${activeMatch.sourceIndex}-${activeMatch.matchIndex}`}>
              <p className="t-bs c-3">
                {activeMatchData.method === "exact" ? "Original parcha belgima-belgi teng." : "Ketma-ket normalizatsiyalangan tokenlar teng; yozilish, apostrof, bo‘shliq yoki ko‘rinmas belgilar farq qilishi mumkin."}
              </p>
              {!isMobile
                ? <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 16, marginTop: 12 }}>{documentPanel}{sourcePanel}</div>
                : <div style={{ marginTop: 12 }}>
                    <Tabs active={detailPane} onChange={id => setDetailPane(id as "document" | "source")}
                      items={[{ id: "document", label: "Hujjat" }, { id: "source", label: "Manba" }]} />
                    <div style={{ marginTop: 12 }}>{detailPane === "document" ? documentPanel : sourcePanel}</div>
                  </div>}
            </Crossfade>
          </section>
        )}
      </Pop>

      <Disclosure summary="Texnik ma’lumot" summaryClassName="btn btn-link t-bs">
        <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 10 }} className="t-bs c-3">
          <p>
            Tizim so‘zlarning ustma-ust tushishini o‘lchaydi. To‘g‘ri rasmiylashtirilgan iqtibos ham hisobga kiradi.
            Boshqa so‘zlar bilan qayta yozilgan matn topilmaydi. Yakuniy qarorni mutaxassis qabul qiladi.
          </p>
          {report.corpus?.included && (
            <p>
              Ichki korpusdan {report.corpus.candidates_compared} ta nomzod solishtirildi ({report.corpus.candidate_limit} limiti).
              Limit tufayli korpusdagi barcha hujjatlar solishtirilmagan — bu to‘liq qamrov emas.
              Nomzodlar PostgreSQL full-text qidiruvi ({report.corpus.retrieval_policy}, <code>{report.corpus.fts_configuration}</code>) bilan tanlandi; bu o‘xshashlik ko‘rsatkichi emas.
              {report.corpus.normalization === "v3" && " O‘zbekcha qo‘shimchalarni hisobga oluvchi tajriba rejimi yoqilgan."}
            </p>
          )}
          <p>5 tokenli shingle, kamida 5 tokenli ketma-ket moslik. Unicode NFKC, registr, apostrof variantlari va lotin harflari orasidagi U+200B/U+00AD/U+200C/U+FEFF ketma-ketligi normallashtiriladi. Siyosat: {report.parameters.normalization_version}. Algoritm: {report.parameters.algorithm_version}.</p>
          <ul style={{ paddingLeft: 20 }}>{report.limitations.map(item => <li key={item}>{item}</li>)}</ul>
          {totalMatches > 0 && (
            <>
              <p style={{ marginTop: 8 }}>Har bir moslikning aniq joylashuvi (belgilar oralig‘i, hujjat bo‘yicha):</p>
              <div style={{ display: "flex", flexDirection: "column", gap: 4, maxHeight: 260, overflowY: "auto" }}>
                {report.sources.flatMap((source, si) => source.matches.map((m, mi) => (
                  <div key={`${si}-${mi}`} style={{ display: "flex", gap: 12, flexWrap: "wrap", padding: "4px 0", borderBottom: "1px solid var(--border-subtle)" }}>
                    <span style={{ flex: "1 1 160px" }}>{source.name}</span>
                    <span style={{ flex: "1 1 120px" }}>{place(m.document.location)}</span>
                    <span style={{ flex: "1 1 120px" }}>[{m.document.start}, {m.document.end})</span>
                    <span style={{ flex: "0 0 90px" }}>{m.method === "exact" ? "Aynan mos" : "Shingle"}</span>
                  </div>
                )))}
              </div>
            </>
          )}
        </div>
      </Disclosure>
    </div>
  );
}
