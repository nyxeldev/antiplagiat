"use client";
import { useTranslations } from "next-intl";
import type { MouseEvent } from "react";
import { GIRIH_STAR_PATH } from "../ui/brand";
import { useTheme } from "./ThemeProvider";
import styles from "./ThemeToggle.module.css";

/**
 * The theme switch nobody asked for a slider: the girih star itself is the
 * control. A click flips light/dark and sweeps a circular day/night reveal
 * out from the point you clicked (app/[locale]/layout.tsx + globals.css
 * wire this up to the View Transitions API). "System" sits beside it as a
 * plain text option rather than a third position on the star, since cycling
 * a visual toggle through three states reads as a bug, not a feature.
 */
export function ThemeToggle({ className }: { className?: string }) {
  const t = useTranslations("theme");
  const { choice, resolved, setChoice } = useTheme();
  const isLight = resolved === "light";

  function flip(event: MouseEvent<HTMLButtonElement>) {
    setChoice(isLight ? "dark" : "light", { x: event.clientX, y: event.clientY });
  }

  return (
    <div className={`${styles.wrap} ${className ?? ""}`}>
      <button
        type="button"
        className={styles.star}
        data-resolved={resolved}
        onClick={flip}
        aria-label={isLight ? t("switchToDark") : t("switchToLight")}
        title={isLight ? t("switchToDark") : t("switchToLight")}
      >
        <svg viewBox="0 0 48 48" width="28" height="28" aria-hidden="true">
          <path d={GIRIH_STAR_PATH} className={styles.starPath} strokeWidth="3" strokeLinejoin="round" />
        </svg>
      </button>
      <button
        type="button"
        className={styles.systemLink}
        data-active={choice === "system"}
        onClick={(event) => setChoice("system", { x: event.clientX, y: event.clientY })}
      >
        {t("system")}
      </button>
    </div>
  );
}
