"use client";
import { AnimatePresence, motion } from "framer-motion";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { IconChevronDown } from "../icons";
import { EASE_OUT } from "../motion";
import { Link, usePathname } from "../../i18n/navigation";
import { locales, localeLabels, type Locale } from "../../i18n/routing";
import { FLAGS } from "./flags";
import styles from "./LanguageSwitcher.module.css";

/** A compact dropdown instead of a row of pills, so it doesn't crowd the
 * topbar/profile layout; each option shows a flag glyph next to its name.
 * role="menu" (not "listbox"), since choosing an option navigates to a new
 * URL rather than setting a value on this widget. */
export function LanguageSwitcher({ className, menuPlacement = "below", compact = false, fullWidth = false, menuAnchorStart = false }: { className?: string; menuPlacement?: "below" | "above"; compact?: boolean; fullWidth?: boolean; menuAnchorStart?: boolean }) {
  const active = useLocale() as Locale;
  const pathname = usePathname();
  const t = useTranslations("language");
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

  const ActiveFlag = FLAGS[active];

  return (
    <div ref={rootRef} className={`${styles.root} ${className ?? ""}`} data-compact={compact} data-anchor-start={menuAnchorStart || undefined}>
      <button type="button" ref={triggerRef} className={`${styles.trigger} ${compact ? styles.triggerCompact : ""} ${fullWidth ? styles.triggerFull : ""}`}
        aria-haspopup="menu" aria-expanded={open} aria-label={`${t("label")}: ${localeLabels[active]}`}
        onClick={() => setOpen((value) => !value)}>
        <ActiveFlag className={styles.flag} />
        {!compact && <span>{localeLabels[active]}</span>}
        {!compact && <IconChevronDown className={styles.chevron} data-open={open || undefined} />}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div role="menu" aria-label={t("label")} className={styles.menu} data-placement={menuPlacement}
            initial={{ opacity: 0, scale: 0.96, y: menuPlacement === "above" ? 4 : -4 }} animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: menuPlacement === "above" ? 4 : -4 }} transition={{ duration: 0.15, ease: EASE_OUT }}>
            {locales.map((locale) => {
              const Flag = FLAGS[locale];
              return (
                <Link key={locale} href={pathname} locale={locale} role="menuitem"
                  aria-current={locale === active || undefined} className={styles.item} data-active={locale === active}
                  onClick={() => setOpen(false)}>
                  <Flag className={styles.flag} />
                  <span>{localeLabels[locale]}</span>
                </Link>
              );
            })}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
