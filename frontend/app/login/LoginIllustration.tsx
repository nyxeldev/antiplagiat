import { IconPercent } from "../icons";

/** Decorative illustration for the login panel -- two compared documents
 * with highlighted matching lines and a similarity readout. Purely
 * illustrative (labelled as such below it); never a real check result.
 * Markup/values ported 1:1 from antiplagiat-design/screens/Login.html. */
function PageCard({ left, top, rotate, label, matched }: { left: string; top: number; rotate: number; label: string; matched: number[] }) {
  return (
    <div style={{ position: "absolute", [left === "left" ? "left" : "right"]: "4%", top }} aria-hidden="true">
      <div style={{
        width: 230, background: "#fff", borderRadius: 14, padding: "18px 18px 22px",
        boxShadow: "0 30px 60px -20px rgba(0,0,0,.5), 0 0 0 1px rgba(255,255,255,.08)",
        transform: `rotate(${rotate}deg)`, display: "flex", flexDirection: "column", gap: 9,
      }}>
        <span style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 6 }}>
          <span style={{ width: 22, height: 26, borderRadius: 5, background: "var(--lapis-50)", border: "1px solid var(--lapis-100)" }} />
          <span className="t-labs c-2">{label}</span>
        </span>
        {[92, 100, 64, 100, 80, 96, 58, 100, 72].map((w, i) => {
          const hl = matched.includes(i) ? (i % 3 === 2 ? "var(--hl-3-bg)" : "var(--hl-1-bg)") : "var(--ink-150)";
          const shadow = matched.includes(i) ? `inset 0 -2px 0 ${i % 3 === 2 ? "var(--hl-3)" : "var(--hl-1)"}` : undefined;
          return <span key={i} style={{ display: "block", height: 8, borderRadius: 3, width: `${w}%`, background: hl, boxShadow: shadow }} />;
        })}
      </div>
    </div>
  );
}

export default function LoginIllustration() {
  return (
    <div style={{ position: "relative", width: "100%", maxWidth: 560, height: 360, display: "flex", alignItems: "center", justifyContent: "center" }} aria-hidden="true">
      <PageCard left="left" top={30} rotate={-4} label="Sizning hujjatingiz" matched={[2, 3, 6]} />
      <PageCard left="right" top={58} rotate={3} label="Manba · korpus" matched={[1, 2, 5]} />
      <svg style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} viewBox="0 0 560 360" fill="none">
        <path d="M236 136 C 290 120, 300 150, 336 150" stroke="#E5484D" strokeWidth="1.5" strokeDasharray="4 4" />
        <path d="M220 246 C 290 250, 300 230, 340 236" stroke="#8E4EC6" strokeWidth="1.5" strokeDasharray="4 4" />
        <circle cx="236" cy="136" r="4" fill="#E5484D" />
        <circle cx="336" cy="150" r="4" fill="#E5484D" />
        <circle cx="220" cy="246" r="4" fill="#8E4EC6" />
        <circle cx="340" cy="236" r="4" fill="#8E4EC6" />
      </svg>
      <div style={{
        position: "absolute", left: "50%", bottom: 6, transform: "translateX(-50%)", display: "flex", gap: 10,
        alignItems: "center", padding: "10px 14px 10px 10px", borderRadius: 999, background: "rgba(255,255,255,.96)",
        boxShadow: "0 20px 40px -12px rgba(0,0,0,.45)",
      }}>
        <span style={{ width: 30, height: 30, borderRadius: "50%", background: "var(--amber-50)", color: "var(--amber-700)", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <IconPercent className="ic ic-16" />
        </span>
        <span className="t-lab c-1">O‘xshashlik</span>
        <span className="t-mono" style={{ fontWeight: 600, color: "var(--amber-700)" }}>18%</span>
      </div>
    </div>
  );
}
