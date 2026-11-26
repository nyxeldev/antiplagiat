"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { Fragment, useState, type ReactNode } from "react";
import { Pop } from "../motion";
import { useAvatarUrl } from "../use-avatar-url";
import {
  IconChevronDown, IconChevronRight, IconDatabase, IconFilePlus, IconHistory, IconLogout,
  IconMenu, IconSend, IconShield, IconShieldCheck, IconUser, IconX,
} from "../icons";
import { Alert, Avatar } from "../ui/primitives";
import { LogoMark, Wordmark } from "../logo";
import styles from "./shell.module.css";

function cx(...parts: Array<string | false | undefined>) { return parts.filter(Boolean).join(" "); }

type NavItem = { href: string; label: string; icon: ReactNode };
type NavSection = { key: string; title: string; items: NavItem[] };

const CHECK_SECTION: NavSection = {
  key: "tekshiruv", title: "Tekshiruv",
  items: [
    { href: "/", label: "Yangi tekshiruv", icon: <IconFilePlus /> },
    { href: "/history", label: "Tekshiruvlar tarixi", icon: <IconHistory /> },
  ],
};
const HISOB_SECTION: NavSection = { key: "hisob", title: "Hisob", items: [{ href: "/profile", label: "Profil", icon: <IconUser /> }] };
const CORPUS_MANAGE_SECTION: NavSection = {
  key: "korpus", title: "Korpus",
  items: [{ href: "/corpus", label: "Korpus boshqaruvi", icon: <IconDatabase /> }],
};
const CORPUS_SUBMIT_SECTION: NavSection = {
  key: "korpus", title: "Korpus",
  items: [{ href: "/corpus/submit", label: "Korpusga taklif", icon: <IconSend /> }],
};
const ADMIN_SECTION: NavSection = { key: "boshqaruv", title: "Boshqaruv", items: [{ href: "/admin", label: "Admin panel", icon: <IconShield /> }] };

export const CORPUS_MANAGEMENT_ROLES = new Set(["admin", "super_admin", "kafedra_mudiri"]);
export const ADMIN_ROLES = new Set(["admin", "super_admin"]);

const ROLE_META: Record<string, { label: string; cls: string; icon?: boolean }> = {
  talaba: { label: "Talaba", cls: "role-talaba" },
  ustoz: { label: "Ustoz", cls: "role-ustoz" },
  kafedra_mudiri: { label: "Kafedra mudiri", cls: "role-mudir" },
  admin: { label: "Administrator", cls: "role-admin" },
  super_admin: { label: "Super admin", cls: "role-super", icon: true },
};

function breadcrumbFor(pathname: string): { root: { label: string; href?: string }; current: string } {
  if (pathname === "/") return { root: { label: "Bosh sahifa", href: "/" }, current: "Yangi tekshiruv" };
  if (pathname === "/history") return { root: { label: "Bosh sahifa", href: "/" }, current: "Tekshiruvlar tarixi" };
  if (pathname.startsWith("/reports/")) return { root: { label: "Tekshiruvlar tarixi", href: "/history" }, current: "Hisobot" };
  if (pathname === "/profile") return { root: { label: "Bosh sahifa", href: "/" }, current: "Profil" };
  if (pathname === "/corpus") return { root: { label: "Korpus" }, current: "Korpus boshqaruvi" };
  if (pathname === "/corpus/submit") return { root: { label: "Korpus" }, current: "Korpusga taklif" };
  if (pathname === "/admin") return { root: { label: "Boshqaruv" }, current: "Admin panel" };
  return { root: { label: "Bosh sahifa", href: "/" }, current: "Antiplagiat" };
}

type ShellUser = {
  id: string; username: string; role: string; can_submit_to_corpus?: boolean;
  full_name?: string | null; has_avatar?: boolean; avatar_version?: number;
};

export default function AppShell({ user, onLogout, busy, error, children }: {
  user: ShellUser; onLogout: () => void; busy: boolean; error?: string | null; children: ReactNode;
}) {
  const pathname = usePathname();
  const avatarUrl = useAvatarUrl(user);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [openPathname, setOpenPathname] = useState(pathname);
  if (pathname !== openPathname) { setOpenPathname(pathname); setDrawerOpen(false); setMoreOpen(false); }

  const displayName = user.full_name || user.username;
  const roleMeta = ROLE_META[user.role] ?? { label: user.role, cls: "role-talaba" };

  // A flagless "ustoz" account never sees the submission entry, in the nav or
  // otherwise -- corpus/submit/page.tsx enforces the same check again itself,
  // since a hidden nav link is not an access control.
  const corpusSection = CORPUS_MANAGEMENT_ROLES.has(user.role) ? CORPUS_MANAGE_SECTION
    : user.role === "ustoz" && user.can_submit_to_corpus ? CORPUS_SUBMIT_SECTION : null;
  const extraSections: NavSection[] = [...(corpusSection ? [corpusSection] : []), ...(ADMIN_ROLES.has(user.role) ? [ADMIN_SECTION] : [])];
  const sections: NavSection[] = [CHECK_SECTION, ...extraSections, HISOB_SECTION];
  const crumb = breadcrumbFor(pathname);

  const sidebarContent = (
    <>
      <Link href="/" className="side-logo" aria-label="Antiplagiat bosh sahifa">
        <LogoMark size={30} /><Wordmark />
      </Link>
      <nav style={{ display: "flex", flexDirection: "column", gap: 2 }} aria-label="Asosiy navigatsiya">
        {sections.map((section, i) => (
          <Fragment key={section.key}>
            <div className="nav-sec" style={i === 0 ? { paddingTop: 4 } : undefined}>{section.title}</div>
            {section.items.map(item => (
              <Link key={item.href} href={item.href} className={cx("nav", pathname === item.href && "is-on")}
                aria-current={pathname === item.href ? "page" : undefined}>
                {item.icon}<span>{item.label}</span>
              </Link>
            ))}
          </Fragment>
        ))}
      </nav>
      <div className="side-foot">
        <div className="usercard">
          <Avatar src={avatarUrl} name={displayName} fallback={<IconUser />} />
          <span className="who">
            <span className="nm">{displayName}</span>
            <span><span className={`role ${roleMeta.cls}`}>{roleMeta.icon && <IconShieldCheck className="ic" />}{roleMeta.label}</span></span>
          </span>
          <button className="icon-btn" type="button" aria-label="Chiqish" style={{ width: 32, height: 32 }} onClick={onLogout} disabled={busy}>
            <IconLogout className="ic ic-16" />
          </button>
        </div>
      </div>
    </>
  );

  return (
    <div className="app">
      <aside className="side" aria-label="Asosiy menyu">{sidebarContent}</aside>
      <div className="main">
        <header className="top">
          <button className="icon-btn menu-btn" type="button" aria-label={drawerOpen ? "Menyuni yopish" : "Menyuni ochish"}
            onClick={() => setDrawerOpen(o => !o)}>
            {drawerOpen ? <IconX className="ic" /> : <IconMenu className="ic" />}
          </button>
          <Link className="show-sm" href="/" aria-label="Antiplagiat" style={{ alignItems: "center" }}><LogoMark size={28} /></Link>
          <nav className="crumbs grow hide-sm" aria-label="Breadcrumbs">
            {crumb.root.href ? <Link href={crumb.root.href}>{crumb.root.label}</Link> : <span className="cur">{crumb.root.label}</span>}
            <IconChevronRight className="ic" />
            <span className="cur">{crumb.current}</span>
          </nav>
          <span className="grow show-sm" />
          <span className="vdiv hide-sm" style={{ height: 24, alignSelf: "center" }} />
          <Link className="me" href="/profile">
            <Avatar size="sm" style={{ width: 30, height: 30, fontSize: 11 }} src={avatarUrl} name={displayName} fallback={<IconUser />} />
            <span className="nm hide-sm">{displayName}</span>
            <IconChevronDown className="ic ic-16 hide-sm" />
          </Link>
        </header>
        <main className="content">
          <Pop show={!!error}>{error && <Alert variant="error">{error}</Alert>}</Pop>
          {children}
        </main>
      </div>

      <nav className="tabbar" aria-label="Pastki menyu">
        <Link href="/" className={pathname === "/" ? "is-on" : ""}><IconFilePlus className="ic" /><span>Tekshiruv</span></Link>
        <Link href="/history" className={pathname === "/history" ? "is-on" : ""}><IconHistory className="ic" /><span>Tarix</span></Link>
        <Link href="/profile" className={pathname === "/profile" ? "is-on" : ""}><IconUser className="ic" /><span>Profil</span></Link>
        {extraSections.length > 0 && (
          <button type="button" className={moreOpen ? "is-on" : ""} onClick={() => setMoreOpen(true)}><IconMenu className="ic" /><span>Ko‘proq</span></button>
        )}
      </nav>

      <AnimatePresence>
        {drawerOpen && (
          <Fragment>
            <motion.div key="backdrop" className={styles.backdrop} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }} onClick={() => setDrawerOpen(false)} />
            <motion.aside key="drawer" className={styles.drawer} aria-label="Asosiy menyu"
              initial={{ x: "-100%" }} animate={{ x: 0 }} exit={{ x: "-100%" }} transition={{ duration: 0.2, ease: "easeOut" }}>
              {sidebarContent}
            </motion.aside>
          </Fragment>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {moreOpen && (
          <motion.div className={styles.more} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}>
            <header className="top" style={{ height: 56, padding: "0 16px" }}>
              <Link href="/" aria-label="Antiplagiat" style={{ display: "flex" }}><LogoMark size={28} /></Link>
              <span className="grow" />
              <button className="icon-btn" type="button" aria-label="Menyuni yopish" onClick={() => setMoreOpen(false)}><IconX className="ic" /></button>
            </header>
            <div style={{ padding: "20px 16px 104px", display: "flex", flexDirection: "column", gap: 20 }}>
              <div className="usercard" style={{ padding: 14, background: "#fff" }}>
                <Avatar src={avatarUrl} name={displayName} fallback={<IconUser />} style={{ width: 44, height: 44, fontSize: 14 }} />
                <span className="who">
                  <span className="nm" style={{ fontSize: 15 }}>{displayName}</span>
                  <span style={{ marginTop: 4 }}><span className={`role ${roleMeta.cls}`}>{roleMeta.icon && <IconShieldCheck className="ic" />}{roleMeta.label}</span></span>
                </span>
              </div>
              {extraSections.map(section => (
                <nav key={section.key} className="card" style={{ padding: 8, display: "flex", flexDirection: "column", gap: 2 }} aria-label={section.title}>
                  <div className="nav-sec" style={{ paddingTop: 8 }}>{section.title}</div>
                  {section.items.map(item => (
                    <Link key={item.href} href={item.href} className="nav" style={{ height: 56, gap: 14 }}>
                      {item.icon}<span style={{ flex: 1 }}>{item.label}</span><IconChevronRight className="ic ic-16" />
                    </Link>
                  ))}
                </nav>
              ))}
              <nav className="card" style={{ padding: 8, display: "flex", flexDirection: "column", gap: 2 }}>
                <button type="button" className="nav" style={{ height: 52, color: "var(--red-700)", border: 0, background: "none", width: "100%", textAlign: "left" }}
                  onClick={onLogout} disabled={busy}>
                  <IconLogout className="ic" /><span>Tizimdan chiqish</span>
                </button>
              </nav>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
