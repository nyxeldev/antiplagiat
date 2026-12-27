"use client";

/**
 * Last-resort fallback: only renders if an error escapes app/[locale]/layout.tsx
 * itself (e.g. a bug in ThemeProvider/AccountShell), so it can't assume
 * next-intl's provider, tokens.css, or any other app machinery is intact --
 * it supplies its own <html>/<body> and uses inline styles only.
 */
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="uz">
      <body style={{
        margin: 0, minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center",
        fontFamily: "system-ui, sans-serif", background: "#F7F5F1", color: "#1A1A1A", textAlign: "center", padding: "2rem",
      }}>
        <div>
          <h1 style={{ fontSize: "1.5rem", marginBottom: "0.5rem" }}>Nimadir noto‘g‘ri ketdi / Something went wrong</h1>
          <p style={{ color: "#5A5A5A", marginBottom: "1.5rem" }}>
            Sahifani qayta yuklang. Davom etsa, administratorga murojaat qiling.<br />
            Please reload the page. If this keeps happening, contact an administrator.
          </p>
          <button onClick={reset} style={{
            padding: "0.6rem 1.4rem", borderRadius: "0.5rem", border: "none",
            background: "#1F6F5C", color: "#fff", fontSize: "1rem", cursor: "pointer",
          }}>
            Qayta urinish / Try again
          </button>
        </div>
      </body>
    </html>
  );
}
