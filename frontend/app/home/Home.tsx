"use client";
import type { FormEvent } from "react";
import { useTranslations } from "next-intl";
import { Rise, Stagger, StaggerItem } from "../motion";
import { Alert, Button, Field, Input, PasswordInput } from "../ui/primitives";
import { Girih, LogoLockup } from "../ui/brand";
import { IconDatabase, IconEye, IconShield, IconSparkle, IconUser } from "../icons";
import { ThemeToggle } from "../theme/ThemeToggle";
import { LanguageSwitcher } from "../theme/LanguageSwitcher";
import CompareIllustration from "./compare-illustration";
import styles from "./home.module.css";

const FEATURE_ICONS = { analysis: IconSparkle, report: IconEye, corpus: IconDatabase, roles: IconShield } as const;
const FEATURE_KEYS = ["analysis", "report", "corpus", "roles"] as const;

export default function Home({
  loginName, password, busy, error, onLoginName, onPassword, onSubmit,
}: {
  loginName: string; password: string; busy: boolean; error: string | null;
  onLoginName: (v: string) => void; onPassword: (v: string) => void; onSubmit: (e: FormEvent) => void;
}) {
  const t = useTranslations("home");
  const tLogin = useTranslations("login");
  const tCommon = useTranslations("common");

  // Below the .screen grid's 1024px breakpoint (home.module.css), the login
  // form renders AFTER the whole marketing section (hero/features/footer),
  // so reaching it meant scrolling past all of that first. This button is
  // hidden above that breakpoint (home.module.css's .topbarLoginButton),
  // since the form already sits beside the hero there with no scrolling needed.
  function scrollToLoginForm() {
    document.getElementById("login-form")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <div className={styles.screen}>
      <Girih className={styles.girih} color="var(--accent)" />

      <header className={styles.topbar}>
        <LogoLockup org={tCommon("institutionShort")} />
        <div className={styles.topbarControls}>
          <LanguageSwitcher />
          <ThemeToggle />
          <Button variant="secondary" icon={<IconUser />} className={styles.topbarLoginButton}
            onClick={scrollToLoginForm}>
            {tLogin("topbarCta")}
          </Button>
        </div>
      </header>

      <section className={styles.marketing}>
        <Rise>
          <p className={styles.eyebrow}>{t("eyebrow")}</p>
          <h1 className={styles.title}>{t("title")}</h1>
          <p className={styles.subtitle}>{t("subtitle")}</p>
        </Rise>

        <CompareIllustration className={styles.illustration} aria-hidden="true" />
        <p className={styles.illustrationNote}>{tLogin("illustrationNote")}</p>

        <Stagger className={styles.features}>
          {FEATURE_KEYS.map((key) => {
            const Icon = FEATURE_ICONS[key];
            return (
              <StaggerItem key={key} className={styles.featureCard}>
                <Icon className={styles.featureIcon} aria-hidden="true" />
                <h3>{t(`features.${key}.title`)}</h3>
                <p>{t(`features.${key}.body`)}</p>
              </StaggerItem>
            );
          })}
        </Stagger>

        <footer className={styles.footer}>
          <p className={styles.footerInstitution}>{tCommon("institutionShort")}</p>
          <p>{t("footer.address")}</p>
          <p>{t("footer.phonesLabel")}: (71) 207-18-78 · (+998 71) 244-95-93</p>
          <p>
            <a href="https://iiau.uz" target="_blank" rel="noreferrer">
              {t("footer.siteLabel")}: iiau.uz
            </a>
          </p>
          <p className={styles.footerRights}>
            © {new Date().getFullYear()} {tCommon("appName")}. {t("footer.rights")}
          </p>
        </footer>
      </section>

      <section className={styles.formSide} id="login-form">
        <Rise delay={0.1} className={styles.formCard}>
          <form onSubmit={onSubmit} noValidate>
            <h2>{tLogin("heading")}</h2>
            <p>{tLogin("note")}</p>
            <div className={styles.formGrid}>
              <Field label={tLogin("usernameLabel")} htmlFor="username">
                <Input id="username" name="username" autoComplete="username" required minLength={3} maxLength={64}
                  value={loginName} disabled={busy} onChange={e => onLoginName(e.target.value)} />
              </Field>
              <Field label={tLogin("passwordLabel")} htmlFor="password">
                <PasswordInput id="password" name="password" autoComplete="current-password" required maxLength={256}
                  value={password} disabled={busy} onChange={e => onPassword(e.target.value)} />
              </Field>
              <Button type="submit" loading={busy} className={styles.submit}>
                {busy ? tLogin("submitBusy") : tLogin("submit")}
              </Button>
              {error && <Alert variant="error">{error}</Alert>}
            </div>
          </form>
        </Rise>
      </section>
    </div>
  );
}
