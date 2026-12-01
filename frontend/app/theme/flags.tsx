/** Flat flag glyphs for the language switcher. Uzbekistan and Russia use
 * their real national flags (unambiguous); English uses the UK flag (the
 * long-standing software convention for a bare "en" locale); Arabic uses
 * the plain pan-Arab black/white/green tricolor rather than any one
 * country's flag, since "ar" itself names no single nation. 20x14 viewBox
 * so every flag shares one aspect ratio. */
import type { SVGProps } from "react";

type FlagProps = SVGProps<SVGSVGElement>;
const base = { viewBox: "0 0 20 14", "aria-hidden": true as const };

export const FlagUz = (p: FlagProps) => (
  <svg {...base} {...p}>
    <rect width="20" height="14" fill="#0099B5" />
    <rect y="5.6" width="20" height="0.6" fill="#CE1126" />
    <rect y="6.2" width="20" height="1.6" fill="#fff" />
    <rect y="7.8" width="20" height="0.6" fill="#CE1126" />
    <rect y="8.4" width="20" height="5.6" fill="#1EB53A" />
    <circle cx="3.3" cy="2.8" r="1.5" fill="#fff" />
    <circle cx="3.9" cy="2.5" r="1.3" fill="#0099B5" />
    {Array.from({ length: 12 }, (_, i) => {
      const angle = (i / 12) * Math.PI * 2 - Math.PI / 2;
      return <circle key={i} cx={6.6 + Math.cos(angle) * 1.8} cy={2.8 + Math.sin(angle) * 1.8} r="0.22" fill="#fff" />;
    })}
  </svg>
);

export const FlagGb = (p: FlagProps) => (
  <svg {...base} {...p}>
    <rect width="20" height="14" fill="#012169" />
    <path d="M0 0L20 14M20 0L0 14" stroke="#fff" strokeWidth="2.8" />
    <path d="M0 0L20 14M20 0L0 14" stroke="#C8102E" strokeWidth="1.6" />
    <rect x="7.8" width="4.4" height="14" fill="#fff" />
    <rect y="4.8" width="20" height="4.4" fill="#fff" />
    <rect x="8.7" width="2.6" height="14" fill="#C8102E" />
    <rect y="5.7" width="20" height="2.6" fill="#C8102E" />
  </svg>
);

export const FlagRu = (p: FlagProps) => (
  <svg {...base} {...p}>
    <rect width="20" height="4.67" fill="#fff" />
    <rect y="4.67" width="20" height="4.67" fill="#0039A6" />
    <rect y="9.34" width="20" height="4.66" fill="#D52B1E" />
  </svg>
);

export const FlagAr = (p: FlagProps) => (
  <svg {...base} {...p}>
    <rect width="20" height="4.67" fill="#1a1a1a" />
    <rect y="4.67" width="20" height="4.67" fill="#fff" />
    <rect y="9.34" width="20" height="4.66" fill="#007A3D" />
  </svg>
);

export const FLAGS = { uz: FlagUz, en: FlagGb, ru: FlagRu, ar: FlagAr } as const;
