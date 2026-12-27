import { notFound } from "next/navigation";

/**
 * Catches any path under a valid locale that matches no real page (e.g.
 * /uz/typo). Without this catch-all, Next's router can't tell the path
 * belongs under app/[locale] at all and falls back to the root
 * app/not-found.tsx instead of this segment's own branded one. Calling
 * notFound() here is what makes app/[locale]/not-found.tsx render.
 */
export default function CatchAll(): never {
  notFound();
}
