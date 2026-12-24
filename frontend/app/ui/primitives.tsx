"use client";
import { motion } from "framer-motion";
import { useTranslations } from "next-intl";
import { forwardRef, useId, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from "react";
import { CountUp, EASE_OUT, tap } from "../motion";
import { IconAlertCircle, IconCheckCircle, IconChevronDown, IconEye, IconEyeOff, IconInfo, IconSearch } from "../icons";
import styles from "./ui.module.css";

function cx(...parts: Array<string | false | undefined>) { return parts.filter(Boolean).join(" "); }

/* Framer Motion's own onDrag/onAnimationStart/... signatures conflict with
 * the native DOM ones; every component below spreads native button/input
 * attributes onto a motion.* element, so the native versions of these
 * specific handlers are dropped from the prop type (nothing here ever sets
 * them anyway). */
type NonMotionButtonAttrs = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onDrag" | "onDragStart" | "onDragEnd" | "onAnimationStart" | "onAnimationEnd" | "onAnimationIteration">;

/* ---------------------------- Button --------------------------------- */
type ButtonVariant = "primary" | "secondary" | "destructive" | "ghost";

/** Replaces the plain spinner once a real byte-progress number is known (an
 * upload in flight): a ring that fills clockwise to that percentage instead
 * of just spinning. Falls back to a classic partial-arc spinner (same ring,
 * fixed arc, CSS-rotated) whenever the percentage isn't known yet -- e.g.
 * while the server is still processing after the bytes are already sent. */
function LoadingRing({ value, size = 16 }: { value?: number; size?: number }) {
  const stroke = 2;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const known = typeof value === "number" && Number.isFinite(value) && value < 100;
  const fraction = known ? Math.min(1, Math.max(0, value! / 100)) : 0.72;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true"
      className={known ? undefined : styles.spin} style={{ flex: "none" }}>
      <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="currentColor" strokeOpacity={0.25} strokeWidth={stroke} />
      <motion.circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="currentColor" strokeWidth={stroke}
        strokeLinecap="round" strokeDasharray={circumference} initial={false}
        animate={{ strokeDashoffset: circumference * (1 - fraction) }}
        transition={{ duration: known ? 0.3 : 0, ease: EASE_OUT }}
        transform={`rotate(-90 ${size / 2} ${size / 2})`} />
    </svg>
  );
}

export interface ButtonProps extends NonMotionButtonAttrs {
  variant?: ButtonVariant; loading?: boolean; progress?: number; icon?: ReactNode; onLight?: boolean;
}
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "primary", loading, progress, icon, onLight, className, children, disabled, ...rest }, ref,
) {
  const known = loading && typeof progress === "number" && Number.isFinite(progress) && progress < 100;
  return (
    <motion.button ref={ref} whileTap={!disabled && !loading ? tap : undefined}
      className={cx(styles.btn, styles[`btn-${variant}`], onLight && styles.onLight, className)}
      disabled={disabled || loading} aria-busy={loading || undefined} {...rest}>
      {loading ? <LoadingRing value={progress} /> : icon}
      {children && <span>{children}{known &&
        <span className={styles.btnProgress}><CountUp value={progress!} format={v => ` ${Math.round(v)}%`} duration={0.2} /></span>}</span>}
    </motion.button>
  );
});

export interface IconButtonProps extends NonMotionButtonAttrs {
  label: string; icon: ReactNode; variant?: ButtonVariant; onLight?: boolean;
}
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, icon, variant = "ghost", onLight, className, ...rest }, ref,
) {
  return (
    <motion.button ref={ref} whileTap={tap} aria-label={label}
      className={cx(styles.iconBtn, styles[`btn-${variant}`], onLight && styles.onLight, className)} {...rest}>
      {icon}
    </motion.button>
  );
});

export const LinkButton = forwardRef<HTMLButtonElement, NonMotionButtonAttrs>(function LinkButton(
  { className, ...rest }, ref,
) {
  return <button ref={ref} className={cx(styles.linkBtn, className)} {...rest} />;
});

/* ---------------------------- Field / Input --------------------------------- */
export interface FieldProps { label: string; hint?: string; error?: string; onLight?: boolean; children: ReactNode; htmlFor?: string; }
export function Field({ label, hint, error, onLight, children, htmlFor }: FieldProps) {
  return (
    <div className={cx(styles.field, onLight && styles.onLight)}>
      <label htmlFor={htmlFor}>{label}</label>
      {children}
      {hint && !error && <span style={{ fontSize: "var(--fs-xs)", color: onLight ? "var(--ink-on-light-faint)" : "var(--text-3)" }}>{hint}</span>}
      {error && <Alert variant="error" compact onLight={onLight}>{error}</Alert>}
    </div>
  );
}

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> { onLight?: boolean; invalid?: boolean; }
export const Input = forwardRef<HTMLInputElement, InputProps>(function Input({ onLight, invalid, className, ...rest }, ref) {
  return <input ref={ref} className={cx(styles.input, onLight && styles.onLight, className)} aria-invalid={invalid || undefined} {...rest} />;
});

export const PasswordInput = forwardRef<HTMLInputElement, InputProps>(function PasswordInput({ onLight, invalid, className, ...rest }, ref) {
  const t = useTranslations("common");
  const [visible, setVisible] = useState(false);
  const uid = useId();
  return (
    <div className={cx(styles.inputWrap, onLight && styles.onLight)}>
      <input ref={ref} id={rest.id ?? uid} type={visible ? "text" : "password"}
        className={cx(styles.input, onLight && styles.onLight, className)} aria-invalid={invalid || undefined}
        style={{ paddingRight: "2.5rem" }} {...rest} />
      <button type="button" className={styles.inputToggle} onClick={() => setVisible(v => !v)}
        aria-label={visible ? t("hidePassword") : t("showPassword")} aria-pressed={visible} tabIndex={-1}>
        {visible ? <IconEyeOff /> : <IconEye />}
      </button>
    </div>
  );
});

export const SearchInput = forwardRef<HTMLInputElement, InputProps>(function SearchInput({ onLight, className, ...rest }, ref) {
  return (
    <div className={cx(styles.inputWrap, onLight && styles.onLight)}>
      <IconSearch className={styles.searchIcon} />
      <input ref={ref} className={cx(styles.input, styles.inputWithIcon, onLight && styles.onLight, className)} {...rest} />
    </div>
  );
});

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> { onLight?: boolean; }
export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select({ onLight, className, children, ...rest }, ref) {
  return (
    <div className={cx(styles.selectWrap, onLight && styles.onLight)}>
      <select ref={ref} className={cx(styles.input, styles.select, onLight && styles.onLight, className)} {...rest}>{children}</select>
      <IconChevronDown className={styles.selectChevron} />
    </div>
  );
});

/* ---------------------------- Alert --------------------------------- */
type AlertVariant = "info" | "success" | "error" | "warning";
const ALERT_ICON: Record<AlertVariant, ReactNode> = {
  info: <IconInfo />, success: <IconCheckCircle />, error: <IconAlertCircle />, warning: <IconAlertCircle />,
};
export function Alert({ variant = "info", onLight, compact, children }: { variant?: AlertVariant; onLight?: boolean; compact?: boolean; children: ReactNode }) {
  return (
    <div role={variant === "error" ? "alert" : "status"}
      className={cx(styles.alert, styles[`alert-${variant}`], onLight && styles.onLight)}
      style={compact ? { padding: "0.5rem 0.75rem" } : undefined}>
      {ALERT_ICON[variant]}
      <div>{children}</div>
    </div>
  );
}

/* ---------------------------- Card --------------------------------- */
export function Card({ onLight, pad = true, className, children, ...rest }: { onLight?: boolean; pad?: boolean; className?: string; children: ReactNode } & React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cx(styles.card, pad && styles.cardPad, onLight && styles.onLight, className)} {...rest}>{children}</div>;
}

/* ---------------------------- Badge --------------------------------- */
type BadgeVariant = "neutral" | "accent" | "cyan" | "danger";
export function Badge({ variant = "neutral", onLight, icon, children }: { variant?: BadgeVariant; onLight?: boolean; icon?: ReactNode; children: ReactNode }) {
  return <span className={cx(styles.badge, styles[`badge-${variant}`], onLight && styles.onLight)}>{icon}{children}</span>;
}

/* ---------------------------- EmptyState --------------------------------- */
export function EmptyState({ icon, title, description, action, onLight }: { icon: ReactNode; title: string; description?: string; action?: ReactNode; onLight?: boolean }) {
  return (
    <div className={cx(styles.empty, onLight && styles.onLight)}>
      <div className={styles.emptyIcon}>{icon}</div>
      <h3>{title}</h3>
      {description && <p>{description}</p>}
      {action}
    </div>
  );
}

/* ---------------------------- Skeleton --------------------------------- */
export function Skeleton({ width, height = "1rem", onLight, style }: { width?: string | number; height?: string | number; onLight?: boolean; style?: React.CSSProperties }) {
  return <div className={cx(styles.skeleton, onLight && styles.onLight)} style={{ width, height, ...style }} aria-hidden="true" />;
}

/* ---------------------------- Avatar --------------------------------- */
export function Avatar({ src, alt = "", size = "2.25rem", fallback, onLight, className }: {
  src?: string | null; alt?: string; size?: string; fallback: ReactNode; onLight?: boolean; className?: string;
}) {
  const [broken, setBroken] = useState(false);
  return (
    <span className={cx(styles.avatar, onLight && styles.onLight, className)} style={{ width: size, height: size }}>
      {src && !broken ? (
        // next/image needs a static loader/dimensions config; this is a
        // small, dynamic, session-cookie-gated bitmap behind our own API
        // proxy, not a next/image-optimizable asset.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={alt} onError={() => setBroken(true)} />
      ) : fallback}
    </span>
  );
}

/* ---------------------------- ProgressBar --------------------------------- */
/** A linear upload/processing indicator. `value` (0-100) draws a real,
 * animated fill with its own percentage label; omit it (or pass the `null`
 * uploadApiWithProgress reports once bytes are fully sent) for an
 * indeterminate sweep -- the honest state while the server is still working
 * and no further byte-progress signal exists. */
export function ProgressBar({ value, onLight, label }: { value?: number | null; onLight?: boolean; label?: string }) {
  const known = typeof value === "number" && Number.isFinite(value);
  return (
    <div className={cx(styles.progressWrap, onLight && styles.onLight)}>
      <div className={cx(styles.progressTrack, onLight && styles.onLight)} role="progressbar"
        aria-valuenow={known ? Math.round(value!) : undefined} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
        <div className={cx(styles.progressFill, !known && styles.progressIndeterminate)}
          style={known ? { width: `${Math.min(100, Math.max(0, value!))}%` } : undefined} />
      </div>
      {known && <span className={styles.progressLabel}><CountUp value={value!} format={v => `${Math.round(v)}%`} duration={0.2} /></span>}
    </div>
  );
}

/* ---------------------------- Pagination --------------------------------- */
export function Pagination({ page, hasNext, onChange, disabled, onLight }: { page: number; hasNext: boolean; onChange: (page: number) => void; disabled?: boolean; onLight?: boolean }) {
  const t = useTranslations("common");
  return (
    <nav className={cx(styles.pagination, onLight && styles.onLight)} aria-label={t("paginationLabel")}>
      <Button variant="secondary" onLight={onLight} disabled={page <= 1 || disabled} onClick={() => onChange(page - 1)}>{t("previous")}</Button>
      <span>{t("page", { page })}</span>
      <Button variant="secondary" onLight={onLight} disabled={!hasNext || disabled} onClick={() => onChange(page + 1)}>{t("next")}</Button>
    </nav>
  );
}
