"use client";
import { AnimatePresence, motion } from "framer-motion";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { Link } from "../../../i18n/navigation";
import { api, ApiError } from "../../../lib/client-api";
import { breakableName } from "../../../lib/breakable-name";
import { useSessionExpired } from "../../account-shell";
import { IconHistory, IconTrash } from "../../icons";
import { EASE_OUT, Rise } from "../../motion";
import { percent } from "../../report-view";
import { Alert, Badge, Card, EmptyState, IconButton, LinkButton, Pagination, SearchInput, Skeleton } from "../../ui/primitives";
import { ConfirmDialog } from "../../ui/Dialog";
import { useDebouncedValue } from "../../use-debounced-value";
import styles from "./history.module.css";
import pageStyles from "../../page.module.css";
type Item = { id: string; name: string; created_at: string; coverage_percent: number };
export default function History() {
  const t = useTranslations("history");
  const locale = useLocale();
  const expired = useSessionExpired(); const [page, setPage] = useState(1); const [version, setVersion] = useState(0);
  const [q, setQ] = useState("");
  const debouncedQ = useDebouncedValue(q, 300);
  const [prevDebouncedQ, setPrevDebouncedQ] = useState(debouncedQ);
  const [data, setData] = useState<{ items: Item[]; has_next: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null); const [deleting, setDeleting] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<Item | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const searchParam = debouncedQ.trim() ? `&q=${encodeURIComponent(debouncedQ.trim())}` : "";
    api(`/reports?page=${page}${searchParam}`, { signal: controller.signal }).then(result => { setData(result); setError(null); }).catch(e => {
      if (controller.signal.aborted) return; if (e instanceof ApiError && e.status === 401) expired(); else setError(e instanceof Error ? e.message : t("errorLoad"));
    }); return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, debouncedQ, version, expired]);
  // Resetting to page 1 when the (debounced) search term changes can't be done
  // in the keystroke handler, since the debounce means "the value changed" and
  // "we're about to refetch" happen at different times -- so it's done here,
  // inline during render when a change is detected, per React's own guidance
  // on adjusting state in response to a prop/value change (not inside an
  // effect, which would cause an extra cascading render).
  if (debouncedQ !== prevDebouncedQ) { setPrevDebouncedQ(debouncedQ); setData(null); setPage(1); }
  async function remove(item: Item) {
    setDeleting(item.id); setError(null);
    try { await api(`/reports/${item.id}`, { method: "DELETE" }); setConfirming(null); setData(null); if (data?.items.length === 1 && page > 1) setPage(page - 1); else setVersion(version + 1); }
    catch (e) { if (e instanceof ApiError && e.status === 401) expired(); else setError(e instanceof Error ? e.message : t("errorDelete")); } finally { setDeleting(null); }
  }
  return <Rise><Card>
    <h2>{t("heading")}</h2>
    <p className={pageStyles.muted}>{t("subtitle")}</p>
    <div className={pageStyles.filters} style={{ marginTop: "var(--sp-5)" }}>
      <SearchInput className={pageStyles.search} placeholder={t("searchPlaceholder")} aria-label={t("searchLabel")}
        value={q} onChange={e => setQ(e.target.value)} />
    </div>
    <div>
      {error && <Alert variant="error">{error} <LinkButton onClick={() => { setData(null); setVersion(version + 1); }}>{t("retry")}</LinkButton></Alert>}
      {!data && !error && <div className={styles.table} role="status" aria-label={t("loadingLabel")}>
        {[0, 1, 2].map(i => <Skeleton key={i} height="4.25rem" style={{ borderRadius: "var(--r-md)" }} />)}
      </div>}
      {data && <>
        {!data.items.length
          ? <EmptyState icon={<IconHistory />} title={q.trim() ? t("emptyTitleSearch") : t("emptyTitle")}
              description={q.trim() ? t("emptyDescriptionSearch") : t("emptyDescription")} />
          : <div className={styles.table}>
              <div className={styles.headerRow}><span>{t("headerDoc")}</span><span>{t("headerDate")}</span><span>{t("headerResult")}</span><span /></div>
              <AnimatePresence initial={false}>
                {data.items.map((item, index) => <motion.div key={item.id} layout className={styles.row}
                  initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: -24 }}
                  transition={{ duration: 0.3, delay: index * 0.04, ease: EASE_OUT }}>
                  <Link href={`/reports/${item.id}`} className={styles.name}>{breakableName(item.name)}</Link>
                  <span className={styles.date}>{new Date(item.created_at).toLocaleString(locale)}</span>
                  <Badge variant="accent">{percent(item.coverage_percent, locale)}</Badge>
                  <IconButton label={t("deleteLabel", { name: item.name })} icon={<IconTrash />} disabled={!!deleting} onClick={() => setConfirming(item)} />
                </motion.div>)}
              </AnimatePresence>
            </div>}
        {data.items.length > 0 && <Pagination page={page} hasNext={data.has_next} disabled={!!deleting} onChange={next => { setData(null); setPage(next); }} />}
      </>}
    </div>
    <ConfirmDialog open={!!confirming} onClose={() => setConfirming(null)} onConfirm={() => confirming && remove(confirming)}
      title={t("confirmDeleteTitle")} confirmLabel={t("confirmDeleteLabel")} busy={!!deleting}
      description={confirming && t("confirmDeleteDescription", { name: confirming.name })} />
  </Card></Rise>;
}
