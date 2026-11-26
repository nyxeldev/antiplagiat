"use client";
import { motion } from "framer-motion";
import { forwardRef, useId, useState, type ButtonHTMLAttributes, type CSSProperties, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from "react";
import { tap } from "../motion";
import { IconAlertCircle, IconCheck, IconCheckCircle, IconChevronDown, IconChevronLeft, IconChevronRight, IconEye, IconEyeOff, IconInfo } from "../icons";
import primStyles from "./primitives.module.css";

function cx(...parts: Array<string | false | undefined>) { return parts.filter(Boolean).join(" "); }

/* Framer Motion's own onDrag/onAnimationStart/... signatures conflict with
 * the native DOM ones; every component below spreads native button/input
 * attributes onto a motion.* element, so the native versions of these
 * specific handlers are dropped from the prop type (nothing here ever sets
 * them anyway). */
type NonMotionButtonAttrs = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onDrag" | "onDragStart" | "onDragEnd" | "onAnimationStart" | "onAnimationEnd" | "onAnimationIteration">;

/* ---------------------------- Button --------------------------------- */
type ButtonVariant = "primary" | "secondary" | "destructive" | "destructive-soft" | "ghost";
const VARIANT_CLASS: Record<ButtonVariant, string> = {
  primary: "btn-primary", secondary: "btn-secondary", destructive: "btn-danger",
  "destructive-soft": "btn-danger-soft", ghost: "btn-ghost",
};
export interface ButtonProps extends NonMotionButtonAttrs {
  variant?: ButtonVariant; loading?: boolean; icon?: ReactNode;
}
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "primary", loading, icon, className, children, disabled, ...rest }, ref,
) {
  return (
    <motion.button ref={ref} whileTap={!disabled && !loading ? tap : undefined}
      className={cx("btn", VARIANT_CLASS[variant], loading && "is-loading", className)}
      disabled={disabled || loading} aria-busy={loading || undefined} {...rest}>
      {loading ? <span className="spin" aria-hidden="true" /> : icon}
      {children && <span>{children}</span>}
    </motion.button>
  );
});

export interface IconButtonProps extends NonMotionButtonAttrs {
  label: string; icon: ReactNode; variant?: ButtonVariant;
}
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, icon, variant = "ghost", className, ...rest }, ref,
) {
  return (
    <motion.button ref={ref} whileTap={tap} aria-label={label}
      className={cx("btn", "btn-icon", VARIANT_CLASS[variant], className)} {...rest}>
      {icon}
    </motion.button>
  );
});

/* ---------------------------- Field / Input --------------------------------- */
export interface FieldProps { label: string; hint?: string; error?: string; children: ReactNode; htmlFor?: string; optional?: boolean }
export function Field({ label, hint, error, children, htmlFor, optional }: FieldProps) {
  return (
    <div className="field">
      <label className="label" htmlFor={htmlFor}>{label}{optional && <span className="opt">ixtiyoriy</span>}</label>
      {children}
      {hint && !error && <span className="hint">{hint}</span>}
      {error && <span className="err"><IconAlertCircle className="ic ic-14" />{error}</span>}
    </div>
  );
}

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> { invalid?: boolean; icon?: ReactNode; }
export const Input = forwardRef<HTMLInputElement, InputProps>(function Input({ invalid, icon, className, ...rest }, ref) {
  return (
    <div className={cx("input", invalid && "is-error", className)}>
      {icon}
      <input ref={ref} aria-invalid={invalid || undefined} {...rest} />
    </div>
  );
});

export const PasswordInput = forwardRef<HTMLInputElement, InputProps>(function PasswordInput({ invalid, icon, className, ...rest }, ref) {
  const [visible, setVisible] = useState(false);
  const uid = useId();
  return (
    <div className={cx("input", invalid && "is-error", className)}>
      {icon}
      <input ref={ref} id={rest.id ?? uid} type={visible ? "text" : "password"} aria-invalid={invalid || undefined} {...rest} />
      <button type="button" className="input-btn" onClick={() => setVisible(v => !v)}
        aria-label={visible ? "Parolni yashirish" : "Parolni ko‘rsatish"} aria-pressed={visible} tabIndex={-1}>
        {visible ? <IconEyeOff className="ic ic-16" /> : <IconEye className="ic ic-16" />}
      </button>
    </div>
  );
});

export type SelectProps = SelectHTMLAttributes<HTMLSelectElement>;
export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select({ className, children, ...rest }, ref) {
  return (
    <div className={cx("input", className)}>
      <select ref={ref} {...rest}>{children}</select>
      <IconChevronDown className="ic ic-16" />
    </div>
  );
});

/* ---------------------------- Checkbox --------------------------------- */
export function Checkbox({ id, checked, onChange, disabled, children }: {
  id?: string; checked: boolean; onChange: (checked: boolean) => void; disabled?: boolean; children: ReactNode;
}) {
  const autoId = useId(); const inputId = id ?? autoId;
  return (
    <label htmlFor={inputId} style={{ display: "flex", gap: 10, alignItems: "flex-start", cursor: disabled ? "default" : "pointer" }}>
      <input id={inputId} type="checkbox" className={primStyles.checkInput} checked={checked} disabled={disabled}
        onChange={event => onChange(event.target.checked)} />
      <span className={cx("check", checked && "is-on")} aria-hidden="true">{checked && <IconCheck className="ic ic-14" />}</span>
      <span>{children}</span>
    </label>
  );
}

/* ---------------------------- Alert --------------------------------- */
type AlertVariant = "info" | "success" | "error" | "warning";
const ALERT_CLASS: Record<AlertVariant, string> = { info: "alert-info", success: "alert-ok", error: "alert-err", warning: "alert-warn" };
const ALERT_ICON: Record<AlertVariant, ReactNode> = {
  info: <IconInfo />, success: <IconCheckCircle />, error: <IconAlertCircle />, warning: <IconAlertCircle />,
};
export function Alert({ variant = "info", compact, children }: { variant?: AlertVariant; compact?: boolean; children: ReactNode }) {
  return (
    <div role={variant === "error" ? "alert" : "status"}
      className={cx("alert", ALERT_CLASS[variant])}
      style={compact ? { padding: "8px 10px" } : undefined}>
      {ALERT_ICON[variant]}
      <div>{children}</div>
    </div>
  );
}

/* ---------------------------- Card --------------------------------- */
export function Card({ pad = true, className, children, ...rest }: { pad?: boolean; className?: string; children: ReactNode } & React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cx("card", pad && "card-bd", className)} {...rest}>{children}</div>;
}

/* ---------------------------- Badge --------------------------------- */
type BadgeVariant = "neutral" | "accent" | "cyan" | "danger" | "ok" | "warning" | "outline";
const BADGE_CLASS: Record<BadgeVariant, string | undefined> = {
  neutral: undefined, accent: "badge-info", cyan: "badge-info", danger: "badge-err",
  ok: "badge-ok", warning: "badge-warn", outline: "badge-outline",
};
export function Badge({ variant = "neutral", icon, children }: { variant?: BadgeVariant; icon?: ReactNode; children: ReactNode }) {
  return <span className={cx("badge", BADGE_CLASS[variant])}>{icon}{children}</span>;
}

/* ---------------------------- EmptyState --------------------------------- */
export function EmptyState({ icon, title, description, action, tone }: { icon: ReactNode; title: string; description?: string; action?: ReactNode; tone?: "danger" }) {
  return (
    <div className="empty">
      <div className="empty-art" style={tone === "danger" ? { background: "var(--red-50)", color: "var(--red-600)" } : undefined}>{icon}</div>
      <h3 className="t-h5">{title}</h3>
      {description && <p className="t-bs c-3">{description}</p>}
      {action}
    </div>
  );
}

/* ---------------------------- Skeleton --------------------------------- */
export function Skeleton({ width, height = "1rem", style }: { width?: string | number; height?: string | number; style?: React.CSSProperties }) {
  return <div className="skel" style={{ width, height, ...style }} aria-hidden="true" />;
}

/* ---------------------------- Avatar --------------------------------- */
function initialsOf(name: string): string {
  const words = name.match(/[\p{L}][\p{L}'’ʻ]*/gu) ?? [];
  if (words.length === 0) return "";
  if (words.length === 1) return words[0]!.slice(0, 2).toUpperCase();
  return (words[0]!.slice(0, 1) + words[1]!.slice(0, 1)).toUpperCase();
}

export function Avatar({ src, alt = "", size, name, fallback, className, style }: {
  src?: string | null; alt?: string; size?: "sm" | "lg"; name?: string; fallback?: ReactNode; className?: string; style?: CSSProperties;
}) {
  const [broken, setBroken] = useState(false);
  return (
    <span style={style} className={cx("avatar", size === "lg" && "avatar-lg", size === "sm" && "avatar-sm", className)}>
      {src && !broken ? (
        // next/image needs a static loader/dimensions config; this is a
        // small, dynamic, session-cookie-gated bitmap behind our own API
        // proxy, not a next/image-optimizable asset.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={alt} onError={() => setBroken(true)} />
      ) : name ? initialsOf(name) : fallback}
    </span>
  );
}

/* ---------------------------- Pagination --------------------------------- */
export function Pagination({ page, hasNext, onChange, disabled }: { page: number; hasNext: boolean; onChange: (page: number) => void; disabled?: boolean }) {
  return (
    <nav className="pager" aria-label="Sahifalash" style={{ justifyContent: "center", marginTop: 24 }}>
      <button type="button" aria-label="Oldingi" disabled={page <= 1 || disabled} onClick={() => onChange(page - 1)}>
        <IconChevronLeft className="ic ic-16" />
      </button>
      <button type="button" className="is-on" aria-current="page" disabled={disabled} onClick={() => onChange(page)}>{page}</button>
      <button type="button" aria-label="Keyingi" disabled={!hasNext || disabled} onClick={() => onChange(page + 1)}>
        <IconChevronRight className="ic ic-16" />
      </button>
    </nav>
  );
}
