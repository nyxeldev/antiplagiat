"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api, ApiError } from "../lib/client-api";
import { useSessionExpired } from "./account-shell";
import { absoluteDateTime } from "./format";
import { IconAlertCircle, IconCalendar, IconFile, IconPlus, IconSearch } from "./icons";
import { Button, EmptyState, Skeleton } from "./ui/primitives";
import ReportView, { type Report } from "./report-view";

export default function SavedReport({ id }: { id: string }) {
  const expired = useSessionExpired();
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    api(`/reports/${id}`, { signal: controller.signal }).then(result => { setReport(result); setError(null); setNotFound(false); }).catch(e => {
      if (controller.signal.aborted) return;
      if (e instanceof ApiError && e.status === 401) { expired(); return; }
      if (e instanceof ApiError && e.status === 404) { setNotFound(true); return; }
      setReport(null); setError(e instanceof Error ? e.message : "Hisobot olinmadi.");
    });
    return () => controller.abort();
  }, [id, version, expired]);

  if (notFound) {
    return (
      <EmptyState icon={<IconSearch className="ic" />} title="Hisobot topilmadi"
        description="Bu hisobot mavjud emas, o‘chirilgan yoki sizga tegishli emas."
        action={<Link className="btn btn-primary" href="/history"><IconSearch className="ic" />Tarixga qaytish</Link>} />
    );
  }

  if (error) {
    return (
      <EmptyState icon={<IconAlertCircle className="ic" />} tone="danger" title="Hisobotni yuklab bo‘lmadi"
        description="Server bilan aloqa uzildi. Internet aloqasini tekshirib, qayta urinib ko‘ring."
        action={<Button variant="secondary" onClick={() => { setError(null); setVersion(v => v + 1); }}>Qayta urinish</Button>} />
    );
  }

  if (!report) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
        <div className="card" style={{ padding: 28, display: "flex", gap: 36, alignItems: "center" }} aria-busy="true" aria-label="Hisobot yuklanmoqda">
          <Skeleton width={148} height={148} style={{ borderRadius: "50%" }} />
          <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 16 }}>
            <Skeleton height={16} width="40%" />
            <Skeleton height={10} width="90%" />
            <Skeleton height={10} width="70%" />
          </div>
        </div>
        <Skeleton height={320} />
      </div>
    );
  }

  const when = absoluteDateTime(report.created_at);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
      <div className="page-hd" style={{ alignItems: "flex-start" }}>
        <div className="ttl" style={{ maxWidth: 880 }}>
          <span className="t-over c-brand">Tekshiruv hisoboti</span>
          <h1 className="t-h1 balance">{report.document.name}</h1>
          <div style={{ display: "flex", gap: 16, flexWrap: "wrap", alignItems: "center" }} className="t-bs c-3">
            <span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}><IconCalendar className="ic ic-16" />{when.date} · {when.time}</span>
            <span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}><IconFile className="ic ic-16" />{report.document.name}</span>
            <span className="t-monos">ID {report.report_id.slice(0, 8).toUpperCase()}</span>
          </div>
        </div>
        <Link className="btn btn-secondary" href="/"><IconPlus className="ic" />Yangi tekshiruv</Link>
      </div>

      <ReportView key={report.report_id} report={report} />
    </div>
  );
}
