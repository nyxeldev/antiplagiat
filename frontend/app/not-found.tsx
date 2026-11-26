"use client";
import Link from "next/link";
import { Rise } from "./motion";
import { Card } from "./ui/primitives";

/** Global 404 — matches `screens/NotFound.html`. Rendered inside the usual
 * app shell (sidebar/topbar) since the root layout still applies. */
export default function NotFound() {
  return (
    <Rise><Card pad={false} style={{ minHeight: 560, display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden", position: "relative" }}>
      <div className="empty" style={{ position: "relative", maxWidth: 520 }}>
        <span className="t-numxl" style={{ color: "var(--lapis-100)", fontSize: 120, lineHeight: "110px" }} aria-hidden="true">404</span>
        <h1 className="t-h1 balance">Sahifa topilmadi</h1>
        <p className="t-bl c-2 pretty">Havola eskirgan yoki noto‘g‘ri kiritilgan bo‘lishi mumkin. Hisobot o‘chirilgan bo‘lsa, u tarixda ham ko‘rinmaydi.</p>
        <div style={{ display: "flex", gap: 12, marginTop: 20, flexWrap: "wrap", justifyContent: "center" }}>
          <Link className="btn btn-primary" href="/">Bosh sahifaga qaytish</Link>
          <Link className="btn btn-secondary" href="/history">Tekshiruvlar tarixi</Link>
        </div>
      </div>
    </Card></Rise>
  );
}
