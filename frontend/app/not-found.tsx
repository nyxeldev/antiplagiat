import Link from "next/link";

/**
 * Root-level fallback, outside the [locale] segment: only reachable for a
 * path middleware.ts's matcher excludes (api/_next/files with an extension),
 * so it can't assume a locale was resolved -- self-contained, inline styles,
 * no next-intl (next/link itself has no such dependency).
 * app/[locale]/not-found.tsx handles every normal 404.
 */
export default function RootNotFound() {
  return (
    <html lang="uz">
      <body style={{
        margin: 0, minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center",
        fontFamily: "system-ui, sans-serif", background: "#F7F5F1", color: "#1A1A1A", textAlign: "center", padding: "2rem",
      }}>
        <div>
          <h1 style={{ fontSize: "1.5rem", marginBottom: "0.5rem" }}>Sahifa topilmadi / Page not found</h1>
          <p style={{ marginBottom: "1.5rem" }}>
            <Link href="/uz" style={{ color: "#1F6F5C" }}>Bosh sahifaga qaytish / Back to home</Link>
          </p>
        </div>
      </body>
    </html>
  );
}
