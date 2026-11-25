/** Antiplagiat brand mark -- antiplagiat-design/assets/logo-mark*.svg.
 * `onDark` picks the white-on-navy variant for the login panel / sidebar
 * footer; the default is navy-on-white for light surfaces. */
export function LogoMark({ size = 32, onDark, className }: { size?: number; onDark?: boolean; className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={onDark ? "/assets/logo-mark-on-dark.svg" : "/assets/logo-mark.svg"} width={size} height={size} alt="" className={className} style={{ flex: "none" }} />;
}

export function Wordmark({ onDark, size = 21 }: { onDark?: boolean; size?: number }) {
  return (
    <span className="wordmark" style={{ color: onDark ? "#fff" : "var(--ink-950)", fontSize: size, lineHeight: `${size + 3}px` }}>
      Antiplagiat
    </span>
  );
}

export function Brand({ onDark, size = 32 }: { onDark?: boolean; size?: number }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
      <LogoMark size={size} onDark={onDark} />
      <Wordmark onDark={onDark} size={size === 32 ? 23 : 20} />
    </span>
  );
}
