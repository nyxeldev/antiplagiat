"use client";
import Link from "next/link";
import { useState } from "react";
import {
  IconArrowRight, IconBookOpen, IconBuilding, IconCheckCircle, IconChevronDown, IconDatabase,
  IconFileDocx, IconGraduationCap, IconInfo, IconLayers, IconLock, IconMail, IconMapPin,
  IconQuote, IconShieldCheck, IconUpload,
} from "../icons";
import { LogoMark, Wordmark } from "../logo";

const CONTAINER: React.CSSProperties = { width: "100%", maxWidth: 1240, margin: "0 auto", padding: "0 32px" };

const NAV_LINKS = [
  { href: "#how", label: "Qanday ishlaydi" },
  { href: "#features", label: "Imkoniyatlar" },
  { href: "#integrity", label: "Akademik halollik" },
  { href: "#faq", label: "Savollar" },
  { href: "#contact", label: "Aloqa" },
];

const TRUST_ITEMS = [
  { icon: <IconDatabase />, title: "Universitet korpusi", text: "Dissertatsiyalar, maqolalar, bitiruv va kurs ishlari kafedralar nazorati ostida to‘planadi." },
  { icon: <IconMapPin />, title: "Aniq joylashuv", text: "Har bir mos parcha matnda ajratiladi va manbasi bilan bog‘lanadi — taxmin emas, dalil." },
  { icon: <IconShieldCheck />, title: "Rolga asoslangan kirish", text: "Talaba, ustoz, kafedra mudiri va administrator — har biri faqat o‘ziga tegishli imkoniyatlarni ko‘radi." },
];

const STEPS = [
  { n: "01", icon: <IconUpload className="ic ic-24" />, title: "Hujjatni yuklang", text: "DOCX yoki PDF faylni sudrab tashlang yoki tanlang. Yuklash jarayoni real vaqtda ko‘rinadi." },
  { n: "02", icon: <IconLayers className="ic ic-24" />, title: "Tizim solishtiradi", text: "Matn ajratiladi va universitet korpusi hamda qo‘shimcha manbalar bilan taqqoslanadi." },
  { n: "03", icon: <IconFileDocx className="ic ic-24" />, title: "Hisobotni o‘qing", text: "Umumiy o‘xshashlik, original matn ulushi, manbalar ro‘yxati va matndagi ranglangan parchalar." },
];

const ROLE_CARDS = [
  { cls: "role-talaba", tag: "Talaba · Ustoz", title: "Tekshiruvlar tarixi", text: "Barcha tekshiruvlar holati, foizi va hisobotiga qidiruv, filtr va saralash bilan tez yetib boring." },
  { cls: "role-ustoz", tag: "Ustoz · ruxsat bilan", title: "Korpusga taklif", text: "Maxsus ruxsatga ega ustozlar ilmiy ishlarni korpusga taklif qiladi va taklif holatini kuzatib boradi." },
  { cls: "role-mudir", tag: "Kafedra mudiri", title: "Korpus boshqaruvi", text: "Takliflarni tasdiqlash, rad etish va eskirgan hujjatlarni korpusdan olib tashlash — bitta ish oqimida." },
  { cls: "role-admin", tag: "Administrator", title: "Foydalanuvchilar va kafedralar", text: "Hisoblar faqat administrator tomonidan yaratiladi. Rollar, kafedralar va ruxsatlar bir joyda." },
];

const PROCESS_STEPS = [
  { n: "01", title: "Navbatda", text: "Hujjat qabul qilindi va navbatga qo‘yildi.", badge: "neutral", label: "Navbatda" },
  { n: "02", title: "Tekshirilmoqda", text: "Matn ajratilib, manbalar bilan solishtirilmoqda.", badge: "info-pulse", label: "Tekshirilmoqda" },
  { n: "03", title: "Tayyor", text: "Hisobot ochiladi va tarixda saqlanadi.", badge: "ok", label: "Tayyor" },
] as const;

const INTEGRITY_PRINCIPLES = [
  { n: "01", title: "O‘xshashlik — hali plagiat emas", text: "Foiz yo‘nalish beradi, hukm chiqarmaydi. To‘g‘ri rasmiylashtirilgan iqtibos — ilmiy odob." },
  { n: "02", title: "Manbani ko‘rsating", text: "Har bir g‘oya, raqam va iqtibos o‘z muallifiga ega. Havola — hurmat belgisi." },
  { n: "03", title: "O‘z ovozingiz bilan yozing", text: "Parafraz — so‘zlarni almashtirish emas, fikrni tushunib, qayta ifodalash." },
];

const CORPUS_CATEGORIES = [
  { title: "Dissertatsiyalar", text: "Magistrlik va doktorlik ishlari", icon: <IconGraduationCap className="ic ic-24" />, style: { background: "var(--lapis-600)", color: "#fff" } },
  { title: "Ilmiy maqolalar", text: "Jurnal va konferensiya nashrlari", icon: <IconFileDocx className="ic ic-24" />, style: { background: "var(--ink-25)", border: "1px solid var(--border-subtle)", color: "var(--text-primary)" }, iconLight: true },
  { title: "O‘quv adabiyotlari", text: "Darslik va qo‘llanmalar", icon: <IconBookOpen className="ic ic-24" />, style: { background: "var(--firuza-50)", border: "1px solid var(--firuza-100)", color: "var(--firuza-700)" }, iconLight: true },
  { title: "Bitiruv va kurs ishlari", text: "Talabalar tadqiqotlari", icon: <IconDatabase className="ic ic-24" />, style: { background: "var(--ink-950)", color: "#fff" } },
];

const STATS = ["Tekshirilgan hujjatlar", "Korpusdagi ilmiy ishlar", "Ulangan kafedralar", "Faol foydalanuvchilar"];

const FAQ_ITEMS = [
  { q: "Hisobni qanday olaman?", a: "Tizimda ro‘yxatdan o‘tish yo‘q. Hisob universitet administratori tomonidan yaratiladi — login va vaqtinchalik parolni kafedrangiz yoki axborot texnologiyalari bo‘limidan oling." },
  { q: "Qaysi fayllarni tekshirish mumkin?", a: "DOCX va PDF formatidagi hujjatlar, 20 MB gacha. Skanerlangan (rasm ko‘rinishidagi) PDF fayllarda matn aniqlanmasligi mumkin." },
  { q: "O‘xshashlik foizi plagiat degani emasmi?", a: "Yo‘q. Foiz matnning qancha qismi boshqa manbalarga mos kelishini ko‘rsatadi — bunga to‘g‘ri rasmiylashtirilgan iqtiboslar va umumiy iboralar ham kiradi. Yakuniy xulosani ilmiy rahbar yoki komissiya qiladi." },
  { q: "Hisobotimni kim ko‘ra oladi?", a: "Faqat siz. Har bir foydalanuvchi faqat o‘z tekshiruvlari va hisobotlarini ko‘radi — bu administratorlarga ham tegishli." },
  { q: "Korpusga hujjatlar qanday qo‘shiladi?", a: "Maxsus ruxsat berilgan ustozlar hujjatni korpusga taklif qiladi, kafedra mudiri yoki administrator uni ko‘rib chiqib tasdiqlaydi yoki rad etadi." },
];

function LoginCta({ size = "lg", compact, style }: { size?: "lg" | "sm"; compact?: boolean; style?: React.CSSProperties }) {
  return (
    <Link className={`btn btn-primary${size === "sm" ? " btn-sm" : " btn-lg"}`} href="/login" style={style}>
      {compact ? "Kirish" : <>Tizimga kirish<IconArrowRight className="ic" /></>}
    </Link>
  );
}

function Header() {
  return (
    <header style={{ position: "sticky", top: 0, zIndex: 20, background: "rgba(255,255,255,.86)", backdropFilter: "saturate(1.4) blur(14px)", borderBottom: "1px solid var(--border-subtle)" }}>
      <div style={{ ...CONTAINER, height: 72, display: "flex", alignItems: "center", gap: 24 }}>
        <Link href="/" aria-label="Antiplagiat"><span style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
          <LogoMark size={30} /><Wordmark size={22} />
        </span></Link>
        <nav className="hide-md" style={{ display: "flex", gap: 4, flex: 1 }} aria-label="Bo‘limlar">
          {NAV_LINKS.map(link => <a key={link.href} className="btn btn-ghost btn-sm" href={link.href} style={{ fontWeight: 500 }}>{link.label}</a>)}
        </nav>
        <span className="show-md" style={{ flex: 1 }} />
        <span className="hide-sm"><LoginCta /></span>
        <span className="show-sm"><LoginCta size="sm" compact /></span>
      </div>
    </header>
  );
}

function Hero() {
  return (
    <section className="bg-girih-light" style={{ background: "var(--lapis-950)", color: "#fff", position: "relative", overflow: "hidden" }}>
      <div style={{ position: "absolute", width: 900, height: 900, borderRadius: "50%", background: "radial-gradient(closest-side,rgba(60,92,219,.5),rgba(60,92,219,0))", right: -280, top: -320 }} aria-hidden="true" />
      <div style={{ ...CONTAINER, position: "relative", display: "flex", gap: 56, alignItems: "center", flexWrap: "wrap", paddingTop: 96, paddingBottom: 104 }}>
        <div style={{ flex: "1 1 480px", minWidth: 0, display: "flex", flexDirection: "column", gap: 28 }}>
          <span style={{ display: "inline-flex", alignSelf: "flex-start", gap: 10, alignItems: "center", padding: "6px 14px 6px 6px", borderRadius: 999, background: "rgba(255,255,255,.08)", boxShadow: "inset 0 0 0 1px rgba(255,255,255,.14)" }}>
            <span className="t-labs" style={{ padding: "2px 8px", borderRadius: 999, background: "var(--oltin-400)", color: "var(--lapis-950)" }}>[Universitet nomi]</span>
            <span className="t-labs" style={{ color: "var(--lapis-200)" }}>Akademik halollik tizimi</span>
          </span>
          <h1 className="t-d2xl balance" style={{ color: "#fff" }}>Har bir ilmiy ish&nbsp;— o‘z muallifining ovozi.</h1>
          <p className="t-bl pretty" style={{ color: "var(--lapis-200)", maxWidth: 560, fontSize: 18, lineHeight: "30px" }}>
            Antiplagiat talaba va o‘qituvchilarning ishlarini universitet korpusi va qo‘shimcha manbalar bilan solishtiradi, mos kelgan parchalarni esa foiz va aniq joyi bilan ko‘rsatadi.
          </p>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
            <LoginCta style={{ background: "#fff", color: "var(--lapis-800)" }} />
            <a className="btn btn-lg" href="#how" style={{ color: "#fff", boxShadow: "inset 0 0 0 1px rgba(255,255,255,.25)" }}>Qanday ishlaydi</a>
          </div>
          <p className="t-bs" style={{ color: "var(--lapis-300)", display: "flex", gap: 8, alignItems: "center" }}>
            <IconLock className="ic ic-16" />Hisoblar universitet administratori tomonidan beriladi.
          </p>
        </div>
        <div style={{ flex: "1 1 480px", minWidth: 0, display: "flex", justifyContent: "center" }}>
          <div style={{ position: "relative", width: "100%", maxWidth: 540 }} aria-hidden="true">
            <div style={{ position: "relative" }}>
              <div style={{ background: "#fff", color: "var(--text-primary)", borderRadius: 20, boxShadow: "0 40px 80px -24px rgba(0,0,0,.55),0 0 0 1px rgba(255,255,255,.1)", overflow: "hidden" }}>
                <div style={{ display: "flex", gap: 8, alignItems: "center", padding: "14px 18px", borderBottom: "1px solid var(--border-subtle)", background: "var(--ink-25)" }}>
                  <span style={{ width: 10, height: 10, borderRadius: "50%", background: "var(--ink-200)" }} />
                  <span style={{ width: 10, height: 10, borderRadius: "50%", background: "var(--ink-200)" }} />
                  <span style={{ width: 10, height: 10, borderRadius: "50%", background: "var(--ink-200)" }} />
                  <span className="t-monos c-3" style={{ marginLeft: 10 }}>Tekshiruv hisoboti</span>
                </div>
                <div style={{ padding: 24, display: "flex", gap: 22, alignItems: "center", borderBottom: "1px solid var(--border-subtle)" }}>
                  <div className="ring" style={{ width: 112, height: 112 }}>
                    <svg viewBox="0 0 148 148">
                      <circle cx="74" cy="74" r="64" fill="none" stroke="var(--ink-100)" strokeWidth="14" />
                      <circle className="arc" cx="74" cy="74" r="64" fill="none" stroke="var(--amber-500)" strokeWidth="14" strokeLinecap="round" strokeDasharray="94.1 402.12" />
                    </svg>
                    <div className="val"><span className="t-numm tnum" style={{ fontSize: 22 }}>23,4%</span></div>
                  </div>
                  <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 10, minWidth: 0 }}>
                    <span className="t-h6">Kurs ishi — Raqamli iqtisodiyotda blokcheyn</span>
                    <div className="split" style={{ height: 8 }}>
                      <span style={{ width: "8%", background: "var(--hl-1)" }} /><span style={{ width: "5%", background: "var(--hl-2)" }} />
                      <span style={{ width: "4%", background: "var(--hl-3)" }} /><span style={{ width: "6%", background: "var(--hl-4)" }} />
                      <span style={{ flex: 1, background: "var(--firuza-300)" }} />
                    </div>
                    <span className="t-cap c-3">Original matn 76,6% · 6 manba</span>
                  </div>
                </div>
                <ul style={{ padding: 10, listStyle: "none", margin: 0 }}>
                  {[
                    { sw: "var(--hl-1)", label: "Magistrlik dissertatsiyasi · 2024", pct: "8,2%", on: true },
                    { sw: "var(--hl-2)", label: "O‘quv qo‘llanma · 2022", pct: "5,1%" },
                    { sw: "var(--hl-3)", label: "Ilmiy maqola · 2023", pct: "4,3%" },
                  ].map(row => (
                    <li key={row.label} style={{ display: "flex", gap: 12, alignItems: "center", padding: "10px 12px", borderRadius: 10, background: row.on ? "var(--ink-25)" : undefined }}>
                      <span style={{ width: 10, height: 10, borderRadius: 3, background: row.sw }} />
                      <span className="t-bs c-1" style={{ flex: 1 }}>{row.label}</span>
                      <span className="t-mono" style={{ fontWeight: 600 }}>{row.pct}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="hide-sm" style={{ position: "absolute", left: -28, bottom: -26, background: "#fff", borderRadius: 14, padding: "12px 16px", boxShadow: "var(--sh-xl)", display: "flex", gap: 12, alignItems: "center" }}>
                <span style={{ width: 36, height: 36, borderRadius: 10, background: "var(--green-50)", color: "var(--green-600)", display: "flex", alignItems: "center", justifyContent: "center" }}>
                  <IconCheckCircle className="ic" />
                </span>
                <span style={{ display: "flex", flexDirection: "column" }}>
                  <span className="t-lab c-1">Tekshiruv yakunlandi</span>
                  <span className="t-cap c-3">Hisobot tayyor</span>
                </span>
              </div>
            </div>
            <p className="t-cap" style={{ color: "var(--lapis-300)", marginTop: 44, textAlign: "right" }}>Interfeys namunasi · ma’lumotlar shartli</p>
          </div>
        </div>
      </div>
    </section>
  );
}

function TrustStrip() {
  return (
    <section style={{ borderBottom: "1px solid var(--border-subtle)", background: "#fff" }}>
      <div style={{ ...CONTAINER, display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(300px,100%),1fr))" }}>
        {TRUST_ITEMS.map(item => (
          <div key={item.title} style={{ display: "flex", gap: 16, padding: "36px 28px 36px 0" }}>
            <span style={{ width: 44, height: 44, borderRadius: 12, background: "var(--lapis-50)", color: "var(--lapis-600)", display: "flex", alignItems: "center", justifyContent: "center", flex: "none" }}>{item.icon}</span>
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <h3 className="t-h5">{item.title}</h3>
              <p className="t-b c-2 pretty">{item.text}</p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function HowItWorks() {
  return (
    <section id="how" style={{ padding: "112px 0", background: "var(--bg-canvas)" }}>
      <div style={{ ...CONTAINER, display: "flex", flexDirection: "column", gap: 56 }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 32, flexWrap: "wrap", alignItems: "flex-end" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 640 }}>
            <span className="t-over c-brand">Qanday ishlaydi</span>
            <h2 className="t-dl balance">Uch qadam — yuklashdan dalillangan hisobotgacha</h2>
          </div>
          <p className="t-bl c-2 pretty" style={{ maxWidth: 420 }}>Tekshiruv holati har bosqichda ko‘rinadi: navbatda, tekshirilmoqda, tayyor. Natija tarixda saqlanadi.</p>
        </div>
        <ol style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(320px,100%),1fr))", gap: 20, listStyle: "none", margin: 0, padding: 0 }}>
          {STEPS.map(step => (
            <li key={step.n} className="card" style={{ padding: 32, display: "flex", flexDirection: "column", gap: 20, position: "relative", overflow: "hidden" }}>
              <span className="t-numl" style={{ position: "absolute", right: 24, top: 18, color: "var(--lapis-100)" }}>{step.n}</span>
              <span style={{ width: 52, height: 52, borderRadius: 14, background: "var(--lapis-600)", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", boxShadow: "0 12px 24px -10px rgba(42,69,191,.6)" }}>{step.icon}</span>
              <h3 className="t-h3">{step.title}</h3>
              <p className="t-b c-2 pretty">{step.text}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function FeaturesBento() {
  return (
    <section id="features" style={{ padding: "112px 0", background: "#fff" }}>
      <div style={{ ...CONTAINER, display: "flex", flexDirection: "column", gap: 56 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 720 }}>
          <span className="t-over c-brand">Imkoniyatlar</span>
          <h2 className="t-dl balance">Har bir rol uchun — kerakli vosita, ortiqchasisiz</h2>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(340px,100%),1fr))", gap: 20 }}>
          <article className="card span-2" style={{ gridColumn: "span 2", padding: 0, display: "flex", flexWrap: "wrap", overflow: "hidden", minHeight: 360, maxWidth: "100%" }}>
            <div style={{ flex: "1 1 320px", padding: 36, display: "flex", flexDirection: "column", gap: 14, justifyContent: "center" }}>
              <span className="role role-talaba" style={{ alignSelf: "flex-start" }}>Barcha foydalanuvchilar</span>
              <h3 className="t-h2">Ranglar bilan so‘zlaydigan hisobot</h3>
              <p className="t-b c-2 pretty">Har bir manba o‘z rangiga ega. Manbani bosing — matnda faqat unga tegishli parchalar qoladi. O‘xshash va original matn ulushi bir qarashda ko‘rinadi.</p>
            </div>
            <div className="bg-girih-soft" style={{ flex: "1 1 360px", background: "var(--lapis-25)", padding: 36, display: "flex", alignItems: "center", justifyContent: "center", borderLeft: "1px solid var(--border-subtle)" }}>
              <div style={{ width: "100%", maxWidth: 420, background: "#fff", borderRadius: 16, boxShadow: "var(--sh-xl)", padding: 22, display: "flex", flexDirection: "column", gap: 16 }} aria-hidden="true">
                <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                  <span className="t-labs c-3">Hujjat matni</span><span style={{ flex: 1 }} /><span className="badge badge-warn">23,4%</span>
                </div>
                <p style={{ font: "400 15px/27px var(--font-serif)", color: "var(--text-primary)" }}>
                  Mazkur texnologiyaning iqtisodiy ahamiyati, avvalo, vositachilar sonini qisqartirish bilan bog‘liq.{" "}
                  <mark className="mark m2">An’anaviy tizimda har bir to‘lov bank va kliring markazi orqali o‘tadi.<sup>2</sup></mark>{" "}
                  Blokcheyn asosidagi tizimlarda ishtirokchilar bevosita hisob-kitob qiladi.{" "}
                  <mark className="mark m3">Asosiy afzalliklar — shaffoflik va ma’lumotlar yaxlitligi.<sup>3</sup></mark>
                </p>
                <div className="split" style={{ height: 8 }}>
                  <span style={{ width: "8%", background: "var(--hl-1)" }} /><span style={{ width: "5%", background: "var(--hl-2)" }} />
                  <span style={{ width: "4%", background: "var(--hl-3)" }} /><span style={{ width: "3%", background: "var(--hl-4)" }} />
                  <span style={{ flex: 1, background: "var(--firuza-300)" }} />
                </div>
              </div>
            </div>
          </article>
          <article className="card" style={{ padding: 32, display: "flex", flexDirection: "column", gap: 14 }}>
            <span className={`role ${ROLE_CARDS[0]!.cls}`} style={{ alignSelf: "flex-start" }}>{ROLE_CARDS[0]!.tag}</span>
            <h3 className="t-h4">{ROLE_CARDS[0]!.title}</h3>
            <p className="t-b c-2 pretty">{ROLE_CARDS[0]!.text}</p>
            <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 8 }}>
              {[
                { label: "Kurs ishi · 1-bob", cls: "sim-mid", w: "37%", pct: "23,4%" },
                { label: "Mustaqil ish", cls: "sim-low", w: "14%", pct: "8,6%" },
                { label: "BMI · 2-bob", cls: "sim-high", w: "67%", pct: "41,8%" },
              ].map(row => (
                <div key={row.label} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 12px", borderRadius: 10, background: "var(--ink-25)", border: "1px solid var(--border-subtle)" }}>
                  <span className="t-bs c-1">{row.label}</span>
                  <span className={`sim ${row.cls}`}><span className="sim-track"><span className="sim-fill" style={{ width: row.w }} /></span>{row.pct}</span>
                </div>
              ))}
            </div>
          </article>
          {ROLE_CARDS.slice(1).map(card => (
            <article key={card.title} className="card" style={{ padding: 32, display: "flex", flexDirection: "column", gap: 14 }}>
              <span className={`role ${card.cls}`} style={{ alignSelf: "flex-start" }}>{card.tag}</span>
              <h3 className="t-h4">{card.title}</h3>
              <p className="t-b c-2 pretty">{card.text}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

function ProcessStatus() {
  return (
    <section style={{ padding: "112px 0", background: "var(--bg-canvas)", borderTop: "1px solid var(--border-subtle)" }}>
      <div style={{ ...CONTAINER, display: "flex", gap: 64, flexWrap: "wrap", alignItems: "center" }}>
        <div style={{ flex: "1 1 380px", display: "flex", flexDirection: "column", gap: 16 }}>
          <span className="t-over c-brand">Tekshirish jarayoni</span>
          <h2 className="t-dl balance">Holat doim ko‘rinadi</h2>
          <p className="t-bl c-2 pretty">Sahifani yopsangiz ham tekshiruv davom etadi. Natija tayyor bo‘lgach, u «Tekshiruvlar tarixi»da paydo bo‘ladi.</p>
        </div>
        <ol className="card" style={{ flex: "1 1 480px", padding: 12, listStyle: "none", margin: 0 }}>
          {PROCESS_STEPS.map((step, i) => (
            <li key={step.n} style={{ display: "flex", gap: 16, alignItems: "center", padding: "18px 20px", borderTop: i > 0 ? "1px solid var(--border-subtle)" : undefined }}>
              <span className="t-monos c-3" style={{ width: 24 }}>{step.n}</span>
              <span style={{ flex: 1, display: "flex", flexDirection: "column", gap: 2 }}>
                <span className="t-h6">{step.title}</span>
                <span className="t-bs c-2">{step.text}</span>
              </span>
              <span className={`badge${step.badge === "ok" ? " badge-ok" : step.badge === "info-pulse" ? " badge-info badge-pulse" : ""}`}>
                <span className="dot" />{step.label}
              </span>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function Integrity() {
  return (
    <section id="integrity" className="bg-girih-light" style={{ padding: "120px 0", background: "var(--lapis-950)", color: "#fff" }}>
      <div style={{ ...CONTAINER, display: "flex", flexDirection: "column", gap: 64 }}>
        <figure style={{ display: "flex", flexDirection: "column", gap: 24, maxWidth: 900, margin: 0 }}>
          <span style={{ color: "var(--oltin-400)", display: "flex" }}><IconQuote className="ic ic-24" /></span>
          <blockquote className="balance" style={{ margin: 0, font: "400 44px/54px var(--font-serif)", letterSpacing: "-.01em", color: "#fff" }}>
            Akademik halollik — ilm-fanga ishonchning poydevori. Biz bu ishonchni har bir ishda himoya qilamiz.
          </blockquote>
          <figcaption className="t-bs" style={{ color: "var(--lapis-300)" }}>— Antiplagiat tamoyili</figcaption>
        </figure>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(300px,100%),1fr))", gap: 1, background: "rgba(255,255,255,.12)", borderRadius: 20, overflow: "hidden" }}>
          {INTEGRITY_PRINCIPLES.map(p => (
            <div key={p.n} style={{ padding: 32, background: "var(--lapis-950)", display: "flex", flexDirection: "column", gap: 12 }}>
              <span className="t-monos" style={{ color: "var(--oltin-400)" }}>{p.n}</span>
              <h3 className="t-h4" style={{ color: "#fff" }}>{p.title}</h3>
              <p className="t-b pretty" style={{ color: "var(--lapis-200)" }}>{p.text}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function CorpusCategories() {
  return (
    <section style={{ padding: "112px 0", background: "#fff" }}>
      <div style={{ ...CONTAINER, display: "flex", flexDirection: "column", gap: 48 }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 32, flexWrap: "wrap", alignItems: "flex-end" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 640 }}>
            <span className="t-over c-brand">Ilmiy faoliyat va nashrlar</span>
            <h2 className="t-dl balance">Korpus — universitet ilmiy merosi</h2>
          </div>
          <p className="t-bl c-2 pretty" style={{ maxWidth: 440 }}>Kafedralar tomonidan tasdiqlangan ishlar keyingi avlod tadqiqotlarini tekshirishda manba bo‘lib xizmat qiladi.</p>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(260px,100%),1fr))", gap: 16 }}>
          {CORPUS_CATEGORIES.map(cat => (
            <div key={cat.title} style={{ borderRadius: 20, padding: 28, minHeight: 240, display: "flex", flexDirection: "column", justifyContent: "space-between", ...cat.style }}>
              <span style={{ width: 48, height: 48, borderRadius: 14, display: "flex", alignItems: "center", justifyContent: "center", background: cat.iconLight ? "#fff" : "rgba(255,255,255,.14)", border: cat.iconLight ? "1px solid var(--border-default)" : undefined }}>{cat.icon}</span>
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <h3 className="t-h4">{cat.title}</h3>
                <p className="t-bs" style={{ opacity: .8 }}>{cat.text}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function Stats() {
  return (
    <section style={{ padding: "88px 0", background: "var(--bg-canvas)", borderTop: "1px solid var(--border-subtle)", borderBottom: "1px solid var(--border-subtle)" }}>
      <div style={{ ...CONTAINER, display: "flex", flexDirection: "column", gap: 32 }}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(240px,100%),1fr))", gap: 24 }}>
          {STATS.map(label => (
            <div key={label} style={{ display: "flex", flexDirection: "column", gap: 8, paddingLeft: 20, borderLeft: "2px solid var(--lapis-200)" }}>
              <span className="t-numl c-3" style={{ letterSpacing: ".02em" }}>[ 0 000 ]</span>
              <span className="t-lab c-2">{label}</span>
            </div>
          ))}
        </div>
        <p className="t-cap c-3" style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <IconInfo className="ic ic-14" />Ko‘rsatkichlar tizim ishga tushgach haqiqiy ma’lumotlar bilan almashtiriladi.
        </p>
      </div>
    </section>
  );
}

function Faq() {
  const [open, setOpen] = useState(0);
  return (
    <section id="faq" style={{ padding: "112px 0", background: "#fff" }}>
      <div style={{ ...CONTAINER, display: "flex", gap: 64, flexWrap: "wrap" }}>
        <div style={{ flex: "1 1 320px", display: "flex", flexDirection: "column", gap: 14 }}>
          <span className="t-over c-brand">Savollar</span>
          <h2 className="t-dl balance">Ko‘p beriladigan savollar</h2>
          <p className="t-bl c-2 pretty">Javob topmadingizmi? Pastdagi aloqa ma’lumotlari orqali murojaat qiling.</p>
        </div>
        <div style={{ flex: "999 1 560px", minWidth: 0, borderTop: "1px solid var(--border-default)" }}>
          {FAQ_ITEMS.map((item, i) => {
            const isOpen = open === i;
            const panelId = `faq-panel-${i}`;
            return (
              <div key={item.q} style={{ borderBottom: "1px solid var(--border-default)" }}>
                <button type="button" onClick={() => setOpen(isOpen ? -1 : i)} aria-expanded={isOpen} aria-controls={panelId}
                  style={{ width: "100%", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 24, padding: "24px 0", background: "none", border: 0, cursor: "pointer", textAlign: "left" }}>
                  <span className="t-h5 c-1">{item.q}</span>
                  <span style={{ width: 32, height: 32, borderRadius: "50%", border: "1px solid var(--border-default)", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--icon-strong)", flex: "none", transition: "transform var(--dur-base) var(--ease-standard)", transform: isOpen ? "rotate(180deg)" : undefined }}>
                    <IconChevronDown className="ic ic-16" />
                  </span>
                </button>
                {isOpen && <p id={panelId} className="t-bl c-2 pretty" style={{ padding: "0 56px 24px 0", maxWidth: 760, animation: "ap-fade var(--dur-base) var(--ease-enter)" }}>{item.a}</p>}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function CtaBand() {
  return (
    <section id="contact" style={{ padding: "0 0 112px", background: "#fff" }}>
      <div style={CONTAINER}>
        <div className="bg-girih-light" style={{ borderRadius: 28, background: "var(--lapis-600)", color: "#fff", padding: 56, display: "flex", gap: 48, flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", position: "relative", overflow: "hidden" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 560, position: "relative" }}>
            <h2 className="t-dl balance" style={{ color: "#fff" }}>Ishingizni ishonch bilan topshiring</h2>
            <p className="t-bl" style={{ color: "var(--lapis-100)" }}>Universitet hisobingiz bilan kiring va birinchi tekshiruvni boshlang.</p>
          </div>
          <LoginCta style={{ background: "#fff", color: "var(--lapis-800)", position: "relative" }} />
        </div>
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer style={{ background: "var(--ink-950)", color: "var(--ink-300)", padding: "72px 0 40px" }}>
      <div style={{ ...CONTAINER, display: "flex", flexDirection: "column", gap: 48 }}>
        <div style={{ display: "flex", gap: 48, flexWrap: "wrap", justifyContent: "space-between" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 16, maxWidth: 360 }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
              <LogoMark size={30} onDark /><span style={{ display: "flex", flexDirection: "column", gap: 1 }}>
                <Wordmark onDark size={22} />
                <span className="t-over" style={{ fontSize: 9, lineHeight: "12px", letterSpacing: ".14em", color: "var(--text-inverse-muted)" }}>Akademik halollik platformasi</span>
              </span>
            </span>
            <p className="t-bs pretty" style={{ color: "var(--ink-400)" }}>[Universitet nomi] ilmiy ishlarining originalligini tekshirish tizimi.</p>
          </div>
          <ul style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(220px,100%),1fr))", gap: 28, flex: "1 1 320px", minWidth: 0, maxWidth: 760, listStyle: "none", margin: 0, padding: 0 }}>
            <li style={{ display: "flex", gap: 12 }}>
              <span style={{ color: "var(--oltin-400)", display: "flex", marginTop: 2 }}><IconMapPin className="ic ic-16" /></span>
              <span style={{ display: "flex", flexDirection: "column", gap: 4 }}><span className="t-labs" style={{ color: "var(--ink-400)" }}>Manzil</span><span className="t-bs" style={{ color: "#fff" }}>[Universitet manzili]</span></span>
            </li>
            <li style={{ display: "flex", gap: 12 }}>
              <span style={{ color: "var(--oltin-400)", display: "flex", marginTop: 2 }}><IconMail className="ic ic-16" /></span>
              <span style={{ display: "flex", flexDirection: "column", gap: 4 }}><span className="t-labs" style={{ color: "var(--ink-400)" }}>E-pochta</span><span className="t-bs" style={{ color: "#fff" }}>[antiplagiat@universitet.uz]</span></span>
            </li>
            <li style={{ display: "flex", gap: 12 }}>
              <span style={{ color: "var(--oltin-400)", display: "flex", marginTop: 2 }}><IconBuilding className="ic ic-16" /></span>
              <span style={{ display: "flex", flexDirection: "column", gap: 4 }}><span className="t-labs" style={{ color: "var(--ink-400)" }}>Mas’ul bo‘lim</span><span className="t-bs" style={{ color: "#fff" }}>[Axborot texnologiyalari markazi, xona]</span></span>
            </li>
          </ul>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 16, flexWrap: "wrap", paddingTop: 24, borderTop: "1px solid var(--ink-800)" }}>
          <span className="t-cap">© 2026 [Universitet nomi]. Barcha huquqlar himoyalangan.</span>
          <Link className="t-cap" href="/login" style={{ color: "var(--ink-300)" }}>Tizimga kirish</Link>
        </div>
      </div>
    </footer>
  );
}

/** Public marketing page shown at `/` to a logged-out visitor. Mirrors
 * `screens/Landing.html` — `account-shell.tsx` renders this in place of the
 * Login form only for the root path; every other path still shows Login
 * directly, unchanged from before this page existed. */
export default function Landing() {
  return (
    <div style={{ background: "#fff" }}>
      <Header />
      <main>
        <Hero />
        <TrustStrip />
        <HowItWorks />
        <FeaturesBento />
        <ProcessStatus />
        <Integrity />
        <CorpusCategories />
        <Stats />
        <Faq />
        <CtaBand />
      </main>
      <Footer />
    </div>
  );
}
