"use client";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, ApiError } from "../../lib/client-api";
import { useSessionExpired } from "../account-shell";
import { absoluteDateTime, percent, simBucket, simFillPercent } from "../format";
import { IconAlertCircle, IconFilePlus, IconInbox, IconPlus, IconSearch, IconTrash } from "../icons";
import { Button, EmptyState, IconButton, Pagination, Skeleton } from "../ui/primitives";
import { ConfirmDialog } from "../ui/Dialog";

type Item = { id: string; name: string; format: string | null; created_at: string; coverage_percent: number };

function DocCell({ item }: { item: Item }) {
  return (
    <span className="doc">
      <span className={`file-ic${item.format === "pdf" ? " pdf" : ""}`} style={{ width: 34, height: 40, fontSize: 8, paddingBottom: 5 }}>
        {(item.format ?? "").toUpperCase()}
      </span>
      <span style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
        <Link href={`/reports/${item.id}`} className="doc-name">{item.name}</Link>
      </span>
    </span>
  );
}

function SimCell({ item }: { item: Item }) {
  return (
    <span className={`sim sim-${simBucket(item.coverage_percent)}`}>
      <span className="sim-track"><span className="sim-fill" style={{ width: `${simFillPercent(item.coverage_percent)}%` }} /></span>
      {percent(item.coverage_percent)}
    </span>
  );
}

function RowActions({ item, deleting, onDelete }: { item: Item; deleting: boolean; onDelete: () => void }) {
  return (
    <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
      <Link className="btn btn-secondary btn-sm" href={`/reports/${item.id}`}>Hisobot</Link>
      <IconButton label={`“${item.name}” hisobotini o‘chirish`} icon={<IconTrash className="ic ic-16" />} disabled={deleting} onClick={onDelete} />
    </div>
  );
}

function SkeletonTable() {
  return (
    <div className="card" style={{ overflow: "hidden" }} aria-busy="true" aria-label="Tarix yuklanmoqda">
      <div className="tbl-wrap">
        <table className="tbl">
          <thead><tr><th>Hujjat</th><th style={{ width: 150 }}>Sana</th><th style={{ width: 170 }}>O‘xshashlik</th><th style={{ width: 150 }}>Holat</th><th style={{ width: 150 }} /></tr></thead>
          <tbody>
            {[0, 1, 2, 3].map(i => (
              <tr key={i}>
                <td><span className="doc"><Skeleton width={34} height={40} style={{ borderRadius: 8 }} />
                  <span style={{ display: "flex", flexDirection: "column", gap: 8, flex: 1 }}><Skeleton height={12} width="70%" /><Skeleton height={10} width="22%" /></span></span></td>
                <td><Skeleton height={12} width={84} /></td>
                <td><Skeleton height={8} width={110} /></td>
                <td><Skeleton height={20} width={76} style={{ borderRadius: 999 }} /></td>
                <td><Skeleton height={32} width={92} style={{ marginLeft: "auto", borderRadius: 8 }} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function History() {
  const expired = useSessionExpired();
  const [page, setPage] = useState(1); const [version, setVersion] = useState(0);
  const [data, setData] = useState<{ items: Item[]; has_next: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<Item | null>(null);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<{ key: "date" | "sim"; dir: "asc" | "desc" }>({ key: "date", dir: "desc" });
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    api(`/reports?page=${page}`, { signal: controller.signal }).then(result => { setData(result); setError(null); }).catch(e => {
      if (controller.signal.aborted) return;
      if (e instanceof ApiError && e.status === 401) expired(); else setError(e instanceof Error ? e.message : "Tarix olinmadi.");
    });
    return () => controller.abort();
  }, [page, version, expired]);

  // "/" quick-focuses search, matching the design's `.kbd` hint -- only
  // fires when no other input/textarea/select already has focus.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      event.preventDefault(); searchRef.current?.focus();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Search and sort both only ever see the current page's (<=20) items --
  // history() has no backend search/sort/total-count param (docs/decisions.md §27).
  const visible = useMemo(() => {
    if (!data) return null;
    const q = query.trim().toLocaleLowerCase("uz-UZ");
    const items = q ? data.items.filter(item => item.name.toLocaleLowerCase("uz-UZ").includes(q)) : data.items;
    return [...items].sort((a, b) => {
      const diff = sort.key === "date" ? Date.parse(a.created_at) - Date.parse(b.created_at) : a.coverage_percent - b.coverage_percent;
      return sort.dir === "asc" ? diff : -diff;
    });
  }, [data, query, sort]);

  function toggleSort(key: "date" | "sim") {
    setSort(current => current.key === key ? { key, dir: current.dir === "asc" ? "desc" : "asc" } : { key, dir: "desc" });
  }

  async function remove(item: Item) {
    setDeleting(item.id); setError(null);
    try {
      await api(`/reports/${item.id}`, { method: "DELETE" }); setConfirming(null); setData(null);
      if (data?.items.length === 1 && page > 1) setPage(page - 1); else setVersion(version + 1);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) expired(); else setError(e instanceof Error ? e.message : "O‘chirish bajarilmadi.");
    } finally { setDeleting(null); }
  }

  return (
    <>
      <div className="page-hd">
        <div className="ttl">
          <h1 className="t-h1">Tekshiruvlar tarixi</h1>
          <p className="t-bl c-2 pretty">Barcha tekshiruvlaringiz va ularning holati. Tayyor natijalarning hisobotini istalgan vaqtda qayta ochishingiz mumkin.</p>
        </div>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
          <Link className="btn btn-primary" href="/"><IconPlus className="ic" />Yangi tekshiruv</Link>
        </div>
      </div>

      {data && data.items.length > 0 && (
        <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", justifyContent: "flex-end", marginBottom: 16 }}>
          <label className="input full-sm" style={{ flex: "0 1 420px", minWidth: 0 }}>
            <IconSearch className="ic" />
            <input ref={searchRef} type="search" placeholder="Hujjat nomi bo‘yicha qidirish" aria-label="Qidirish"
              value={query} onChange={e => setQuery(e.target.value)} />
            <span className="kbd hide-md">/</span>
          </label>
        </div>
      )}

      {error && (
        <EmptyState icon={<IconAlertCircle className="ic" />} tone="danger" title="Tarixni yuklab bo‘lmadi"
          description="Server bilan aloqa uzildi. Internet aloqasini tekshirib, qayta urinib ko‘ring."
          action={<Button variant="secondary" onClick={() => { setData(null); setError(null); setVersion(v => v + 1); }}>Qayta urinish</Button>} />
      )}

      {!data && !error && <SkeletonTable />}

      {data && !error && data.items.length === 0 && (
        <EmptyState icon={<IconInbox className="ic" />} title="Hali tekshiruvlar yo‘q"
          description="Birinchi hujjatingizni yuklang — natijalar shu yerda tartib bilan saqlanadi va istalgan vaqtda hisobotni qayta ochishingiz mumkin."
          action={<Link className="btn btn-primary" href="/"><IconFilePlus className="ic" />Yangi tekshiruv</Link>} />
      )}

      {data && !error && data.items.length > 0 && visible && visible.length === 0 && (
        <EmptyState icon={<IconSearch className="ic" />} title="Hech narsa topilmadi"
          description={`“${query}” so‘roviga mos hujjat topilmadi.`}
          action={<Button variant="secondary" onClick={() => setQuery("")}>Qidiruvni tozalash</Button>} />
      )}

      {data && !error && visible && visible.length > 0 && (
        <>
          <div className="card hide-sm" style={{ overflow: "hidden" }}>
            <div className="tbl-wrap">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Hujjat</th>
                    <th style={{ width: 150 }}><button className={`sort${sort.key === "date" ? " is-on" : ""}`} type="button" onClick={() => toggleSort("date")}>Sana</button></th>
                    <th style={{ width: 170 }}><button className={`sort${sort.key === "sim" ? " is-on" : ""}`} type="button" onClick={() => toggleSort("sim")}>O‘xshashlik</button></th>
                    <th style={{ width: 150 }}>Holat</th>
                    <th style={{ width: 150 }}><span className="sr-only">Amallar</span></th>
                  </tr>
                </thead>
                <tbody>
                  <AnimatePresence initial={false}>
                    {visible.map(item => {
                      const when = absoluteDateTime(item.created_at);
                      return (
                        <motion.tr key={item.id} layout exit={{ opacity: 0, x: -24 }} transition={{ duration: 0.2 }}>
                          <td style={{ maxWidth: 520 }}><DocCell item={item} /></td>
                          <td><span className="t-mono c-1">{when.date}</span><span className="t-monos c-3" style={{ display: "block" }}>{when.time}</span></td>
                          <td><SimCell item={item} /></td>
                          <td><span className="badge badge-ok"><span className="dot" />Tayyor</span></td>
                          <td style={{ textAlign: "right" }}><RowActions item={item} deleting={!!deleting} onDelete={() => setConfirming(item)} /></td>
                        </motion.tr>
                      );
                    })}
                  </AnimatePresence>
                </tbody>
              </table>
            </div>
            <div style={{ display: "flex", justifyContent: "center", padding: "12px 16px", borderTop: "1px solid var(--border-subtle)" }}>
              <Pagination page={page} hasNext={data.has_next} disabled={!!deleting} onChange={next => { setData(null); setPage(next); }} />
            </div>
          </div>

          <ul className="show-sm" style={{ flexDirection: "column", gap: 12 }}>
            {visible.map(item => {
              const when = absoluteDateTime(item.created_at);
              return (
                <li key={item.id} className="card" style={{ display: "flex", flexDirection: "column", gap: 12, padding: 16 }}>
                  <span style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
                    <span className={`file-ic${item.format === "pdf" ? " pdf" : ""}`} style={{ width: 34, height: 40, fontSize: 8, paddingBottom: 5 }}>
                      {(item.format ?? "").toUpperCase()}
                    </span>
                    <span className="t-lab c-1 pretty" style={{ flex: 1 }}>{item.name}</span>
                  </span>
                  <span style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                    <span className="t-monos c-3">{when.date} · {when.time}</span>
                    <SimCell item={item} />
                    <span className="badge badge-ok"><span className="dot" />Tayyor</span>
                  </span>
                  <RowActions item={item} deleting={!!deleting} onDelete={() => setConfirming(item)} />
                </li>
              );
            })}
          </ul>
          <div className="show-sm" style={{ justifyContent: "center" }}>
            <Pagination page={page} hasNext={data.has_next} disabled={!!deleting} onChange={next => { setData(null); setPage(next); }} />
          </div>
        </>
      )}

      <ConfirmDialog open={!!confirming} onClose={() => setConfirming(null)} onConfirm={() => confirming && remove(confirming)}
        title="Hisobotni o‘chirish" confirmLabel="O‘chirish" busy={!!deleting}
        description={confirming && <>“{confirming.name}” hisoboti va undagi matnlar butunlay o‘chiriladi. Bu amalni qaytarib bo‘lmaydi.</>} />
    </>
  );
}
