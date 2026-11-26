const UZ_MONTHS = ["yanvar", "fevral", "mart", "aprel", "may", "iyun", "iyul", "avgust", "sentabr", "oktabr", "noyabr", "dekabr"];

/** "Bugun, 01:42" / "Kecha, 18:20" / "22 noyabr" -- matches the design's
 * relative-date convention (antiplagiat-design/screens/*.html recent-checks
 * lists). Falls back to the bare day/month for anything older than yesterday. */
export function relativeDay(iso: string): string {
  const date = new Date(iso);
  const now = new Date();
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000);
  const time = date.toLocaleTimeString("uz-UZ", { hour: "2-digit", minute: "2-digit", hour12: false });
  if (diffDays === 0) return `Bugun, ${time}`;
  if (diffDays === 1) return `Kecha, ${time}`;
  return `${date.getDate()} ${UZ_MONTHS[date.getMonth()]}`;
}

/** Similarity-level bucket for the `.sim`/`.sim-low|-mid|-high` indicator.
 * No such bucket exists in the backend (it only returns a raw float) -- these
 * thresholds are a pure frontend constant, per the design's own open question
 * 2 (DESIGN_SPEC.md: 0-15% low, 15-40% mid, 40%+ high) and docs/GAP.md §1. */
export function simBucket(percent: number): "low" | "mid" | "high" {
  if (percent < 15) return "low";
  if (percent < 40) return "mid";
  return "high";
}

/** "25.11.2026" + "01:42" -- the absolute two-line date/time format used by
 * the history table (as opposed to relativeDay()'s "Bugun/Kecha" form). */
export function absoluteDateTime(iso: string): { date: string; time: string } {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    // Built by hand (not toLocaleDateString) -- uz-UZ's ICU date order isn't
    // guaranteed DD.MM.YYYY across environments, and the design's table is.
    date: `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`,
    time: d.toLocaleTimeString("uz-UZ", { hour: "2-digit", minute: "2-digit", hour12: false }),
  };
}

export function fileSizeLabel(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return `${mb.toLocaleString("uz-UZ", { maximumFractionDigits: 1, minimumFractionDigits: 1 })} MB`;
}

export const percent = (value: number) => `${value.toLocaleString("uz-UZ", { maximumFractionDigits: 2 })}%`;

/** The design's `.sim-fill` width isn't drawn 1:1 with the percentage (a 9%
 * match would be an invisible sliver on a 48px track) -- screens/*.html's
 * sample rows all scale the fill by roughly 1.6x, clamped at 100%. */
export function simFillPercent(percent: number): number {
  return Math.min(100, percent * 1.6);
}
