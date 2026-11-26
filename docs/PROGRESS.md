# PROGRESS — dizayn migratsiyasi

Format: `[x]` tugadi, `[~]` boshlangan/qisman, `[ ]` boshlanmagan. Sessiya uzilsa, shu fayldan davom ettirish kerak.

## Faza 0 — Tadqiqot va reja
- [x] `antiplagiat-design/CLAUDE.md` o'qildi
- [x] `docs/DESIGN_SPEC.md` o'qildi (195 qator)
- [x] `design/antiplagiat.css` o'qildi (399 qator)
- [x] Backend chuqur tekshiruvi — 10 ochiq savolga javob (`GAP.md` §1)
- [x] `GAP.md`, `PLAN.md`, `PROGRESS.md` yozildi
- [x] `design/antiplagiat-v1-migration` branch yaratildi
- [ ] `design/tokens.json` o'qilmadi (CSS bilan bir xil ekanligi taxmin qilinadi — JSON format shart bo'lgandagina o'qiladi)
- [ ] `screens/Comp-*.html` namunalari hali ko'rilmadi (Faza 2da kerak bo'ladi)
- [ ] `source/*.dc.html` interaktiv logika hali ko'rilmadi (Faza 3 upload/filter/modal uchun kerak)
- [ ] `screenshots/` hali ko'rilmadi

## Faza 1 — Token va font qatlami (✅ tugadi)
- [x] `tokens.css` → `antiplagiat.css` token almashtirish (to'liq, token/klass nomlari saqlangan)
- [x] Font yuklash (Inter/Newsreader/JetBrains Mono — Google Fonts `@import`)
- [x] `frontend/public/assets/` — icons (69 dona)/logo/favicon/girih ko'chirildi
- [x] Global reset/utility klasslar (`.t-*`, `.c-*`, girih-fon utility'lari) — `antiplagiat.css`dan to'liq ko'chirildi
- [x] `globals.css`dagi eskirgan `var(--accent)` havolasi olib tashlandi; `layout.tsx`ga favicon qo'shildi
- [x] Build/lint tekshiruv: `npm run lint` va `npm run typecheck` ikkisi ham toza o'tdi
- [x] Brauzerda tekshiruv: dev server xatosiz ishga tushdi, yangi oq fon (`--bg-canvas`) qo'llanganini, font/asset so'rovlarida xatolik yo'qligini tasdiqladim (backend ishga tushirilmagani sababli `/auth/me` 502 qaytardi — bu kutilgan, Faza 1ga aloqasi yo'q)
- **Eslatma:** bu bosqichdan keyin mavjud sahifalar vizual jihatdan "buzilgan" ko'rinadi (eski `*.module.css`lar hali eski token nomlarini — `--bg-0`, `--accent`, `--sp-*` va h.k. — ishlatadi, ular endi mavjud emas). Bu kutilgan oraliq holat, Faza 2/3da har bir komponent/sahifa yangi klasslarga o'tkazilganda tuzatiladi.

## Faza 2 — Umumiy komponentlar (qisman tugadi)
- [x] Ikonkalar: `app/icons.tsx` to'liq qayta yozildi — `antiplagiat-design/assets/icons/*.svg`dan haqiqiy path-data bilan (69 fayldan mos kelgan ~45 tasi), `.ic`/`.ic-14/-16/-24` klasslari orqali o'lchamlanadi. `IconMonitor` — dizaynda ekvivalenti yo'q (faol sessiyalar ro'yxati uchun), qo'lda chizilgan holicha qoldirildi (izoh kodda). `IconFlask` ishlatilmagani uchun o'chirildi.
- [x] `ui/primitives.tsx` — Button/IconButton/Field/Input/PasswordInput/Select/Alert/Card/Badge/EmptyState/Skeleton/Avatar/Pagination to'liq `antiplagiat.css` klasslariga o'tkazildi (`.btn-*`, `.input`, `.field`, `.alert-*`, `.card`, `.badge-*`, `.empty`, `.skel`, `.avatar(+-lg/-sm)`, `.pager`). Ikki tomonlama (dark/light) `onLight` tushunchasi butunlay olib tashlandi — endi yagona oq fon tema (`GAP.md` §2), shu bilan bog'liq 24 ta chaqiruv joyi `corpus/page.tsx` va `report-view.tsx`da tozalandi.
- [x] `ui/Dialog.tsx` (`.overlay`/`.modal`/`.modal-hd/-bd/-ft`), `ui/Dropzone.tsx` (`.drop`+girih fon), `ui/FileItem.tsx` (`.file`/`.file-ic` — endi SVG ikonka emas, kengaytma matni), `ui/Tabs.tsx` (`.tabs`/`.tab` — CSS o'zi animatsiya qiladi, qo'lda framer-motion indikatori kerak emas) qayta yozildi.
- [x] Ishlatilmagan `ui/Metric.tsx` (hech qayerda import qilinmagan) va endi keraksiz `ui/ui.module.css` o'chirildi.
- [x] `account-shell.tsx`dagi sessiya-tekshiruv spinneri yangi `.spin`/`.spin-lg` CSS doirasiga o'tkazildi.
- [x] Lint + typecheck toza; brauzerda tekshirildi — login sahifasidagi Input/Button/Alert yangi dizayn bilan to'g'ri render bo'ldi (ko'k `.btn-primary`, qizil `.alert-err`, h.k.)
- [ ] `/dev/components` route — hali yaratilmagan
- [ ] `Comp-*.png` bilan rasman piksel solishtirish — hali qilinmagan (keyingi qadam)
- **Eslatma:** `.select`/`.menu` (custom dropdown-trigger) va `.steps`/`.step-dot` (vertikal progress-tracker) klasslari ataylab ishlatilmadi — mavjud `Select` komponenti native `<select>` bo'lib qolmoqda (`.input` o'rash bilan), `.steps` esa Faza 3da "Yangi tekshiruv" yuklash oqimi qurilganda kerak bo'ladi.

## Faza 3 — Sahifalar
- [x] Login — `app/login/Login.tsx`, `login.module.css`, yangi `LoginIllustration.tsx` (ikki hujjat kartasi + ulagich chiziqlar + "O'xshashlik 18%" pill, `screens/Login.html`dan aniq qiymatlar bilan), `LoginSuccess.tsx` (muvaffaqiyatli kirishdan keyingi qisqa "Xush kelibsiz" o'tish ekrani, `Login-Success.html` asosida, ~900ms’dan so'ng avtomatik davom etadi), yangi `app/logo.tsx` (logo-mark + wordmark, ikki rangli variant). Default/loading/error holatlari amalga oshirildi va brauzerda 1440×900 va 390×844’da `Login-Error-1440.png`/`Login-390.png`ga solishtirib tekshirildi — juda yaqin moslik (farq faqat quyida qayd etilgan "Bosh sahifa" havolasi). Lint+typecheck toza.
  - **Ataylab qoldirilgan farq:** yuqori o'ng burchakdagi "← Bosh sahifa" havolasi hali qo'shilmadi — u `Landing.html`ga ishora qiladi, Landing esa PLAN.md bo'yicha Faza 3ning oxirgi sahifasi va hali mavjud emas. Landing qurilganda bu havola qo'shiladi (`docs/GAP.md`ga ham qayd etildi).
  - Muvaffaqiyat (`LoginSuccess`) holati backend ishlamagani sababli real login bilan brauzerda sinalmadi — kod sharhi va mavjud primitivlar (Button/progress) orqali ishonchli, lekin hali jonli tasdiqlanmagan.
- [x] App shell — `app/shell/AppShell.tsx` va `app/shell/shell.module.css` to'liq qayta yozildi: `.app/.side/.side-logo/.nav-sec/.nav/.side-foot/.usercard/.main/.top/.content/.crumbs/.me/.tabbar` dizayn klasslariga o'tkazildi (eski `.layout/.sidebar/.navLink/...` CSS Module klasslari butunlay olib tashlandi). Rol-asosli `nav-sec` guruhlash (`Tekshiruv`/`Korpus`/`Boshqaruv`/`Hisob`) va breadcrumb (`Bosh sahifa`/`Tekshiruvlar tarixi`/`Korpus`/`Boshqaruv` ildizlari) `screens/NewCheck.html`, `Admin.html`, `CorpusSubmit.html`, `Report.html`, `Profile.html`, `History.html`dan tasdiqlangan qiymatlar bilan. Yangi `IconFilePlus` ikonka qo'shildi (`assets/icons/file-plus.svg`). `Avatar` komponenti ism-harflardan avtomatik bosh harf belgisi (initial) hisoblaydigan qilib kengaytirildi (`name` prop, ixtiyoriy `style` prop ham qo'shildi) — dizayndagi harf-avatar patterniga mos.
  - Mobil ≤639px pastki tab-bar: doimiy 3 band (Tekshiruv/Tarix/Profil) + qo'shimcha bo'limi bor rollar uchun 4-"Ko'proq" band, bosilganda `screens/MobileMenu.html`ga mos to'liq-ekran overlay (usercard + qo'shimcha nav-sec guruhlari + chiqish) ochiladi.
  - Planshet 640–1023px: sidebar yashirin, `.menu-btn` ☰ bosilganda sidebar kontenti suriluvchi overlay (drawer) sifatida ochiladi — bu holat uchun aniq ekran namunasi yo'q, oqilona qaror sifatida tanlandi (`docs/decisions.md` §26).
  - Bildirishnoma (bell) ikonka — avvalgi qarorga mos butunlay olib tashlandi; `.nav .count` pending-son badge va mobil subtitle ham hozircha qo'shilmadi (backendda aniq son yo'q — `docs/decisions.md` §26).
  - Lint+typecheck toza. Brauzerda tekshirildi: vaqtinchalik (committed emas, ishlatilgandan keyin butunlay bekor qilingan) `AppShell`ni real auth'siz render qiluvchi test marshruti orqali barcha 5 rol/sahifa holatini 1440×900, 900×800 (planshet drawer) va 390×844 (mobil + "Ko'proq" overlay)da tekshirdim — `NewCheck-1440.png`, `MobileMenu.html`, `Admin.html` bilan yaqin moslik.
- [x] Yangi tekshiruv — `app/comparison.tsx` to'liq qayta yozildi, mavjud funksional mantiq (hujjat+manba yuklash, `includeCorpus`/`morphAware` checkbox'lari, idempotency-key bilan `/compare`ga POST, 401→`useSessionExpired()`, fayl validatsiyasi) 100% saqlangan — faqat vizual qatlam almashtirildi. Yangi umumiy `app/format.ts` (`relativeDay`/`percent`/`simBucket`/`simFillPercent`/`fileSizeLabel`) qo'shildi, `report-view.tsx`/`history/page.tsx` shu yerdan import qiladi endi. `Dropzone`/`FileItem` kengaytirildi (badge/compact/error/icon/pattern va `statusLabel` prop'lari), yangi `Checkbox` primitivi (`ui/primitives.module.css`), `Disclosure`ning strelkasi real ikonkaga almashtirildi, `IconLayers`/`IconFileX` qo'shildi. Beshta mutual-eksklyuziv holat qurildi: bo'sh Dropzone, xato-fayl Dropzone, "Hujjat tayyor" forma kartasi, band (spinner) kartasi, yakunlangan xulosa kartasi. Lint+typecheck toza. Brauzerda (vaqtinchalik, committed emas, ishlatilgandan keyin bekor qilingan preview marshruti orqali) 1440×900 va 390×844'da barcha holatlar — bo'sh, xato-fayl (noto'g'ri kengaytma), tayyor-forma (haqiqiy checkbox holati bilan), band→xato (real `/compare` so'rovi tarmoq xatosi bilan qaytganda forma holati saqlanishi) — tasdiqlandi; backend ishlamagani sababli muvaffaqiyatli "Tekshiruv yakunlandi" kartasi faqat kod sharhi orqali tasdiqlangan.
  - **Ataylab qoldirilgan farqlar** (barchasi `docs/decisions.md` §26da batafsil): "Solishtiriladi" bloki dizaynda statik yorliq, bu yerda haqiqiy `includeCorpus`/`morphAware` checkbox; fayl holati "Yuklandi" emas "Tayyor" (sinxron so'rov sababli); fayl qatorida sahifa soni ko'rsatilmaydi (backend bermaydi); band holati dizayndagi soxta 4-bosqichli `.steps` ro'yxati o'rniga yagona honest spinner; yakunlanganda to'liq hisobot emas, qisqa xulosa karta + `/reports/[id]`ga havola (dizaynning o'zi ham shunday ishlaydi — to'liq "Hisobot" sahifasi hali alohida Faza 3 bosqichi sifatida navbatda).
- [x] Tarix — `app/history/page.tsx` to'liq qayta yozildi (eski `history.module.css` o'chirildi, endi faqat global dizayn klasslari): `.page-hd` sarlavha + "Yangi tekshiruv" tugmasi, qidiruv maydoni (`/` tezkor tugmasi bilan), ustun sarlavhalarida saralash (Sana/O‘xshashlik), desktopda `.tbl`/`.tbl-wrap` jadval va mobilda `.show-sm` karta ro'yxati (bir xil ma'lumot, CSS orqali almashtiriladi), skeleton-jadval yuklanish holati, xato/bo'sh/natija-topilmadi uchun alohida `EmptyState` holatlari, o'chirish `ConfirmDialog` bilan saqlanib qoldi. `Pagination` umumiy primitivi dizayndagi strelka+joriy-sahifa ko'rinishiga yangilandi (`/corpus`, `/corpus/submit`ga ham tegishli). `EmptyState`ga `tone="danger"` ixtiyoriy prop qo'shildi (xato holati uchun qizil fon). Yangi `format.ts`dagi `absoluteDateTime()` yordamchi funksiyasi. Backendga bitta kichik SQL qo'shimchasi: `reports.history()` endi `format` (DOCX/PDF/TXT) maydonini ham qaytaradi (migratsiyasiz, mavjud `snapshot` ustunidan). Lint+typecheck toza. Brauzerda (vaqtinchalik preview marshruti + `window.fetch` mock orqali, chunki backend ishlamaydi) barcha holatlar — yuklanish→xato (haqiqiy 502), bo‘sh-ma'lumot, to'liq jadval, qidiruv, saralash, natija-topilmadi, o'chirish (mock DELETE bilan), 390×844 mobil karta ro'yxati + sahifalash — tasdiqlandi.
  - **Ataylab qoldirilgan/qo'shilgan farqlar** (`docs/decisions.md` §27da batafsil): holat filtri pill'lari (Barchasi/Tayyor/Jarayonda/Xatolik) olib tashlandi — backendda faqat bitta holat ("Tayyor") haqiqatda mavjud; Sana oralig'i filtri tugmasi olib tashlandi — backend qo'llamaydi; qidiruv/saralash faqat joriy yuklangan sahifa ichida ishlaydi, butun tarix bo'yicha emas; sahifalashda to'liq "1 2 3" raqam ro'yxati va umumiy son ko'rsatilmaydi — backend faqat `has_next` bool beradi; mobil kartalar dizayndagi kabi yaxlit havola emas, alohida "Hisobot" tugmasi + o'chirish ikonkasi bilan (o'chirish funksiyasini saqlab qolish uchun).
- [ ] Hisobot
- [ ] Profil
- [ ] Korpusga taklif
- [ ] Korpus boshqaruvi
- [ ] Admin panel
- [ ] 403/404
- [ ] Landing

## Faza 4 — Yakuniy tekshiruv va hujjatlashtirish
- [ ] 1920/1280/768px R-* solishtirish
- [ ] README.md "Dizayn tizimi" bo'limi
- [ ] Yakuniy hisobot foydalanuvchiga

## Hozirgi holat (2026-11-26)
Faza 0 tugadi. Keyingi qadam — Faza 1: token portlash. `GAP.md` §1dagi barcha qarorlar backend koddan tasdiqlangan, qo'shimcha tasdiqlash kerak emas.
