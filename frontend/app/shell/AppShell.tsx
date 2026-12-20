"use client";
import { useTranslations } from "next-intl";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useState, type ReactNode } from "react";
import { Link, usePathname } from "../../i18n/navigation";
import { Pop } from "../motion";
import { useAvatarUrl } from "../use-avatar-url";
import { useMediaQuery } from "../use-media-query";
import { IconChevronRight, IconDatabase, IconHistory, IconHome, IconKey, IconLogout, IconMenu, IconShield, IconUpload, IconUser, IconX } from "../icons";
import { Alert, Avatar, IconButton } from "../ui/primitives";
import { LogoLockup, LogoMark } from "../ui/brand";
import { LanguageSwitcher } from "../theme/LanguageSwitcher";
import { ThemeToggle } from "../theme/ThemeToggle";
import styles from "./shell.module.css";

const SIDEBAR_COLLAPSED_KEY = "antiplagiat-sidebar-collapsed";
function readStoredCollapsed(): boolean {
  if (typeof window === "undefined") return false;
  try { return window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "1"; } catch { return false; }
}

type NavKey = "home" | "history" | "corpus" | "corpusSubmit" | "admin" | "profile";
const NAV: { href: string; key: NavKey; icon: ReactNode }[] = [
  { href: "/", key: "home", icon: <IconHome /> },
  { href: "/history", key: "history", icon: <IconHistory /> },
];
const CORPUS_NAV = { href: "/corpus", key: "corpus" as NavKey, icon: <IconDatabase /> };
const SUBMIT_NAV = { href: "/corpus/submit", key: "corpusSubmit" as NavKey, icon: <IconUpload /> };
const ADMIN_NAV = { href: "/admin", key: "admin" as NavKey, icon: <IconShield /> };
const PROFILE_NAV = { href: "/profile", key: "profile" as NavKey, icon: <IconKey /> };
export const CORPUS_MANAGEMENT_ROLES = new Set(["admin", "super_admin", "kafedra_mudiri"]);
export const ADMIN_ROLES = new Set(["admin", "super_admin"]);

export default function AppShell({ user, onLogout, busy, error, children }: { user: { id: string; username: string; role: string; can_submit_to_corpus?: boolean; full_name?: string | null; has_avatar?: boolean; avatar_version?: number }; onLogout: () => void; busy: boolean; error?: string | null; children: ReactNode }) {
  const tCommon = useTranslations("common");
  const tNav = useTranslations("nav");
  const pathname = usePathname();
  const avatarUrl = useAvatarUrl(user);
  const reducedMotion = useReducedMotion();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerPathname, setDrawerPathname] = useState(pathname);
  if (pathname !== drawerPathname) { setDrawerPathname(pathname); setDrawerOpen(false); }
  // Desktop-only (>=1024px, see shell.module.css): an icon-only rail instead
  // of the full labeled sidebar. Remembered across visits, same pattern as
  // ThemeProvider's own localStorage-backed choice.
  const [collapsed, setCollapsed] = useState(readStoredCollapsed);
  // The icon-rail treatment itself is desktop-only (see shell.module.css's
  // `@media (min-width: 1024px)` gate on .collapsedLayout) -- but the props
  // this state feeds into LanguageSwitcher/ThemeToggle/the nav's `title`
  // attr are plain JS, not CSS, so they'd stay collapsed-shaped (a compact
  // icon button, a logo-only brand row) even once the layout itself has
  // fallen back to the always-expanded tablet/mobile drawer. Gate the
  // *rendered* effect on viewport too, so a preference saved while collapsed
  // on desktop doesn't leak into the drawer on a narrower one.
  const isDesktopRail = useMediaQuery("(min-width: 1024px)");
  const railCollapsed = collapsed && isDesktopRail;
  function toggleCollapsed() {
    setCollapsed(value => {
      const next = !value;
      try { window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, next ? "1" : "0"); } catch { /* storage disabled */ }
      return next;
    });
  }

  function titleFor(path: string) {
    if (path === "/") return tNav("home");
    if (path === "/history") return tNav("history");
    if (path === "/corpus") return tNav("corpus");
    if (path === "/corpus/submit") return tNav("corpusSubmit");
    if (path === "/admin") return tNav("admin");
    if (path === "/profile") return tNav("profile");
    if (path.startsWith("/reports/")) return tNav("reportTitle");
    return tNav("appTitle");
  }

  // A flagless "ustoz" account never sees the submission entry, in the nav or
  // otherwise -- corpus/submit/page.tsx enforces the same check again itself,
  // since a hidden nav link is not an access control.
  const items = CORPUS_MANAGEMENT_ROLES.has(user.role) ? [...NAV, CORPUS_NAV]
    : user.role === "ustoz" && user.can_submit_to_corpus ? [...NAV, SUBMIT_NAV] : [...NAV];
  if (ADMIN_ROLES.has(user.role)) items.push(ADMIN_NAV);
  items.push(PROFILE_NAV);

  const indicatorTransition = reducedMotion ? { duration: 0 } : { type: "spring" as const, stiffness: 520, damping: 42 };

  const nav = (
    <>
      <div className={styles.brandRow}>
        {railCollapsed ? <LogoMark size={32} /> : <LogoLockup className={styles.brand} org={tCommon("institutionShort")} />}
        <IconButton label={collapsed ? tNav("expandSidebar") : tNav("collapseSidebar")}
          icon={<IconChevronRight className={styles.collapseIcon} data-collapsed={collapsed} />}
          className={styles.collapseToggle} onClick={toggleCollapsed} />
      </div>

      <nav className={styles.nav} aria-label={tNav("mainNav")}>
        {items.map(item => {
          const active = pathname === item.href;
          return (
            <Link key={item.href} href={item.href} className={styles.navLink} aria-current={active ? "page" : undefined}
              title={railCollapsed ? tNav(item.key) : undefined}>
              {active && <motion.span layoutId="sidebarNavIndicator" className={styles.navIndicator} transition={indicatorTransition} />}
              <span className={styles.navLinkContent}>{item.icon}<span className={styles.navLabel}>{tNav(item.key)}</span></span>
            </Link>
          );
        })}
      </nav>
      <div className={styles.spacer} />
      <div className={styles.settingsRow}>
        <LanguageSwitcher menuPlacement="above" compact={railCollapsed} fullWidth={!railCollapsed} menuAnchorStart={railCollapsed} />
        <ThemeToggle menuPlacement="above" compact={railCollapsed} fullWidth={!railCollapsed} menuAnchorStart={railCollapsed} />
      </div>
      <div className={styles.userCard}>
        <Avatar className={styles.userAvatar} size="2.25rem" src={avatarUrl} fallback={<IconUser />} />
        <span className={styles.userName}>{user.full_name || user.username}</span>
        <IconButton label={tNav("signOut")} icon={<IconLogout />} onClick={onLogout} disabled={busy} />
      </div>
    </>
  );

  return (
    <div className={`${styles.layout} ${railCollapsed ? styles.collapsedLayout : ""}`}>
      <aside className={`${styles.sidebar} ${drawerOpen ? styles.open : ""}`} aria-label={tNav("sidebarLabel")}>{nav}</aside>
      <AnimatePresence>
        {drawerOpen && (
          <motion.div className={styles.drawerBackdrop} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }} onClick={() => setDrawerOpen(false)} />
        )}
      </AnimatePresence>
      <div className={styles.content}>
        <header className={styles.topbar}>
          <IconButton label={drawerOpen ? tNav("closeMenu") : tNav("openMenu")} icon={drawerOpen ? <IconX /> : <IconMenu />}
            className={styles.menuToggle} onClick={() => setDrawerOpen(o => !o)} />
          <h1>{titleFor(pathname)}</h1>
          <div className={styles.spacer} />
          <div className={styles.topbarSettings}>
            <LanguageSwitcher compact />
            <ThemeToggle compact />
          </div>
          <IconButton label={tNav("signOut")} icon={<IconLogout />} className={styles.topbarLogout} onClick={onLogout} disabled={busy} />
        </header>
        <main className={styles.main}>
          <Pop show={!!error}>{error && <Alert variant="error">{error}</Alert>}</Pop>
          {children}
        </main>
        <nav className={styles.tabbar} aria-label={tNav("mainNav")}>
          {items.map(item => {
            const active = pathname === item.href;
            return (
              <Link key={item.href} href={item.href} className={styles.tabbarLink} aria-current={active ? "page" : undefined}>
                {active && <motion.span layoutId="tabbarNavIndicator" className={styles.tabbarIndicator} transition={indicatorTransition} />}
                <span className={styles.tabbarLinkContent}>{item.icon}<span className={styles.tabbarLabel}>{tNav(item.key)}</span></span>
              </Link>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
