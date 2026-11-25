"use client";
import { useEffect } from "react";
import { IconArrowRight, IconCheckCircle } from "../icons";
import { Button } from "../ui/primitives";
import styles from "./login.module.css";

/** Brief "welcome back" transition shown right after a successful login,
 * before the app shell takes over. Ported from
 * antiplagiat-design/screens/Login-Success.html. Auto-continues shortly;
 * the button lets an impatient (or reduced-motion) user skip the wait. */
export default function LoginSuccess({ name, onContinue }: { name: string; onContinue: () => void }) {
  useEffect(() => {
    const id = setTimeout(onContinue, 900);
    return () => clearTimeout(id);
  }, [onContinue]);
  return (
    <div className={styles.screen}>
      <div className={styles.formWrap} style={{ flex: 1, width: "100%" }}>
        <div className={styles.formCard} role="status" style={{ alignItems: "flex-start" }}>
          <span style={{ width: 56, height: 56, borderRadius: 18, background: "var(--green-50)", color: "var(--green-600)", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <IconCheckCircle className="ic ic-24" />
          </span>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <h2 className="t-h2">Xush kelibsiz, {name}!</h2>
            <p className="t-b c-2">Ilovaga yo‘naltirilmoqda…</p>
          </div>
          <div className="progress indet" style={{ height: 4 }}><span /></div>
          <Button variant="primary" className="btn-lg btn-block" onClick={onContinue}>
            Ilovaga o‘tish<IconArrowRight className="ic" />
          </Button>
        </div>
      </div>
    </div>
  );
}
