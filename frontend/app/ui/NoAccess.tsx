"use client";
import Link from "next/link";
import { useUser } from "../account-shell";
import { IconArrowLeft, IconLock } from "../icons";
import { ROLE_META } from "../shell/AppShell";
import { Card } from "./primitives";

/** Full-page 403 state for a role-gated route, shown in place of the page's
 * own content once its own `allowed` check fails. Mirrors `screens/NoAccess.html`. */
export function NoAccess({ page, roles }: { page: string; roles: string }) {
  const user = useUser();
  const roleLabel = user ? (ROLE_META[user.role]?.label ?? user.role) : "";
  return (
    <Card pad={false} style={{ minHeight: 560, display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden", position: "relative" }}>
      <div className="bg-girih-soft" style={{ position: "absolute", inset: 0 }} aria-hidden="true" />
      <div className="empty" style={{ position: "relative", maxWidth: 520 }}>
        <div className="empty-art" style={{ width: 88, height: 88, borderRadius: 26, background: "#fff", border: "1px solid var(--border-default)", boxShadow: "var(--sh-md)" }}>
          <IconLock className="ic" />
        </div>
        <span className="t-over c-3">403 · Ruxsat yo‘q</span>
        <h1 className="t-h1 balance">Bu sahifa sizning rolingiz uchun yopiq</h1>
        <p className="t-bl c-2 pretty">«{page}» faqat {roles} uchun. Siz <b className="c-1">{roleLabel}</b> sifatida tizimga kirgansiz.
          Agar bu xato deb hisoblasangiz, administratorga murojaat qiling.</p>
        <div style={{ display: "flex", gap: 12, marginTop: 20, flexWrap: "wrap", justifyContent: "center" }}>
          <Link className="btn btn-primary" href="/"><IconArrowLeft className="ic" />Bosh sahifaga qaytish</Link>
          <Link className="btn btn-secondary" href="/profile">Rolimni ko‘rish</Link>
        </div>
      </div>
    </Card>
  );
}
