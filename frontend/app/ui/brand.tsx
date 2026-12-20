"use client";
/* ============================================================================
   Brand elements — the Penpot-designed mark (eight-point girih star wrapped
   around a document + check-mark glyph), ported to this app's own semantic
   tokens. Geometry is unchanged from the original Penpot export; only the
   color sourcing changed (no more hardcoded "lapis blue" — every fill/stroke
   reads a theme-aware token, so the mark looks correct in both themes).
   ========================================================================== */

import type { CSSProperties } from "react";

/** Eight-point star outline -- shared by LogoMark and the theme toggle. */
export const GIRIH_STAR_PATH =
  "M24 1.8 29.1 6.4 36 5.2 38.1 11.9 44.6 14.3 43 21.1 47 26.8 42.3 31.9 " +
  "43.4 38.7 36.9 41 34.4 47.5 27.7 46.1 22.2 50.2 17 45.6 10.4 46.4 8.5 " +
  "39.8 2.3 37.1 4.1 30.4 0.4 24.6 5.3 19.8 4.6 12.9 11.2 11.1 14.1 4.8 " +
  "20.6 6.7 Z";

export type LogoTheme = "brand" | "mono";

export function LogoMark({
  size = 32,
  theme = "brand",
  className,
  style,
}: { size?: 24 | 32 | 48 | number; theme?: LogoTheme; className?: string; style?: CSSProperties }) {
  const star = theme === "brand" ? "var(--accent)" : "currentColor";
  const inner = theme === "brand" ? "var(--accent-contrast)" : "var(--surface-1)";

  return (
    <svg
      className={className}
      style={style}
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      role="img"
      aria-label="Antiplagiat"
      xmlns="http://www.w3.org/2000/svg"
    >
      <path d={GIRIH_STAR_PATH} fill={star} stroke={star} strokeWidth="3" strokeLinejoin="round" />
      {/* hujjat satrlari */}
      <path d="M16.5 17.5 H31.5 M16.5 23.5 H25.5" stroke={inner} strokeWidth="3.2" strokeLinecap="round" />
      {/* tasdiq belgisi */}
      <path d="M18 30.5 L22.2 34.5 L31 25.5" stroke={inner} strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/* ---------------------------------------------------------------------------
   LogoLockup — mark + wordmark (+ optional small "org" line above it, used to
   carry the institution name wherever the product name appears).
   ------------------------------------------------------------------------- */

export function LogoLockup({
  org,
  size = 32,
  className,
}: { org?: string; size?: 24 | 32 | 48; className?: string }) {
  return (
    <div className={className} style={{ display: "flex", alignItems: "center", gap: "var(--sp-3)", minWidth: 0 }}>
      <LogoMark size={size} theme="brand" style={{ flex: "none" }} />
      <div style={{ minWidth: 0, display: "grid", gap: org ? "1px" : 0 }}>
        {org && (
          <span
            title={org}
            style={{
              font: `600 var(--fs-xs)/1.3 var(--font-body)`,
              letterSpacing: "0.04em",
              textTransform: "uppercase",
              color: "var(--text-3)",
              display: "-webkit-box",
              WebkitLineClamp: 2,
              WebkitBoxOrient: "vertical",
              overflow: "hidden",
            }}
          >
            {org}
          </span>
        )}
        <span
          style={{
            font: `600 ${size >= 48 ? "var(--fs-xl)" : size >= 32 ? "var(--fs-lg)" : "var(--fs-md)"}/1.1 var(--font-display)`,
            color: "var(--text-1)",
            letterSpacing: "-0.01em",
            whiteSpace: "nowrap",
          }}
        >
          Antiplagiat
        </span>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------------------
   Girih — national ornament pattern, decoration only. Rules (from the
   original Penpot "Girih naqshi" board, unchanged):
     • stroke only, never filled
     • opacity 0.10-0.22
     • never breaks text contrast
     • never the primary element on a screen
   Used as a background accent: hero, empty states, login/home panel.
   ------------------------------------------------------------------------- */

export function Girih({
  scale = 130,
  opacity = 0.14,
  color = "currentColor",
  className,
  style,
}: { scale?: number; opacity?: number; color?: string; className?: string; style?: CSSProperties }) {
  const s = scale;
  const w = s * 2;
  const h = s * 0.866 * 2;
  const poly = (cx: number, cy: number, r: number, n: number, rot = 0, inner?: number) => {
    const pts: string[] = [];
    const count = inner ? n * 2 : n;
    for (let i = 0; i < count; i++) {
      const a = (Math.PI * 2 * i) / count + rot;
      const rr = inner && i % 2 ? inner : r;
      pts.push(`${(cx + rr * Math.cos(a)).toFixed(1)},${(cy + rr * Math.sin(a)).toFixed(1)}`);
    }
    return pts.join(" ");
  };
  const R = s * 0.3;
  const cells: Array<[number, number]> = [];
  for (let r = -1; r <= 2; r++) for (let c = -1; c <= 2; c++) cells.push([c * s + (Math.abs(r % 2) ? s / 2 : 0), r * s * 0.866]);

  return (
    <svg
      className={className}
      style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none", ...style }}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <pattern id="girih-tile" width={w} height={h} patternUnits="userSpaceOnUse">
          <g stroke={color} strokeWidth="1" fill="none" opacity={opacity}>
            {cells.map(([cx, cy], i) => (
              <g key={i}>
                <polygon points={poly(cx, cy, R, 8, -Math.PI / 2, R * 0.44)} />
                <polygon points={poly(cx, cy, R * 0.44, 8, Math.PI / 8)} />
                <polygon points={poly(cx, cy, s * 0.5, 6)} />
              </g>
            ))}
          </g>
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill="url(#girih-tile)" />
    </svg>
  );
}
