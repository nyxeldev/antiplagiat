"use client";
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useState, type ReactNode } from "react";

export type ThemeChoice = "light" | "dark" | "system";
type Resolved = "light" | "dark";
const STORAGE_KEY = "antiplagiat-theme";

function systemPrefersLight(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: light)").matches;
}

function resolve(choice: ThemeChoice): Resolved {
  return choice === "system" ? (systemPrefersLight() ? "light" : "dark") : choice;
}

function applyToDocument(choice: ThemeChoice, resolved: Resolved) {
  document.documentElement.dataset.theme = resolved;
  document.documentElement.dataset.themeChoice = choice;
}

function readStoredChoice(): ThemeChoice {
  try {
    return (window.localStorage.getItem(STORAGE_KEY) as ThemeChoice | null) ?? "dark";
  } catch {
    return "dark";
  }
}

type ThemeContextValue = {
  choice: ThemeChoice;
  resolved: Resolved;
  /** origin: viewport coordinates the sweep animation should expand from. */
  setChoice: (choice: ThemeChoice, origin?: { x: number; y: number }) => void;
};
const ThemeContext = createContext<ThemeContextValue | null>(null);

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme() must be used within <ThemeProvider>");
  return ctx;
}

/**
 * Initial choice is read synchronously from the DOM when the blocking
 * inline script (see app/[locale]/layout.tsx) has already set it, which
 * covers a true document load with no flash and no hydration mismatch.
 * But switching locale re-renders this provider's whole subtree -- the
 * [locale] segment holds <html> itself, so a locale change remounts
 * everything from <html> down, and that's a client-side DOM update the
 * inline script (a plain <script> tag React renders, not raw parsed HTML)
 * never re-runs for. So the DOM dataset falls back to localStorage here,
 * and the effect below re-applies it on every mount regardless.
 */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const [choice, setChoiceState] = useState<ThemeChoice>(() => {
    if (typeof document === "undefined") return "dark";
    return (document.documentElement.dataset.themeChoice as ThemeChoice | undefined) ?? readStoredChoice();
  });
  const [resolved, setResolved] = useState<Resolved>(() => {
    if (typeof document === "undefined") return "dark";
    const domResolved = document.documentElement.dataset.theme as Resolved | undefined;
    return domResolved ?? resolve(readStoredChoice());
  });

  useLayoutEffect(() => {
    applyToDocument(choice, resolved);
    // Runs once per mount (including the remount a locale switch causes),
    // deliberately not per choice/resolved change -- setChoice() already
    // applies those itself, synchronously, for the view-transition sweep.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (choice !== "system") return;
    const mq = window.matchMedia("(prefers-color-scheme: light)");
    const onChange = () => {
      const next = resolve("system");
      setResolved(next);
      applyToDocument("system", next);
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [choice]);

  const setChoice = useCallback((next: ThemeChoice, origin?: { x: number; y: number }) => {
    const commit = () => {
      const nextResolved = resolve(next);
      setChoiceState(next);
      setResolved(nextResolved);
      try {
        window.localStorage.setItem(STORAGE_KEY, next);
      } catch {
        /* private browsing / storage disabled -- theme just won't persist */
      }
      applyToDocument(next, nextResolved);
    };

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (origin && !reducedMotion && typeof document.startViewTransition === "function") {
      document.documentElement.style.setProperty("--sweep-x", `${origin.x}px`);
      document.documentElement.style.setProperty("--sweep-y", `${origin.y}px`);
      document.startViewTransition(commit);
    } else {
      commit();
    }
  }, []);

  return <ThemeContext.Provider value={{ choice, resolved, setChoice }}>{children}</ThemeContext.Provider>;
}

/** Inline, blocking script: sets data-theme before first paint. */
export const THEME_INIT_SCRIPT = `(function(){try{var k="${STORAGE_KEY}";var c=localStorage.getItem(k)||"dark";var r=c==="system"?(matchMedia("(prefers-color-scheme: light)").matches?"light":"dark"):c;var d=document.documentElement;d.dataset.theme=r;d.dataset.themeChoice=c;}catch(e){}})();`;
