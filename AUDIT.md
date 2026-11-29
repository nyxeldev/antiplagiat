# AUDIT — `feature/penpot-restyle`

Sana: 2026-11-29. Baza branch: `design/antiplagiat-v1-migration` (14 commit, push qilinmagan).

## 0. Eng muhim topilma: brief eskirgan edi

`antiplagiat-restyle/` papkasidagi topshiriq (`README.md`, `MIGRATION.md`) `feature/roles-phase1-admin-panel`
holatiga (25.11.2026) qarab yozilgan — "to'q grafit fon + emerald aksent" boshlang'ich kodga mo'ljallangan.
Shu orada, alohida va ancha boy manba (`antiplagiat-design/` — HTML/CSS/screenshot eksport) asosida butun
frontend allaqachon och/lapis/girih dizayniga ko'chirilgan edi (`design/antiplagiat-v1-migration`, 14 commit).

Tekshirib tasdiqlandi: brief nom bilan ko'rsatgan fayllar (`ui/ui.module.css`, `report.module.css`,
`ui/brand.tsx`, `ui/Metric.tsx`) loyihada endi mavjud emas yoki boshqa nom bilan (`ui/primitives.module.css`)
qayta tashkil etilgan.

Foydalanuvchi bilan tasdiqlangan qarorlar:
- `feature/penpot-restyle` — `design/antiplagiat-v1-migration` ustiga quriladi (boshidan emas).
- Live Penpot fayli ustuvor, lekin **Penpot plagin tabi butun sessiya davomida suspend holatida edi**
  ("no heartbeat" xatosi, foydalanuvchi fizik ravishda tab'ni faollashtirmaguncha tuzatib bo'lmaydi) —
  shuning uchun amalda statik `antiplagiat-restyle/` fayllari ishlatildi.

## 1. Token/komponent arxitekturasi — ~90% mos

`app/tokens.css`dagi primitiv ramkalar (`--ink-*`, `--lapis-*`, `--firuza-*`, `--green-*`, `--amber-*`,
`--red-*`, `--oltin-*`) va semantik tokenlar (`--bg-canvas`, `--bg-surface`, `--bg-brand`,
`--text-primary/secondary/tertiary`, `--border-subtle/default/strong/focus`, `--sim-low/mid/high`,
`--hl-1..6`) MIGRATION.md §3'dagi jadval bilan deyarli bit-ma-bit mos — bir xil nomlar, bir xil hex
qiymatlar. Button (6 variant×3 size), Input, Alert, Card, Badge (6 tone), Dropzone, Dialog, Skeleton,
Tabs, Checkbox, Radio, Switch, Progress, Toast — barchasi allaqachon mavjud va ishlaydi.

**Harakat qilinmadi** — chunki qilinadigan narsa yo'q edi.

## 2. Haqiqiy farqlar — nima tuzatildi

| # | Nima | Holat |
|---|---|---|
| 1 | `--font-serif`: Newsreader → Lora | **tuzatildi** — `3645629` da. Google Fonts import yangilandi, 9 ta endi ma'nosiz `font-variation-settings:'opsz'` deklaratsiyasi olib tashlandi. Foydalanuvchi tasdiqlagan (ekranga allaqachon tasdiqlangan Newsreader'dan chetga chiqishni bilib turib). |
| 2 | Toast primitive | **tuzatildi** — `1613b5f` da. `ToastProvider`/`useToast` qo'shildi (`app/ui/Toast.tsx`), `layout.tsx`ga global ulandi. Mavjud `.toast`/`.toast-dark` CSS (ikkala dizayn manbasida ham mustaqil ravishda talab qilingan — `antiplagiat-design/screens/Comp-Feedback.html`da ham xuddi shu struktura) qayta ishlatildi. Brauzerda vizual tekshirildi: success+action, error, dark — barchasi to'g'ri render bo'ldi, stack bottom-right. **Mobil bug topildi va tuzatildi**: toast'ning `bottom:16` fiksatsiyasi 68px balandlikdagi `.tabbar` bilan qoplanar edi — `.toast-wrap` klassi qo'shildi, ≤639px'da `bottom:84px`ga ko'tarildi. Faqat primitive qurildi — mavjud Alert-asosidagi feedback oqimlari qayta ulanmadi (foydalanuvchi tanlovi). |
| 3 | Dark theme toggle | **tuzatilmadi — sabab: manba yo'q.** Na `antiplagiat-design`, na statik restyle fayllar, na (suspend bo'lgani sababli) Penpot qorong'i rejim rang qiymatlarini bermaydi. Loyihaning "hech qachon manbasiz hex yozma" qoidasiga ko'ra, to'qima ranglarni o'ylab topish noto'g'ri bo'lar edi. Foydalanuvchi: "hozircha o'tkazib yuborish" tanladi. |

## 3. Kelishmovchiliklar — joriy holat saqlandi

| # | Nima | Qaror |
|---|---|---|
| 4 | Landing sahifa | Brief: "QILMA, login to'g'ridan-to'g'ri ochilsin". Lekin `design/antiplagiat-v1-migration`da allaqachon to'liq qurilgan, screenshot bilan tasdiqlangan Landing sahifa bor edi (`fb55e3a`). **Foydalanuvchiga savol berildi — javob: saqlab qolish.** Brief ko'rsatmasi noldan qurish uchun yozilgan, mavjud ishni olib tashlash uchun emas. |
| 5 | Mark-highlighting uslubi | Brief tavsifi: faqat rang+underline. Joriy amalga oshirish: yumshoq fon (`--hl-N-bg`) + pastki chiziq (`box-shadow inset`) + raqamli superscript. Allaqachon `antiplagiat-design` screenshotlariga qarshi pixel-tekshirilgan. **O'zgartirilmadi** — past ishonch bilan konflikt, lekin tasdiqlangan natija ustunroq. |
| 6 | Breakpoint 1023px vs 1024px | Brief eslatmasi — 1px farq, test qilingan kengliklarning (1920/1440/1280/768/390) hech birida ko'rinmaydi. **O'zgartirilmadi** — amaliy ta'siri yo'q. |
| 7 | `RoleBadge` umumiy komponent | Brief §4.6 — alohida eksport qilingan komponent so'raydi. Ekvivalent mantiq (`RoleTag` — `admin/page.tsx`, `ROLE_META` — `AppShell.tsx`) allaqachon ishlaydi, faqat umumiy componentga chiqarilmagan. **O'zgartirilmadi** — past-ustuvorlik, funksional ravishda yopilgan deb hisoblandi. |
| 8 | `app/config.ts` (10 ta tasdiqlanmagan qiymat) | Brief §8 — Penpotdagi tasdiqlanmagan savollar (bildirishnomalar, PDF eksport va h.k.) uchun. Loyihada ekvivalent haqiqiy noaniq-qiymat savollari allaqachon boshqa joyda hal qilingan (`app/format.ts`dagi `simBucket()` — frontend konstantasi, izoh bilan; `docs/decisions.md` §28). Penpot-ga xos 10 ta savol bu loyihaning haqiqiy funksiyalariga mos kelmaydi. **Qurilmadi** — soxta/chalkash `config.ts` yaratish o'rniga, bu yerda hujjatlashtirish ma'qul topildi. |

## 4. Texnik cheklov — Next.js xavfsizlik ogohlantirishi

`npm run build` birinchi chaqiruvda `Error [SecurityFatalError]` bilan to'xtaydi (Next.js 16.4.3'dagi
ma'lum zaiflik). Xuddi shu buyruqni qayta ishga tushirish orqali build davom etadi (faqat ogohlantirish
bilan). Versiya **yangilanmadi** — foydalanuvchi aniq ko'rsatmasi bo'yicha ("Versiyani O'ZING yangilama"),
va keyinchalik so'ralganda ham **"bugun kechqurun emas"** deb javob berdi — alohida vazifa sifatida qoldi.

## 5. Chegaralarga rioya qilindi

- `lib/`, `app/api/`, `AccountShell` sessiya/epoch mantiqi, `backend/` — tegilmadi.
- Rol ruxsatlari kengaytirilmadi.
- "Ro'yxatdan o'tish" havolasi qo'shilmadi.
- Xom HEX yozilmadi — faqat tokenlar orqali.
- Lorem Ipsum yo'q — barcha matn o'zbek tilida.
- `git push` qilinmadi — faqat lokal commitlar.

## 6. Lint/Typecheck/Build

Har bir commit'dan keyin tekshirildi: `npm run lint` (0 ogohlantirish), `npx tsc --noEmit` (xatosiz),
`npm run build` (security-gate retry bilan muvaffaqiyatli).
