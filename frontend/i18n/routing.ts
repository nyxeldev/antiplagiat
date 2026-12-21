import { defineRouting } from "next-intl/routing";

export const locales = ["uz", "en", "ru", "ar"] as const;
export type Locale = (typeof locales)[number];

export const defaultLocale: Locale = "uz";

/** Arabic is the only RTL locale today; new locales list their direction here. */
export const rtlLocales: readonly Locale[] = ["ar"];

export function isRtl(locale: string): boolean {
  return (rtlLocales as readonly string[]).includes(locale);
}

export const localeLabels: Record<Locale, string> = {
  uz: "O‘zbekcha",
  en: "English",
  ru: "Русский",
  ar: "العربية",
};

export const routing = defineRouting({
  locales,
  defaultLocale,
  localePrefix: "always",
  // Always default to "uz" on a first visit, instead of next-intl's default
  // of picking the browser's Accept-Language. A user can still switch
  // languages manually; that choice lives in the locale-prefixed URL itself
  // (and syncs to the account once signed in, see account-shell.tsx).
  localeDetection: false,
});
