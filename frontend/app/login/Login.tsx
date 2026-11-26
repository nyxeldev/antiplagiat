"use client";
import type { FormEvent } from "react";
import Link from "next/link";
import { IconAlertCircle, IconArrowLeft, IconArrowRight, IconKey, IconShieldCheck, IconUser } from "../icons";
import { Brand, LogoMark, Wordmark } from "../logo";
import { Rise } from "../motion";
import { Alert, Button, Field, Input, PasswordInput } from "../ui/primitives";
import LoginIllustration from "./LoginIllustration";
import styles from "./login.module.css";

export default function Login({
  loginName, password, busy, error, onLoginName, onPassword, onSubmit,
}: {
  loginName: string; password: string; busy: boolean; error: string | null;
  onLoginName: (v: string) => void; onPassword: (v: string) => void; onSubmit: (e: FormEvent) => void;
}) {
  return (
    <div className={styles.screen}>
      <section className={`hide-md bg-girih-light ${styles.visual}`} aria-hidden="true">
        <div className={styles.visualGlow} />
        <Brand onDark />
        <div className={styles.visualBody}>
          <LoginIllustration />
          <div className={styles.visualCopy}>
            <h1 className="t-dl balance">Ilm halollikdan boshlanadi.</h1>
            <p className="t-bl pretty">Antiplagiat ilmiy ishlarni universitet korpusi va qo‘shimcha manbalar bilan solishtiradi hamda mos parchalarni foiz va aniq joyi bilan ko‘rsatadi.</p>
          </div>
        </div>
        <p className={`t-cap ${styles.visualNote}`}>Yuqoridagi tasvir illyustrativ — haqiqiy tekshiruv natijasi emas.</p>
      </section>
      <section className={styles.formSide}>
        <div className={styles.topRow}>
          <Link href="/" className="show-md" style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
            <LogoMark size={28} /><Wordmark size={20} />
          </Link>
          <Link className="btn btn-ghost btn-sm" href="/">
            <IconArrowLeft className="ic ic-16" />Bosh sahifa
          </Link>
        </div>
        <div className={styles.formWrap}>
          <Rise className={styles.formCard}>
            <div className={styles.heading}>
              <h1 className="t-h1">Tizimga kirish</h1>
              <p className="t-b c-2 pretty">Universitet tomonidan berilgan login va parolingizni kiriting.</p>
            </div>
            <form className={styles.form} onSubmit={onSubmit} noValidate aria-label="Tizimga kirish">
              {error && <Alert variant="error">{error}</Alert>}
              <Field label="Login" htmlFor="username">
                <Input id="username" name="username" autoComplete="username" required minLength={3} maxLength={64}
                  className="input-lg" icon={<IconUser className="ic" />} placeholder="Masalan: d.rahimova" invalid={!!error}
                  value={loginName} disabled={busy} onChange={e => onLoginName(e.target.value)} />
              </Field>
              <Field label="Parol" htmlFor="password">
                <PasswordInput id="password" name="password" autoComplete="current-password" required maxLength={256}
                  className="input-lg" icon={<IconKey className="ic" />} placeholder="Parolingizni kiriting" invalid={!!error}
                  value={password} disabled={busy} onChange={e => onPassword(e.target.value)} />
              </Field>
              {error && <span className="err"><IconAlertCircle className="ic ic-14" />Bir necha marta xato kiritilsa, hisob vaqtincha bloklanishi mumkin</span>}
              <Button type="submit" variant="primary" className="btn-lg btn-block" loading={busy}>
                Kirish<IconArrowRight className="ic" />
              </Button>
            </form>
            <div className={styles.infoBox}>
              <IconShieldCheck className="ic ic-16" />
              <p className="t-bs c-2 pretty">Hisoblar faqat administrator tomonidan yaratiladi — ro‘yxatdan o‘tish yo‘q. Login yoki parolni unutgan bo‘lsangiz, <b className="c-1">kafedra yoki universitet administratoriga</b> murojaat qiling.</p>
            </div>
          </Rise>
        </div>
        <p className={`t-cap c-3 ${styles.footer}`}>© 2026 [Universitet nomi] · Antiplagiat</p>
      </section>
    </div>
  );
}
