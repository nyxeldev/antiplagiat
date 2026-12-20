"use client";
import { AnimatePresence, motion } from "framer-motion";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { IconCheck, IconChevronDown, IconMonitor, IconMoon, IconSun } from "../icons";
import { EASE_OUT } from "../motion";
import { useTheme, type ThemeChoice } from "./ThemeProvider";
import styles from "./ThemeToggle.module.css";

const CHOICE_ICON = { light: IconSun, dark: IconMoon, system: IconMonitor } as const;
const CHOICES: ThemeChoice[] = ["light", "dark", "system"];

/**
 * A dropdown, matching LanguageSwitcher's own pill-trigger-and-menu shape
 * rather than a bespoke control, so the two navbar controls read as one
 * family instead of two unrelated widgets. Each of the three choices is
 * named outright (no separate "system" side-link, which left it unclear
 * at a glance) -- picking one still sweeps a circular day/night reveal
 * out from the click, via the View Transitions API wired up in
 * app/[locale]/layout.tsx + globals.css.
 */
export function ThemeToggle({ className, menuPlacement = "below", compact = false, fullWidth = false, menuAnchorStart = false }: { className?: string; menuPlacement?: "below" | "above"; compact?: boolean; fullWidth?: boolean; menuAnchorStart?: boolean }) {
  const t = useTranslations("theme");
  const { choice, setChoice } = useTheme();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") { setOpen(false); triggerRef.current?.focus(); }
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  function pick(next: ThemeChoice, event: MouseEvent<HTMLButtonElement>) {
    setChoice(next, { x: event.clientX, y: event.clientY });
    setOpen(false);
  }

  const TriggerIcon = CHOICE_ICON[choice];

  return (
    <div ref={rootRef} className={`${styles.root} ${className ?? ""}`} data-compact={compact} data-anchor-start={menuAnchorStart || undefined}>
      <button type="button" ref={triggerRef} className={`${styles.trigger} ${compact ? styles.triggerCompact : ""} ${fullWidth ? styles.triggerFull : ""}`}
        aria-haspopup="menu" aria-expanded={open} aria-label={`${t("label")}: ${t(choice)}`}
        onClick={() => setOpen((value) => !value)}>
        <TriggerIcon className={styles.triggerIcon} />
        {!compact && <span>{t(choice)}</span>}
        {!compact && <IconChevronDown className={styles.chevron} data-open={open || undefined} />}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div role="menu" aria-label={t("label")} className={styles.menu} data-placement={menuPlacement}
            initial={{ opacity: 0, scale: 0.96, y: menuPlacement === "above" ? 4 : -4 }} animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: menuPlacement === "above" ? 4 : -4 }} transition={{ duration: 0.15, ease: EASE_OUT }}>
            {CHOICES.map((value) => {
              const Icon = CHOICE_ICON[value];
              const active = value === choice;
              return (
                <button key={value} type="button" role="menuitemradio" aria-checked={active} className={styles.item}
                  data-active={active} onClick={(event) => pick(value, event)}>
                  <Icon className={styles.itemIcon} />
                  <span>{t(value)}</span>
                  {active && <IconCheck className={styles.itemCheck} />}
                </button>
              );
            })}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
